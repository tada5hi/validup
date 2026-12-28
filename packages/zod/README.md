<p align="center">
    <img src="https://raw.githubusercontent.com/tada5hi/validup/HEAD/packages/zod/assets/logo.svg" alt="@validup/zod" width="128" height="128" />
</p>

<h1 align="center">@validup/zod</h1>

<p align="center">
    <b>A <a href="https://www.npmjs.com/package/validup">validup</a> integration for <a href="https://zod.dev">zod</a>: turn any zod schema into a validup <code>Validator</code>.</b>
</p>

[![npm version][npm-version-src]][npm-version-href]
[![Master Workflow][workflow-src]][workflow-href]
[![CodeQL][codeql-src]][codeql-href]
[![Known Vulnerabilities][snyk-src]][snyk-href]
[![Conventional Commits][conventional-src]][conventional-href]

Wrap any zod schema as a validup `ValidatorFn`, mount it on a `Container` path, and let validup orchestrate collections, group filtering, and error aggregation while zod does the actual schema parsing.

> ℹ️ **Already on zod 3.24+ and don't need vendor-specific fields?**
>
> [`@validup/standard-schema`](https://npmjs.com/package/@validup/standard-schema) covers zod via the [Standard Schema](https://standardschema.dev) protocol and works the same against valibot, arktype, and effect-schema. Pick `@validup/zod` when you specifically need `expected`/`received` on issues or the bidirectional `validup ↔ zod` mapping.

**Table of Contents**

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Per-Context Schemas](#per-context-schemas)
- [Error Mapping](#error-mapping)
  - [Zod → Validup](#zod--validup)
  - [Validup → Zod](#validup--zod)
- [API Reference](#api-reference)
- [Stability](#stability)
- [License](#license)

## Installation

```bash
npm install @validup/zod validup zod --save
```

| Peer dependency | Supported versions  |
|-----------------|---------------------|
| `validup`       | `^3.0.0`            |
| `zod`           | `^4.0.0`            |

`Container.describe()` and the `arrayOf()` / `recordOf()` collection validators need validup 3.

> ℹ️ **zod 3 support was dropped in `@validup/zod@1.0`.** The adapter's `ZodIssue` type alias resolves to `zod/v4/core`'s `$ZodRawIssue`, which is not available in zod 3. Stay on `@validup/zod@<1` if you cannot upgrade zod; otherwise upgrade zod to `^4.0.0` alongside this package.

## Quick Start

```typescript
import { Container, ValidupError } from 'validup';
import { createValidator } from '@validup/zod';
import { z } from 'zod';

const user = new Container<{ email: string; age: number }>();

user.mount('email', createValidator(z.string().email()));
user.mount('age',   createValidator(z.number().int().positive()));

try {
    const valid = await user.run({
        email: 'peter@example.com',
        age: 28,
    });
    // valid is { email, age }
} catch (error) {
    if (error instanceof ValidupError) {
        console.log(error.issues);
        // [{ type: 'item', path: ['email'], message: 'Invalid email address', ... }]
    }
}
```

`createValidator` returns a validup `Validator`, interchangeable with a bare `ValidatorFn` at the mount site. Mount it like any other validator:

```typescript
container.mount('field', { group: 'create' }, createValidator(z.string()));
container.mount('opt',   { optional: true },  createValidator(z.number()));
```

## Per-Context Schemas

Pass a function instead of a schema to build the schema lazily from the validator context (e.g. depending on the active group, sibling values, or path):

```typescript
import { createValidator } from '@validup/zod';
import { z } from 'zod';

const passwordValidator = createValidator((ctx) => {
    if (ctx.group === 'create') {
        return z.string().min(12);   // strict for new users
    }
    return z.string().min(12).optional(); // lenient on update
});

container.mount('password', { group: 'create' }, passwordValidator);
container.mount('password', { group: 'update' }, passwordValidator);
```

The factory receives the full `ValidatorContext`:

```typescript
type ZodCreateFn<C = unknown> = (ctx: ValidatorContext<C>) => ZodType;
```

`createValidator<C>(...)` is generic over the validup context type, so factories can read typed `ctx.env` when the parent container declares one (`Container<T, C>`).

## Result Caching

`createValidator` returns a `Validator` (interchangeable with a bare `ValidatorFn` at the mount site). It participates in validup's [result cache](https://validup.tada5hi.net/guide/caching) by default: most zod schemas (`z.string().email()`, length / regex / enum) are deterministic, so cached `(value, env, group)` snapshots replay without re-running the schema.

```typescript
container.mount('email', createValidator(z.string().email()));                              // cached
container.mount('email', createValidator(asyncZodSchema, { sideEffect: true }));            // never cached
```

Pass `{ sideEffect: true }` for schemas with async refines or `superRefine` calls reading external state; the framework will then re-run them on every invocation, ignoring any cached entry.

## Describe

`createValidator(schema)` describes itself, so `container.describe()` returns a JSON Schema (draft 2020-12) of the input. The schema comes from `z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })`, so a transform describes what it accepts. `z.undefined()` and `z.void()` describe as `{ not: {} }`, so a union member that only admits `undefined` (`z.boolean().or(z.undefined())`) adds nothing; key absence is covered by `required`. A required key typed only as `z.undefined()` therefore becomes unsatisfiable in the schema (intended: send nothing for it). `z.literal(undefined)` is not mapped. A factory input `(ctx) => schema` and a schema zod cannot convert are described as `{}`.

```typescript
container.mount('cidrs', createValidator(z.array(z.cidrv4()).min(1)));
container.describe();
// properties.cidrs: { type: 'array', items: { type: 'string', format: 'cidrv4', ... }, minItems: 1 }
```

## Error Mapping

### Zod → Validup

The parse entry point follows the run mode the validator sees on `ctx.sync`: under `run` / `safeRun` the adapter calls `safeParseAsync`, under `runSync` / `safeRunSync` it calls `safeParse` and returns synchronously, so a container mixing zod mounts with other synchronous validators can be driven by `runSync`. A schema that needs async parsing (an async `refine` or `transform`) cannot run synchronously; under `runSync` it raises a `RunSyncViolationError`, which is structural and not folded into the issue list. Avoid driving such a schema with `runSync`: zod starts the async refinement before it gives up on the synchronous parse and drops its promise, so a refinement that rejects surfaces as an unhandled rejection the adapter cannot catch ([colinhacks/zod#6774](https://github.com/colinhacks/zod/issues/6774)).

The adapter is built on validup's [`defineValidatorAdapter`](https://validup.tada5hi.net/integrations/#writing-your-own), so it shares that kit's run-mode, failure and `describe` handling with the other adapters; its factory signature is unchanged.

When a schema fails to parse, the adapter converts each `ZodIssue` into a validup `IssueItem` with the original `path`, `message`, and (when present) `expected` / `received` fields. The adapter then throws a `ValidupError` containing those issues.

Each zod issue's `code` is mapped onto validup's `IssueCode` vocabulary so consumer-side i18n catalogs (e.g. [`@ilingo/validup`](https://npmjs.com/package/@ilingo/validup)) can ship one parameterized message per code instead of falling back to a generic "invalid value" string:

| Zod issue                                              | Validup `IssueCode`                | `data`              |
|--------------------------------------------------------|------------------------------------|---------------------|
| `invalid_type` (input at path is `undefined`)          | `REQUIRED`                         | -                   |
| `invalid_type` (wrong type)                            | `VALUE_INVALID`                    | -                   |
| `too_small`, origin `string` / `array` / `set` / `file`| `MIN_LENGTH`                       | `{ min: number }`   |
| `too_big`, origin `string` / `array` / `set` / `file`  | `MAX_LENGTH`                       | `{ max: number }`   |
| `too_small`, origin `number` / `bigint` / `date` / `int` | `MIN_VALUE`                      | `{ min: number }`   |
| `too_big`, origin `number` / `bigint` / `date` / `int` | `MAX_VALUE`                        | `{ max: number }`   |
| `invalid_format`, format `email`                       | `EMAIL`                            | -                   |
| `invalid_format`, format `url`                         | `URL`                              | -                   |
| `invalid_format`, format `uuid` / `guid`               | `UUID`                             | -                   |
| `invalid_format`, format `regex`                       | `PATTERN`                          | `{ pattern: string }` |
| `invalid_format`, format `date` / `time` / `datetime` / `duration` | `DATE`                 | -                   |
| `invalid_format`, format `ipv4` / `ipv6` / `cidrv4` / `cidrv6` | `IP_ADDRESS`               | -                   |
| `invalid_format`, format `base64` / `base64url`        | `BASE64`                           | -                   |
| `invalid_format`, format `json_string`                 | `JSON`                             | -                   |
| `invalid_value` (enum / literal mismatch)              | `ONE_OF_FAILED`                    | -                   |
| `custom` with a string `params.code`                   | `params.code` (verbatim)           | `params.data`       |
| Everything else (`custom` without `params.code`, `not_multiple_of`, `unrecognized_keys`, `invalid_union`, …) | `VALUE_INVALID` | -          |

> ℹ️ **REQUIRED detection requires the input.** Zod 4 strips `received` / `input` from the formatted `ZodError`, so the adapter recovers the missing-key signal by looking the issue path up against the original parsed value. `createValidator` threads `ctx.value` through automatically; if you call `buildIssuesForZodError(error)` directly without a second argument, missing keys stay on `VALUE_INVALID`. Pass the input explicitly (`buildIssuesForZodError(error, input)`) to opt in.

#### Choosing the code from a custom issue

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

```typescript
container.mount('user', createValidator(z.object({
    name: z.string(),
    age: z.number().min(18),
})));

try {
    await container.run({ user: { name: 42, age: 10 } });
} catch (error) {
    if (error instanceof ValidupError) {
        // error.issues:
        // [
        //   { type: 'group', path: ['user'], issues: [
        //     { type: 'item', path: ['user', 'name'], message: 'Expected string, received number', ... },
        //     { type: 'item', path: ['user', 'age'],  message: 'Number must be greater than or equal to 18', ... },
        //   ]}
        // ]
    }
}
```

Paths from the wrapped zod schema are merged with the parent container's path, so deeply nested validation produces a fully-qualified `path` array on every issue.

#### Value-free messages

By default nothing says whether a message contains an input value. Pass `{ valueFreeMessages: true }` to promise that the schema's messages do not, and every issue gets `meta.valueFree: true` (see [value-free messages](https://validup.tada5hi.net/guide/validator#value-free-messages)):

```typescript
container.mount('port', createValidator(z.number().max(65535), { valueFreeMessages: true }));
// issue: { message: 'Too big: expected number to be <=65535', meta: { valueFree: true }, ... }
```

The adapter cannot check a message you write yourself (`refine`, `superRefine`, `error`), so the promise is yours. An error thrown inside the schema (a `JSON.parse` in a `transform`, for example) is not covered and stays unmarked, because it often quotes the input. Two kinds of issues are decided on their own:

- `unrecognized_keys` (from `z.strictObject`) always gets `meta.valueFree: false`, with or without the option, because zod's message quotes the input's keys.
- A `custom` issue with a boolean `params.valueFree` keeps that value, with or without the option.

To name the value, use a placeholder: `z.number().max(65535, '{{value}} is bigger than {{max}}')`. A run with `valueFreeMessages: true` shows `***` instead of the value. See [message placeholders](https://validup.tada5hi.net/guide/issues#message-placeholders).

### Validup → Zod

Going the other way, you can convert a `ValidupError` (or a single `Issue`) into zod's raw issue format, useful when integrating validup output into zod-driven pipelines such as form libraries:

```typescript
import { buildZodIssuesForError, buildZodIssuesForIssue } from '@validup/zod';

try {
    await container.run(input);
} catch (error) {
    if (error instanceof ValidupError) {
        const zodIssues = buildZodIssuesForError(error);
        // [{ code: 'custom', message: '...', path: [...], input: ..., params: { code, data?, valueFree? } }, ...]
    }
}
```

Each emitted issue carries the validup `code` (and `data` and `meta.valueFree`, when set) in `params`, so feeding it back through `buildIssuesForZodError` restores them. Other item fields (`expected`, `received`, the rest of `meta`) do not survive the trip.

> ⚠️ **`IssueGroup` round-trip is lossy.** validup's `Issue` is a discriminated union of `IssueItem` and `IssueGroup`. zod has no group equivalent, so `buildZodIssuesForIssue` recursively flattens every `IssueGroup` into its constituent `IssueItem`s when emitting zod issues; group-level metadata (`code: 'one_of_failed'`, `data.name`, etc.) is dropped. The reverse direction (zod → validup) never produces groups, so a `zod ← validup` round-trip on a flat issue list is preserved; a round-trip that involves grouped errors is not.

## API Reference

| Export                              | Description                                                                  |
|-------------------------------------|------------------------------------------------------------------------------|
| `createValidator(schema, options?)` | Wrap a `ZodType` (or `(ctx) => ZodType`) as a validup `Validator`. `options.sideEffect: true` bypasses the result cache (use for async refines / `superRefine` reading external state), `options.valueFreeMessages: true` marks the messages as value-free. |
| `buildIssuesForZodError(e, input?, options?)` | Convert a `ZodError` into an array of validup `Issue`s. Pass the parsed input as the second argument to enable `invalid_type` → `REQUIRED` promotion for missing keys, and `{ valueFreeMessages: true }` as the third to mark the messages. |
| `buildZodIssuesForError(e)`         | Convert a `ValidupError` into an array of zod raw issues.                    |
| `buildZodIssuesForIssue(i)`         | Convert a single validup `Issue` into zod raw issues (recurses into groups). |
| `ZodIssue`                          | Re-exported alias for `$ZodRawIssue` from `zod/v4/core`.                     |

```typescript
function createValidator<C = unknown, Z extends ZodType = ZodType>(
    input: Z | ((ctx: ValidatorContext<C>) => Z),
    options?: { sideEffect?: boolean, valueFreeMessages?: boolean },
): Validator<C, ZodOutput<Z>>;
```

## Stability

What's covered by semver:

- **Public exports**: `createValidator`, `buildIssuesForZodError`, `buildZodIssuesForError`, `buildZodIssuesForIssue`, and the `ZodIssue` type alias.
- **Error-mapping shape**: `IssueItem.path` mirrors the failing zod path; `IssueItem.code` is mapped onto the validup vocabulary (`min_length`, `max_length`, `min_value`, `max_value`, `email`, `url`, `uuid`, `pattern`, `date`, `ip_address`, `base64`, `json`, `required`, `one_of_failed`, …) so consumer-side i18n catalogs can ship one parameterized message per code; unmapped zod codes fall back to `value_invalid`. `IssueItem.expected` / `received` are passed through when zod exposes them. `buildZodIssuesForError` reconstructs a zod-shaped representation from a `ValidupError` (`code: 'custom'`, the message, the path, the original `received` value as `input`, and the validup `code` / `data` / `meta.valueFree` in `params`), so a flat issue list round-trips those three (not `expected`, `received` or other `meta` keys). A zod `custom` issue with a string `params.code` keeps that code (and a plain-object `params.data` as `data`) instead of the `value_invalid` fallback. If you need the original zod codes / vendor fields end-to-end, keep the `ZodError` available alongside the `ValidupError`.
- **Per-context schema factory**: `(ctx: ValidatorContext<C>) => ZodType` invocation contract.

Known lossy behavior:

- `buildZodIssuesForIssue` flattens `IssueGroup`s when emitting zod issues (zod has no group concept); group-level `code` and `data` are dropped.

Peer dependency policy:

- `validup ^3.0.0`, `zod ^4.0.0`. zod 3.x was dropped in `@validup/zod@1.0` because the adapter's `ZodIssue` type alias resolves to `zod/v4/core`, which is not available in zod 3.

Deprecation policy: matches [`validup`](https://npmjs.com/package/validup); at least one minor release of `@deprecated` notice before removal in a major.

## License

Made with 💚

Published under [Apache 2.0 License](./LICENSE).

[npm-version-src]: https://badge.fury.io/js/@validup%2Fzod.svg
[npm-version-href]: https://npmjs.com/package/@validup/zod
[workflow-src]: https://github.com/tada5hi/validup/actions/workflows/main.yml/badge.svg
[workflow-href]: https://github.com/tada5hi/validup/actions/workflows/main.yml
[codeql-src]: https://github.com/tada5hi/validup/actions/workflows/codeql.yml/badge.svg
[codeql-href]: https://github.com/tada5hi/validup/actions/workflows/codeql.yml
[snyk-src]: https://snyk.io/test/github/tada5hi/validup/badge.svg
[snyk-href]: https://snyk.io/test/github/tada5hi/validup
[conventional-src]: https://img.shields.io/badge/Conventional%20Commits-1.0.0-%23FE5196?logo=conventionalcommits&logoColor=white
[conventional-href]: https://conventionalcommits.org
