# Collections

Mount paths are static, so a collection is validated by mounting its key and validating the elements with a collection validator:

- `each(target)` validates every element of an **array**.
- `eachValue(target)` validates every value of a **record** (a plain object keyed by arbitrary strings).

```typescript
each<C, Out>(target: EachTarget<C, Out>): ValidatorDescriptor<C, Out[]>;
eachValue<C, Out>(target: EachTarget<C, Out>): ValidatorDescriptor<C, Record<string, Out>>;

type EachTarget<C, Out> = Validator<C, Out> | ValidatorDescriptor<C, Out> | IContainer<any, C>;
```

The target is a bare validator function, a `ValidatorDescriptor` (anything `defineValidator` or an adapter's `createValidator` returns) or a container.

## Arrays: `each`

```typescript
import { Container, each } from 'validup';

const item = new Container<{ name: string }>();
item.mount('name', isString);

const order = new Container<{ items: { name: string }[]; tags: string[] }>();
order.mount('items', each(item));     // every element through a container
order.mount('tags', each(isString));  // every element through a validator

await order.run({ items: [{ name: 'a' }, { name: 'b' }], tags: ['x'] });
// → { items: [{ name: 'a' }, { name: 'b' }], tags: ['x'] }
```

## Records: `eachValue`

```typescript
import { Container, eachValue } from 'validup';

const config = new Container<{ hosts: Record<string, string> }>();
config.mount('hosts', eachValue(isString));

await config.run({ hosts: { 'a.example': '10.0.0.1' } });
```

A record is any non-null object that is not an array. Keys are taken from `Object.entries`, so only own enumerable string keys are visited.

## Behavior

- **Shape check.** A value with the wrong shape fails with one `VALUE_INVALID` issue at the mount path: `Value must be an array.` for `each`, `Value must be an object.` for `eachValue` (which also rejects arrays and `null`). Make the mount `optional` to accept a missing collection.
- **Collect-all.** Every element runs, even after one fails, and every failure is reported together in one `ValidupError`.
- **Output.** The result is a new array (or record) of the per-element outputs, so a sanitizing target transforms every element. An element whose target returns `undefined` keeps its input value, the same pass-through rule as [`compose`](/guide/validator#composing-validators-compose).
- **Run modes.** It follows the run mode: under `runSync()` every element runs synchronously, and an element that returns a promise (or a container without `runSync`) throws a `RunSyncViolationError`.
- **Cancellation.** The `AbortSignal` is checked before each element; an aborted run rejects with the signal's reason, never with a validation issue.
- **Caching.** `each(container)` is `sideEffect: true` (the container's own mounts still use the run's cache). With a descriptor target it inherits the descriptor's `sideEffect`; with a bare function it is cache-eligible.
- **Describe.** For [`container.describe()`](/guide/describe), `each(x)` is `{ type: 'array', items: <x> }` and `eachValue(x)` is `{ type: 'object', additionalProperties: <x> }`. A target that cannot describe itself contributes `{}`.

## Issue paths

Element issues carry the element's index (or record key) after the mount key, so they point at the exact element:

```typescript
try {
    await order.run({ items: [{ name: 1 }, { name: 'ok' }, { name: null }], tags: [] });
} catch (e) {
    flattenIssueItems(e.issues).map((issue) => issue.path);
    // → [['items', 0, 'name'], ['items', 2, 'name']]
}
```

Record keys are kept verbatim as one segment: a failure under `hosts['a.example']` has the path `['hosts', 'a.example']`. A validator inside an element sees `ctx.path` extended the same way and `ctx.key` as `items[0]` (arrays) or `hosts.a.example` (records).

## Array-level rules

`each` checks elements only. To validate the array itself as well (length, uniqueness), [`compose`](/guide/validator#composing-validators-compose) an array-level validator with `each`:

```typescript
import { compose, each } from 'validup';
import { createValidator } from '@validup/zod';

container.mount('components', compose([
    createValidator(z.array(z.unknown()).min(1)),  // the array as a whole
    each(new ComponentValidator()),                // every element
]));
```

`compose` runs the stages in order and stops at the first failing stage by default, so element validation only runs on an array that passed the array-level rule.

## Path filters

[Path filters](/guide/path-filtering) stop at the mount key. `pathsToInclude: ['items']` runs the whole `each` mount; a filter such as `items[1].name` matches no mount, because only `items` is mounted.

## Migrating from wildcard mount paths

Wildcard mount paths (`*`, `**`, `[*]`) are rejected at `mount()` with a `SyntaxError`. Replace them as follows:

| Before                                | After                                                          |
|---------------------------------------|----------------------------------------------------------------|
| `mount('items.*', v)`                 | `mount('items', each(v))`                                      |
| `mount('items[*]', v)`                | `mount('items', each(v))`                                      |
| `mount('items.*.name', v)`            | `mount('items', each(item))` with `item.mount('name', v)`      |
| `mount('hosts.*', v)` over a record   | `mount('hosts', eachValue(v))`                                 |
| `mount('**', v)` or `mount('a.**', v)` | No replacement: validate the structure explicitly             |

`item` is a container (`const item = new Container(); item.mount('name', v);`); with the [builder](/guide/builder), pass `defineSchema().mount('name', v).build()`.
