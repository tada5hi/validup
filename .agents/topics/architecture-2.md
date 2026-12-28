## Builder (`packages/validup/src/builder/`)

`defineSchema()` is an **opt-in, compile-time type-accumulating** front-end for `Container`. It is not a second runtime — `build()` materializes a real `Container` and replays every accumulated mount through `Container.mount`, so everything documented above (run variants, groups, optional resolution, cache, `pathsStrict`) applies unchanged.

```ts
const schema = defineSchema()
    .mount('name', isString)                                   // T = { name: string }
    .mount('age', { optional: true }, isNumber)                 // T = { name: string, age?: number }
    .mount('address', defineSchema().mount('city', isString))   // T & { address: { city: string } }
    .pathsStrict();

const container = schema.build();      // Container<{ name: string, age?: number, address: {…} }>
const out = await container.run(data); // statically typed from the mounts
```

**Why it exists.** `new Container<T>()` requires the author to declare `T` up front and keep mounts in sync with it by hand. The builder inverts that: `T` is *derived* from what was registered. Pick per situation:

| Goal | API |
|---|---|
| Static schema, want compile-time exhaustiveness | `defineSchema()` |
| Dynamic mounts (loops, conditional registration, `initialize()` hook) | `new Container<T>()` |
| Ship a domain-scoped reusable validator class | `class extends Container<T>` |

### Type accumulation

The interface lives in `builder/types.ts`. Three type-level pieces do the work:

- **`MountTarget<C>`** (`container/types.ts`, shared with `Container.mount`) = `ValidatorFn<C, any> | Validator<C, any> | IContainer<any, any> | IBuilder<any, C>`: the things mountable under a key.
- **`Mounted<K, V, O>`** resolves the field shape per target kind: a builder or container contributes its own accumulated `U`; a descriptor (matched before the plain validator) or validator contributes `Awaited<Out>` from its output type.
- **`IsOptional<O>`** widens the accumulated key to `{ K?: … }` when `options.optional` is the literal `true` or a predicate — mirroring the runtime fact that an optional mount may be skipped, leaving the key absent. This relies on the `const` modifier on `mount`'s options generic to preserve the literal `true` from inline option objects; a variable typed as plain `boolean` stays required.
- **`Spread<T>`** is cosmetic only — flattens the intersection so editors render `{ foo: string, bar: number }` rather than a chain of `&`.

Re-mounting the same key overrides the previous registration's *type*, matching `Container.mount`'s runtime last-write-wins.

### Immutability + dispatch

