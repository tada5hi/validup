# Describe

`container.describe()` returns a [JSON Schema](https://json-schema.org/draft/2020-12) (draft 2020-12 by default, as a plain object) of the input the container accepts. Use it to render a form for an arbitrary container, or to publish an API contract, without restating the shape by hand.

```typescript
describe(options?: {
    group?: string;
    target?: 'draft-2020-12' | 'draft-07';
}): JSONSchema;
```

It is synchronous and never touches input data.

## Example

Each validator describes itself (see [Writing a describable validator](#writing-a-describable-validator)); zod validators do so automatically. The container composes those parts:

```typescript
import { Container } from 'validup';
import { createValidator } from '@validup/zod';
import { z } from 'zod';

class IpRangePolicyValidator extends Container<{ cidrs: string[]; invert?: boolean }> {
    protected initialize() {
        super.initialize();

        this.mount('cidrs', createValidator(z.array(z.cidrv4()).min(1)));
        this.mount('invert', { optional: true }, createValidator(z.boolean()));
    }
}

new IpRangePolicyValidator().describe();
// {
//   $schema: 'https://json-schema.org/draft/2020-12/schema',
//   type: 'object',
//   properties: {
//     cidrs: { type: 'array', items: { type: 'string', format: 'cidrv4', pattern: '...' }, minItems: 1 },
//     invert: { type: 'boolean' },
//   },
//   required: ['cidrs'],
// }
```

## What the schema promises

`describe()` returns the **intended input**: what a well-formed client should send. The schema describes what each describable part declares, and it never invents a rule. It is not a guarantee that input valid against the schema passes `run()`: a rule with no JSON Schema form is not described, which makes the schema **looser** than the runtime at that point. Such rules include:

- Undescribed mounts, reported as `{}` (accept anything): bare validator functions, factory inputs such as `createValidator((ctx) => schema)`, and zod schemas with no JSON Schema equivalent (`z.custom`).
- zod `.refine()` / `.superRefine()` and other cross-field checks.
- A key with both an index mount and a property mount below it (see the [limitation](#how-mounts-map-to-the-schema) below).
- validator.js `isLength`, which counts characters the way validator.js does (an emoji can count differently from JSON Schema's `minLength` / `maxLength`).

Elsewhere the schema may be **stricter** than the runtime. Known, accepted gaps:

- A mount without `optional` is listed in `required`, even if its validator happens to accept a missing key.
- `optionalValue` skips (for example `null` or `''`) do not widen the type.
- validator.js coerces numbers and booleans to strings, but its schemas stay `type: 'string'`.
- A key mounted twice becomes `allOf`, although the second mount runs against the first one's output.
- `compose` threads each stage's output into the next stage, but its schema is `allOf` over every element's input schema. When a stage transforms or strips the value, that `allOf` can be wrong or unsatisfiable.

Treat the schema as a contract for well-formed clients and a source for forms, not as a replacement for `run()`. A client validating with it (for example with ajv) may reject edge input the server would have accepted or coerced, and may accept input the server rejects.

## How mounts map to the schema

| Mount                                         | Schema                                                                              |
|-----------------------------------------------|-------------------------------------------------------------------------------------|
| `mount('name', validator)`                    | `properties.name` from the validator's `describe()`                                 |
| Bare function or descriptor without `describe` | `{}`                                                                               |
| `mount('address', childContainer)`            | `properties.address` from `childContainer.describe()` (its `$schema` is dropped)    |
| `mount(childContainer)` (keyless)             | The child's properties and `required` merge into the parent; a child without `describe()` adds nothing |
| `mount('a.b', validator)`                     | Nested: `properties.a` is `{ type: 'object', properties: { b } }`; shared prefixes merge |
| `mount('tags[0]', validator)` or `mount('tags.0', validator)` | `properties.tags` is `{ type: 'array' }` with no `items` constraint |
| No `optional` on the mount                    | The key (and every parent segment of a dotted path) is listed in `required`         |
| `optional: true` or a predicate               | Not required                                                                        |
| Same key mounted more than once               | `allOf` of the schemas at that key                                                  |
| `new Container({ oneOf: true })`              | `{ type: 'object', anyOf: [...] }`, one object schema per mount, each requiring its key |
| `mount('a', compose([x, y]))`                 | `{ allOf: [x, y] }` when every element describes itself, else `{}`                  |
| `mount('a', composeOneOf([x, y]))`            | `{ anyOf: [x, y] }` when every element describes itself, else `{}`                  |
| `mount('a', arrayOf(x))`                         | `{ type: 'array', items: x }` (`items: {}` when `x` cannot describe itself)          |
| `mount('a', recordOf(x))`                    | `{ type: 'object', additionalProperties: x }` (`{}` when `x` cannot describe itself) |

Limitation: when one key has both an index mount and a property mount below it (`tags[0]` and `tags.label`), the key is described as `{ type: 'array' }` only and the property mount is left out. That schema is looser than the runtime at that key; validup does not guess a shape that fits both.

`required` is omitted when empty. `oneOf` containers use `anyOf` rather than JSON Schema `oneOf`: the runtime passes when **any** mount passes, while `oneOf` would reject an input that matches two branches.

Only the root carries `$schema`. When a nested schema brings its own `$defs` (recursive schemas do), they are hoisted into the root `$defs` under a name prefixed with the mount path (`tree_Node` for a `Node` definition mounted at `tree`), and every `$ref` is rewritten so it still resolves. A nested schema that references its own root (`$ref: '#'`) is moved into the root `$defs` as a whole.

A nested schema that declares `$id` is a schema resource of its own: its `#` refs resolve against it, not against the document root. Such a schema is placed unchanged, its `$defs` included, and the refs inside any subschema that declares `$id` are never rewritten. A schema with its own `$id` that is mounted in two places is therefore inlined twice with the same `$id`, which some validators (Ajv among them) reject as an ambiguous id. Mount it once, or give each placement its own `$id`.

### Recursive containers

A container may mount itself, directly or through other containers (`arrayOf`, `recordOf`, `compose`, keyed or keyless mounts):

```typescript
const category = new Container();

category.mount('name', isString());
category.mount('children', arrayOf(category));

category.describe();
// {
//   $schema: 'https://json-schema.org/draft/2020-12/schema',
//   $ref: '#/$defs/validup_container_1',
//   $defs: {
//     validup_container_1: {
//       type: 'object',
//       properties: {
//         name: { type: 'string' },
//         children: { type: 'array', items: { $ref: '#/$defs/validup_container_1' } },
//       },
//       required: ['name', 'children'],
//     },
//   },
// }
```

A container that is reached again while it is being described becomes a `$ref`, and its schema moves into `$defs` under a generated `validup_container_<n>` name. Names are numbered from 1 in the order containers are first reached again within one `describe()` call, so the same graph always produces the same document. Nested under a parent mount, that definition is re-prefixed with the mount path like any other. A container that does not recur is described exactly as before, without the extra `$ref`. Recursion is tracked per container and group: the same container described for another group is a different schema, not a cycle.

A custom `describe` that describes a container itself should pass its `options` on (`describe: (options) => container.describe(options)`), as `compose`, `arrayOf` and `recordOf` do. The options carry the state of the outermost call. Fresh options start a separate document, so a cycle that runs through such a descriptor is not detected and recurses until the stack overflows.

## Groups

Pass `group` to describe only the mounts active for that group. Selection follows exactly the same rule as [`run()`](/guide/groups): ungrouped mounts always appear, `'*'` selects every mount, and without a group only ungrouped and `'*'`-grouped mounts appear. So `describe()` without `{ group }` leaves out every mount bound to a named group, just as `run()` without a group skips them.

The container's own `pathsToInclude` / `pathsToExclude` (set in its constructor) apply too, as `run()` applies them when no run option overrides them, but only to the container's own top-level mounts: a mount key the filter skips is not described. Keys contributed by a keyless child container and nested remainders (`address.city`) are not narrowed, although `run()` forwards the filter to them, so the schema can be stricter there. The group is forwarded to nested containers and to each validator's `describe()`.

```typescript
const str = defineValidator({ run: (ctx) => ctx.value, describe: () => ({ type: 'string' }) });

const user = new Container<{ id: string; name: string }>();
user.mount('id', { group: 'update' }, str);
user.mount('name', str);

user.describe({ group: 'create' }); // properties: { name }
user.describe({ group: 'update' }); // properties: { id, name }
```

So a create form and an update form can be rendered from the same container.

## Target

`target` selects the JSON Schema draft, `'draft-2020-12'` by default. Pass `'draft-07'` for a consumer that expects it:

```typescript
user.describe({ target: 'draft-07' }).$schema; // 'http://json-schema.org/draft-07/schema#'
```

A draft-07 document holds its shared schemas in `definitions`, the keyword of that draft, instead of `$defs`. Only the finished document does: a schema a custom `describe` gets by passing its `options` on still uses `$defs`.

The target reaches every validator's `describe`, so an adapter can emit the keywords of that draft (a tuple is `prefixItems` in 2020-12, an `items` list in draft-07). Any other target throws a `TypeError`.

A validator that ignores `target` keeps describing draft 2020-12, also inside a draft-07 document. That applies to a custom `describe` that emits draft-specific keywords, and to an `@validup/zod` or `@validup/standard-schema` older than this option. The mix can reject valid input: draft-07 ignores the `prefixItems` of a tuple and reads its `items: false` as "no elements". Update the adapters together with `validup`.

## Writing a describable validator

Add `describe` next to `run` in `defineValidator`. It receives the `DescribeOptions` (`{ group?: string; target?: 'draft-2020-12' | 'draft-07' }`) and returns a `JSONSchema`:

```typescript
const slug = defineValidator({
    run: (ctx) => {
        if (typeof ctx.value !== 'string' || !/^[a-z0-9-]+$/.test(ctx.value)) {
            throw new Error('Value must be a slug.');
        }

        return ctx.value;
    },
    describe: () => ({ type: 'string', pattern: '^[a-z0-9-]+$' }),
});
```

Describe the rule `run` enforces, never a looser or unrelated one. When a rule has no JSON Schema equivalent, describe what you can (for example `{ type: 'string' }`) or omit `describe` and let the container report `{}`.

A third-party `IContainer` may implement the optional `describe()` method too; a parent reports a child container without one as `{}`.

## Adapters

| Package | Description |
|---------|-------------|
| `@validup/zod` | `createValidator(schema)` describes itself with `z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })`: the input shape, so a transform describes what it accepts, not what it returns. Recursive `z.lazy` schemas stay resolvable when nested. `z.undefined()` and `z.void()` describe as `{ not: {} }`, so a union member that only admits `undefined` (`z.boolean().or(z.undefined())`) adds nothing; key absence is covered by `required`. A factory input `(ctx) => schema` depends on the run context and is described as `{}`, as is a schema zod cannot convert. |
| `@validup/standard-schema` | `createValidator(schema)` describes itself via `schema['~standard'].jsonSchema.input({ target })` when the schema implements `StandardJSONSchemaV1`. A schema without it, a factory input or a converter that throws is described as `{}`. |
| `@validup/validator-js` | Every factory describes a `type: 'string'` input, even though the runtime also accepts numbers and booleans (it stringifies them). It adds only constraints the factory enforces: `isEmail` is `format: 'email'`, `isUUID` is `format: 'uuid'`, `isIP({ version: 4 })` / `6` is `format: 'ipv4'` / `'ipv6'`, `isLength` gives `minLength` / `maxLength` (non-negative integer bounds only), `matches(regex)` gives `pattern` (only without flags, and only when the source compiles in Unicode mode), and `isAlpha` / `isAlphanumeric` give a `pattern` for the default `en-US` locale without `ignore`. `isURL`, `isInt`, `isFloat`, `isNumeric`, `isDecimal`, `isDate` and `isISO8601` stay plain strings, because validator.js accepts shapes (a URL without a protocol, `1e5`, partial dates) that the matching JSON Schema `format` or `pattern` would reject. Those schemas are therefore stricter than the runtime in places, which `describe()` allows. `createValidator(fn, { schema })` takes an explicit schema; without it the schema is `{ type: 'string' }`. |


::: tip Related
- [Validator](/guide/validator): `defineValidator` and the descriptor shape.
- [Groups](/guide/groups): the selection rule `describe()` shares with `run()`.
- [One-Of](/guide/one-of): branch containers, described as `anyOf`.
:::
