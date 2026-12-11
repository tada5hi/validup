# Integrations Overview

validup keeps a pure-JS core. Integration packages bridge an existing validation library or a host framework into the `Container` / `ValidatorFn` / `Issue` model.

## Two shapes

**Validator adapters** expose a `createValidator()` function that returns a validup `Validator`:

```typescript
import { createValidator } from '@validup/zod';
import { z } from 'zod';

container.mount('email', createValidator(z.string().email()));
```

These come in three flavors today:

| Package                          | Wraps                                                   | Pick when…                                  |
|----------------------------------|---------------------------------------------------------|---------------------------------------------|
| [`@validup/standard-schema`](/integrations/standard-schema) | Any [Standard Schema](https://standardschema.dev) library (zod 3.24+, valibot, arktype, …) | You want vendor-neutral schemas |
| [`@validup/zod`](/integrations/zod)               | [zod](https://zod.dev) v4         | You need vendor-specific issue fields (`expected`, `received`) |
| [`@validup/validator-js`](/integrations/validator-js) | [validator.js](https://github.com/validatorjs/validator.js) string validators (`isEmail`, `isLength`, `isInt`, …) | You want pre-baked factories for the common rules with vocabulary codes baked in |

All three adapters name that entry point `createValidator` on purpose: same role, same contract, one thing to learn. The symmetry costs you an alias when two of them (or an adapter and the library it wraps) meet in one file.

### Combining adapters in one file

`@validup/validator-js` names its factories after the validator.js rules they wrap (`isEmail`, `isURL`, `isUUID`, `isInt`, `equals`, `matches`, `isDate`), so the collision to plan for is usually with **validator.js itself** (reached for directly for the long tail: `isCreditCard`, `isJWT`, …), not just with a sibling adapter.

A namespace import resolves every name at once and reads better than aliasing them one by one:

```typescript
import * as vjs from '@validup/validator-js';
import validator from 'validator';
import { createValidator as createZod } from '@validup/zod';
import { z } from 'zod';

// zod for schema-shaped fields …
container.mount('email', createZod(z.string().email()));

// … validator-js factories for vocabulary rules, with issue codes baked in
container.mount('passwordConfirm', vjs.equals('password'));

// … and validator.js directly for anything not pre-baked
container.mount('card', vjs.createValidator(validator.isCreditCard, { code: 'credit_card' }));
```

Aliasing individual imports works too, and is the lighter touch when you only need one or two symbols:

```typescript
import { createValidator as createZod } from '@validup/zod';
import { createValidator as createStandard } from '@validup/standard-schema';
```

**Framework / runtime integrations** consume a whole `Container<T, C>` and wire it into a host environment:

| Package                             | Host                                       |
|-------------------------------------|--------------------------------------------|
| [`@validup/vue`](/integrations/vue) | [Vue 3](https://vuejs.org) reactive forms  |

## Writing your own

Build a validator adapter with `defineValidatorAdapter` from `validup`. The three shipped adapters are built on it. You describe how to parse a value with the foreign library and how to read its result; the kit does the rest:

```typescript
import { defineValidatorAdapter, type Validator, type ValidatorContext } from 'validup';

type CreateFn<C> = (ctx: ValidatorContext<C>) => Schema;

export function createValidator<C = unknown>(
    input: Schema | CreateFn<C>,
    options: { sideEffect?: boolean } = {},
): Validator<C> {
    return defineValidatorAdapter({
        schema: input,
        sideEffect: options.sideEffect,
        // Return the result synchronously when the library can, a promise otherwise.
        parse: (value, ctx, schema) => {
            if (!ctx.sync) {
                return schema.safeParseAsync(value);
            }

            try {
                return schema.safeParse(value);
            } catch (e) {
                // The library refuses a sync parse of an async schema. Hand
                // the kit a rejection so `runSync()` raises the structural
                // `RunSyncViolationError` instead of a validation issue.
                if (isAsyncRequiredError(e)) {
                    return Promise.reject(e);
                }

                throw e;
            }
        },
        toIssues: (result, value) => (result.success ?
            undefined :
            buildIssuesForError(result.error, value)),
        output: (result) => result.data,
        describe: (schema) => schema.toJSONSchema(),
    });
}
```

| Option       | Purpose                                                                                                   |
|--------------|-----------------------------------------------------------------------------------------------------------|
| `schema`     | The schema, or a factory `(ctx) => schema` evaluated on every run. Optional (a bare predicate needs none). |
| `parse`      | `(value, ctx, schema) => result`, synchronously or as a promise.                                           |
| `toIssues`   | `(result, value) => Issue[] \| undefined`: the issues of a failed result, `undefined` or `[]` on success. |
| `output`     | `(result, value) => output`: the validator's output for a successful result.                              |
| `describe`   | `(schema) => JSONSchema`, used by [`container.describe()`](/guide/describe). Only for a static `schema`; a throw describes the validator as `{}`. |
| `sideEffect` | Forwarded to the returned `Validator`, see [Caching](/guide/caching).                                     |

What the kit guarantees:

- **Run modes.** A synchronous `parse` result is mapped synchronously, so the validator works under `runSync()`. An async result under `runSync()` raises `RunSyncViolationError` once (structural, not an issue), its rejection is owned (never reported as unhandled), and `parse` is not called a second time. Pick the library's sync entry point from `ctx.sync` when it has one.
- **Failures.** A non-empty `toIssues` result is thrown as a `ValidupError`; the container prefixes the mount path. Build the issues with `defineIssueItem` / `defineIssueGroup` from `@ebec/core`, never as object literals.
- **Describe.** `describe` is set only when `schema` is not a function, since a per-run schema has no static shape.

Contract points for the public factory:

1. Accept either a schema or a `(ctx) => schema` factory, and make `createValidator<C>` generic over the validup context.
2. Return a `Validator` and accept a `sideEffect` option for schemas that read external state.
3. Translate foreign errors into `Issue[]` in a separate module, so callers can reuse the conversion.

For framework integrations, study `@validup/vue`, a reactive composable that drives form state from `safeRun()`.