Every method (`mount`, `oneOf`, `pathsToInclude`, `pathsToExclude`, `pathsStrict`, and `build`) returns a **new** `Builder` over copied `options` / `steps`: chains may fork without leaking state. A step is just `{ key, options, target }`; `Builder.mount` does not classify the target. `build()` replays every step through `Container.mount`, so target classification (container before builder, see [Mount units](architecture-1.md#mount-units-containerunit)) has one implementation, and a nested builder is built when the parent's `build()` runs.

Note the builder deliberately exposes only the **keyed** `mount` forms — `(key, target)` and `(key, options, target)`. `Container`'s keyless container mount has no builder equivalent, because a keyless mount contributes nothing to the accumulated type.

## Describe (`packages/validup/src/describe/`)

`Container.describe(options?)` returns a JSON Schema (draft 2020-12, or `options.target: 'draft-07'`) of the container's **intended input**. The target travels in the options, so each descriptor must answer in that draft; draft-07 ignores `$ref` siblings, so a recursive root wraps its ref in `allOf`. Composition works on `$defs` for every target; the outermost `describe()` renames it to `definitions` for draft-07 (`renameDefs`). The public module exports only the `JSONSchema` / `JSONSchemaTarget` / `DescribeOptions` types; the composition lives in the internal `describe/helpers/` folder (`constants`, `pointer`, `refs`, `hoist`, `context`, `target`, `mounts`, with an internal `index.ts` that `describe/index.ts` does not re-export), which `compose` and the collection combinators import by path. It holds no module-level state: hoisting state travels in a `HoistScope`, recursion state in a `DescribeContext`.

- **Selection mirrors `run()`.** `describe()` filters its mounts with the same `isItemGroupIncluded(item, options.group)` the run drivers use, plus `resolvePathFilter(...).skip` over the container-level `pathsToInclude` / `pathsToExclude` (`resolveContainerFilters({})`, so only this container's own mount keys are filtered; forwarded remainders and keys of keyless children are not narrowed, so the schema can be stricter there), then hands the survivors to `describeMounts`. A group change must stay one edit for both. Each mount is described through its unit's `describe` (`unit.describe(options)`, so the group reaches child containers and validators alike; a bare function describes as `{}`).
- **The promise.** The schema describes what each describable part declares and never invents a rule; it does not promise that schema-valid input passes `run()`. Rules without a JSON Schema form make it looser: undescribed mounts are `{}` (bare functions, factory inputs, `z.custom`), zod `.refine` / `.superRefine` and cross-field checks, the index-plus-property limitation, validator-js `isLength` on emoji. Stricter gaps: non-optional mounts are `required` even if the validator accepts absence; `optionalValue` does not widen the type; validator-js coercion is not reflected; a key mounted twice, or a `compose` whose stages transform or strip, is `allOf` over input schemas although later stages see earlier outputs.
- **Placement.** The mount's compiled `segments` merge into a node tree. A non-optional mount marks every segment on its path `required`. More than one schema at a node becomes `allOf`. A numeric segment turns its parent into `{ type: 'array' }` without `items`. A keyless container whose schema is exactly `{ type: 'object', properties?, required? }` merges property by property; anything else lands in the parent's `allOf`. `oneOf` containers emit `{ type: 'object', anyOf }` (the runtime passes on any branch; JSON Schema `oneOf` rejects a double match).
- **`$schema` and `$defs`.** Only the root carries `$schema`; `describeTarget` / `stripSchemaKeyword` drop it from every nested schema. `hoistDefs` moves a nested schema's `$defs` into the root map under `<mount path>_<name>` (`_2`, `_3` on collision) and rewrites `#/$defs/<name>` refs (`$ref` and `$dynamicRef`, fragments percent-decoded first). `$anchor` / `$dynamicAnchor` names are renamed `<mount path>_<name>`, unique per document (the `HoistScope` from `createHoistScope()` holds the `defs` map and the anchor names; one scope per document), with `#<name>` refs following, so one schema mounted twice does not declare an anchor twice. A nested schema that refers to its own root (`$ref: '#'` or a `#/…` pointer outside `$defs`, as zod emits for recursive schemas) moves whole into `$defs` under `<mount path>_root`, its `#`-rooted refs re-anchored there. Ref rewriting skips data keywords (`const`, `enum`, `default`, `examples`). A schema declaring `$id` is its own resource (its `#` refs resolve against it): `hoistDefs` returns one with a root `$id` unchanged, `$defs` in place, and `rewriteRefs` / `containsRootRef` never descend into a nested subschema with `$id`.
- **Recursive graphs.** `Container.describe()` runs its body through `describeContainer(context, this, group, body)`. The `DescribeContext` comes from `useDescribeContext(options)`: the outermost call creates it and passes it on under a symbol key in the options, so nested `describe()` calls that forward their options join it; a descriptor that builds fresh options starts a separate document. The context tracks the (container, group) pairs being described (the same container described for another group is a different schema, not a cycle). A container re-entered while active returns `{ $ref: '#/$defs/validup_container_<n>' }` (numbered from 1 in first-referenced order by a name map in the context, so output never depends on earlier calls) and is marked referenced. Enclosing `hoistDefs` calls treat that ref as dangling and pass it through. When the referenced container's body finishes, it returns `{ $schema, $ref, $defs: { ...hoisted, <name>: body } }`; a parent nesting it re-prefixes `<name>` and rewrites every ref, the placeholders included. An unreferenced container returns its body unchanged.

## Standard Schema (`packages/validup/src/standard/`)

`Container['~standard']` is a getter over the internal `createStandardProps`; `StandardProps` is the public type. `IContainer` does not require it, so structural implementers keep compiling.

- `validate` always returns a promise over `safeRun()`: trying `safeRunSync()` first could run validators twice.
- It refuses a non-object, an array and built-ins (`Date`, `Map`), which `run()` reads as an object without keys. A failure always carries at least one issue; issues are flattened leaves of `{ message, path }`.
- `jsonSchema.input` is `describe({ target })`. `jsonSchema.output` throws: descriptors describe their input only.
- No group is selected; `withGroup(container, group)` returns a Standard Schema that fixes one.
- `StandardProps<T>` declares `T` as input and output: the container does not track an input type, and `unknown` would not fit a library that constrains it.
- `@validup/standard-schema` refuses a container: `~standard` carries no `env`, `signal` or cache.

## Compose as a twin descriptor

`compose` / `composeOneOf` (`helpers/compose.ts`) return a **plain** `Validator<C>`, not a function. A callable hybrid would lose `describe` / `sideEffect`, because `Container.mount` classifies functions before descriptors. Having `run` and no `safeRun`, the result takes the descriptor branch of `mount()` (pinned in `mount-dispatch.spec.ts`).

- **Twin bodies.** `composeAllBody` / `composeAnyOfBody` are generators; `run` is `ctx.sync ? runTwinSync(body) : runTwinAsync(body)`. Do not add a second loop for one mode.
- **Element dispatch.** `compose` turns each element into a `Unit` with `toUnit` at factory time (a `TypeError` for anything that is not a `MountTarget`; a builder is built there). The barrel-excluded `helpers/invoke.ts` holds `invokeElement(unit, ctx)`, shared with the collection combinators: a validator unit is invoked with `ctx`, a container unit with `inheritRunOptions(ctx, ctx.path)`, so an element container inherits `path`, `group`, `env`, `signal`, `cache`, `optionalValue`, `optionalAs` and `parallel` like a direct child, through its public `run` / `runSync`. Filters, `defaults` and `pathsStrict` are not forwarded: the parent narrows them per mount key, which an element lacks. A container element's `ValidupError` issues are copied and marked with a non-enumerable container-origin symbol (see `meta.optional` below).
- **`describe`.** `{ allOf: [...] }` (all-strategy) or `{ anyOf: [...] }` (one-of) when `describeUnit` returns a schema for every element; otherwise `{}`. An empty list (`allOf` / `anyOf` must be non-empty) is `{}` for the all-strategy (passes anything) and `{ not: {} }` for one-of (always fails). A single describable element is not collapsed. Each element schema goes through `hoistDefs(schema, scope, '<index>_')` into a local scope emitted as `$defs` when non-empty, so the composed schema resolves on its own; a parent container re-hoists it under its mount-path prefix.
- **`sideEffect`** is `true` when any unit's `sideEffect` is (every container unit, a `sideEffect: true` validator), else unset. A compose with a container element is therefore never cached at its own mount; the container's mounts still use the forwarded cache.

## Collections: `arrayOf` / `recordOf`

`arrayOf(target)` / `recordOf(target)` (`helpers/collection/`: `array-of.ts`, `record-of.ts`, the shared `body.ts` and `types.ts`) are the replacement for wildcard mount paths: the mount names the collection key and the descriptor walks the elements. Both share one twin body, `collectionBody`, parameterised by a `CollectionKind` (entries extraction, wrong-shape message, describe keyword, `$defs` prefix). Treat it as a sibling of `compose`: same `toUnit` normalisation, same `invokeElement` dispatch (element containers inherit like compose elements), same `ctx.sync` driver, same failure fold.

- **Shape.** `arrayOf` takes `Array.isArray`; `recordOf` takes a local `isPlainRecord` (non-null, not an array, prototype `Object.prototype` or `null`; `Date` / `Map` / `Set` / class instances are rejected rather than replaced by `{}`) and walks `Object.entries`. Array entries come from `Array.from`, so holes are visited as `undefined` and the output is dense. Anything else throws `ValidupError` with one `VALUE_INVALID` item at `path: []` ("Value must be an array." / "Value must be an object."); the container prefixes the mount key.
- **Element context.** `value` is the element, `path` is `[...ctx.path, indexOrKey]`, `key` is `appendPathKey(ctx.key, indexOrKey)`: canonical, so `items[0]`, `hosts.b`, `hosts.a\.example` for a dotted record key.
- **Collect-all.** `ctx.signal?.throwIfAborted()` runs before each element; a failure goes through `isStructuralThrow(e, ctx.signal)` (rethrown verbatim) and otherwise `elementFailureIssues(e, elementKey)` + `prefixIssuePath(issue, [indexOrKey])`, where `elementKey` is the element's `key`. Issues are thrown together after the loop. `elementFailureIssues` (`invoke.ts`) is `errorToIssues`, except a failure with no issues (an empty `ValidupError`) becomes one `VALUE_INVALID` item, so a failed element can never read as success; `compose({ bail: false })` folds through it too. A `composeOneOf` branch counts as failed by being caught, so it needs no synthetic item. Issue paths are relative to the mount, never absolute: the enclosing container prefixes the key.
- **Output.** A new array / record built with `defineProperty` (a `__proto__` record key stays an own property); an `undefined` element result keeps the input element, the `compose` pass-through rule.
- **`sideEffect`** is always `true`, whatever the target. The cache keys on `Object.is(ctx.value)`, and a collection mutated in place keeps its identity, so a pure target would replay a stale verdict (the `@validup/vue` per-keystroke pattern). A container target's own mounts still use `ctx.cache`.
- **`describe`** is `{ type: 'array', items }` / `{ type: 'object', additionalProperties }` with the target schema run through `hoistDefs(schema, scope, 'items_' | 'values_')`; `$defs` only when non-empty. An undescribable target gives `{}` as the element schema.
- **Typing.** A container overload comes first so `arrayOf(container)` infers `T[]` (an `IContainer` also has a `run` member and would otherwise fall into the descriptor branch).

## Issues & Errors

> **The issue model lives in [`@ebec/core`](https://github.com/tada5hi/ebec)**, a zero-dependency package with no `engines` floor — the same one `ValidupError` takes `BaseError` from. It is **not** re-exported by `packages/validup/src/index.ts`; every module here imports it directly. Everything in this section down to `ValidupError` describes types and functions defined *there* — file paths below are the `ebec` repo's `packages/core/src/issue/`, not this repo's. A change to any of it belongs in that repo. See [structure.md](../structure.md#the-issue-model-lives-in-ebeccore) for why it was extracted and what moving it broke for consumers.
>
> What is still validup's: `ValidupError` (`error/base.ts`), the `isValidupError` guard, `createValidupError`, `errorToIssues`, `buildOneOfFailedGroup`, `buildErrorMessageForAttribute(s)`, and every rule about *when* the runtime emits which issue.

`@ebec/core` (`packages/core/src/issue/types.ts` upstream) — `Issue = IssueItem | IssueGroup` (discriminated by `type`).

```ts
interface IssueBase {
    path: PropertyKey[],
    message: string,
    data?: Record<string, unknown>,   // narrowed per branch on IssueItem
    meta?: Record<string, unknown>,
}

// IssueItem is a discriminated union over three branches:
type IssueItemTyped = IssueItemCommon & {
    code: ParameterizedIssueCode,       // 'min_length' | 'pattern' | 'strong_password' | …
    data: IssueDataByCode[code],    // required and typed per `IssueDataByCode`
};
type IssueItemBare = IssueItemCommon & {
    code: BareIssueCode,                // 'email' | 'required' | 'one_of_failed' | …
    data?: undefined,                 // bare codes have no data
};
type IssueItemRaw = IssueItemCommon & {
    code: string & {},                  // ad-hoc / project-specific codes
    data?: Record<string, unknown>,   // open shape
};
type IssueItem = IssueItemTyped | IssueItemBare | IssueItemRaw;

interface IssueGroup extends IssueBase {
    type: 'group',
    code?: IssueCode | (string & {}),   // e.g. IssueCode.ONE_OF_FAILED
    issues: Issue[],                    // recursive
}
```

- Always construct with the factories `defineIssueItem(...)` / `defineIssueGroup(...)` — they set `type` correctly. Pass `data` so consumer-side `formatIssue(issue, templates?)` can re-render the message in another locale.
- **`defineIssueItem` and `createValidupError` enforce the per-code `data` contract at compile time** via conditional-type signatures (`DefineIssueItemData<C>` in `@ebec/core`'s `issue/define.ts` and `CreateValidupErrorTail<C>` in this repo's `src/helpers/create-error.ts`; the shared `ResolveIssueCode<C>` helper in `@ebec/core`'s `issue/types.ts` handles the `code: undefined → VALUE_INVALID` default). `@validup/validator-js`'s `test:types` covers this **across the package seam** — it is the only automated check in this repo that the gatekeep still enforces after the extraction, so keep it running. Passing `IssueCode.MIN_LENGTH` without `data: { min }` is a compile error; passing `IssueCode.STRONG_PASSWORD` with `data: { pointsPerUnique: 5 }` is a compile error (scoring weight, not a documented requirement key); passing `IssueCode.EMAIL` with any `data` is a compile error.
- **Consumer-side narrowing has a known limitation**: `IssueItemRaw`'s `code: string & {}` overlaps with the literal codes, so `if (issue.code === IssueCode.MIN_LENGTH) issue.data.min` types as `number | unknown | undefined` rather than `number`. The producer gatekeep is the primary safety net; consumers needing a clean narrow can use `Extract<IssueItem, { code: 'min_length' }>` or cast after the equality check.
- **`IssueCode`** is the value/type const for the shipped vocabulary (`'value_invalid'`, `'min_length'`, …). **`IssueDataByCode`** is the `interface` mapping each parameterized code to its `data` shape — open to declaration merging so third-party adapters can augment with their own typed codes. **`ParameterizedIssueCode` / `BareIssueCode`** are derived from `IssueDataByCode` + `IssueCode` and feed the conditional-type signatures. Ad-hoc string codes outside the vocabulary fall to `IssueItemRaw` (open `data`).
- **Augment `'@ebec/core'`, never `'validup'`.** `declare module '@ebec/core' { interface IssueDataByCode { email_taken: { existingUserId: string } } }` merges onto the real interface, and `ParameterizedIssueCode` — computed in that module — picks the new code up. Targeting `'validup'` declares a fresh, unrelated `IssueDataByCode` inside validup's own module scope. That **compiles silently**: no error marks the augmentation as inert, `ParameterizedIssueCode` never sees the code, and `defineIssueItem` / `createValidupError` fall through to the ad-hoc-string branch where `data` is optional and untyped. A stale `'validup'` augmentation is therefore a gatekeep that looks present and does nothing — see [testing.md](testing-reference.md#the-issue-model-is-tested-in-ebec-not-here).
- **`meta` governance.** `meta` is `Record<string, unknown>` by design — issues cross package boundaries and integration packages / apps need to tag them with provenance core doesn't know about. To keep the bag from sprawling, **library-owned keys must be provenance the consumer cannot reconstruct from `path` + container config.** Presentation tokens (e.g. `severity`) don't qualify and live in consumer code. Reconstructible facts (e.g. the active `group`, which the caller passed) don't qualify either. Apps and third-party validators are free to add their own keys; conflicts are their responsibility.
- **Library-owned `meta` keys** (stable, semver-protected):
  - `optional?: true`: stamped by the runtime when the originating mount's `optional` declaration resolves truthy for the current `value`. Resolution mirrors the run-loop check (boolean → tag iff `true`; predicate → invoke with `value` and tag iff truthy). The predicate is re-evaluated at error time rather than relying on the "predicate already returned false in the run loop" invariant: explicit intent, decoupled from the run path. Reflects only the **most-local** mount, never inherited: a leaf inside an optional child container does NOT carry the flag unless its own mount also evaluated truthy. Wrapping `IssueGroup`s emitted by the optional mount itself DO carry the flag, so a tree walker can distinguish "subtree was optional" from "leaf's own mount was optional." Stamping happens in `container/module.ts` → `collectExecutionFailure` (`markOptional` / `markOptionalDeep`); the "no inheritance" rule is implemented by gating the stamp on `item.unit.kind === 'validator'` in the `isValidupError` branch, and for container elements of `arrayOf` / `recordOf` / `compose` by `helpers/invoke.ts`, which marks copies of their issues with a non-enumerable symbol property (the container's own issue objects stay unmarked; cancellation and structural throws pass through unchanged). Every re-pathing copy (`arrayOf`'s `prefixIssuePath`, `composeOneOf`'s branch spread) goes through `carryContainerOrigin`, which walks source and copy in parallel and marks the copy at every depth the source was marked; `markOptionalDeep` walks the same way and skips marked subtrees. `collectExecutionFailure` takes a single `ExecutionFailureContext` bag (`error`, `item`, `value`, `keyParts`, `pathRelative`, `issues`, `signal`), filled by `foldOutcome` from a `fail` outcome.
  - `external?: true` — stamped by frameworks injecting server-side issues (e.g. `@validup/vue`'s `setExternalIssues`). Distinguishes server-supplied from validator-supplied so themes can render the distinction.
  - `valueFree?: boolean`: the producer's promise that `message` contains no input value; it says nothing about `received`, `data` or `path`. Set per issue, or by `completeFailure` for a validator with `valueFreeMessages: true`. An explicit `valueFree` on an issue wins over the flag, which is how `@validup/zod` keeps `unrecognized_keys` at `false`. Text validup words from the input or a thrown value (`Non-Error throw: ...` in `errorToIssues` and `collectExecutionFailure`, the fallback of `elementFailureIssues`) states `false` where it is built, so no outer flag marks it; do the same for any new generated text that quotes input. `completeFailure` copies issues by property descriptor so the non-enumerable container-origin mark survives.
- **Message placeholders.** `message` may hold `{{value}}` / `{{key}}` / `{{path}}` / `{{<data entry>}}`. `renderIssues` (`container/unit/render.ts`) fills them in where `Container` throws (`finalizeOutput`, and `wrapSafeRunError` for an escaped throw), and only in the outermost run: `inheritRunOptions` marks nested options with a symbol, since a nested run lacks the full path and its failures are cached for runs with other options. `valueFreeMessages` renders `{{value}}` as `***` and replaces every message not marked `meta.valueFree: true`. Substitution is one pass with a callback and own-property lookups, because the values are raw input. `completeFailure` carries the refused value on the issue under the `ISSUE_VALUE` symbol (`unit/issue-value.ts`), settled by the innermost validator; rendering removes it, so it never reaches a caller.
- `ValidupError` (`error/base.ts`) extends `@ebec/core`'s `BaseError` — it carries `code: 'VALIDUP_ERROR'` (passed to `super` explicitly, so it survives minification), an optional `cause`, `readonly issues: Issue[]`, and a `toJSON()` overridden to include `issues`. The `.message` is still auto-built from issue paths via `buildErrorMessageForAttributes`.
- `isValidupError(e)` checks `instanceof ValidupError`, then the error's `@instanceof` marker chain (`VALIDUP_ERROR_INSTANCE`, via `matchesInstanceof`; covers a duplicate copy of the package and an error rehydrated from `toJSON()` output, since the marker's serialized description string survives a JSON round trip even though the symbol itself doesn't). **An `@instanceof` chain without the validup marker decides the answer**, as it does for `@ebec/core`'s `isBaseError`: every `BaseError` subclass can carry well-formed `issues`, so the issue shape must not override a foreign class identity. Such an error never matches, whatever its `code`: `BaseError` derives `code` from `this.constructor.name` unless a class passes one, and minifiers mangle class names. `ValidupError` therefore passes `code: 'VALIDUP_ERROR'` to `super` explicitly. Chain-less input (plain JSON) falls back to duck-typing: a non-empty `issues` array whose members all pass `isIssue`, or an empty one on an error whose `code` is `'VALIDUP_ERROR'`. `errorToIssues` relies on this, so a foreign error with issues folds into one item instead of being spread as container issues. Use `isValidupError` across package boundaries: direct `instanceof ValidupError` may miss errors from a duplicate copy of the package. Same duck-typed-fallback pattern (without a marker) for `isRunSyncViolation` (private, internal to `container/`) and `isPathsStrictViolation` (exported; consumers catch `PathsStrictViolationError` to read the stale `pathsToInclude` / `pathsToExclude`).

## Integration Package Contract

Integration packages come in two shapes:

1. **Validator adapters** (`@validup/standard-schema`, `@validup/zod`, `@validup/validator-js`) expose factories or a `createValidator()` that return a `Validator<C, Out>`, all built on `defineValidatorAdapter` (`packages/validup/src/validator/adapter.ts`):

```ts
export function createValidator<C, Z extends ZodType>(
    input: Z | ZodCreateFn<C, Z>,
    options: { sideEffect?: boolean } = {},
): Validator<C, ZodOutput<Z>> {
    return defineValidatorAdapter({
        schema: input,
        sideEffect: options.sideEffect,
        parse: (value, ctx, zod) => {
            if (!ctx.sync) return zod.safeParseAsync(value);
            try {
                return zod.safeParse(value);
            } catch (e) {
                if (e instanceof $ZodAsyncError) return Promise.reject(e); // runSync: RunSyncViolationError
                throw e;
            }
        },
        toIssues: (outcome, value) => (outcome.success ? undefined : buildIssuesForZodError(outcome.error, value)),
        output: (outcome) => outcome.data,
        describe: (zod, { target }) => toJSONSchema(zod, { io: 'input', unrepresentable: 'any', target: target === 'draft-07' ? 'draft-7' : 'draft-2020-12' }),
    });
}
```

   The kit owns: resolving a `(ctx) => input` factory per run; mapping a synchronous `parse` result synchronously, so the validator works under `runSync`; for a thenable, mapping it asynchronously and, under `ctx.sync`, owning its rejection (the container raises `RunSyncViolationError` once and `parse` is not called again); throwing `new ValidupError(issues)` for a non-empty `toIssues` result; setting `describe` only for a non-function `input`, with a throw described as `{}`; writing `sideEffect` only when defined. `@validup/standard-schema` returns `validate`'s result as-is, so a synchronous schema runs under `runSync`.

   Contract points for writing or modifying an adapter:

   - **Accept `T | (ctx: ValidatorContext<C>) => T`** and make `createValidator<C>` generic over the validup context type, so `Container<T, C>` keeps `ctx.env` typed end to end.
   - **Return a `Validator<C, Out>`** built with `defineValidatorAdapter`, with a `sideEffect?: boolean` option on schema-style factories (default unset, cached). `@validup/validator-js` factories know their own contract instead (`equals` stamps `sideEffect: true` when the comparison target is read from `ctx.data`).
   - **Follow `ctx.sync` in `parse`** when the library has separate sync and async entry points. A sync-first-then-async fallback invokes async refines twice.
   - **Translate foreign errors into `Issue[]`** in a separate `error.ts`, using `defineIssueItem` / `defineIssueGroup`. When the foreign library strips information the vocabulary needs (zod 4 drops `received` / `input`, hiding the missing-key signal for `REQUIRED`), take the parsed input as a second argument and probe it with `getPathValue(input, issue.path)`; keep the single-argument overload (gate on `arguments.length > 1`).

2. **Framework / runtime integrations** (`@validup/vue`) — consume a whole `Container<T, C>` and wire it into a host environment.
   - `@validup/vue` exposes a `useValidup<T, C>(container, state, options?)` composable that drives reactive form state from `Container.safeRun()`. Reactive `options.context` re-runs validation on change; an internal `AbortController` per scheduled run cancels the previous when state/group/context updates (and on `onScopeDispose`). `$validate()` deliberately runs *without* a signal so submit-time runs aren't aborted by intervening keystrokes. Issues come pre-shaped from validup, so there is no `error.ts` module here.
   - The composable owns one `ResultCache` per scope and passes it on every `safeRun` call, so per-keystroke runs reuse fresh results for non-side-effect mounts and submit (`$validate()`) only re-invokes validators whose `(value, env, group)` snapshot actually changed. Cache is cleared on `$reset()` and on container-ref swaps (the watch fires before `schedule()`, so the next run starts cold against the new container's mounts).
