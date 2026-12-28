# Architecture

Validup's model has three nouns (**Container**, **Validator**, **Issue**) and one verb: `Container.run(data)` (with `runSync` / `safeRun` / `safeRunSync` siblings and a `parallel: true` option). Integration packages either produce a `Validator` from a foreign validation library (`@validup/standard-schema`, `@validup/zod`, `@validup/validator-js`) or wire a `Container` into a runtime / framework (`@validup/vue`).

There are **two ways to build a container**: the imperative `new Container<T>()` + `mount(...)` API described below, and the opt-in `defineSchema()` builder that accumulates `T` from the registered mounts (see [Builder](#builder-packagesvalidupsrcbuilder)). The builder is a type-level front-end only — it calls `Container.mount` under the hood, so every runtime behavior documented here applies to both.

## Core Types

`packages/validup/src/validator/types.ts`:

```ts
export type ValidatorContext<C = unknown> = {
    key: string,            // mount key inside the current container
    path: PropertyKey[],    // global mount path including parent containers
    value: unknown,         // the value to validate
    data: Record<string, any>, // input of the current container
    group?: string,         // active execution group (if any)
    env: C,             // caller-supplied context; flows unchanged into nested containers
    signal?: AbortSignal,   // run-level cancellation signal
    cache?: IResultCache,   // run-level result cache, for orchestrating validators (compose)
    sync?: boolean,         // true under runSync / safeRunSync, false under run / safeRun / parallel
    optionalValue?: …,      // run-level optionalValue, when set
    optionalAs?: unknown,   // run-level optionalAs; own property only when the run set it
    parallel?: boolean,     // true under run({ parallel: true })
};

export type ValidatorFn<C = unknown, Out = unknown> = (ctx: ValidatorContext<C>) => Out | Promise<Out>;
```

A `ValidatorFn` either returns the (optionally transformed) value or throws — typically a `ValidupValidatorError`/`ValidupError`, but any `Error` is accepted and gets wrapped into an `IssueItem`. Both generics default to `unknown`, so call sites that don't care about typed context compile unchanged.

### Validator descriptor (`packages/validup/src/validator/`)

A `Validator<C, Out>` wraps a `ValidatorFn` with metadata: `sideEffect` (result-cache switch), `valueFreeMessages` (see [`meta.valueFree`](architecture-2.md#issues--errors)) and `describe`, read by `Container.describe()` (see [Describe](architecture-2.md#describe-packagesvalidupsrcdescribe)). Authors return a descriptor instead of a bare function so the runtime can read the declared contract without inspecting closures or mutating function objects.

```ts
export type Validator<C = unknown, Out = unknown> = {
    sideEffect?: boolean,  // `true` → never cached; default = cached
    valueFreeMessages?: boolean, // stamps `meta.valueFree: true` on the validator's issues
    run: ValidatorFn<C, Out>,
    describe?: (options: DescribeOptions) => JSONSchema,
};

export function defineValidator<C, Out>(d: Validator<C, Out>): Validator<C, Out>;
export function isValidator(input: unknown): input is Validator;
```

`mount()` accepts any `MountTarget<C>` (`ValidatorFn | Validator | IContainer | IBuilder`, exported from `container/types.ts`); each becomes a `Unit` (see [Mount units](#mount-units-containerunit)). A bare function's `sideEffect` is `undefined`, which behaves like `false` (cache-eligible). Mark cross-field / async / stateful validators with `defineValidator({ sideEffect: true, run: fn })` so the framework re-runs them every time.

Adapter factories return descriptors with the right `sideEffect` baked in:
- **`@validup/zod`, `@validup/standard-schema`** — `createValidator(schema, { sideEffect?: boolean })`. Default `false` (cached). Set `sideEffect: true` for async refines / `superRefine` reading external state.
- **`@validup/validator-js`** — every shipped factory returns `sideEffect: false` (or omits the flag) **except `equals(key, options)`**, which stamps `sideEffect: true` iff `options.expectedValue` is undefined. In that branch the comparison target comes from `getPathValue(ctx.data, key)` — a sibling field the cache snapshot doesn't capture, so caching would let a `passwordConfirm` mount go stale after `password` changes. The factory making the call is the right authority: it sees its own arguments and can pick the correct contract without the form author needing to know.

### Result cache (`packages/validup/src/cache/`)

`ContainerRunOptions.cache?: IResultCache` opts into per-mount memoization. `ResultCache` is plain storage: a two-level `Map` keyed by the internal mount record, then by the mount's canonical **absolute** path.

```ts
export interface IResultCache {
    get(mount: object, path: string): ResultCacheEntry | undefined;
    set(mount: object, path: string, entry: ResultCacheEntry): void;
    delete(mount: object, path?: string): void;   // no path: every entry of the mount
    clear(): void;
}
// ResultCacheEntry = { snapshot: { value, env, group }, outcome: { ok: true, value } | { ok: false, error } }
```

`path` is `segmentsToPath(plan.pathAbsolute)` (`items[2].street`, `''` at the root), so one container instance mounted at two keys, or run once per `arrayOf` element, keeps one entry per location. `isResultCache` is duck-typed.

The whole policy is the barrel-excluded twin generator `memo(options, body)` (`cache/memo.ts`), which `mountStep` wraps around a validator unit's `invoke`:

- **Bypass** without a cache or for an ineligible mount. Eligible means `isValidatorUnit(unit) && unitSideEffect(unit) !== true`; a container mount is never cached at the parent level, the cache threads into the child's own run instead.
- **Hit** when the entry's `value`, `env` and `group` all match by `Object.is`. A success outcome is returned; a failure outcome is re-thrown, so `collectExecutionFailure` rebuilds the issues with the current run's path and optional context.
- **Write** after the body settles, unless the signal is aborted. A failure is not written when `isStructuralThrow(e, signal)` holds.

Storing the raw outcome rather than `Issue[]` is what keeps replays correctly attributed. Being a twin body, `memo` is the one cache site for `run`, `runSync` and parallel; `memo.spec.ts` tests it directly. `@validup/vue` creates one `ResultCache` per composable scope (cleared on `$reset()` and on container-ref swaps).

### Mount units (`container/unit/`)

`toUnit(target, label)` turns every mount target into a `Unit`. `Container.mount`, `compose`, `arrayOf` / `recordOf` call it (`Builder.build` reaches it through `Container.mount`), and `describe` reads `describeUnit(unit, options)`. Order: `isContainer` > builder-like (`build` + `mount`; built immediately, and its result must be a container) > `isValidator` > function; anything else is a `TypeError` naming `label`. The container check comes first because every container has `mount`: a `Container` subclass that defines `build()` stays a container. `isMountTarget` is the matching predicate.

```ts
type Unit<C> = { type: 'container', container: IContainer<any, any> } |
    { type: 'validator', validator: Validator<C> };      // a bare ValidatorFn becomes { run }

isContainerUnit(unit) / isValidatorUnit(unit)            // narrowing guards
unitSideEffect(unit)                                     // true for a container
describeUnit(unit, options): JSONSchema | undefined
invokeUnit(unit, ctx, options, location): TwinBody<unknown> // yields one op
```

- A **container** unit passes `isObject(ctx.value) ? ctx.value : {}` and `options` to the container's **public** `run` / `runSync`, so a subclass override applies; a missing `runSync` is a `RunSyncViolationError` naming `location`.
- A **validator** unit calls the `Validator`'s `run` with `ctx`. Its sync side goes through `assertSyncOutcome`, which owns a thenable's rejection before throwing `RunSyncViolationError`, because nothing else will await it (`run-sync.spec.ts` → "should not leak an unhandled rejection from a rejected thenable"). A failure that is not structural goes through `completeFailure` (`unit/failure.ts`), which stamps `meta.valueFree` for `valueFreeMessages` and records the refused value for a `{{value}}` placeholder; any other error is rethrown as the same object. `invokeUnit` is the one place that covers mounts, `compose` stages and collection elements alike, and it sits inside the memo, so a cached failure is already complete.
- **`inheritRunOptions(source, path)`** is the single source of what any nested container inherits: `path`, `group`, `env`, `signal`, `cache`, plus `parallel`, `valueFreeMessages`, `optionalValue` and `optionalAs` (by presence) when set, and the nested-run mark. `source` is the run options or a `ValidatorContext`, which is why the context carries those four. `Container.buildChildRunOptions` adds what only a direct mount gets: `flat: true`, the stripped filters, `defaults` below the key and, for a keyed child, `pathsStrict`.

Classification is the only place that inspects a raw target; everything after it switches on `unit.type`, so no call site needs a cast. The internal mount record is `Mount<C> = { unit, options, path, segments }` (`unit/types.ts`); `Container.items` is private.

## Container

`packages/validup/src/container/module.ts` — the `Container<T, C = unknown>` class.

```ts
const container = new Container<{ foo: string }>();
container.mount('foo', isString);                    // (path, validator)
container.mount('foo', { group: ['create'] }, isString); // (path, options, validator)
container.mount(other);                              // mount nested container at root
container.mount({ group: ['x'] }, other);            // (options, container)

const out      = await container.run(data);          // Promise<T>
const result   = await container.safeRun(data);      // Promise<Result<T>>
const outSync  = container.runSync(data);            // T — throws if any validator returns a Promise
const resSync  = container.safeRunSync(data);        // Result<T>
```

**Input type: `Partial<T>`.** `run` / `safeRun` / `runSync` / `safeRunSync` all take `input?: ContainerInput<T>` where `ContainerInput<T> = Partial<T>` (exported alongside the other public types). This reflects the runtime contract: unmounted keys are pass-through, so a form narrower than the validator entity is fine, and it matches what `@validup/vue`'s `StateInput<T>` already lets through. Callers handing in a full `T` still satisfy `Partial<T>` (it's the wider type), so no migration on existing code paths. Internal recursion through nested containers also targets `Partial<T>`, which composes cleanly because nested `T` is `any` at the parent-loop call site (a container unit holds an `IContainer<any, any>`).

`ContainerRunOptions.defaults` is similarly partial-by-key (`{ [Key in Path<T>]?: any }`) — supply only the paths you want to backfill instead of having to enumerate every `Path<T>`.

### Mount semantics

`mount(...args)` takes one to three arguments: a `string` is the path, `isMountTarget(arg)` marks the target, any other object is `MountOptions`. The target check comes **before** the options branch, since every target but a function is an object. Duplicates, a missing target or more than three arguments throw a `SyntaxError`. Only a container or builder may be keyless.

The path goes through `compilePath` (`helpers/path-key.ts`) once. Wildcard (`*`, `**`, `[*]`), unsafe (`__proto__`, `constructor`, `prototype`) and empty segments throw a `SyntaxError`. The stored key is the canonical `segmentsToPath` spelling: `foo.1` and `foo[1]` become `foo[1]`; `codes.01` stays dotted, since `codes[01]` re-parses as index 1. Output keys, cache paths, issue paths, filters and `describe` all use that spelling.

### `run()` flow

**Strict pre-flight.** Before the loop, when `pathsStrict` resolves truthy (`options.pathsStrict ?? this.options.pathsStrict`, run-level wins), `assertPathsStrict` verifies every resolved `pathsToInclude` / `pathsToExclude` entry is satisfied by *this* container (exact mount-key match, or prefix descent into a container mount, the same rules as `resolvePathFilter`). Unmatched entries throw an **exported, structural** `PathsStrictViolationError` (guard `isPathsStrictViolation`) listing the absolute paths. Runs once per run in `resolveRunScope`, before any mount; the flag threads into **keyed** child `run()` calls beside the stripped filters so nested containers self-check their remainder. Keyless container mounts are a strict blind spot: the parent defers (can't tell a keyless-owned path from a stale one without recursing) and does NOT forward the flag into keyless children (it would false-positive on the parent's own sibling paths). Group filtering is orthogonal (a group-inactive mount still "exists"). Like `RunSyncViolationError`, it's carved out of `collectExecutionFailure` (a nested violation bubbling through the parent's per-mount catch rethrows verbatim) and re-thrown by `wrapSafeRunError` (not folded into a `Result.failure`), both via the shared `isStructuralThrow` predicate, whose legs and known gaps are documented under [The structural carve-out](#the-structural-carve-out-isstructuralthrow).

For each mounted item, in registration order:

0. **Pre-mount abort check** — `options.signal?.throwIfAborted()` runs before each item so a cancelled run short-circuits without entering the per-mount try/catch.
1. **Group filter** — `isItemGroupIncluded(item, options.group)`. `'*'` always passes; otherwise the item's `group` (string or string[]) must include the active group, or the item must declare no group.
2. **Mount key**: `item.path` (`''` for a keyless container: "operate on the whole input"). Filters match segment by segment (`matchPathKey`), so either spelling works.
3. **Include/exclude filter**: `pathsToInclude` / `pathsToExclude` (run-time options take precedence over container-level options) via `helpers/path-filter.ts:resolvePathFilter`.

   The value read and steps 3 and 4 form the **pre-dispatch region**. It touches the caller's input, so it can throw on an object that is merely lazy (an ORM entity with a deferred relation, a computed getter, a reactive proxy). It sits inside `mountStep`'s `try`, so such a throw becomes a `fail` outcome attributed to its mount. Letting one escape would discard every issue the earlier mounts collected. Covered in `test/unit/pre-dispatch-throw.spec.ts` across all three run modes.
4. **Optional short-circuit** — `item.options.optional` is either a boolean (paired with `optionalValue`) or a predicate `(value) => boolean`; predicate wins when present. If optional: write `optionalAs` to output when the option is present on the mount (canonical normalization, presence-not-value), else copy through when `optionalInclude` is set, else omit the key.
5. **Dispatch**:
   - validator unit: `memo(...)` around `invokeUnit(unit, ctx, {}, location)`; the outcome writes `[key, result]`.
   - container unit: `invokeUnit(unit, ctx, buildChildRunOptions(...), location)`; each flat child key is joined with `joinPathKey(key, childKey)`, canonically (`items` + `[0].name` is `items[0].name`).
6. **Fold** (`foldOutcome` → `collectExecutionFailure`): throws that `isStructuralThrow(error, signal)` accepts rethrow verbatim (see [The structural carve-out](#the-structural-carve-out-isstructuralthrow)). Otherwise `ValidupError` issues are re-pathed (parent key prepended); other `Error`s become a single `IssueItem`. Multiple child issues at one path get wrapped in an `IssueGroup` whose `data: { name }` lets consumers re-render the message with `formatIssue`.
7. **Aggregate** (`finalizeOutput`):
   - `oneOf` containers throw only when **every** branch failed (`errorCount === itemCount`), wrapping all issues in a single `IssueGroup` with `code: ONE_OF_FAILED`.
   - Non-`oneOf` containers throw a `ValidupError` with all collected issues if any failed.
   - `defaults` are filled in for missing/`undefined` keys.
   - When `flat` is false (default), the dotted-key `output` is expanded with `setPathValue` into a nested object before returning.

### Execution variants

- **`run`**: `runTwinAsync(this.runBody(data, options, false))`.
- **`runSync`**: `runTwinSync(this.runBody(data, options, true))`. Validator returns must not be thenable and nested containers must implement `runSync`; violations throw `RunSyncViolationError` (guard `isRunSyncViolation`) and are never folded into issues.
- **`run({ parallel: true })`**: the private `runParallel` starts `runTwinAsync(this.mountStep(...))` for every group-included mount, awaits them all, then folds in registration order.

#### The sync/async twin body (`mountStep`)

All three drivers share one private generator, `Container.mountStep(item, data, output, options, scope, sync)`, written in the twin protocol of [`twinop`](https://github.com/tada5hi/twinop): a body yields `op(asyncThunk, syncThunk)` pairs and `runTwinAsync` / `runTwinSync` execute the matching side. Effect errors re-enter through `Generator.throw`, so a `try`/`catch` around a `yield*` behaves identically in both. `TwinOp.async` is `() => T | Promise<T>`, so a synchronous `ValidatorFn` needs no wrap.

`mountStep` resolves, gates and runs one mount and **never throws**: it returns a `MountOutcome` (`filtered`, `ok` with output entries, or `fail` with the error, the value and its attribution). Its effects are the unit's `invoke` and, for a validator, the `memo` around it. `output` is the sequential accumulator, consulted first so a mount sees an earlier mount's result for the same key (the chain-read). The parallel driver passes `undefined` and reads `data` only: the one documented asymmetry between the modes.

- `runBody(data, options, sync)` loops the mounts: abort probe, group filter, `yield* mountStep`, `foldOutcome`.
- `runParallel` schedules every step first, then awaits, probes the signal and folds. `ownRejection` attaches a no-op `.catch` to each scheduled promise and returns the original: a step never rejects by design, but an unexpected rejection in the scheduling window would otherwise be unowned, and Node's default `--unhandled-rejections=throw` ends the process.

`foldOutcome(state, outcome, item, index, options)` is the single fold: write the output entries, or `collectExecutionFailure` plus `wrapBranchForOneOf`. Both drivers call it in registration order, so output keys, issue order and `oneOf` branch indices agree. `resolveRunScope` (filters, `pathsStrict`, the strict pre-flight) runs before the first mount, `finalizeOutput` after the last.

Per-mount helpers called by `mountStep`: `prepareMountKey` (segments, relative and absolute path, filter verdict; it does not read `value`), `resolveOptionalDirective`, `buildValidatorContext`, `buildChildRunOptions`.

`sync` reaches validators as `ValidatorContext.sync`. It is not a run option and `inheritRunOptions` does not forward it: a nested container sees it because the sync side enters it through `runSync`. Adapters use it to pick a library's sync entry point (`@validup/zod`: `safeParse` vs. `safeParseAsync`).

**When adding a run or mount option**, thread it through `mountStep` or the helpers it calls, plus `inheritRunOptions` when every nested container inherits it, or `buildChildRunOptions` when only a direct child does. No driver needs its own edit; add a case to `run-parity.spec.ts`.

#### The structural carve-out (`isStructuralThrow`)

Not every throw reaching a `catch` is a validation outcome. Three unrelated reasons say "re-raise this verbatim instead of folding it into `Issue[]`", and `container/structural-throw.ts` holds them as one predicate:

```ts
isStructuralThrow(error: unknown, signal?: AbortSignal): boolean
//  = signal?.aborted || isRunSyncViolation(error) || isPathsStrictViolation(error)
```

- **abort** — a *run-state* read, not an error-type test. During an aborted run the in-flight throw is re-raised **as-is**; it is not necessarily `signal.reason` (a validator may throw its own error before the next abort check). This is the contract pinned in `Container.run`'s `@throws` block, so the leg must stay `signal?.aborted` and must never become an `isAbortError(error)` check. Distinct from the four `signal.throwIfAborted()` probes, which proactively throw `signal.reason` between mounts.
- **`RunSyncViolationError`** / **`PathsStrictViolationError`** — structural: the validator graph is wrong, not the input. Both legs go through the duck-typed guards, so a throw from a duplicate package copy or across a realm boundary is still recognised.

Deliberately a plain `boolean`, **not** a type predicate — the abort leg is `true` for arbitrary values, so narrowing to `RunSyncViolationError | PathsStrictViolationError` would be unsound. Barrel-excluded (it composes the private `isRunSyncViolation`); its spec reaches it by module path.

Consulted at the two sites that fold a throw into issues — `collectExecutionFailure` and `wrapSafeRunError` — where all three legs execute the identical `throw`, so leg order is documentation, not semantics.

**`memo` also uses it**, but to suppress a side effect rather than decide a throw: a structural failure is never written to the cache, and the rethrow sits outside the guard. That is why the predicate must stay a plain boolean rather than becoming a throw-helper. Covered by `cache.spec.ts` (including a `parallel: true` case) and `memo.spec.ts`.

**`helpers/compose.ts`'s two fold sites now use it too**, closing the last gap. They had diverged the same way the cache-write pair had:

| Site | Reached via | Filtered before | Now |
|---|---|---|---|
| `composeAnyOfBody`'s per-branch catch | `composeOneOf(...)` / `compose(..., { oneOf: true })` | the abort leg alone (`ctx.signal?.aborted`) | full `isStructuralThrow` — a container element's `PathsStrictViolationError` / `RunSyncViolationError` is not buried under `ONE_OF_FAILED` |
| `composeAllBody`'s collect-all catch | `compose(..., { bail: false })` | **nothing** — no abort read, neither error-type leg | `bail \|\| isStructuralThrow(...)`; the caller can again tell "misconfigured graph" and "cancelled" from "validation failed" |

The `bail: true` default already re-threw the first failure verbatim, so only the explicit `{ bail: false }` opt-in was ever affected on the second row — which is why the gap survived so long. Both are covered by `compose.spec.ts` → "compose — structural throws are not folded into issues", which pairs each propagation case with an ordinary-failure case so the widening cannot silently swallow real validation issues.

`compose.ts` reaches the predicate through the **leaf** module (`../container/structural-throw`), not the `../container` barrel — the same cycle discipline its `isContainer` import already follows.

With this, every fold site in the codebase consults one predicate. There are no known under-guarded sites left.

### Optional values (`helpers/optional-value.ts`)

`OptionalValue` is the atomic vocabulary that controls what counts as "optional" when `MountOptions.optional: true`. Each atom matches **exactly one** runtime value (`FALSY` is the only composite):

- `UNDEFINED` (default) — `value === undefined`
- `NULL` — `value === null` (does NOT include `undefined` — earlier "null or undefined" widening was dropped in favor of the atomic split)
- `EMPTY_STRING` — `value === ''`
- `ZERO` — `value === 0`
- `FALSE` — `value === false`
- `NAN` — `Number.isNaN(value)`
- `FALSY` — composite shortcut for any of the above (`!value`, plus the `NaN` case)

`MountOptions.optionalValue` accepts a single atom or an array — the array form is any-of, so `['undefined', 'null', 'empty_string']` skips on any of those three. An empty array never matches (mount is effectively non-optional). The composite `FALSY` can be mixed with atoms without effect; redundancy is silent.

`optional` is the **gate** (does this mount permit being skipped?); `optionalValue` is the **definition** (which runtime values qualify as "absent"?). The default `UNDEFINED` keeps the core conservative — `0` / `''` / `false` / `null` are real values that reach the validator unless the caller opts in.

Three core layers can supply the definition. **Precedence (highest → lowest):**

1. `MountOptions.optionalValue` / `MountOptions.optionalAs` (per-mount, wins)
2. `ContainerRunOptions.optionalValue` / `ContainerRunOptions.optionalAs` (per-run; forwarded into nested container `run()` calls)
3. `ContainerOptions.optionalValue` / `ContainerOptions.optionalAs` (container-wide, set on `new Container(...)`)
4. Core default (`'undefined'` for `optionalValue`; no `optionalAs`)

Resolution in `resolveOptionalDirective` is `item.options.optionalValue ?? options.optionalValue ?? this.options.optionalValue` for the gate, and the same fallback chain via `hasOwnProperty` for `optionalAs` (presence, not value, activates the directive, so `{ optionalAs: undefined }` at any layer is a deliberate "emit `undefined`" directive). `optionalAs` and `optionalValue` are forwarded into every nested container's run through `inheritRunOptions` (direct children and containers inside `compose` / `arrayOf` / `recordOf` alike), so the entire sub-tree shares the same defaults unless a child mount overrides. Required mounts stay required: `optionalValue` only defines what is empty for `optional: true` mounts. The forward uses `hasOwnProperty` for `optionalAs` so the child sees the layer's intent (emit-undefined vs. not-set) verbatim.

`@validup/vue` adds two additional layers ABOVE the core run-level: `ComposableOptions` (per `useValidup`) and install options (`app.use(createValidup({ optionalValue, optionalAs }))`). The composable resolves `composable ?? install` for both fields and threads the result into `ContainerRunOptions` on every `safeRun` / `$validate()`. No hard-coded form-friendly default — apps that want the empty-string-skip idiom opt in explicitly via install. Per-mount `optionalValue` / `optionalAs` still wins. Use `optional: (value) => boolean` for cases the atom vocabulary can't express.

The matcher lives in `isOptionalValue(value, input)` (`helpers/optional-value.ts`): a single helper, switch over atom kind, array form delegates to a loop over the same matcher. `resolveOptionalDirective`, called from `mountStep`, is its only consumer in `Container`; nothing else in the code knows about individual atoms.

### Fixed group (`helpers/with-group.ts`)

`withGroup(target, group)` is the built-in way to run a nested target under a group other than the run's: `inheritRunOptions` and `buildValidatorContext` always pass the run's group on, and `MountOptions.group` is the activity filter, not an override. It is pure composition over `toUnit` and returns the kind it was given, so the result is classified by `toUnit` again wherever it lands:

- A container unit becomes a plain `IContainer` object delegating `run` / `safeRun` / `runSync` / `safeRunSync` / `describe` with `{ ...options, group }`. It also carries `~standard`, so the fixed group applies there. The optional three are defined only when the wrapped container has them, so `invokeUnit`'s "does not implement runSync" check still fires. Staying a container is the point: keyless spreading and forwarded path filters depend on the container branch.
- A validator unit becomes a `Validator` calling `run({ ...ctx, group })`, keeping `sideEffect`, `valueFreeMessages` and `describe`.

The option spread carries the symbol-keyed describe context, so a wrapped container stays in the outer `describe()` document. The result cache stays correct but can miss more often: a wrapped validator mount is keyed on the run's group although it only sees the fixed one, and one container reached at the same absolute path under two groups shares its `(mount, path)` entries, which then alternate. An empty-string group is rejected: it would be "no group" for the mount filter and a defined `ctx.group`. Do not add a group override to `MountOptions` or to `arrayOf` / `recordOf`: wrap the target.

### Validator composition (`helpers/compose.ts`)

`compose(elements, options?)` returns a `Validator<C>` built from many elements (`ComposeElement<C> = MountTarget<C>`, normalised by `toUnit`). Each strategy body is a twin generator dispatching elements through `invokeElement`; see [Architecture topic 2 → compose](architecture-2.md#compose-as-a-twin-descriptor) for dispatch, `ctx.sync`, `describe` and `sideEffect`.

The strategy is picked via `options.oneOf`, discriminated at the type level so the (`bail` × `oneOf`) combinations that don't make sense are rejected by the compiler:

```ts
type ComposeOptions =
    | { oneOf?: false, bail?: boolean }
    | { oneOf: true };
```

- **`oneOf: false`** (default) — every element must pass. Sequential loop; each stage's defined return replaces the threaded `ctx.value` (a `undefined` return passes through). `bail: true` (default) re-throws the first failure verbatim; `bail: false` collects every failure into one aggregate `ValidupError` and threads through throwing stages so the next branch still runs against the last successful value.
- **`oneOf: true`** — branches run as alternatives in registration order. First defined return wins (with the same pass-through fallback to `ctx.value`); subsequent branches never run. All branches failing throws a `ValidupError` whose first issue is an `IssueGroup` with `code: IssueCode.ONE_OF_FAILED` carrying every branch's failures, each stamped with `data: { branch: index }` so consumers can attribute issues. Aborts via `ctx.signal` — and structural violations from a container element — re-throw verbatim instead of being folded into branch failures (see [the structural carve-out](#the-structural-carve-out-isstructuralthrow)). Empty branch list throws `ONE_OF_FAILED` with an empty inner list — "zero successes" is still zero successes.

`composeOneOf([...])` is sugar for `compose([...], { oneOf: true })`; the bodies are the private generators `composeAllBody` / `composeAnyOfBody`.

Symmetric with `Container.options.oneOf`, just at the validator level — both share the `IssueCode.ONE_OF_FAILED` group shape so consumers / i18n catalogs only need one branch. Allowing `IContainer` as a compose element completes the symmetry: mount-level oneOf works at the container boundary; compose-level oneOf works wherever a `ValidatorFn` is expected, including with nested containers as branches.

**Cycle note.** `helpers/compose.ts`, `helpers/invoke.ts`, `helpers/with-group.ts` and `helpers/collection/body.ts` import `container/unit`, `container/structural-throw` and `container/types` directly, not through the `../container` barrel, because the barrel re-exports `container/module.ts` which itself imports from `../helpers`. Hitting the leaf modules avoids the barrel-level cycle.

**Shared primitives.** Two small helpers carved out of the overlap between compose's catch sites and `Container.finalizeOutput`:

- `errorToIssues(error, { code?, path? })` (`helpers/error-to-issues.ts`) — the defensive `ValidupError` / `Error` / non-`Error` → `Issue[]` fold both helpers needed in identical shape. `ValidupError` issues are spread verbatim (callers map / prefix afterward); `Error` and non-`Error` throws become a single synthetic `IssueItem` with the supplied `code` (defaults to `VALUE_INVALID`) and `path` (defaults to `[]`). The non-`Error` branch has one special case worth knowing: a thrown **non-empty string** becomes the message verbatim; everything else (including the empty string) gets the `Non-Error throw: ` prefix. Used by both compose bodies AND `Container.wrapSafeRunError`.
- `buildOneOfFailedGroup(branchIssues, { path?, message? })` (`helpers/one-of-failed.ts`) — single source of truth for the `IssueCode.ONE_OF_FAILED` wrapping shape. Used by both `composeAnyOfBody` and `Container.finalizeOutput` so consumers / i18n catalogs only have one variant to format.

#### Two container fold sites, two different answers

`Container` folds a throw into issues at two places, and they resolved the "share or inline?" question differently. The split is deliberate — record it before changing either.

**`wrapSafeRunError` delegates.** It handles a throw that escaped the run loop *entirely* (`safeRun` / `safeRunSync`'s `catch`), so it has no mount to attribute the failure to and applies no transform. After the structural carve-out and an identity passthrough it is one line:

```ts
if (isStructuralThrow(e, options.signal)) throw e;
if (isValidupError(e)) return { success: false, error: e };
return { success: false, error: new ValidupError(errorToIssues(e)) };
```

The delegation reproduces every issue **value** the two hand-written branches produced — `errorToIssues`' defaults (`code: VALUE_INVALID`, `path: []`) already matched, including the verbatim-non-empty-string case. It is **not** byte-identical: `errorToIssues` passes `code` inside the `defineIssueItem` payload instead of letting the factory append it, so the key insertion order became `type, path, code, message` where this site emitted `type, path, message, code`. `toEqual` / `JSON.parse` consumers see nothing; anything string-comparing a serialized `safeRun` failure (golden file, HTTP snapshot, ETag over the body) sees a diff. The change aligns this site with compose's two fold sites and leaves `collectExecutionFailure` — which still builds its synthetic items by hand — as the only site on the old order. Two invariants are load-bearing:

- **The `isValidupError` passthrough must stay a passthrough.** Routing it through `errorToIssues` would spread `issues` into a *fresh* `ValidupError`, dropping the subclass, `cause`, and any custom property. `safeRun` returns the exact object `run` would have thrown.
- **The structural check must stay above both.** `PathsStrictViolationError` / `RunSyncViolationError` / an aborted run re-throw rather than becoming a `Result.failure`. The ordering is only observable for a **`ValidupError` raised during an aborted run** — the one value both guards claim — so that is the case the spec pins (`safe-run-error.spec.ts` → "should re-throw a ValidupError raised during an aborted run"). Swap the two blocks and nothing else in the suite notices.

These branches are **not** defensive-only, but the set of throws reaching them is now deliberately narrow. The per-mount pre-dispatch region (key preparation, the value read, the optional gate) sits inside per-mount error capture. A throwing accessor or Proxy trap is folded by `collectExecutionFailure` **with the mount path attached**, preserving earlier issues.

What still reaches `wrapSafeRunError` is a throw with no mount to attribute it to: `finalizeOutput`'s defaults fill / nested-output expansion. The strict pre-flight compares static keys without reading input, and its `PathsStrictViolationError` is structural, so it is rethrown, not folded. The resulting issue is **path-less**, so `@validup/vue` and friends cannot attribute it to a field: diagnosable, not attributable. That is inherent here — at these sites there is no mount to attribute to — rather than a preserved status quo.

Until `test/unit/safe-run-error.spec.ts` landed, the whole suite stayed green with both branches replaced by a bare re-throw; it drives them through an instance override of `run` / `runSync` that reads the input before delegating. See [Testing → Reaching `wrapSafeRunError`](testing-reference.md#reaching-wrapsaferunerror-throw-from-outside-every-per-mount-try).

**`collectExecutionFailure` stays inline.** It handles a throw from one *mounted unit*, and each of its three branches carries a different transform: `prefixIssuePath` (imported from `@ebec/core`; it was a private `Container` method until the extraction) on the spread `ValidupError` issues only, `markOptionalDeep` on the spread branch gated on `item.unit.kind === 'validator'`, `markOptional` (shallow) on both synthetic branches with *no* mount-kind gate. Read against `errorToIssues` the *branching* is the same three-way cascade with the same predicates in the same order, and the two synthetic branches build the same message (including the verbatim-non-empty-string case); they differ only in passing `path: keyParts` instead of `[]`, and in leaving `code` to the factory (see the key-order note above). So the duplication is real but shallow: what is genuinely non-portable is the per-branch transform, not the branching.

It could therefore be routed through `errorToIssues` behind an `isValidupError` short-circuit at the call site. It deliberately is **not**, for two reasons:

- `errorToIssues`' `ValidupError` branch returns a fresh array of the **same issue objects**. The shape is only safe while the call site short-circuits before reaching that branch; anyone later "simplifying" the short-circuit away would have `markOptional` mutate the validator's own `ValidupError.issues[i].meta` — the aliasing leak the comment above `markOptional` exists to prevent, and one that stays invisible until the same error object is replayed from the `ResultCache`.
- The saving is one `else if` cascade, against a hazard that a reviewer has to re-derive each time.

The earlier idea of giving `errorToIssues` a provenance-carrying return (`{ issues, origin }`) so the call site could branch on origin is **rejected**: `errorToIssues` is a public, semver-protected export, and the call site already has `isValidupError` in scope, which answers the same question for free.

One undocumented asymmetry, recorded here so a refactor changes it deliberately rather than by accident: `markOptional` is applied to the two synthetic branches with **no** mount-kind gate, so a *container* mount with `optional: true` whose child throws a plain `Error` stamps `meta.optional: true` on the leaf, while the same mount throwing a `ValidupError` does not (the "no inheritance" gate lives only on the spread branch).

