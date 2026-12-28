# @validup/zod

A [zod](https://zod.dev) integration that surfaces zod's vendor-specific issue fields (`expected`, `received`) and ships a reverse `validup → zod` converter for downstream pipelines.

```bash
npm install @validup/zod validup zod --save
```

| Peer dependency | Supported versions  |
|-----------------|---------------------|
| `zod`           | `^3.25.0 \|\| ^4.0.0` |

> **Already on zod 3.24+ and don't need vendor-specific fields?** Use [`@validup/standard-schema`](/integrations/standard-schema); it works against zod, valibot, and arktype interchangeably.

## Quick start

```typescript
import { Container, isValidupError } from 'validup';
import { createValidator } from '@validup/zod';
import { z } from 'zod';

const user = new Container<{ email: string; age: number }>();
user.mount('email', createValidator(z.string().email()));
user.mount('age',   createValidator(z.number().int().positive()));

try {
    const valid = await user.run({ email: 'peter@example.com', age: 28 });
} catch (e) {
    if (isValidupError(e)) console.log(e.issues);
}
```

`createValidator` returns a validup `Validator`, interchangeable with a bare `ValidatorFn` at the mount site. Mount it with any other mount option:

```typescript
container.mount('field', { group: 'create' }, createValidator(z.string()));
container.mount('opt',   { optional: true },  createValidator(z.number()));
```

## Result caching (`sideEffect`)

The descriptor returned by `createValidator` participates in validup's [result cache](/guide/caching) by default. Most zod schemas (`z.string().email()`, length / regex / enum checks) are deterministic, so the framework can replay a cached `(ctx.value, ctx.env, ctx.group)` snapshot without re-running the schema:

```typescript
import { ResultCache } from 'validup';

const cache = new ResultCache();
await container.run(data, { cache });
await container.run(data, { cache }); // schema not re-invoked
```

For schemas with async refines or `superRefine` calls reading external state, opt out per call site:

```typescript
container.mount('email', createValidator(
    z.string().refine(async (v) => !(await isEmailTaken(v))),
    { sideEffect: true },
));
```

## Per-context schemas

Pass a function instead of a schema to build the schema lazily from `ValidatorContext`:

```typescript
const password = createValidator((ctx) => {
    if (ctx.group === 'create') return z.string().min(12);
    return z.string().min(12).optional();
});

container.mount('password', { group: 'create' }, password);
container.mount('password', { group: 'update' }, password);
```

```typescript
type ZodCreateFn<C = unknown> = (ctx: ValidatorContext<C>) => ZodType;
```

`createValidator<C>(...)` is generic over the validup context, so factories can read typed `ctx.env` when the parent declares one (`Container<T, C>`).

## Describe

`createValidator(schema)` describes itself via `z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })`, so [`container.describe()`](/guide/describe) reports the input shape (a transform describes what it accepts). `z.undefined()` and `z.void()` describe as `{ not: {} }`, so a union member that only admits `undefined` (`z.boolean().or(z.undefined())`) adds nothing; key absence is covered by `required`. A required key typed only as `z.undefined()` therefore becomes unsatisfiable in the schema (intended: send nothing for it). `z.literal(undefined)` is not mapped. A factory input `(ctx) => schema` depends on the run context and is described as `{}`, as is a schema zod cannot convert.

## Zod → Validup

The parse entry point follows the run mode the validator sees on `ctx.sync`: under `run` / `safeRun` the adapter calls `safeParseAsync`, under `runSync` / `safeRunSync` it calls `safeParse` and returns synchronously, so a container mixing zod mounts with other synchronous validators can be driven by [`runSync`](/guide/run-modes). A schema that needs async parsing (an async `refine` or `transform`) cannot run synchronously; under `runSync` it raises a `RunSyncViolationError`, which is structural and not folded into the issue list. Avoid driving such a schema with `runSync`: zod starts the async refinement before it gives up on the synchronous parse and drops its promise, so a refinement that rejects surfaces as an unhandled rejection the adapter cannot catch ([colinhacks/zod#6774](https://github.com/colinhacks/zod/issues/6774)).

The adapter is built on validup's [`defineValidatorAdapter`](/integrations/#writing-your-own), so it shares that kit's run-mode, failure and `describe` handling with the other adapters; its factory signature is unchanged.

When a schema fails to parse, the adapter converts each `ZodIssue` into a validup `IssueItem` (preserving `expected` / `received` fields), and throws a `ValidupError` carrying those issues.

```typescript
container.mount('user', createValidator(z.object({
    name: z.string(),
    age: z.number().min(18),
})));

try {
    await container.run({ user: { name: 42, age: 10 } });
} catch (e) {
    if (isValidupError(e)) {
        // e.issues:
        // [{ type: 'group', path: ['user'], issues: [
        //     { type: 'item', path: ['user','name'], expected: 'string', received: 'number', ... },
        //     { type: 'item', path: ['user','age'],  message: 'Number must be ≥ 18', ... },
        //   ]}]
    }
}
```

### Code mapping

Each zod issue's `code` is mapped onto validup's [`IssueCode`](/guide/issues) vocabulary so consumer-side i18n catalogs (e.g. [`@ilingo/validup`](https://npmjs.com/package/@ilingo/validup)) can ship one parameterized message per code instead of falling back to a generic "invalid value" string:

| Zod issue                                                          | Validup `IssueCode`                | `data`                |
|--------------------------------------------------------------------|------------------------------------|-----------------------|
| `invalid_type` (input at path is `undefined`)                      | `REQUIRED`                         | -                     |
| `invalid_type` (wrong type)                                        | `VALUE_INVALID`                    | -                     |
| `too_small`, origin `string` / `array` / `set` / `file`            | `MIN_LENGTH`                       | `{ min: number }`     |
| `too_big`, origin `string` / `array` / `set` / `file`              | `MAX_LENGTH`                       | `{ max: number }`     |
| `too_small`, origin `number` / `bigint` / `date` / `int`           | `MIN_VALUE`                        | `{ min: number }`     |
| `too_big`, origin `number` / `bigint` / `date` / `int`             | `MAX_VALUE`                        | `{ max: number }`     |
| `invalid_format`, format `email`                                   | `EMAIL`                            | -                     |
| `invalid_format`, format `url`                                     | `URL`                              | -                     |
| `invalid_format`, format `uuid` / `guid`                           | `UUID`                             | -                     |
| `invalid_format`, format `regex`                                   | `PATTERN`                          | `{ pattern: string }` |
| `invalid_format`, format `date` / `time` / `datetime` / `duration` | `DATE`                             | -                     |
| `invalid_format`, format `ipv4` / `ipv6` / `cidrv4` / `cidrv6`     | `IP_ADDRESS`                       | -                     |
| `invalid_format`, format `base64` / `base64url`                    | `BASE64`                           | -                     |
| `invalid_format`, format `json_string`                             | `JSON`                             | -                     |
| `invalid_value` (enum / literal mismatch)                          | `ONE_OF_FAILED`                    | -                     |
| `custom` with a string `params.code`                               | `params.code` (verbatim)           | `params.data`         |
| Everything else (`custom` without `params.code`, `not_multiple_of`, `unrecognized_keys`, `invalid_union`, …) | `VALUE_INVALID` | -              |

::: tip REQUIRED detection requires the input
Zod 4 strips `received` / `input` from the formatted `ZodError`, so the adapter recovers the missing-key signal by looking the issue path up against the original parsed value. `createValidator` threads `ctx.value` through automatically; if you call `buildIssuesForZodError(error)` directly without a second argument, missing keys stay on `VALUE_INVALID`. Pass the input explicitly (`buildIssuesForZodError(error, input)`) to opt in.
:::

### Choosing the code from a custom issue

A zod `custom` issue (from `refine`, `superRefine`, or `check`) can pick its validup code itself. When `params.code` is a non-empty string, it becomes the issue's `code` verbatim, so domain codes outside the vocabulary (for example `numeric`) work too. `params.data` becomes the issue's `data` when it is a plain object. The code is not checked against the vocabulary, so send the `data` a parameterized code expects (for example `{ min }` for `MIN_LENGTH`). Without a usable `params.code`, a custom issue maps to `VALUE_INVALID` as before.

```typescript
import { IssueCode } from '@ebec/core';
import { createValidator } from '@validup/zod';
import { z } from 'zod';

const accountId = createValidator(z.string().refine(
    (value) => value.trim().length > 0,
    { message: 'The account id is required.', params: { code: IssueCode.REQUIRED } },
));

const name = createValidator(z.string().superRefine((value, ctx) => {
    if (value.length < 3) {
        ctx.addIssue({
            code: 'custom',
            message: 'The name is too short.',
            params: { code: IssueCode.MIN_LENGTH, data: { min: 3 } },
        });
    }
}));
```

### Value-free messages

By default nothing says whether a message contains an input value. Pass `{ valueFreeMessages: true }` to promise that the schema's messages do not, and every issue gets `meta.valueFree: true` (see [value-free messages](/guide/validator#value-free-messages)):

```typescript
container.mount('port', createValidator(z.number().max(65535), { valueFreeMessages: true }));
// issue: { message: 'Too big: expected number to be <=65535', meta: { valueFree: true }, ... }
```

The adapter cannot check a message you write yourself (`refine`, `superRefine`, `error`), so the promise is yours. An error thrown inside the schema (a `JSON.parse` in a `transform`, for example) is not covered and stays unmarked, because it often quotes the input. Two kinds of issues are decided on their own:

- `unrecognized_keys` (from `z.strictObject`) always gets `meta.valueFree: false`, with or without the option, because zod's message quotes the input's keys.
- A `custom` issue with a boolean `params.valueFree` keeps that value, with or without the option.

::: v-pre
To name the value, use a placeholder: `z.number().max(65535, '{{value}} is bigger than {{max}}')`. A run with `valueFreeMessages: true` shows `***` instead of the value. See [message placeholders](/guide/issues#message-placeholders).
:::

## Validup → Zod

Convert a `ValidupError` (or single `Issue`) into zod's raw issue format, useful when feeding validup output back into a zod-driven UI library:

```typescript
import { buildZodIssuesForError, buildZodIssuesForIssue } from '@validup/zod';

try {
    await container.run(input);
} catch (e) {
    if (isValidupError(e)) {
        const zodIssues = buildZodIssuesForError(e);
        // [{ code: 'custom', message: '...', path: [...], input: ..., params: { code, data?, valueFree? } }, ...]
    }
}
```

Each emitted issue carries the validup `code` (and `data` and `meta.valueFree`, when set) in `params`, so feeding it back through `buildIssuesForZodError` restores them. Other item fields (`expected`, `received`, the rest of `meta`) do not survive the trip.

## API

| Export                       | Description                                                                  |
|------------------------------|------------------------------------------------------------------------------|
| `createValidator(schema, options?)` | Wrap a `ZodType` (or `(ctx) => ZodType`) as a validup `Validator`. `options.sideEffect: true` bypasses the result cache, `options.valueFreeMessages: true` marks the messages as value-free. |
| `buildIssuesForZodError(e, input?, options?)` | Convert a `ZodError` into an array of validup `Issue`s. Pass the parsed input as the second argument to enable `invalid_type` → `REQUIRED` promotion for missing keys, and `{ valueFreeMessages: true }` as the third to mark the messages. |
| `buildZodIssuesForError(e)`  | Convert a `ValidupError` into an array of zod raw issues.                    |
| `buildZodIssuesForIssue(i)`  | Convert a single validup `Issue` into zod raw issues (recurses into groups). |
| `ZodIssue`                   | Re-exported alias for `$ZodRawIssue` from `zod/v4/core`.                     |
