# Container

`Container<T, C>` is the central type. It holds a list of mounts and exposes the `run` / `runSync` / `runParallel` / `safeRun` / `safeRunSync` methods, plus `describe()`, which returns a JSON Schema of the input the mounts accept (see [Describe](/guide/describe)).

::: tip Looking for compile-time-typed schemas?
[`defineSchema()`](/guide/builder) is an opt-in, type-accumulating wrapper around `Container` that derives `T` from the registered mounts, useful when the schema is fully static. The imperative `Container` API on this page remains the right tool when mounts depend on runtime conditions.
:::

## Construction

```typescript
import { Container } from 'validup';

const c = new Container<{ name: string; email: string }>(/* options? */);
```

`ContainerOptions<T>` accepts:

| Option            | Type                          | Purpose                                                                                  |
|-------------------|-------------------------------|------------------------------------------------------------------------------------------|
| `oneOf`           | `boolean`                     | Treat the container as a branch: succeed if **any** mount passes; fail only when **all** fail. See [One-Of](/guide/one-of). |
| `pathsToInclude`  | `string[]`                    | Only run mounts whose mount key is included.                                            |
| `pathsToExclude`  | `string[]`                    | Skip mounts whose mount key matches.                                                    |
| `pathsStrict`     | `boolean`                     | Fail loud when an include/exclude path matches no mount. See [Path Filtering › Strict mode](/guide/path-filtering#strict-mode-pathsstrict). |
| `optionalValue`   | `OptionalValue \| OptionalValue[]` | Container-wide default for `MountOptions.optionalValue`. See [Optional Values](/guide/optional). |
| `optionalAs`      | `unknown`                     | Container-wide default for `MountOptions.optionalAs`. Activation is presence-not-value.  |

The second generic, `C`, is the type of `ctx.context`, the caller-supplied context that flows unchanged into every nested container's mounts.

## `mount(...)`

`mount` is variadic. It detects each argument by type:

| Arg type        | Treated as                                           |
|-----------------|------------------------------------------------------|
| `string`        | mount path                                           |
| `function`      | `ValidatorFn`                                          |
| `IContainer`    | nested container (object with `run` and `safeRun`)   |
| plain object    | `MountOptions`                                       |

```typescript
container.mount('foo', isString);
container.mount('foo', { group: ['create'] }, isString);
container.mount(other);                                  // nested container at root
container.mount({ group: ['x'] }, other);                // (options, container)
container.mount('user.address', address);                // nested container at sub-path
```

Only a container can be mounted **without a key**; a validator without a path is a `SyntaxError`.

## Mount paths

Mount paths are static and parsed by [pathtrace](https://www.npmjs.com/package/pathtrace). Each mount names exactly one key:

| Syntax        | Matches                                                  |
|---------------|----------------------------------------------------------|
| `'email'`     | `data.email`                                             |
| `'user.name'` | `data.user.name`                                         |
| `'tags[0]'`   | `data.tags[0]`                                           |

Dot and bracket spellings of an index name the same location: `tags.0` and `tags[0]` are one mount key, so a later mount sees what an earlier one returned for either spelling, and `pathsToInclude` / `pathsToExclude` and `defaults` keys match either spelling. A segment with a leading zero is not an index: `codes.01` addresses the record key `'01'`, not index 1.

Wildcard segments (`*`, `**`, `[*]`) are rejected with a `SyntaxError` when the mount is registered. To validate the elements of a collection, mount the collection key and validate its elements with `arrayOf()` (arrays) or `recordOf()` (records); see [Collections](/guide/collections).

## Mount options

```typescript
type MountOptions = {
    group?: string | string[];
    optional?: boolean | ((value: unknown) => boolean);
    optionalValue?: OptionalValue | OptionalValue[]; // UNDEFINED (default) | NULL | EMPTY_STRING | ZERO | FALSE | NAN | FALSY
    optionalInclude?: boolean;     // copy optional value through to output
    optionalAs?: unknown;          // canonical value written when optional (wins over optionalInclude)
};
```

See [Groups](/guide/groups) and [Optional Values](/guide/optional) for the full semantics.

## Run options

```typescript
type ContainerRunOptions<T, C> = {
    group?: string;
    flat?: boolean;                // skip the dotted-key → nested expansion
    path?: PropertyKey[];          // parent path prefix (used internally for nested containers)
    pathsToInclude?: string[];
    pathsToExclude?: string[];
    pathsStrict?: boolean;         // throw PathsStrictViolationError if a filter path matches no mount
    defaults?: Partial<T>;         // filled in for missing/undefined keys before return
    context?: C;                   // becomes ctx.context for every validator
    signal?: AbortSignal;          // cancellation
    parallel?: boolean;            // switch to runParallel
    optionalValue?: OptionalValue | OptionalValue[];  // run-level fallback for MountOptions.optionalValue
    optionalAs?: unknown;                              // run-level fallback for MountOptions.optionalAs
};
```

Run-time `pathsToInclude` / `pathsToExclude` take precedence over the container-level options.

## Output shape

By default `run()` returns a **nested object** built from the mount keys (so `'user.name'` writes to `output.user.name`). Pass `flat: true` to keep the dotted-key map.

```typescript
const c = new Container<{ user: { name: string } }>();
c.mount('user.name', isString);

await c.run({ user: { name: 'Peter' } });
// → { user: { name: 'Peter' } }

await c.run({ user: { name: 'Peter' } }, { flat: true });
// → { 'user.name': 'Peter' }
```

## Nested containers

Mount one container inside another to compose:

```typescript
const address = new Container<{ city: string; zip: string }>();
address.mount('city', isString);
address.mount('zip',  isString);

const user = new Container<{ name: string; address: { city: string; zip: string } }>();
user.mount('name', isString);
user.mount('address', address);
```

When the parent runs, it calls `address.run(data.address, { flat: true, path: ['address'] })` and merges the dotted-output back into the parent. Issue paths from the nested run are prefixed with the parent's mount key.

## Subclassing

Override `initialize()` to wire mounts from a constructor, useful for re-usable containers:

```typescript
class UserContainer extends Container<{ name: string; email: string }> {
    protected initialize() {
        this.mount('name', isString);
        this.mount('email', isEmail);
    }
}
```

`initialize()` runs once from the `Container` constructor, after `options` is set and before the first `mount()` call from outside.
