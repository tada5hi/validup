# Validator

::: tip Renamed in validup 3
The function type was called `Validator` in validup 2, and the descriptor type `ValidatorDescriptor` (with its guard `isValidatorDescriptor`). In validup 3 the function is `ValidatorFn`, the descriptor is `Validator` and the guard is `isValidator`. See [Migrating to 3.0](/guide/migration-3).
:::

A `ValidatorFn<C>` is the smallest unit of work in validup:

```typescript
type ValidatorContext<C = unknown> = {
    key: string;            // mount key inside the current container
    path: PropertyKey[];    // global mount path including parent containers
    value: unknown;         // the value to validate
    data: Record<string, any>; // input of the current container
    group?: string;
    env: C;
    signal?: AbortSignal;
    cache?: IResultCache;
    sync?: boolean;
    optionalValue?: OptionalValue | OptionalValue[];
    optionalAs?: unknown;
    parallel?: boolean;
    valueFreeMessages?: boolean;
};

type ValidatorFn<C = unknown> =
    (ctx: ValidatorContext<C>) => Promise<unknown> | unknown;
```

`cache`, `optionalValue`, `optionalAs`, `parallel` and `valueFreeMessages` mirror the run options of the same name. A validator rarely reads them; they exist so a validator that runs a container itself can forward them (see [Running a container by hand](#running-a-container-by-hand)). `optionalAs` is an own property only when the run set it, because `{ optionalAs: undefined }` is a directive of its own.

It receives the field's current value (plus the surrounding context), and either:

- **Returns a value**: written to `output[key]`. Returning a transformed value is how you parse/coerce in the same pass.
- **Throws**: converted to an `Issue`. Any thrown `Error.message` becomes the issue message; a thrown `ValidupError` contributes its `.issues` re-pathed under the current mount.

## Writing a validator

```typescript
import type { ValidatorFn } from 'validup';

const isPositiveInt: ValidatorFn = ({ value, key }) => {
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
        throw new Error(`${key} must be a positive integer.`);
    }
    return value;
};
```

Use it like any other mount target:

```typescript
container.mount('age', isPositiveInt);
container.mount('count', { optional: true }, isPositiveInt);
```

## Built-in type validators

The common types need no validation library:

```typescript
import { arrayOf, defineSchema, isEnum, isNumber, isString } from 'validup';

const issue = defineSchema()
    .mount('number', isNumber({ integer: true, min: 1 }))
    .mount('title', isString({ min: 1, max: 128 }))
    .mount('status', isEnum(['open', 'resolved']))
    .mount('labels', { optional: true }, arrayOf(isString()))
    .build();
// Container<{ number: number; title: string; status: 'open' | 'resolved'; labels?: string[] }>
```

| Validator                               | Accepts                                      | Issue codes                                              |
|-----------------------------------------|----------------------------------------------|----------------------------------------------------------|
| `isString({ min?, max? })`              | a string, `min` to `max` characters long     | `VALUE_INVALID`, `MIN_LENGTH`, `MAX_LENGTH`              |
| `isNumber({ integer?, min?, max? })`    | a finite number, optionally a safe integer   | `NUMERIC`, `INTEGER`, `MIN_VALUE`, `MAX_VALUE`           |
| `isBoolean()`                           | `true` or `false`                            | `VALUE_INVALID`                                          |
| `isEnum(['open', 'resolved'])`          | one of the listed strings or numbers         | `VALUE_INVALID`                                          |

Bounds are inclusive and nothing is converted: `isNumber()` refuses `'1'`. Each one types its output, describes itself as JSON Schema, and takes a `message` that replaces the default one and a `description` for the JSON Schema. Always call the factory: `isString()`, not `isString`.

For formats such as email or UUID, use an [integration](/integrations/).

## Descriptor form: `defineValidator`

A bare function works, but for richer contracts use `defineValidator({ run, ... })`: it returns a `Validator<C, Out>` that `mount()` accepts interchangeably with a bare function. The wrapper attaches per-mount metadata the framework reads. Three optional fields exist: `describe`, which returns a JSON Schema of the input the validator accepts (consumed by [`container.describe()`](/guide/describe)), `valueFreeMessages`, the promise that its messages [contain no input value](#value-free-messages), and `sideEffect`, the switch that opts a validator OUT of the [result cache](/guide/caching):

```typescript
import { defineValidator } from 'validup';

// Default: cache-eligible; same (value, env, group) → reuse result.
const isPositiveInt = defineValidator({
    run: ({ value, key }) => {
        if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
            throw new Error(`${key} must be a positive integer.`);
        }
        return value;
    },
});

// Cross-field / network / stateful: re-run every time.
const isEmailUnique = defineValidator({
    sideEffect: true,
    run: async ({ value }) => {
        if (await api.isEmailTaken(value as string)) {
            throw new Error('Email is already taken');
        }
        return value;
    },
});
```

Why a descriptor instead of attaching properties on the function? Object-based metadata survives composition (wrapping the validator doesn't lose the flag), is visible at the type level, and stays symmetrical with the rest of the library (`defineIssueItem` / `defineIssueGroup`). Bare functions remain fully supported: `mount('foo', fn)` normalizes them to `{ run: fn }` internally, with no behavior change. See [Caching](/guide/caching) for the full opt-in story.

### Naming the value in a message

::: v-pre
Write `{{value}}` instead of putting the value into the text: `throw new Error('{{key}}: {{value}} is too big')`. The run fills it in, or hides it when started with `valueFreeMessages: true`. See [Message placeholders](/guide/issues#message-placeholders).
:::

### Value-free messages

A consumer that must not show input values (a config loader whose values may be secrets, for example) cannot repeat a message that might quote one. Set `valueFreeMessages: true` to promise that yours never do:

```typescript
const isPort = defineValidator({
    valueFreeMessages: true,
    run: ({ value }) => {
        if (!Number.isInteger(value) || (value as number) > 65535) {
            throw new Error('must be an integer of at most 65535');
        }

        return value;
    },
});
// issue: { path: ['port'], message: 'must be an integer of at most 65535', meta: { valueFree: true }, ... }
```

Every issue the validator raises is marked, nested ones included, and so is the issue built from a thrown `Error` or string. To exempt a single issue, set `meta: { valueFree: false }` on it; to mark a single issue without the flag, set `meta: { valueFree: true }`. Text that validup generates from the thrown value or an input key (`Non-Error throw: ...`) carries `valueFree: false` and is never marked.

::: v-pre
A `{{value}}` placeholder does not break the promise, because the text itself holds no input. Issues you take from a container's `~standard` and throw again do: their messages are already filled in.
:::

The promise is yours: validup cannot check it. That includes a validator you wrap with `defineValidator({ ...validator, valueFreeMessages: true })`. Do not wrap one from `@validup/standard-schema` unless you know every message of the schema: a strict object may quote the input's keys, and that adapter cannot tell. For zod, use the [option of `@validup/zod`](/integrations/zod#value-free-messages). See [`meta.valueFree`](/guide/issues#meta-valuefree-what-it-covers) for what the marker covers.

## Transforming values

A validator can return a parsed value (different from `value`):

```typescript
const toDate: ValidatorFn = ({ value, key }) => {
    const d = new Date(value as string);
    if (Number.isNaN(d.getTime())) {
        throw new Error(`${key} must be a valid ISO date.`);
    }
    return d; // Container output now contains a Date instead of a string
};
```

Sequential `run` reads sibling output if a previous mount has populated it (`hasOwnProperty(output, key)`), so a sanitize-then-validate chain on the same path works:

```typescript
container.mount('name', sanitizeName); // returns trimmed string
container.mount('name', isString());     // sees the trimmed value
```

> **Note:** parallel mode (`opts.parallel: true`) reads `value` from the input data only, skipping the sibling-output read. Use sequential mode for sanitize-then-validate chains.

## Composing validators: `compose`

`compose(elements, options?)` folds several elements into one mountable validator. An element is any `MountTarget`: a bare function, a `Validator` (anything `defineValidator` or an adapter's `createValidator` returns), a container or a builder:

```typescript
import { compose, composeOneOf } from 'validup';

// Fail-fast (default): stages run in order, each one's output feeds the next.
container.mount('email', compose([trim, isEmail(), isLength({ max: 254 })]));

// Collect-all: every stage runs; failures aggregate into one ValidupError.
container.mount('password', compose([isLength({ min: 8 }), matches(/[0-9]/)], { bail: false }));

// Any-of: the first branch to succeed wins; otherwise a ONE_OF_FAILED group.
container.mount('contact', composeOneOf([isEmail(), isMobilePhone(), addressContainer]));
```

The result is a `Validator`, not a function:

- It follows the run mode. Under `runSync()` every element runs synchronously, and an element that returns a promise (or a container without `runSync`) throws a `RunSyncViolationError`; under `run()` it awaits each element.
- It describes itself for [`container.describe()`](/guide/describe): `{ allOf: [...] }` for `compose`, `{ anyOf: [...] }` for `composeOneOf`, when every element can describe itself. Otherwise it is `{}`.
- It is `sideEffect: true` (never cached) when any element is a container or a side-effecting descriptor.
- A container element (or a `defineSchema()` builder, built when `compose` is called) runs through its public `run` / `runSync`, so a subclass override applies. It inherits the run's `path`, `group`, `env`, `signal`, `cache`, `optionalValue`, `optionalAs` and `parallel`; path filters, `defaults`, `pathsStrict` and `flat` stay with the mount.
- An element that is not a function, a descriptor, a container or a builder throws a `TypeError` when `compose` is called, not when it runs.

To call a composed validator yourself, use its `run` method: `compose([...]).run(ctx)`.

To validate every element of an array or record, see [Collections](/guide/collections): `arrayOf()` and `recordOf()` are descriptors too, so they compose with an array-level rule.

## Lazy / context-aware validators

The integration adapters (`@validup/zod`, `@validup/standard-schema`) accept either a schema or a function `(ctx) => schema`. The function form lets you build a per-call schema from `ctx.group`, `ctx.env`, or `ctx.data`. `@validup/validator-js` factories aren't lazy by default: they bind their options at factory-build time; wrap them in a closure if you need per-context configuration.

Every adapter returns a `Validator` (interchangeable with a bare `ValidatorFn` at the mount site), so the cache integration is end-to-end. The schema adapters (`@validup/zod`, `@validup/standard-schema`) accept a `{ sideEffect: true }` option on their `createValidator(schema, options?)` factory for opting out of caching per call:

```typescript
import { createValidator } from '@validup/zod';

container.mount('email', createValidator(z.string().email()));                       // cached
container.mount('email', createValidator(zSchema, { sideEffect: true }));            // never cached
```

`@validup/validator-js` doesn't surface a uniform per-factory `sideEffect` option: every shipped factory is deterministic by construction and is cache-eligible by default. The one exception is `equals(key, options?)`, which auto-stamps `sideEffect: true` when no `expectedValue` is provided (it reads `ctx.data[key]`, which the cache snapshot doesn't capture); the generic `createValidator(fn, { code, message, data?, sideEffect? })` is the one place where the option is exposed, for the rare case where the wrapped predicate captures external state.

For your own validators, the same pattern is just a closure:

```typescript
const isUniqueEmail = (db: Db): ValidatorFn => async ({ value }) => {
    if (await db.users.findOne({ email: value })) {
        throw new Error('Email already in use.');
    }
    return value;
};

container.mount('email', isUniqueEmail(db));
```

If you'd rather thread context through the run rather than capture it in a closure, use the `Container<T, C>` second generic and read `ctx.env`:

```typescript
const isUniqueEmail: ValidatorFn<{ db: Db }> = async ({ value, env }) => {
    if (await env.db.users.findOne({ email: value })) {
        throw new Error('Email already in use.');
    }
    return value;
};

const c = new Container<{ email: string }, { db: Db }>();
c.mount('email', isUniqueEmail);

await c.run({ email: 'peter@example.com' }, { env: { db } });
```

## Sync vs async

Validators may be sync or async. `run()` always awaits; `runSync()` throws if the return value is thenable. Use sync validators for reactive UIs that should not flicker through a `pending` state.

`ctx.sync` tells a validator which mode invoked it: `true` under `runSync()` / `safeRunSync()`, `false` under `run()` / `safeRun()` / `parallel: true`. Nested containers and `compose` elements see the same value as the mount that reached them. A validator wrapping a library with separate sync and async entry points can branch on it:

```typescript
const parseUser: ValidatorFn = (ctx) => (ctx.sync ?
    schema.parse(ctx.value) :
    schema.parseAsync(ctx.value));
```

The flag selects how a result is computed, never what it is. The [result cache](./caching.md) does not key on it, so a value cached by `run()` is replayed by `runSync()` and the other way round.

## Running a container by hand

Mounting a container, or passing it to `compose` / `arrayOf` / `recordOf`, is the preferred way to nest it: the run forwards everything a child needs. A validator that calls `container.run(...)` itself should forward the same settings from its context:

Declare such a validator with `sideEffect: true`. Its result depends on every field the child reads, which the cache snapshot does not capture: an address object edited in place keeps its identity, so a cached result would be replayed without running the child. The forwarded `cache` still lets the child's own mounts reuse their results.

```typescript
const checkAddress = defineValidator({ sideEffect: true, run: (ctx) => {
    const options = {
        group: ctx.group,
        path: ctx.path,              // absolute issue paths and per-location cache entries
        env: ctx.env,
        signal: ctx.signal,
        cache: ctx.cache,
        optionalValue: ctx.optionalValue,
        parallel: ctx.parallel,
        valueFreeMessages: ctx.valueFreeMessages,
        ...(Object.hasOwn(ctx, 'optionalAs') ? { optionalAs: ctx.optionalAs } : {}),
    };

    return ctx.sync ?
        address.runSync(ctx.value as Address, options) :
        address.run(ctx.value as Address, options);
} });
```

## Cancellation

If the run was started with `{ signal }`, the validator receives the same `signal` in `ctx.signal`. Forward it to async work that supports cancellation:

```typescript
const fetchProfile: ValidatorFn = async ({ value, signal }) => {
    const r = await fetch(`/profile/${value}`, { signal });
    return r.json();
};
```

Throwing an abort error mid-validator propagates verbatim; it is **not** folded into the issue list. See [Cancellation](/guide/cancellation).
