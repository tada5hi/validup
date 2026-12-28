# Collections

Mount paths are static, so a collection is validated by mounting its key and validating the elements with a collection validator:

- `arrayOf(target)` validates every element of an **array**.
- `recordOf(target)` validates every value of a **record** (a plain object / record keyed by arbitrary strings).

```typescript
arrayOf<C, Out>(target: CollectionTarget<C, Out>): Validator<C, CollectionElement<Out>[]>;
recordOf<C, Out>(target: CollectionTarget<C, Out>): Validator<C, Record<string, CollectionElement<Out>>>;

type CollectionTarget<C, Out> = ValidatorFn<C, Out> | Validator<C, Out> | IContainer<any, C>;
// CollectionElement<Out> = Out, or unknown when Out can be undefined / void
```

`CollectionElement<Out>` is `Out`, or `unknown` when `Out` can be `undefined` (or `void`): an element whose target returns `undefined` keeps its input value, whose type is not known at that point.

The target is a bare validator function, a `Validator` (anything `defineValidator` or an adapter's `createValidator` returns) or a container. Anything else throws a `TypeError` when `arrayOf` / `recordOf` is called, so a misconfigured target fails where it is built rather than on the first non-empty collection.

## Arrays: `arrayOf`

```typescript
import { Container, arrayOf } from 'validup';

const item = new Container<{ name: string }>();
item.mount('name', isString());

const order = new Container<{ items: { name: string }[]; tags: string[] }>();
order.mount('items', arrayOf(item));     // every element through a container
order.mount('tags', arrayOf(isString()));  // every element through a validator

await order.run({ items: [{ name: 'a' }, { name: 'b' }], tags: ['x'] });
// → { items: [{ name: 'a' }, { name: 'b' }], tags: ['x'] }
```

## Records: `recordOf`

```typescript
import { Container, recordOf } from 'validup';

const config = new Container<{ hosts: Record<string, string> }>();
config.mount('hosts', recordOf(isString()));

await config.run({ hosts: { 'a.example': '10.0.0.1' } });
```

A record is a plain object: a non-null, non-array object whose prototype is `Object.prototype` or `null` (`Object.create(null)` is accepted). `Date`, `Map`, `Set` and class instances are rejected. So are records created in another realm (a `vm` context, an iframe): their prototype is that realm's `Object.prototype`, which fails the check. Copy such a record into the current realm (for example `{ ...record }`) before validating it. Keys are taken from `Object.entries`, so only own enumerable string keys are visited.

## Behavior

- **Shape check.** A value with the wrong shape fails with one `VALUE_INVALID` issue at the mount path: `Value must be an array.` for `arrayOf`, `Value must be an object.` for `recordOf` (which also rejects arrays, `null` and non-plain objects such as `Date`, `Map`, `Set` or class instances). Make the mount `optional` to accept a missing collection.
- **Collect-all.** Every element runs, even after one fails, and every failure is reported together in one `ValidupError`. A failed element always contributes at least one issue: a target that throws a `ValidupError` with no issues is reported as one `VALUE_INVALID` issue at the element path.
- **Output.** The result is a new array (or record) of the per-element outputs, so a sanitizing target transforms every element. An element whose target returns `undefined` keeps its input value, the same pass-through rule as [`compose`](/guide/validator#composing-validators-compose).
- **Array shape.** Holes in a sparse array are visited as `undefined`, and the output array is dense. Non-index properties on the input array are not preserved.
- **Run modes.** It follows the run mode: under `runSync()` every element runs synchronously, and an element that returns a promise (or a container without `runSync`) throws a `RunSyncViolationError`.
- **Container targets.** A container target runs through its public `run` / `runSync` (a subclass override applies) and inherits the run's `group`, `env`, `signal`, `cache`, `optionalValue`, `optionalAs` and `parallel`, like a directly mounted child. Path filters, `defaults` and `pathsStrict` are not forwarded into elements. To run the elements under a fixed group instead of the run's, wrap the target: `arrayOf(withGroup(item, 'provisioning'))` (see [Groups](/guide/groups#running-a-target-under-a-fixed-group-withgroup)).
- **Cancellation.** The `AbortSignal` is checked before each element; an aborted run rejects with the signal's reason, never with a validation issue.
- **Caching.** `arrayOf` and `recordOf` are always `sideEffect: true`, whatever the target. The result cache compares a mount's value by identity, and a collection mutated in place (`data.tags[1] = 5`) keeps its identity, so a cached verdict would go stale. A container target's own mounts still use the run's cache, with one entry per element (`items[0].name`, `items[1].name`, ...).
- **Describe.** For [`container.describe()`](/guide/describe), `arrayOf(x)` is `{ type: 'array', items: <x> }` and `recordOf(x)` is `{ type: 'object', additionalProperties: <x> }`. A target that cannot describe itself contributes `{}`.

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

Record keys are kept verbatim as one segment: a failure under `hosts['a.example']` has the path `['hosts', 'a.example']`. A validator inside an element sees `ctx.path` extended the same way and `ctx.key` as the canonical path of the element: `items[0]` for an array, `hosts.b` for a record key. A dot inside a record key is escaped (`hosts.a\.example`), so the key stays one segment.

With [`@validup/vue`](/integrations/vue), avoid record keys that contain dots: the issue path keeps `a.example` as one segment, but the composable's dotted field codec cannot address it (`fields.at('hosts.a.example')` resolves `hosts.a.example` as three nested keys).

## Array-level rules

`arrayOf` checks elements only. To validate the array itself as well (length, uniqueness), [`compose`](/guide/validator#composing-validators-compose) an array-level validator with `arrayOf`:

```typescript
import { compose, arrayOf } from 'validup';
import { createValidator } from '@validup/zod';

container.mount('components', compose([
    createValidator(z.array(z.unknown()).min(1)),  // the array as a whole
    arrayOf(new ComponentValidator()),                // every element
]));
```

`compose` runs the stages in order and stops at the first failing stage by default, so element validation only runs on an array that passed the array-level rule.

::: warning The array-level stage's output feeds `arrayOf`
`compose` threads each stage's **output** into the next stage. A zod array schema with `z.object({...})` elements strips unknown keys, so an element field the array schema does not declare is gone before `arrayOf` validates it, and `arrayOf`'s output (the mount's output) loses it too. Keep the array-level stage shape-neutral: `z.array(z.unknown())` as above, or `z.looseObject({...})` for the elements when you need element constraints there.
:::

## Path filters

[Path filters](/guide/path-filtering) stop at the mount key. `pathsToInclude: ['items']` runs the whole `arrayOf` mount; a filter such as `items[1].name` matches no mount, because only `items` is mounted.

## Migrating from wildcard mount paths

As of validup 3.0.0 (see [Migrating to 3.0](/guide/migration-3)), wildcard mount paths (`*`, `**`, `[*]`) are rejected at `mount()` with a `SyntaxError`. Replace them as follows:

| Before                                | After                                                          |
|---------------------------------------|----------------------------------------------------------------|
| `mount('items.*', v)`                 | `mount('items', arrayOf(v))`                                      |
| `mount('items[*]', v)`                | `mount('items', arrayOf(v))`                                      |
| `mount('items.*.name', v)`            | `mount('items', arrayOf(item))` with `item.mount('name', v)`      |
| `mount('hosts.*', v)` over a record   | `mount('hosts', recordOf(v))`                                 |
| `mount('**', v)` or `mount('a.**', v)` | No replacement: validate the structure explicitly             |

Two behaviors change with the move:

- **A missing or wrong-shaped collection now fails.** A wildcard mount over a missing key or a non-array value matched nothing and passed vacuously. `arrayOf` fails with `Value must be an array.` (`recordOf` with `Value must be an object.`) unless the mount is `optional`, so mount it as `mount('items', { optional: true }, arrayOf(v))` to keep accepting an absent collection.
- **Array-level schemas can strip element fields.** A mechanical port of `items.*` mounts into `compose([createValidator(z.array(z.object({...}))), arrayOf(item)])` changes behavior: the zod stage strips undeclared element keys before `arrayOf` sees them (see [Array-level rules](#array-level-rules)). Use `z.array(z.unknown())` or `z.looseObject` for that stage.

`item` is a container (`const item = new Container(); item.mount('name', v);`); with the [builder](/guide/builder), pass `defineSchema().mount('name', v).build()` as the `arrayOf` target (a builder itself is not a valid target). The resulting `arrayOf(...)` descriptor mounts on a builder directly, with its element type inferred.
