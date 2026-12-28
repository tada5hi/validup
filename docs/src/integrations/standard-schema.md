# @validup/standard-schema

A vendor-neutral validator adapter built on the [Standard Schema](https://standardschema.dev) protocol. Wrap **any** Standard-Schema-conformant library (zod 3.24+, valibot, arktype, effect-schema) as a validup `Validator`.

```bash
npm install @validup/standard-schema validup --save
```

## Quick start

```typescript
import { Container } from 'validup';
import { createValidator } from '@validup/standard-schema';
import { z } from 'zod';        // any Standard Schema library works

const user = new Container<{ email: string; age: number }>();
user.mount('email', createValidator(z.string().email()));
user.mount('age',   createValidator(z.number().int().positive()));

const data = await user.run({ email: 'peter@example.com', age: 28 });
```

The adapter calls `schema['~standard'].validate(ctx.value)` and returns a validup `Validator` (interchangeable with a bare `ValidatorFn` at the mount site). On failure each `StandardSchemaV1.Issue` becomes a validup `IssueItem`, with the path normalized so `{ key }`-shape `PathSegment` entries flatten into a `PropertyKey[]`.

## A container as a Standard Schema

The core needs no adapter for the other direction: every `Container` implements Standard Schema (`~standard`) itself, including the JSON Schema of its input. Pass one wherever a library accepts a Standard Schema. The `StandardSchemaV1` type below comes from the spec package (`npm install @standard-schema/spec --save-dev`):

```typescript
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { createValidator } from '@validup/standard-schema';
import { defineSchema } from 'validup';
import { z } from 'zod';

const user = defineSchema()
    .mount('email', createValidator(z.string().email()))
    .build();

type User = StandardSchemaV1.InferOutput<typeof user>; // { email: string }

await user['~standard'].validate({ email: 'peter@example.com' }); // { value: { email: '...' } }
user['~standard'].jsonSchema.input({ target: 'draft-07' });       // user.describe({ target: 'draft-07' })
```

- `validate` always returns a promise, so a consumer that only supports synchronous schemas cannot use a container.
- A value that is not an object is refused, and so is an array or a built-in such as `Date` or `Map`. `run()` treats one as an object without keys.
- The declared input type is `T`, like the output type. It is inaccurate where a validator converts its value (a string to a `Date`) or fills in a missing key.
- Issues are flat, each with its message and full path.
- No [group](/guide/groups) is selected: only mounts active without one run and are described. To select one, pass `withGroup(container, 'create')`, which is a Standard Schema too.
- `jsonSchema.output()` throws, because validators describe their input only.

Inside another container, mount a container directly. `createValidator` refuses one with a `TypeError`, because `~standard` cannot pass on `env`, `signal` or the result cache.

## Run modes

The adapter returns whatever `~standard.validate` returns: a synchronous result stays synchronous, a promise stays a promise. A schema that validates synchronously therefore also works under [`runSync()` / `safeRunSync()`](/guide/run-modes); one whose `validate` returns a promise (an async refinement, for example) raises a `RunSyncViolationError` there, which is structural and not folded into the issue list. The adapter is built on [`defineValidatorAdapter`](/integrations/#writing-your-own).

## Result caching (`sideEffect`)

`createValidator` returns a cache-eligible descriptor by default: the [validup result cache](/guide/caching) will replay results when `(ctx.value, ctx.env, ctx.group)` is unchanged. Pass `{ sideEffect: true }` to bypass the cache for schemas that read external state:

```typescript
container.mount('email', createValidator(asyncSchema, { sideEffect: true }));
```

## Per-context schemas

```typescript
import { createValidator } from '@validup/standard-schema';

const password = createValidator((ctx) => {
    if (ctx.group === 'create') return z.string().min(12);
    return z.string().min(12).optional();
});

container.mount('password', { group: 'create' }, password);
container.mount('password', { group: 'update' }, password);
```

## Describe

`createValidator(schema)` describes itself when the schema also implements [`StandardJSONSchemaV1`](https://standardschema.dev) (for example recent zod 4 releases; older ones do not expose it, and `describe` stays unset for them): [`container.describe()`](/guide/describe) then reports `schema['~standard'].jsonSchema.input({ target: 'draft-2020-12' })`, the input shape. A schema without `jsonSchema`, a factory input `(ctx) => schema` and a converter that throws are described as `{}`.

## Trade-offs vs `@validup/zod`

| Concern                                          | `@validup/standard-schema` | `@validup/zod` |
|--------------------------------------------------|----------------------------|----------------|
| Works with any Standard-Schema library           | ✅                         | ❌ (zod only)  |
| `expected` / `received` on issues                | ❌                         | ✅             |
| `buildZodIssuesForError` (validup → zod)         | ❌                         | ✅             |
| Vendor-neutral switching                         | ✅                         | ❌             |

Pick `@validup/standard-schema` when you want **library portability** or are happy with the portable subset of issue fields. Pick `@validup/zod` for full zod fidelity.

## API

| Export                       | Description                                                                  |
|------------------------------|------------------------------------------------------------------------------|
| `createValidator(schema, options?)` | Wrap a Standard Schema (or `(ctx) => schema`) as a validup `Validator`. `options.sideEffect: true` bypasses the result cache. |
| `buildIssuesForStandardSchemaIssues(issues)` | Convert `StandardSchemaV1.Issue[]` into validup `Issue[]`.   |
