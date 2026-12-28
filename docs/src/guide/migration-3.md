# Migrating to 3.0

validup 3.0 tightens the mount model: every mount target goes through one code path, mount paths are checked when they are registered, and containers reached through `compose` / `arrayOf` / `recordOf` behave like directly mounted ones. Most applications only meet the renames and, if they used them, wildcard mount paths. This page lists every breaking change with a short before/after, followed by the additions worth knowing about.

The adapter packages (`@validup/zod`, `@validup/standard-schema`, `@validup/validator-js`) and `@validup/vue` keep their public factory signatures; bump them together with `validup`.

## Breaking changes

### Wildcard mount paths are rejected

Mount paths name exactly one key. A wildcard segment (`*`, `**`, `[*]`) throws a `SyntaxError` from `mount()`. Mount the collection key and validate its elements with `arrayOf()` or `recordOf()`:

```typescript
// 2.x
container.mount('items.*.name', isString);
container.mount('hosts.*', isString);

// 3.0
const item = new Container<{ name: string }>();
item.mount('name', isString);

container.mount('items', arrayOf(item));
container.mount('hosts', recordOf(isString));
```

A missing or wrong-shaped collection now fails instead of passing vacuously; mount it with `{ optional: true }` to accept an absent collection. The full replacement table and two behavior notes are in [Collections › Migrating from wildcard mount paths](/guide/collections#migrating-from-wildcard-mount-paths).

### `compose` returns a `Validator`

`compose()` and `composeOneOf()` return a `Validator` (an object with `run`, `describe` and possibly `sideEffect`), not a function. Mounting it is unchanged; calling it by hand goes through `run`:

```typescript
const email = compose([trim, isEmail()]);

// 2.x
await email(ctx);

// 3.0
await email.run(ctx);
```

### Renamed validator types

The descriptor is now the primary validator type, so the names moved:

| 2.x                     | 3.0           |
|-------------------------|---------------|
| `Validator` (function)  | `ValidatorFn` |
| `ValidatorDescriptor`   | `Validator`   |
| `isValidatorDescriptor` | `isValidator` |

Rename in that order (first `Validator` to `ValidatorFn`, then `ValidatorDescriptor` to `Validator`), or a search-and-replace turns both into the same name:

```typescript
// 2.x
import type { Validator, ValidatorDescriptor } from 'validup';

const isName: Validator = (ctx) => ctx.value;
const unique: ValidatorDescriptor = defineValidator({ sideEffect: true, run: checkUnique });

// 3.0
import type { Validator, ValidatorFn } from 'validup';

const isName: ValidatorFn = (ctx) => ctx.value;
const unique: Validator = defineValidator({ sideEffect: true, run: checkUnique });
```

`defineValidator`, `compose`, `arrayOf`, `recordOf` and every adapter's `createValidator` return a `Validator`.

### `context` is now `env`

The caller-supplied value is called `env` everywhere: the run option, the validator context field, the `@validup/vue` option and `ResultCacheSnapshot`. The generic `C` keeps its meaning.

```typescript
// 2.x
await container.run(input, { context: { db, userId } });
const unique: ValidatorFn<AppEnv> = (ctx) => ctx.context.db.isFree(ctx.value);
useValidup(container, state, { context: { db, userId } });

// 3.0
await container.run(input, { env: { db, userId } });
const unique: ValidatorFn<AppEnv> = (ctx) => ctx.env.db.isFree(ctx.value);
useValidup(container, state, { env: { db, userId } });
```

### Mount internals are private: use `MountTarget` and `MountOptions`

`Mount`, `ValidatorMount`, `ContainerMount` and `BaseMount` are no longer exported, and `Container.items` is `private` (it was `protected`). A subclass that read `this.items` has no replacement on purpose: describe the container with [`describe()`](/guide/describe) or keep your own list next to the `mount()` calls.

Code that typed mount arguments by hand uses two public types instead:

- `MountTarget<C>`: anything `mount()` accepts as a target (`ValidatorFn | Validator | IContainer | IBuilder`).
- `MountOptions`: the options object.

A common case is an interface that re-declares `mount` with a stricter key type. Its target union shrinks to `MountTarget`, while the key type stays your own choice:

```typescript
// 2.x
import type { Path } from 'pathtrace';
import type {
    IContainer,
    MountOptions,
    Validator,
    ValidatorDescriptor,
} from 'validup';

interface TypedContainer<T extends Record<string, any>, C = unknown> extends IContainer<T, C> {
    mount(key: Path<T>, target: IContainer | Validator<C> | ValidatorDescriptor<C>): void;
    mount(key: Path<T>, options: MountOptions, target: IContainer | Validator<C> | ValidatorDescriptor<C>): void;
}

// 3.0
import type { Path } from 'pathtrace';
import type { IContainer, MountOptions, MountTarget } from 'validup';

interface TypedContainer<T extends Record<string, any>, C = unknown> extends IContainer<T, C> {
    mount(key: Path<T>, target: MountTarget<C>): void;
    mount(key: Path<T>, options: MountOptions, target: MountTarget<C>): void;
}
```

`MountTarget` includes builders, so the interface also accepts a `defineSchema()` chain (see [the additions](#container-mount-accepts-builders)).

### Element containers inherit `optionalValue`, `optionalAs` and `parallel`

A container reached through `compose`, `composeOneOf`, `arrayOf` or `recordOf` now inherits the run-level `optionalValue`, `optionalAs` and `parallel`, as a directly mounted child always did. Before, it only received `path`, `group`, `env`, `signal` and `cache`. Filters, `defaults`, `pathsStrict` and `flat` are still not inherited: the parent narrows those per mount key, which an element does not have.

```typescript
const item = new Container<{ name: string; note?: string }>();
item.mount('name', isName);
item.mount('note', { optional: true }, isNote);

const order = new Container();
order.mount('item', compose([normalizeItem, item]));
order.mount('items', arrayOf(item));

await order.run(
    { item: { name: 'a', note: '' }, items: [{ name: 'b', note: '' }] },
    { optionalValue: ['undefined', 'empty_string'] },
);
// before: isNote ran against '' (the element container used the default 'undefined')
// 3.0: both notes are skipped, as in a directly mounted child
```

Required mounts inside an element stay required: `optionalValue` only defines which values count as empty for `optional: true` mounts.

#### Nested runs written by hand

A validator that runs a container itself does not get this for free. Forward the new [`ValidatorContext` fields](#new-validatorcontext-fields) so the nested run behaves like a mounted child:

```typescript
const address = new Container<Address>();

// before
const checkAddress: ValidatorFn = (ctx) => address.run(ctx.value as Address, {
    group: ctx.group,
    path: ctx.path,
});

// after
const checkAddress: ValidatorFn = (ctx) => address.run(ctx.value as Address, {
    group: ctx.group,
    path: ctx.path,
    env: ctx.env,
    signal: ctx.signal,
    cache: ctx.cache,
    optionalValue: ctx.optionalValue,
    parallel: ctx.parallel,
    valueFreeMessages: ctx.valueFreeMessages,
    // Presence matters: `{ optionalAs: undefined }` means "emit undefined".
    ...(Object.hasOwn(ctx, 'optionalAs') ? { optionalAs: ctx.optionalAs } : {}),
});
```

Forward `path` whenever you forward `cache`: result cache entries are keyed by the absolute path (next section), so a nested run without it shares entries with the root. Under `runSync()`, call `address.runSync(...)` when `ctx.sync` is `true`.

### `IResultCache` receives the absolute path

The second argument of `IResultCache.get` / `set` / `delete` is the mount's canonical absolute path (`items[2].street`, `''` for the root), not its key relative to the container. One container instance mounted at two keys, or run once per `arrayOf` element, now keeps one entry per location instead of overwriting a shared one.

```typescript
interface IResultCache {
    // 2.x: key = 'street' for every address, wherever it was mounted
    // 3.0: path = 'billing.street', 'shipping.street', 'items[2].street', ...
    get(mount: object, path: string): ResultCacheEntry | undefined;
    set(mount: object, path: string, entry: ResultCacheEntry): void;
    delete(mount: object, path?: string): void;
    clear(): void;
}
```

`ResultCache` and custom implementations that treat the string as an opaque key need no change. Code that parsed the key, or persisted entries across an upgrade, should start from an empty cache.

### Invalid mount paths throw at mount time

`mount()` parses and validates its path once. Besides wildcards, an unsafe segment (`__proto__`, `constructor`, `prototype`) or an empty segment (`a..b`, a leading or trailing dot) throws a `SyntaxError` when the mount is registered. In 2.x such a mount was accepted: a mount over an unsafe segment silently did nothing, and one with an empty segment still ran its validator against a collapsed path.

```typescript
container.mount('a..b', isString);          // SyntaxError: empty segment
container.mount('__proto__.x', isString);   // SyntaxError: unsafe segment
```

### Canonical flat output keys

Mount paths are stored in one canonical spelling: `tags.0` and `tags[0]` are the same mount, stored as `tags[0]`, and every place that names a location (output keys, path filters, `defaults`, cache paths) uses that spelling. With `flat: true`, keys contributed by nested containers follow it too: a child container mounted under a numeric key yields `items[0].name`, never a mixed spelling such as `items.0.name` or `items.[0].name`.

```typescript
const child = new Container();
child.mount('name', isString);

const list = new Container();
list.mount('0', child);

const parent = new Container();
parent.mount('items', list);

await parent.run({ items: [{ name: 'a' }] }, { flat: true });
// → { 'items[0].name': 'a' }
```

Only code that reads the flat map by string key needs updating; the default nested output is unchanged.

The same canonical spelling reaches everything else that names a mount: `ctx.key` inside a validator, and the `data.name` and message of a `oneOf` branch group. A mount registered as `'foo.1'` reports `ctx.key === 'foo[1]'`. Compare against the canonical form if your validators branch on `ctx.key`.

### Nested builders are built per parent build

A builder mounted on another builder is now built when the parent's `build()` mounts it, so every `parent.build()` gets its own child container. In 2.x the child was built once, at `Builder.mount`, and shared by every container the parent built. Nothing changes for a single `build()`; a cache entry is no longer shared between two containers built from the same parent builder.

## Additions

### New `ValidatorContext` fields

`ValidatorContext` carries three more run-level settings, so validators that orchestrate a nested run can forward them:

| Field           | Set when                                                                          |
|-----------------|-----------------------------------------------------------------------------------|
| `optionalValue` | The run set `optionalValue`.                                                      |
| `optionalAs`    | The run set `optionalAs`, even to `undefined`. Own property only in that case.    |
| `parallel`      | The run was started with `parallel: true`.                                        |

### `Container.mount` accepts builders

A `defineSchema()` chain can be mounted on a container directly, keyed or keyless. It is built at mount time:

```typescript
container.mount('address', defineSchema().mount('city', isString));
```

A target that is a container is always mounted as a container, even if it also defines `build()`: a `Container` subclass with its own `build()` method keeps working as before. A builder whose `build()` does not return a container is rejected with a `TypeError` at mount time. `compose` / `composeOneOf` accept builders as elements too.

### `defineValidatorAdapter`

`defineValidatorAdapter(options)` builds a `Validator` over an external validation library. You supply how to parse a value and how to read the result; the kit resolves a per-run `(ctx) => schema` input, keeps a synchronous parse synchronous (so the validator works under `runSync()`), raises `RunSyncViolationError` once for an async parse under `runSync()`, throws a `ValidupError` for a non-empty issue list and guards `describe`. `@validup/zod`, `@validup/standard-schema` and `@validup/validator-js` are built on it. See [Writing your own adapter](/integrations/#writing-your-own).

### `@validup/standard-schema` under `runSync`

`@validup/standard-schema` validators now work under `runSync()` / `safeRunSync()` when the schema validates synchronously. In 2.x every one of them raised `RunSyncViolationError`. A schema whose `validate` returns a promise still raises it.

A result carrying an empty `issues` list still fails (the Standard Schema spec treats the presence of `issues` as a failure), but now with one `VALUE_INVALID` issue instead of an empty issue list.
