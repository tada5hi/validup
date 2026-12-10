# Collections

Mount paths are static, so a collection is validated by mounting its key and validating the elements with a collection validator:

- `each(target)` validates every element of an **array**.
- `eachValue(target)` validates every value of a **record** (a plain object / record keyed by arbitrary strings).

```typescript
each<C, Out>(target: EachTarget<C, Out>): ValidatorDescriptor<C, EachElement<Out>[]>;
eachValue<C, Out>(target: EachTarget<C, Out>): ValidatorDescriptor<C, Record<string, EachElement<Out>>>;

type EachTarget<C, Out> = Validator<C, Out> | ValidatorDescriptor<C, Out> | IContainer<any, C>;
// EachElement<Out> = Out, or unknown when Out can be undefined / void
```

`EachElement<Out>` is `Out`, or `unknown` when `Out` can be `undefined` (or `void`): an element whose target returns `undefined` keeps its input value, whose type is not known at that point.

The target is a bare validator function, a `ValidatorDescriptor` (anything `defineValidator` or an adapter's `createValidator` returns) or a container. Anything else throws a `TypeError` when `each` / `eachValue` is called, so a misconfigured target fails where it is built rather than on the first non-empty collection.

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

A record is a plain object: a non-null, non-array object whose prototype is `Object.prototype` or `null` (`Object.create(null)` is accepted). `Date`, `Map`, `Set` and class instances are rejected. So are records created in another realm (a `vm` context, an iframe): their prototype is that realm's `Object.prototype`, which fails the check. Copy such a record into the current realm (for example `{ ...record }`) before validating it. Keys are taken from `Object.entries`, so only own enumerable string keys are visited.

## Behavior

- **Shape check.** A value with the wrong shape fails with one `VALUE_INVALID` issue at the mount path: `Value must be an array.` for `each`, `Value must be an object.` for `eachValue` (which also rejects arrays, `null` and non-plain objects such as `Date`, `Map`, `Set` or class instances). Make the mount `optional` to accept a missing collection.
- **Collect-all.** Every element runs, even after one fails, and every failure is reported together in one `ValidupError`. A failed element always contributes at least one issue: a target that throws a `ValidupError` with no issues is reported as one `VALUE_INVALID` issue at the element path.
- **Output.** The result is a new array (or record) of the per-element outputs, so a sanitizing target transforms every element. An element whose target returns `undefined` keeps its input value, the same pass-through rule as [`compose`](/guide/validator#composing-validators-compose).
- **Array shape.** Holes in a sparse array are visited as `undefined`, and the output array is dense. Non-index properties on the input array are not preserved.
- **Run modes.** It follows the run mode: under `runSync()` every element runs synchronously, and an element that returns a promise (or a container without `runSync`) throws a `RunSyncViolationError`.
- **Cancellation.** The `AbortSignal` is checked before each element; an aborted run rejects with the signal's reason, never with a validation issue.
- **Caching.** `each` and `eachValue` are always `sideEffect: true`, whatever the target. The result cache compares a mount's value by identity, and a collection mutated in place (`data.tags[1] = 5`) keeps its identity, so a cached verdict would go stale. A container target's own mounts still use the run's cache.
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

With [`@validup/vue`](/integrations/vue), avoid record keys that contain dots: the issue path keeps `a.example` as one segment, but the composable's dotted field codec cannot address it (`fields.at('hosts.a.example')` resolves `hosts.a.example` as three nested keys).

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

::: warning The array-level stage's output feeds `each`
`compose` threads each stage's **output** into the next stage. A zod array schema with `z.object({...})` elements strips unknown keys, so an element field the array schema does not declare is gone before `each` validates it, and `each`'s output (the mount's output) loses it too. Keep the array-level stage shape-neutral: `z.array(z.unknown())` as above, or `z.looseObject({...})` for the elements when you need element constraints there.
:::

## Path filters

[Path filters](/guide/path-filtering) stop at the mount key. `pathsToInclude: ['items']` runs the whole `each` mount; a filter such as `items[1].name` matches no mount, because only `items` is mounted.

## Migrating from wildcard mount paths

As of validup 3.0.0, wildcard mount paths (`*`, `**`, `[*]`) are rejected at `mount()` with a `SyntaxError`. Replace them as follows:

| Before                                | After                                                          |
|---------------------------------------|----------------------------------------------------------------|
| `mount('items.*', v)`                 | `mount('items', each(v))`                                      |
| `mount('items[*]', v)`                | `mount('items', each(v))`                                      |
| `mount('items.*.name', v)`            | `mount('items', each(item))` with `item.mount('name', v)`      |
| `mount('hosts.*', v)` over a record   | `mount('hosts', eachValue(v))`                                 |
| `mount('**', v)` or `mount('a.**', v)` | No replacement: validate the structure explicitly             |

Two behaviors change with the move:

- **A missing or wrong-shaped collection now fails.** A wildcard mount over a missing key or a non-array value matched nothing and passed vacuously. `each` fails with `Value must be an array.` (`eachValue` with `Value must be an object.`) unless the mount is `optional`, so mount it as `mount('items', { optional: true }, each(v))` to keep accepting an absent collection.
- **Array-level schemas can strip element fields.** A mechanical port of `items.*` mounts into `compose([createValidator(z.array(z.object({...}))), each(item)])` changes behavior: the zod stage strips undeclared element keys before `each` sees them (see [Array-level rules](#array-level-rules)). Use `z.array(z.unknown())` or `z.looseObject` for that stage.

`item` is a container (`const item = new Container(); item.mount('name', v);`); with the [builder](/guide/builder), pass `defineSchema().mount('name', v).build()` as the `each` target (a builder itself is not a valid target). The resulting `each(...)` descriptor mounts on a builder directly, with its element type inferred.
