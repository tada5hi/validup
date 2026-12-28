<p align="center">
    <img src="https://raw.githubusercontent.com/tada5hi/validup/HEAD/packages/validup/assets/logo.svg" alt="validup" width="128" height="128" />
</p>

<h1 align="center">validup</h1>

<p align="center">
    <b>A composable, path-based validation library for TypeScript.</b>
</p>

[![npm version][npm-version-src]][npm-version-href]
[![Master Workflow][workflow-src]][workflow-href]
[![CodeQL][codeql-src]][codeql-href]
[![Known Vulnerabilities][snyk-src]][snyk-href]
[![Conventional Commits][conventional-src]][conventional-href]

Mount any validator function (or nested container) onto any path of your input, run them in groups, collect structured issues, and bridge to existing libraries via integration packages. No decorators, no schema DSL, no metadata reflection.

**Table of Contents**

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Key Concepts](#key-concepts)
  - [Validators](#validators)
  - [Containers](#containers)
  - [Issues & Errors](#issues--errors)
- [Builder API (compile-time typing)](#builder-api-compile-time-typing)
- [Mounting](#mounting)
  - [Path Patterns](#path-patterns)
  - [Nested Containers](#nested-containers)
  - [Collections](#collections)
  - [Mounting Without a Path](#mounting-without-a-path)
- [Subclassing](#subclassing)
- [Groups](#groups)
- [Optional Values](#optional-values)
- [oneOf Branches](#oneof-branches)
- [Path Filtering](#path-filtering)
- [Defaults](#defaults)
- [Context](#context)
- [Cancellation](#cancellation)
- [Describe (JSON Schema)](#describe-json-schema)
- [Run Modes](#run-modes)
  - [Parallel Execution](#parallel-execution)
  - [Safe Run](#safe-run)
  - [Sync Fast Path](#sync-fast-path)
- [Localized Messages](#localized-messages)
- [Error Handling](#error-handling)
  - [ValidupError](#validuperror)
  - [Issue Shape](#issue-shape)
  - [Issue Codes](#issue-codes)
- [API Reference](#api-reference)
  - [Container](#container)
  - [defineSchema](#defineschema)
  - [Issue Helpers](#issue-helpers)
  - [Type Guards](#type-guards)
- [Integrations](#integrations)
- [Stability](#stability)
- [License](#license)

## Installation

```bash
npm install validup --save
```

Upgrading from 2.x? The [migration guide](https://validup.tada5hi.net/guide/migration-3) lists every breaking change with a before/after snippet.

## Quick Start

```typescript
import { Container, ValidupError, isString } from 'validup';

const container = new Container<{ name: string; email: string }>();

container.mount('name', isString());
container.mount('email', isString());

const valid = await container.run({
    name: 'Peter',
    email: 'peter@example.com',
});
// valid is { name: 'Peter', email: 'peter@example.com' }
```

When a validator throws, the container collects the failure into a structured `ValidupError`:

```typescript
try {
    await container.run({ name: 42, email: 'peter@example.com' });
} catch (error) {
    if (error instanceof ValidupError) {
        console.log(error.issues);
        // [{ type: 'item', code: 'value_invalid', path: ['name'], message: '...' }]
    }
}
```

## Key Concepts

### Validators

A validator is a (sync or async) function that receives a `ValidatorContext` and either returns the validated/transformed value or throws.

```typescript
type ValidatorFn<C = unknown, Out = unknown> = (ctx: ValidatorContext<C>) => Out | Promise<Out>;

type ValidatorContext<C = unknown> = {
    key: string;            // mount key within the current container
    path: PropertyKey[];    // global mount path including parent containers
    value: unknown;         // the value to validate
    data: Record<string, any>; // input of the current container
    group?: string;         // active execution group, if any
    env: C;             // caller-supplied context (see [Context](#context))
    signal?: AbortSignal;   // cancellation signal (see [Cancellation](#cancellation))
    sync?: boolean;         // true under runSync / safeRunSync, false under run / safeRun / parallel
    cache?: IResultCache;   // the run's result cache, if any
    optionalValue?: OptionalValue | OptionalValue[]; // the run-level optionalValue, if set
    optionalAs?: unknown;   // the run-level optionalAs; own property only when the run set it
    parallel?: boolean;     // true under run({ parallel: true })
    valueFreeMessages?: boolean; // true under run({ valueFreeMessages: true })
};
```

`cache`, `optionalValue`, `optionalAs` and `parallel` mirror the run options of the same name, so a validator that runs a container by hand can forward them (see [Nested Containers](#nested-containers)).

`sync` tells a validator which run mode invoked it. `runSync` rejects any thenable return value, so an adapter over a library with separate sync and async entry points can read `ctx.sync` and pick the synchronous one (this is how `@validup/zod` stays usable under `runSync`). Nested containers and `compose` elements see the same value as the mount that reached them.

A validator's **return value** becomes the output for that path, so validators double as transformers/sanitizers. The optional second generic `Out` lets callers (and the [Builder API](#builder-api-compile-time-typing)) infer per-field types from the validator's return type; `Out` defaults to `unknown`, so existing call sites compile unchanged.

#### Built-in type validators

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

#### Descriptor form

`mount()` also accepts a `Validator<C, Out>`: a small wrapper that attaches per-mount metadata the framework consults: `sideEffect`, the switch that opts a validator out of the [result cache](#result-caching), `valueFreeMessages`, the promise that its messages [contain no input value](#value-free-messages), and `describe`, which returns a JSON Schema of the accepted input (see [Describe](#describe-json-schema)).

```typescript
import { defineValidator } from 'validup';

// Cache-eligible (default): same (value, env, group) → reuse result.
const isPositive = defineValidator({
    run: (ctx) => {
        if (typeof ctx.value !== 'number' || ctx.value <= 0) {
            throw new Error('must be positive');
        }
        return ctx.value;
    },
});

// Cross-field / network / stateful: re-run every time.
const isEmailUnique = defineValidator({
    sideEffect: true,
    run: async (ctx) => {
        if (await api.isEmailTaken(ctx.value as string)) {
            throw new Error('Email already taken');
        }
        return ctx.value;
    },
});

container.mount('email', isEmailUnique);
```

Bare functions stay fully supported: `mount('foo', fn)` normalizes them to `{ run: fn }` internally with no behavior change. Use `defineValidator` when you need the metadata.

#### Value-free messages

A consumer that must not show input values (they may be secrets) cannot repeat a message that might quote one. `valueFreeMessages: true` promises that yours never do, and sets `meta.valueFree: true` on every issue the validator raises:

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

A single issue can state it itself with `meta: { valueFree: true }`, or opt out of the flag with `meta: { valueFree: false }`. A [`{{value}}` placeholder](#message-placeholders) keeps the promise. The marker covers `message` only, not `received`, `data` or `path`, and an issue without it promises nothing. See [Issues: `meta.valueFree`](https://validup.tada5hi.net/guide/issues#meta-valuefree-what-it-covers).

### Containers

A `Container<T, C>` holds an ordered list of mounts and runs them against an input object. The optional generic `T` constrains mount keys and shapes the resolved output; the optional `C` types the caller-supplied [context](#context).

```typescript
const container = new Container<{ name: string; age: number }>();

container.mount('name', isString());  // ✅ 'name' is a key of T
container.mount('email', isString()); // ⚠️ 'email' is not; allowed via fallback type
```

### Issues & Errors

When validation fails, the container throws a `ValidupError` containing a list of `Issue`s. Issues are a discriminated union: each one is either a leaf `IssueItem` or an `IssueGroup` containing children.

```typescript
type Issue = IssueItem | IssueGroup;
```

This recursive structure preserves the path of failure, so consumers can render rich field-level error messages. Every node carries an **absolute** path (a leaf three groups deep still reads `['user', 'contact', 'email']`), so `flattenIssueItems` produces a directly indexable list with no tree walk needed.

> **Where the model lives.** `Issue`, `IssueItem`, `IssueGroup`, `IssueCode`, `IssueDataByCode`, the `defineIssue*` factories, the `isIssue*` guards, `flattenIssue*`, `prefixIssuePath`, `formatIssue` and `interpolate` come from [**`@ebec/core`**](https://github.com/tada5hi/ebec), an extensible error-class library that also owns the issue model.
>
> They live outside validup so other libraries can share the shape without taking on validup's runtime. Issue trees then compose across libraries, because both sides reference the same types rather than agreeing by structural coincidence.
>
> **Import them from `@ebec/core`** (`npm install @ebec/core --save`). As of v2.0.0, `validup` no longer re-exports the model; the examples below import from `@ebec/core` directly. Every `@validup/*` integration package already depends on it directly.

## Builder API (compile-time typing)

`new Container<T>()` happily accepts mounts that don't cover every required key of `T`, and `run()` returns `T` regardless. The TypeScript shape is a promise the runtime can't keep:

```typescript
const c = new Container<{ foo: string; bar: number }>();
c.mount('foo', isString());          // ⚠️  bar is never validated
const out = await c.run({});       // out: { foo, bar } (bar is undefined at runtime)
```

`defineSchema()` is an opt-in, type-accumulating wrapper around `Container` that derives `T` *from the registered mounts*, so `run()`'s static return type reflects exactly what was registered:

```typescript
import { defineSchema } from 'validup';
import { createValidator } from '@validup/zod';
import { z } from 'zod';

const schema = defineSchema()
    .mount('foo', createValidator(z.string()))                            // { foo: string }
    .mount('age', { optional: true }, createValidator(z.number().int()))  // { foo: string; age?: number }
    .mount('address', defineSchema().mount('city', isString()))             // { …; address: { city: string } }
    .build();

const out = await schema.run(input);
// out: { foo: string; age?: number; address: { city: string } } (inferred, not declared)
```

The integration packages' `createValidator(...)` functions (`@validup/zod`, `@validup/standard-schema`) infer the per-field `Out` type from the underlying schema, so the builder pulls real types through. Hand-written validators participate too: annotate the return type via `ValidatorFn<C, Out>` (or just write the function inline so TypeScript can infer it).

The builder mirrors `Container.mount`'s keyed forms (`.mount(key, target)` and `.mount(key, options, target)`) and dispatches on the target type:

| Target type                        | Effect on `T`                                                           |
|------------------------------------|-------------------------------------------------------------------------|
| `ValidatorFn<C, Out>`                | adds `{ [K]: Awaited<Out> }` (or `{ [K]?: Awaited<Out> }` when `options.optional`) |
| `IBuilder<U, C>`                   | adds `{ [K]: U }` and auto-`.build()`s the child                        |
| `IContainer<U, C>` (e.g. `Container<U, C>`) | adds `{ [K]: U }`                                              |

Builders are immutable (every method returns a new instance, so chains can fork without leaking state), and `.build()` materializes a `Container<T, C>`:

```typescript
interface IBuilder<T extends Record<string, any>, C = unknown> {
    mount<K extends string, V extends ValidatorFn<C, any> | IBuilder<any, C> | IContainer<any, C>>(
        key: K,
        target: V,
    ): IBuilder<T & Mounted<K, V, undefined>, C>;

    mount<K extends string, const O extends MountOptions, V extends ValidatorFn<C, any> | IBuilder<any, C> | IContainer<any, C>>(
        key: K,
        options: O,
        target: V,
    ): IBuilder<T & Mounted<K, V, O>, C>;

    oneOf(): IBuilder<T, C>;
    pathsToInclude(...paths: (keyof T & string)[]): IBuilder<T, C>;
    pathsToExclude(...paths: (keyof T & string)[]): IBuilder<T, C>;
    pathsStrict(strict?: boolean): IBuilder<T, C>;
    build(): Container<T, C>;
}
```

> **Note**: the `?`-widening on `optional: true` only fires when TypeScript sees the value as the literal `true` (or a predicate function). The `const` modifier on the second overload preserves literals from inline option objects, so the common case (`mount('email', { optional: true }, ...)`) just works. A pre-typed `MountOptions` variable whose `optional` is `boolean` will keep the field required.

Pass the context type as a generic to flow it through the chain:

```typescript
type AppContext = { userId: string };

const schema = defineSchema<AppContext>()
    .mount('slug', async (ctx) => {
        // ctx.env is typed as AppContext
        await assertSlugAvailable(ctx.value, ctx.env.userId);
        return ctx.value;
    })
    .build();

await schema.run(input, { env: { userId: 'u-42' } });
```

When to reach for which API:

| Goal                                                               | API                                |
|--------------------------------------------------------------------|------------------------------------|
| Static schema, want compile-time exhaustiveness                    | `defineSchema()` builder           |
| Dynamic mounts (loops, conditional registration, `initialize()` hook) | `new Container<T>()`            |
| Ship a domain-scoped, reusable validator class                     | `class extends Container<T>`       |

The imperative `Container` API is **not** deprecated: it remains the runtime substrate (`.build()` calls `Container.mount(...)`) and the right tool whenever the schema isn't fully known up front.

> **Note on `oneOf()`**: only one branch's keys actually appear in the runtime output, but the accumulated type stays as the intersection of every branch (honest about *possible* keys). Wrap the result with your own discriminated union when that fits better.

## Mounting

`container.mount(...)` is variadic. Pass any combination of:

| Argument         | Meaning                                           |
|------------------|---------------------------------------------------|
| `string`         | path                                              |
| `function`       | `ValidatorFn`                                     |
| `Validator`      | validator with metadata (`defineValidator`, `compose`, adapters, ...) |
| `Container`      | nested container                                  |
| builder          | `defineSchema()` chain, built at mount time       |
| plain object     | `MountOptions`                                    |

The four target kinds form the exported `MountTarget<C>` type (`ValidatorFn<C> | Validator<C> | IContainer | IBuilder`); type your own mount helpers with it and `MountOptions`. A call without a recognisable target throws a `SyntaxError`.

```typescript
container.mount('foo', validator);                              // path + validator
container.mount('foo', { group: 'create' }, validator);          // path + options + validator
container.mount('foo', childContainer);                         // path + nested container
container.mount({ optional: true }, childContainer);            // options + nested container (no path)
container.mount(childContainer);                                // nested container at root
```

### Path Patterns

Paths are resolved via [pathtrace](https://www.npmjs.com/package/pathtrace) and support dot notation and bracket notation. They are parsed and validated once, in `mount()`. A wildcard segment (`*`, `**`, `[*]`), an unsafe segment (`__proto__`, `constructor`, `prototype`) or an empty segment (`a..b`, a leading or trailing dot) throws a `SyntaxError`; validate collection elements with `arrayOf()` / `recordOf()`:

```typescript
container.mount('foo.bar', validator);     // nested key
container.mount('foo[1]', validator);      // array index
container.mount('foo.1', validator);       // same location as foo[1]
```

A mount is stored under its canonical spelling (`foo.1` becomes `foo[1]`). Output keys with `flat: true`, path filters, `defaults` and cache entries all use it.

### Nested Containers

A container can mount another container at any path. The child's results are merged into the parent's output.

```typescript
const address = new Container<{ city: string; country: string }>();
address.mount('city', isString());
address.mount('country', isString());

const user = new Container<{ name: string; address: { city: string; country: string } }>();
user.mount('name', isString());
user.mount('address', address);

const valid = await user.run({
    name: 'Peter',
    address: { city: 'Berlin', country: 'DE' },
});
```

The child runs through its public `run` / `runSync` (so a subclass override applies) and inherits the run's `group`, `env`, `signal`, `cache`, `parallel`, `optionalValue` and `optionalAs`, plus the path filters and `defaults` below its key. Containers inside `compose`, `arrayOf` and `recordOf` inherit the same run-level settings.

A validator that runs a container itself should forward them from its context:

```typescript
const checkAddress: ValidatorFn = (ctx) => address.run(ctx.value as Address, {
    group: ctx.group,
    path: ctx.path,
    env: ctx.env,
    signal: ctx.signal,
    cache: ctx.cache,
    optionalValue: ctx.optionalValue,
    parallel: ctx.parallel,
    valueFreeMessages: ctx.valueFreeMessages,
    ...(Object.hasOwn(ctx, 'optionalAs') ? { optionalAs: ctx.optionalAs } : {}),
});
```

### Collections

Mount a collection by its key and validate the elements with `arrayOf(target)` (arrays) or `recordOf(target)` (records). The target is a bare validator, a `Validator` or a container:

```typescript
import { Container, compose, arrayOf, recordOf } from 'validup';

const item = new Container<{ name: string }>();
item.mount('name', isString());

container.mount('items', arrayOf(item));          // every array element
container.mount('hosts', recordOf(isString())); // every record value
container.mount('tags', compose([minItems(1), arrayOf(isString())])); // array-level rule + elements
```

- A wrong shape fails with one `VALUE_INVALID` issue at the mount path (`Value must be an array.` / `Value must be an object.`; `recordOf` accepts only plain records, whose prototype is `Object.prototype` or `null`, and rejects arrays, `null`, `Date`, `Map`, `Set` and class instances).
- Every element runs (collect-all); element issues carry the index or record key: `['items', 2, 'name']`, `['hosts', 'a.example']`.
- The output is a new array / record of the per-element outputs (`undefined` returns pass the element through). Under `runSync` it runs synchronously.
- Both are always `sideEffect: true`: the result cache compares the collection by identity, which in-place mutation keeps. A container target's own mounts still use the cache.
- `describe()`: `{ type: 'array', items: <target> }` / `{ type: 'object', additionalProperties: <target> }`.

Path filters stop at the mount key: they select the whole `arrayOf` mount, never single elements.

### Mounting Without a Path

A container (but **not** a validator) can be mounted without a path. Its mounts then operate on the parent's input directly, which is useful for splitting validation rules across multiple files while keeping a flat output shape.

```typescript
const credentials = new Container();
credentials.mount('email', isString());
credentials.mount('password', isString());

const profile = new Container();
profile.mount('name', isString());

const signup = new Container();
signup.mount(credentials);  // no path: flatten into root
signup.mount(profile);
```

## Subclassing

For reusable, self-contained validators it's idiomatic to extend `Container<T>` and register your mounts inside the protected `initialize()` hook. The hook is called by the constructor, so consumers can simply `new RoleValidator()` and run it.

```typescript
import { Container } from 'validup';
import { createValidator } from '@validup/zod';
import { z } from 'zod';

type Role = { name: string; description?: string };

class RoleValidator extends Container<Role> {
    protected override initialize() {
        super.initialize();

        const nameValidator = createValidator(z.string().min(3).max(128));

        // Required on create, optional on update: same validator, different groups.
        this.mount('name', { group: 'create' }, nameValidator);
        this.mount('name', { group: 'update', optional: true }, nameValidator);

        this.mount(
            'description',
            { optional: true },
            createValidator(z.string().max(4096).nullable()),
        );
    }
}

const validator = new RoleValidator();

const onCreate = await validator.run(input, { group: 'create' });
const onUpdate = await validator.run(input, { group: 'update' });
```

This pattern keeps validators close to the entities they validate and makes them easy to share across HTTP layers, queue handlers, and CLI tools.

## Groups

Each mount can opt into one or more **groups**. The `run()` call's `group` option then selects which mounts are executed.

```typescript
const container = new Container<{ id: string; name: string }>();

container.mount('id',   { group: ['update', 'delete'] }, isString());
container.mount('name', { group: ['create', 'update'] }, isString());

await container.run({ id: 'x', name: 'foo' }, { group: 'create' });
// → { name: 'foo' } (`id` is not in the 'create' group)

await container.run({ id: 'x', name: 'foo' }, { group: '*' });
// → { id: 'x', name: 'foo' } (wildcard runs everything)
```

The wildcard token `'*'` (also exported as `GroupKey.WILDCARD`) bypasses the filter, either as the active group or to mark a mount as always-run.

### Fixed Group: `withGroup`

A nested target runs under the group of the parent's run. `withGroup(target, group)` pins it instead, whatever group the parent was run with:

```typescript
import { Container, arrayOf, withGroup } from 'validup';

const root = new Container<{ roles: Role[]; settings: Settings }>();

root.mount('roles', { optional: true }, arrayOf(withGroup(roleContainer, 'provisioning')));
root.mount('settings', withGroup(settingsContainer, 'provisioning'));

await root.run(input);                      // both targets run as 'provisioning'
await root.run(input, { group: 'create' }); // still 'provisioning'
```

It accepts anything a mount accepts and returns the same kind (a container or builder gives a container, a `Validator` or bare function gives a `Validator`), so it fits in a mount, `arrayOf` / `recordOf` and `compose` alike. `describe()` uses the fixed group too. The mount option `group` answers a different question: whether the mount is active for the group of the run.

## Optional Values

Mark a mount as `optional` to skip it when the input value is "missing". You decide what counts as missing via `optionalValue`. The vocabulary is atomic: each entry matches exactly one runtime value, with `'falsy'` as the composite shortcut:

| `optionalValue`           | Treats as optional                            |
|---------------------------|-----------------------------------------------|
| `'undefined'` (default)   | only `undefined`                              |
| `'null'`                  | only `null` (NOT `undefined`)                 |
| `'empty_string'`          | only `''`                                     |
| `'zero'`                  | only `0`                                      |
| `'false'`                 | only `false`                                  |
| `'nan'`                   | only `NaN`                                    |
| `'falsy'`                 | any falsy value (`undefined`, `null`, `''`, `0`, `false`, `NaN`) |

Pass an array to skip on any of several atoms:

```typescript
import { OptionalValue } from 'validup';

container.mount('name',
    { optional: true, optionalValue: [OptionalValue.UNDEFINED, OptionalValue.NULL, OptionalValue.EMPTY_STRING] },
    isString(),
);

await container.run({ name: undefined });  // ✅ skipped
await container.run({ name: null });       // ✅ skipped
await container.run({ name: '' });         // ✅ skipped
await container.run({ name: 'Peter' });    // ✅ validated
```

Set `optionalInclude: true` to copy the optional value through into the output instead of dropping it:

```typescript
container.mount('nickname',
    { optional: true, optionalInclude: true },
    isString(),
);

await container.run({});  // → { nickname: undefined }
```

Set `optionalAs: <value>` to collapse every optional sentinel to one canonical value, which is useful when the consumer expects a single shape (e.g. `null` for "no value provided" while the form input holds `''`):

```typescript
container.mount('description',
    {
        optional: true,
        optionalValue: ['undefined', 'null', 'empty_string'],
        optionalAs: null,
    },
    isString(),
);

await container.run({ description: '' });          // → { description: null }
await container.run({ description: undefined });   // → { description: null }
await container.run({ description: null });        // → { description: null }
await container.run({ description: 'real' });      // → { description: 'real' }
```

`optionalAs` wins over `optionalInclude` when paired; presence (not value) matters, so `{ optionalAs: undefined }` deliberately emits the key as `undefined`.

For cases the `optionalValue` vocabulary can't express (e.g. context-dependent), pass `optional` as a predicate. Custom predicates win when present and `optionalValue` is ignored:

```typescript
container.mount('name',
    { optional: (v) => v === '' || typeof v === 'undefined' },
    isString(),
);

await container.run({ name: '', count: 0 });  // ✅ name skipped, count validated
```

## oneOf Branches

A container created with `{ oneOf: true }` succeeds if **any one** of its mounts succeeds. Failures are aggregated into a single `IssueGroup` (code `one_of_failed`) only when **all** branches fail, and each branch's contribution is wrapped in its own sub-group so consumers can recover per-branch identity.

```typescript
const credential = new Container({ oneOf: true });

credential.mount('email',    createEmailValidator());
credential.mount('username', createUsernameValidator());

await credential.run({ email: 'peter@example.com' });
// → { email: 'peter@example.com' } (username branch failure is ignored)

await credential.run({ email: 'not-an-email', username: 'invalid' });
// → throws ValidupError. error.issues is shaped:
// [
//   {
//     type: 'group', code: 'one_of_failed', path: [],
//     issues: [
//       { type: 'group', path: [], data: { branch: 0, name: 'email' },    issues: [...] },
//       { type: 'group', path: [], data: { branch: 1, name: 'username' }, issues: [...] },
//     ],
//   },
// ]
```

The per-branch sub-group's `data.branch` is the mount index (in registration order) and `data.name` is the mount path. Use `flattenIssueItems(error.issues)` for a flat list of leaf failures regardless of branch, or walk the sub-groups when you need to report which branch failed and why.

## Path Filtering

Limit or exclude paths at runtime:

```typescript
await container.run(input, { pathsToInclude: ['name', 'email'] });  // only these
await container.run(input, { pathsToExclude: ['password'] });        // skip these
```

The same options can be set at the container level via `new Container({ pathsToInclude: [...] })`. Run-time options take precedence.

By default a filter path that matches no mount is silently ignored. Add `pathsStrict: true` to **fail loud** instead. The run throws a structural `PathsStrictViolationError` (caught with `isPathsStrictViolation`, re-thrown by `safeRun`/`safeRunSync`) listing the unmatched paths, so a renamed mount key can't make a scoped validation silently disappear:

```typescript
import { isPathsStrictViolation } from 'validup';

try {
    await container.run(input, { pathsToInclude: ['clientId'], pathsStrict: true });
} catch (e) {
    if (isPathsStrictViolation(e)) {
        e.pathsToInclude; // → ['clientId']  (no mount matched)
    }
}
```

## Defaults

Provide fallback values for keys that end up missing or `undefined` after validation:

```typescript
await container.run({}, {
    defaults: { role: 'user', active: true },
});
// → { role: 'user', active: true }
```

Dotted keys target nested-container output and are sliced through to the matching child:

```typescript
await parent.run({}, {
    defaults: { 'profile.role': 'user' },
});
// → { profile: { role: 'user' } }
```

## Context

Pass request-scoped data (current user, locale, DB connection, request id) to your validators without going through closures or globals. Pass it as the `env` run option: it reaches every validator as `ctx.env` and flows through every nested container unchanged.

```typescript
type AppContext = { userId: string };

const container = new Container<{ slug: string }, AppContext>();

container.mount('slug', async (ctx) => {
    // ctx.env is typed as AppContext
    const exists = await db.slugExists(ctx.value, ctx.env.userId);
    if (exists) {
        throw new Error('Slug already taken');
    }
    return ctx.value;
});

await container.run({ slug: 'my-post' }, { env: { userId: 'u-42' } });
```

The `C` parameter on `Container<T, C>`, `ValidatorFn<C>`, and `ValidatorContext<C>` defaults to `unknown`, so existing code without a context type compiles unchanged.

## Cancellation

Pass an `AbortSignal` to abort a run between mounts. The container checks `signal.aborted` before each mount and rethrows `signal.reason`; the signal is also forwarded into `ValidatorContext.signal` so async validators can cancel their own I/O (e.g. `fetch(url, { signal: ctx.signal })`).

```typescript
const controller = new AbortController();
setTimeout(() => controller.abort(), 100);

try {
    await container.run(input, { signal: controller.signal });
} catch (e) {
    // AbortError, not a ValidupError
}
```

`safeRun()` rethrows the abort reason (it is never wrapped into a `Result.failure`) so callers can distinguish "validation failed" from "operation cancelled".

## Result Caching

`Container.run` (and every other run variant) accepts an optional `cache: ResultCache`. When supplied, validator mounts whose `(ctx.value, ctx.env, ctx.group)` snapshot matches a prior invocation are skipped: their cached outcome is replayed instead of re-running the validator. Particularly valuable for forms with slow async validators (network round-trips, regex-heavy schemas): submit-time validation doesn't pay the cost of re-running mounts whose inputs the per-keystroke runs already proved fresh.

```typescript
import { Container, ResultCache, defineValidator } from 'validup';

const container = new Container<{ email: string }>();
let calls = 0;
container.mount('email', defineValidator({
    run: async (ctx) => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 100));
        return ctx.value;
    },
}));

const cache = new ResultCache();
const data = { email: 'peter@example.com' };

await container.run(data, { cache });
await container.run(data, { cache });
// calls === 1: the second invocation hits the cache
```

Entries are kept per mount and per absolute path, so one container instance mounted at two keys, or run once per `arrayOf` element, caches every location separately.

**Opt out per validator** with `sideEffect: true` (via `defineValidator` or an adapter's `{ sideEffect: true }` option) for cross-field validators, network calls, or anything else whose result depends on inputs the snapshot doesn't capture. The cache is caller-owned: `Container` never holds a reference, so the lifecycle (per-request / per-form / persistent) is entirely up to you. Implement `IResultCache` (`get(mount, path)` / `set(mount, path, entry)` / `delete(mount, path?)` / `clear()`, where `path` is the canonical absolute path such as `items[2].street`) directly for LRU eviction, TTL, etc.

See [the Caching guide](https://validup.tada5hi.net/guide/caching) for the full snapshot semantics and lifecycle patterns.

## Describe (JSON Schema)

`container.describe(options?)` returns a JSON Schema (draft 2020-12, as a plain object) of the container's **intended input**. Each validator describes itself through the optional `describe` member of `defineValidator`; the container composes the parts:

```typescript
const str = defineValidator({ run: (ctx) => ctx.value, describe: () => ({ type: 'string' }) });

const user = new Container<{ name: string; nickname?: string }>();
user.mount('name', str);
user.mount('nickname', { optional: true }, str);

user.describe();
// {
//   $schema: 'https://json-schema.org/draft/2020-12/schema',
//   type: 'object',
//   properties: { name: { type: 'string' }, nickname: { type: 'string' } },
//   required: ['name'],
// }
```

Mounts without `optional` are `required`, dotted paths nest, nested containers recurse, a key mounted twice becomes `allOf`, and a `oneOf` container becomes `{ type: 'object', anyOf: [...] }`. A bare function (or a descriptor without `describe`) is `{}`: the schema never invents a rule. It can be stricter than the runtime (for example, `optionalValue` skips do not widen the type) and, where a rule has no JSON Schema form (an undescribed mount, a zod `.refine()`), looser: it is a contract for well-formed clients, not a replacement for `run()`. `describe({ group })` selects mounts exactly like `run({ group })`, and applies the container-level `pathsToInclude` / `pathsToExclude` to its own top-level mounts. Nested `$defs` are hoisted into the root and every `$ref` is rewritten to stay resolvable. `describe({ target: 'draft-07' })` writes the older draft.

A container is also a [Standard Schema](https://standardschema.dev) (`container['~standard']`), JSON Schema of its input included, so it can be passed wherever a library accepts one. `validate` always returns a promise, refuses a value that is not an object and selects no group (pass `withGroup(container, 'create')` to select one); there is no output schema.

See [the Describe guide](https://validup.tada5hi.net/guide/describe) for the full mapping and the list of accepted gaps.

## Run Modes

Four methods (`container.run` / `container.runSync` / `container.safeRun` / `container.safeRunSync`) plus a `parallel` flag on the async ones cover three orthogonal axes: **sync vs async**, **throw vs no-throw `Result`**, and **sequential vs parallel** (async only):

| Need                                              | Call                                          | Returns               |
|---------------------------------------------------|-----------------------------------------------|-----------------------|
| Async, throws on validation failure (default)     | `container.run(input, opts)`                  | `Promise<T>`          |
| Async, throws, parallel mounts                    | `container.run(input, { parallel: true })`    | `Promise<T>`          |
| Async, no-throw `Result`                          | `container.safeRun(input, opts)`              | `Promise<Result<T>>`  |
| Async, no-throw, parallel mounts                  | `container.safeRun(input, { parallel: true })`| `Promise<Result<T>>`  |
| Sync, throws on validation failure                | `container.runSync(input, opts)`              | `T`                   |
| Sync, no-throw `Result`                           | `container.safeRunSync(input, opts)`          | `Result<T>`           |

`sync + parallel` is intentionally not a combination: concurrent scheduling is async by definition, and sync graphs don't benefit from concurrency.

**When `safe*` still throws:** the abort reason from `options.signal`, and the structural `RunSyncViolationError` from `safeRunSync` when a validator returns a Promise or a nested container doesn't implement `runSync`. Both bypass the issue-folding path so callers can distinguish them from validation outcomes.

Details on each axis below.

### Parallel Execution

By default mounts run sequentially in registration order. For containers whose mounts hit independent slow async resources (multiple DB lookups, HTTP calls), opt into parallel mode:

```typescript
await container.run(input, { parallel: true });
```

All mounts kick off concurrently and the results merge in registration order: output keys and `issues[]` ordering are the same as in a sequential run. The flag is forwarded into nested containers (including containers inside `compose`, `arrayOf` and `recordOf`), so each container runs its own mounts concurrently. `arrayOf` / `recordOf` still validate their elements one after another, and `compose` runs its elements in order.

**Trade-off**: in parallel mode each mount captures its `value` from the input `data` *before* any sibling mount runs, so a later mount can no longer read an earlier mount's transformed `output[key]`. Stick with sequential mode (the default) for chained-key sanitize-then-validate patterns.

### Safe Run

`safeRun()` returns a discriminated `Result<T>` instead of throwing, handy when you want to deal with errors without `try/catch`:

```typescript
const result = await container.safeRun(input);

if (result.success) {
    console.log(result.data);   // T
} else {
    console.error(result.error.issues); // ValidupError
}
```

### Sync Fast Path

When every mounted validator (and every nested container's `runSync`) is synchronous, use `runSync()` / `safeRunSync()` to skip the per-mount microtask overhead of `await`:

```typescript
const out = container.runSync(input);  // returns T directly, not Promise<T>
```

`runSync()` throws synchronously if a validator returns a Promise or if a nested container does not implement `runSync`: those are *structural* failures (not validation outcomes), so they're surfaced verbatim and never wrapped into `Result.failure` by `safeRunSync`. Use the async `run()` for any graph that mixes sync and async validators.

`run()` and `runSync()` are **not two implementations**. Both (and `run({ parallel: true })`) drive one shared mount step, so every mount option (groups, `optional` / `optionalValue` / `optionalAs`, path filters, `defaults`, `pathsStrict`, `cache`) resolves identically in both: a sync run can't silently drift from its async twin. The only differences are the two structural probes above.

## Localized Messages

`Issue.message` is rendered eagerly in English at construction time. For i18n / custom locales, every issue also carries a structured `data?: Record<string, unknown>` field (populated by the runtime where the message references a non-trivial value, e.g. `{ name: 'email' }` on the wrapping group at a failing mount). Pair it with `formatIssue` and a `code → template` map to render at the consumer side:

```typescript
import { formatIssue, type IssueMessageTemplates } from '@ebec/core';

const de: IssueMessageTemplates = {
    value_invalid: 'Feld {name} ist ungültig',
    one_of_failed: 'Keine der Varianten war erfolgreich',
};

for (const issue of error.issues) {
    console.log(formatIssue(issue, de));   // Feld email ist ungültig
}
```

`formatIssue(issue, templates?, fallback?)`:

1. If `templates[issue.code]` exists, returns `interpolate(template, issue.data)` (placeholders use the `{name}` syntax, i.e. single braces).
2. Otherwise returns `issue.message`.
3. Otherwise returns `fallback`.

A catalog may be partial: a code it does not cover falls back to that issue's own `message`, per issue rather than all-or-nothing.

Custom validators that want to participate in this flow should pass `data` through `defineIssueItem`/`defineIssueGroup` so consumer-side templates can reference field-specific values. `interpolate` is also re-exported for ad-hoc rendering.

## Error Handling

### ValidupError

```typescript
import type { BaseError } from '@ebec/core';

class ValidupError extends BaseError {
    readonly code: string;        // 'VALIDUP_ERROR' (auto-derived from class name)
    readonly issues: Issue[];
    cause?: unknown;              // inherited from BaseError
    toJSON(): { name, message, code, cause?, issues };
}
```

`ValidupError` extends [`@ebec/core`](https://github.com/tada5hi/ebec)'s `BaseError`, so it ships with a `code`, an optional `cause`, and a `toJSON()` for clean transport across HTTP/JSON boundaries. The `message` is auto-built from the failing paths (`Property foo is invalid`, `Properties foo, bar are invalid`).

Subclass `ValidupError` (or `BaseError` directly) when you need a domain-specific code; ebec derives it from the class name automatically.

Use `isValidupError(err)` to check across package boundaries. It matches `instanceof ValidupError`, then the error's `@instanceof` marker chain (which also covers a duplicate copy of `validup` in the dependency tree and a `ValidupError` rehydrated from `toJSON()` output), An error that carries an `@instanceof` chain without the `ValidupError` marker belongs to another class and is rejected, even when it carries well-formed `issues` (every `@ebec/core` `BaseError` can) and whatever its `code`. Only an error with no chain at all, such as plain JSON, falls back to duck-typing: a non-empty `issues` array whose members all look like `Issue`s, or an empty one on an error whose `code` is `'VALIDUP_ERROR'`. A bare empty `issues` array with no `VALIDUP_ERROR` code is not sufficient.

```typescript
import { isValidupError } from 'validup';

if (isValidupError(error)) {
    error.issues.forEach((issue) => console.log(issue.path, issue.message));
}
```

### Issue Shape

```typescript
interface IssueItem {
    type: 'item';
    code: string;            // e.g. IssueCode.VALUE_INVALID
    path: PropertyKey[];
    message: string;
    received?: unknown;
    expected?: unknown;
    meta?: Record<string, unknown>;
}

interface IssueGroup {
    type: 'group';
    code?: string;           // e.g. IssueCode.ONE_OF_FAILED
    path: PropertyKey[];
    message: string;
    issues: Issue[];         // recursive
    meta?: Record<string, unknown>;
}
```

Use the factories; they set `type` correctly and apply default codes:

```typescript
import { defineIssueItem, defineIssueGroup, IssueCode } from '@ebec/core';

const item = defineIssueItem({
    path: ['email'],
    message: 'Invalid email',
    expected: 'string (email)',
    received: 42,
});

const group = defineIssueGroup({
    path: ['address'],
    message: 'address is invalid',
    issues: [item],
});
```

### Message Placeholders

A message can name what it is about with `{{...}}` placeholders instead of putting the value into the text. The run fills them in, so `issue.message` is always finished text, and the caller decides whether the value appears:

```typescript
import { createValidupError, defineValidator } from 'validup';

const isPort = defineValidator({
    valueFreeMessages: true,
    run: ({ value }) => {
        if ((value as number) > 65535) {
            throw createValidupError(value, 'port', '{{key}}: {{value}} is bigger than {{max}}', { max: 65535 });
        }

        return value;
    },
});

container.mount('port', isPort);

await container.safeRun({ port: 99999 });
// issue.message: 'port: 99999 is bigger than 65535'

await container.safeRun({ port: 99999 }, { valueFreeMessages: true });
// issue.message: 'port: *** is bigger than 65535'
```

| Placeholder | Filled with |
|-------------|-------------|
| `{{value}}` | The refused value: `issue.received`, or the value the validator ran on, so a plain `throw new Error('{{value}} is too big')` works |
| `{{key}}`   | The last segment of `issue.path` |
| `{{path}}`  | The whole path, e.g. `user.tags[0]` |
| `{{max}}`, ... | The entry of that name in `issue.data` |

A placeholder nothing fills stays as it is. So does a message marked with `meta.valueFree: false`: its text quotes input, so braces in it are input too. Calling a validator's `run(ctx)` yourself, outside a container, fills in nothing.

With the run option `valueFreeMessages: true` no message contains the refused value. `{{value}}` becomes `***`, and a message that is not marked with `meta.valueFree: true` is replaced by `Value is invalid`, because its text may quote the value. An author who uses `{{value}}` therefore still sets `valueFreeMessages: true` on the validator. `{{key}}` and `{{path}}` are still filled in: under `recordOf` or `z.record` they can name a key of the input.

### Issue Codes

validup ships a vocabulary of well-known issue codes that adapter packages (`@validup/zod`, `@validup/validator-js`, …) map onto and that i18n catalogs (`@ilingo/validup`) translate from. The vocabulary tracks the common ground across vuelidate, zod, joi, and yup: enough that a translation catalog can ship one localized string per code instead of a generic "invalid value" fallback.

| Theme | Code | When | `data` |
|-------|------|------|----------|
| **Generic / structural** | `VALUE_INVALID` | Default for any `defineIssueItem(...)` without a code | - |
|                          | `ONE_OF_FAILED` | All branches of a `oneOf` container failed (the wrapping group; per-branch sub-groups carry `{ branch, name }`) | - |
| **Presence**             | `REQUIRED` | Value is missing, `undefined`, `null`, or empty | - |
| **Type assertions**      | `ALPHA` | Value contains characters outside the alphabetical set | - |
|                          | `ALPHA_NUM` | Value contains characters outside the alphanumeric set | - |
|                          | `NUMERIC` | Value is not a number | - |
|                          | `INTEGER` | Value is not an integer | - |
|                          | `DECIMAL` | Value is not a decimal number | - |
| **Length** (strings, arrays) | `MIN_LENGTH` | Value is shorter than the configured minimum | `{ min: number }` |
|                              | `MAX_LENGTH` | Value is longer than the configured maximum | `{ max: number }` |
| **Numeric range**        | `MIN_VALUE` | Numeric value is below the configured minimum | `{ min: number }` |
|                          | `MAX_VALUE` | Numeric value is above the configured maximum | `{ max: number }` |
|                          | `BETWEEN` | Numeric value falls outside `[min, max]` | `{ min: number, max: number }` |
| **String format**        | `EMAIL` | Value is not a valid email address | - |
|                          | `URL` | Value is not a valid URL | - |
|                          | `IP_ADDRESS` | Value is not a valid IP address | - |
|                          | `MAC_ADDRESS` | Value is not a valid MAC address | - |
|                          | `UUID` | Value is not a valid UUID | - |
|                          | `DATE` | Value is not a valid / parseable date | - |
|                          | `PATTERN` | Value does not match the expected regex | `{ pattern: string }` |
|                          | `JSON` | Value is not valid JSON | - |
|                          | `BASE64` | Value is not valid base64 | - |
|                          | `STRONG_PASSWORD` | Value doesn't meet the configured strength rules | `{ minLength?, minLowercase?, minUppercase?, minNumbers?, minSymbols? }` |
| **Comparison**           | `SAME_AS` | Value must equal another named field's value (e.g. password-confirm) | `{ other: string }` |

Adapters are responsible for mapping foreign codes onto the vocabulary, e.g. `@validup/zod`'s adapter translates zod's `too_small` (string variant) onto `IssueCode.MIN_LENGTH`. When a foreign code has no direct match, the adapter falls back to `IssueCode.VALUE_INVALID` and the consumer-side template uses the eagerly-rendered English `issue.message`.

The `IssueCode` const exposes the runtime values; the matching `IssueCode` *type* (a derived `typeof IssueCode[keyof typeof IssueCode]`) gives autocomplete on `IssueItem.code`. For project-specific codes (`'email_taken'`, `'rate_limited'`), `IssueItem.code` is widened to `IssueCode | (string & {})` so the literal string is accepted without ceremony:

```typescript
defineIssueItem({ code: 'email_taken', path: ['email'], message: '…' });
// → accepted; downstream code paths treat it like any other code
```

If you want a typed const for your own codes (so `AppCode.EMAIL_TAKEN` autocompletes alongside `AppCode.REQUIRED`), define one alongside the shipped vocabulary:

```typescript
import { IssueCode } from '@ebec/core';

export const AppCode = {
    ...IssueCode,
    EMAIL_TAKEN: 'email_taken',
    RATE_LIMITED: 'rate_limited',
} as const;

export type AppCode = typeof AppCode[keyof typeof AppCode];
```

## API Reference

### Container

```typescript
class Container<
    T extends Record<string, any> = Record<string, any>,
    C = unknown,
> implements IContainer<T, C> {
    constructor(options?: ContainerOptions<T>);

    mount(container: IContainer | IBuilder): void;
    mount(options: MountOptions, container: IContainer | IBuilder): void;
    mount(key: Path<T>, target: MountTarget<C>): void;
    mount(key: Path<T>, options: MountOptions, target: MountTarget<C>): void;

    // `input` is typed `Partial<T>` so a form narrower than the validator's
    // entity type (e.g. a create-form against `Container<User>` where `id` /
    // `createdAt` are server-set) type-checks without a cast.
    run(input?: Partial<T>, options?: ContainerRunOptions<T, C>): Promise<T>;
    safeRun(input?: Partial<T>, options?: ContainerRunOptions<T, C>): Promise<Result<T>>;

    // Sync variants: throw if any validator returns a Promise.
    runSync(input?: Partial<T>, options?: ContainerRunOptions<T, C>): T;
    safeRunSync(input?: Partial<T>, options?: ContainerRunOptions<T, C>): Result<T>;

    // JSON Schema (draft 2020-12) of the intended input; same group selection as run().
    describe(options?: { group?: string; target?: 'draft-2020-12' | 'draft-07' }): JSONSchema;
    readonly '~standard': StandardProps<T>;
}
```

| Option                    | Where                  | Description                                                       |
|---------------------------|------------------------|-------------------------------------------------------------------|
| `oneOf`                   | `ContainerOptions`     | Succeed when any mount succeeds                                   |
| `pathsToInclude`          | `ContainerOptions`, `ContainerRunOptions` | Only mount paths in this list are executed     |
| `pathsToExclude`          | `ContainerOptions`, `ContainerRunOptions` | Mount paths in this list are skipped           |
| `pathsStrict`             | `ContainerOptions`, `ContainerRunOptions` | Throw `PathsStrictViolationError` when an include/exclude path matches no mount |
| `defaults`                | `ContainerRunOptions`  | Fallback values for missing/`undefined` keys                      |
| `env`                     | `ContainerRunOptions`  | Caller-supplied value surfaced on `ValidatorContext.env`      |
| `valueFreeMessages`       | `ContainerRunOptions`  | Fail with messages that contain no input value (see [Message Placeholders](#message-placeholders)) |
| `signal`                  | `ContainerRunOptions`  | `AbortSignal`, checked between mounts and forwarded to `ctx.signal` |
| `parallel`                | `ContainerRunOptions`  | Run mounts concurrently (forwarded into nested containers)        |
| `cache`                   | `ContainerRunOptions`  | `IResultCache` for per-mount result memoization (see [Result Caching](#result-caching)) |
| `group`                   | `ContainerRunOptions`  | Active group (only matching mounts run; `'*'` runs everything)    |
| `flat`                    | `ContainerRunOptions`  | When `true`, the output is a dotted-key map instead of nested     |
| `path`                    | `ContainerRunOptions`  | Used internally when nesting; rarely set by hand                  |
| `group` (mount)           | `MountOptions`         | Group(s) this mount belongs to (`string \| string[]`)             |
| `optional`                | `MountOptions`         | Skip this mount when value is "optional"                          |
| `optionalValue`           | `MountOptions`, `ContainerRunOptions`, `ContainerOptions` | What counts as optional. Precedence: mount > run > container > core (`'undefined'`). Single atom or array of atoms. |
| `optionalInclude`         | `MountOptions`         | Copy optional value into the output instead of dropping it        |
| `optionalAs`              | `MountOptions`, `ContainerRunOptions`, `ContainerOptions` | Canonical value written to the output when the mount is optional. Implies include; wins over `optionalInclude`. Precedence: mount > run > container. Presence-not-value activation (so `{ optionalAs: undefined }` is a meaningful directive). |

### defineSchema

```typescript
function defineSchema<C = unknown>(): IBuilder<{}, C>;
```

See [Builder API](#builder-api-compile-time-typing). Each `.mount(...)` call returns a new builder with the accumulated shape; `.build()` materializes a `Container<T, C>`.

### Issue Helpers

The issue model itself (`defineIssueItem`, `defineIssueGroup`, `prefixIssuePath`, `flattenIssueItems` / `flattenIssueGroups`, `formatIssue`, `IssueCode`) is exported by [`@ebec/core`](https://github.com/tada5hi/ebec), not by `validup`; see [Issues & Errors](#issues--errors). `validup` exports the helpers that carry its own semantics:

| Export                | Purpose                                              |
|-----------------------|------------------------------------------------------|
| `createValidupError`  | Build a `ValidupError` carrying one `IssueItem` (sugar for the most common single-issue failure shape). Caller throws. |
| `errorToIssues(error, { code?, path? })` | Fold any thrown value into `Issue[]`: a `ValidupError`'s issues are returned as-is, an `Error` or any other value becomes one `IssueItem` with `code` (default `VALUE_INVALID`) and `path` |
| `buildOneOfFailedGroup(issues, { path?, message? })` | Wrap every branch's failures in the `IssueGroup` (code `ONE_OF_FAILED`) that `composeOneOf` and `oneOf` containers produce |
| `buildErrorMessageForAttribute(key)` / `buildErrorMessageForAttributes(keys)` | Default messages (`Property email is invalid`, `Properties a, b are invalid.`) |
| `stringifyPath(path)` | Render a `PropertyKey[]` as `'a.b[0].c'`             |
| `VALIDUP_ERROR_INSTANCE` | The `Symbol.for('validup/ValidupError')` marker `isValidupError` matches across package copies |
| `GroupKey`            | `WILDCARD = '*'`                                     |
| `withGroup(target, group)` | Run a mount target under a fixed group, whatever the run's group is; returns the kind it was given. See [Fixed Group](#fixed-group-withgroup) |
| `OptionalValue`       | `UNDEFINED` (default) / `NULL` / `EMPTY_STRING` / `ZERO` / `FALSE` / `NAN` / `FALSY` (each atom matches exactly one value; `FALSY` is the composite; arrays compose multiple atoms) |

### Validator Composition

```typescript
import { compose, composeOneOf, type ComposeOptions, type ComposeElement } from 'validup';

type ComposeElement<C = unknown> = MountTarget<C>; // ValidatorFn | Validator | IContainer | IBuilder

function compose<C = unknown>(
    elements: ComposeElement<C>[],
    options?: ComposeOptions,
): Validator<C>;

function composeOneOf<C = unknown>(
    elements: ComposeElement<C>[],
): Validator<C>;
```

Build a single `Validator` from many. Each element can be a bare `ValidatorFn<C>` function, a `Validator<C>` (what `defineValidator` and every adapter's `createValidator` return), an `IContainer<T, C>` instance or a builder (built when `compose` is called); the dispatcher picks the right call shape (containers receive the threaded value as their input, validators receive `ctx`). The strategy is picked via `options.oneOf`:

- **`oneOf: false`** (default): every element must pass. Stages thread their return value into the next so sanitize-then-validate patterns work; `options.bail` controls fail-fast (`true`, default) vs. collect-all (`false`).
- **`oneOf: true`**: branches run as alternatives in registration order; the first one to succeed wins, subsequent branches are not invoked, and the composed validator returns the winning branch's value. When every branch fails, the composed validator throws a `ValidupError` whose first issue is an `IssueGroup` with `code: IssueCode.ONE_OF_FAILED` carrying every branch's failures (each tagged with `data: { branch }`). `bail` is rejected at the type level under this mode: there's no chain to fail-fast over.

`composeOneOf([...])` is sugar for `compose([...], { oneOf: true })`.

The returned descriptor:
- follows the run mode: under `runSync()` every element runs synchronously (an element returning a promise, or a container without `runSync`, throws `RunSyncViolationError`); under `run()` each element is awaited.
- describes itself as `{ allOf: [...] }` (`compose`) or `{ anyOf: [...] }` (`composeOneOf`) when every element can describe itself, else `{}`. Element `$defs` are hoisted into the composed schema's own `$defs`.
- is `sideEffect: true` when any element is a container or a side-effecting descriptor.
- rejects, with a `TypeError` at `compose(...)` time, an element that is not a function, a descriptor, a container or a builder.

Call it directly with `compose([...]).run(ctx)`; the result is not a function.

```typescript
// sanitize-then-validate
container.mount('email', compose([trim(), isEmail(), isLength({ max: 254 })]));

// every broken rule surfaces in one pass
container.mount('password', compose([
    isLength({ min: 8 }),
    isAlphanumeric(),
    matches(/[0-9]/),
], { bail: false }));

// accept either an email or a phone number on the same field
container.mount('contact', composeOneOf([isEmail(), isMobilePhone()]));

// any-of with a container branch: accept a string-formatted contact
// OR a nested address object validated by its own container.
container.mount('contact', composeOneOf([
    isEmail(),
    isMobilePhone(),
    addressContainer,
]));
```

Threading notes:
- A stage that returns `undefined` is treated as a pass-through: the upstream value continues down the chain. Validators that DO want to explicitly clear the field must throw or return a sentinel.
- Container elements receive `ctx.value` as their `input` (normalised to `{}` for non-object values, matching how a nested container mounted directly handles a non-object mount value). They run through their public `run` / `runSync`, and their `path` / `group` / `context` / `signal` / `cache` / `optionalValue` / `optionalAs` / `parallel` flow from the threaded `ctx`, so issues from a container branch carry absolute paths from the outer mount (`composeOneOf` mounted at `foo` with a child schema's `street` field surfaces issues at `['foo', 'street']`).

### Collection Validators

```typescript
import { arrayOf, recordOf, type CollectionTarget } from 'validup';

type CollectionTarget<C = unknown, Out = unknown> = ValidatorFn<C, Out> | Validator<C, Out> | IContainer<any, C>;

function arrayOf<C, Out>(target: CollectionTarget<C, Out>): Validator<C, CollectionElement<Out>[]>;
function recordOf<C, Out>(target: CollectionTarget<C, Out>): Validator<C, Record<string, CollectionElement<Out>>>;
```

For a container target, `Out` is the container's `T`. `CollectionElement<Out>` is `Out`, or `unknown` when `Out` can be `undefined` (or `void`): an element whose target returns `undefined` keeps its input value, whose type is not known at that point. See [Collections](#collections).

### Validator Adapters

```typescript
import { defineValidatorAdapter } from 'validup';

function defineValidatorAdapter<C, In, R, Out>(options: {
    schema?: In | ((ctx: ValidatorContext<C>) => In); // required when In excludes undefined
    parse: (value: unknown, ctx: ValidatorContext<C>, schema: In) => R | Promise<R>;
    toIssues: (result: R, value: unknown) => Issue[] | undefined;
    output: (result: R, value: unknown) => Out;
    describe?: (schema: In, options: DescribeOptions) => JSONSchema;
    sideEffect?: boolean;
}): Validator<C, Out>;
```

Builds a `Validator` over an external validation library; `@validup/zod`, `@validup/standard-schema` and `@validup/validator-js` are built on it. The `schema` option is optional only for an adapter without one (`In` is `undefined`, e.g. a bare predicate). The kit resolves a `(ctx) => schema` factory per run, maps a synchronous `parse` result synchronously (so the validator works under `runSync`), raises `RunSyncViolationError` once for an async result under `runSync` without calling `parse` again, throws a `ValidupError` for a non-empty `toIssues` result, and sets `describe` only for a static `schema` (a throw describes it as `{}`). See [Writing your own adapter](https://validup.tada5hi.net/integrations/#writing-your-own).

### Type Guards

| Export                | Returns                                              |
|-----------------------|------------------------------------------------------|
| `isValidupError(e)`   | `e is ValidupError` (duck-typed across package copies) |
| `isError(e)`          | `e is Error & {[key: string]: any}`                  |
| `isContainer(x)`      | `x is IContainer` (duck-typed)                       |
| `isValidator(x)`      | `x is Validator` (`run` function, no `safeRun`)      |
| `isPathsStrictViolation(e)` | `e is PathsStrictViolationError` (duck-typed)  |
| `isResultCache(x)`    | `x is IResultCache` (duck-typed: `get` / `set` / `delete` / `clear`) |
| `isOptionalValue(value, optionalValue?)` | `boolean`: whether `value` counts as missing under an `OptionalValue` input (default `'undefined'`) |
| `isObject(x)`         | `x is Record<string, any>`                           |
| `hasOwnProperty(obj, key)` | `obj is X & Record<key, unknown>`               |

The issue guards (`isIssue`, `isIssueItem`, `isIssueGroup`) are exported by `@ebec/core`.

`resolveDefaults` and `resolvePathFilter` are also exported: they are the per-mount steps a container uses to forward `defaults` and `pathsToInclude` / `pathsToExclude` into a nested container, exposed for custom container implementations.

## Integrations

Use one of the official integration packages to bridge an existing validator library, framework, or UI runtime into validup:

| Package                                                                              | Connects                                                                       |
|--------------------------------------------------------------------------------------|--------------------------------------------------------------------------------|
| [`@validup/standard-schema`](https://npmjs.com/package/@validup/standard-schema)     | Any [Standard Schema](https://standardschema.dev) library: zod 3.24+, valibot, arktype, effect-schema, … |
| [`@validup/zod`](https://npmjs.com/package/@validup/zod)                             | [zod](https://zod.dev) schemas (vendor-specific issue mapping with `expected` / `received`) |
| [`@validup/validator-js`](https://npmjs.com/package/@validup/validator-js)           | [validator.js](https://github.com/validatorjs/validator.js) string validators: pre-baked factories per common rule, plus a generic `createValidator(fn, {...})` for the long tail |
| [`@validup/vue`](https://npmjs.com/package/@validup/vue)                             | [Vue 3](https://vuejs.org) composable for reactive client-side form state      |

## Stability

What's covered by semver:

- **Public exports**: everything re-exported from `validup`'s entry barrel (`Container`, `defineSchema`, `ValidupError`, `isValidupError`, `createValidupError`, `GroupKey`, `OptionalValue`, and the rest of `src/index.ts`). As of v2.0.0, the issue model itself (`Issue` / factories / guards, `IssueCode`, `formatIssue`, `flattenIssue*`, `prefixIssuePath`) is **not** part of this list; it is owned and versioned by [`@ebec/core`](https://github.com/tada5hi/ebec), not re-exported from `validup`.
- **`Container` runtime contract**: `run` / `runSync` / `run({ parallel: true })` / `safeRun` / `safeRunSync`, including their throw-contracts as documented on `IContainer` (`safeRun` throws only on abort).
- **`Issue` and `ValidupError` shape**: the discriminated union (`type: 'item' | 'group'`), `data`, `meta`, `code` widening to `IssueCode | (string & {})`.
- **Mount API**: variadic `mount(...)` argument forms listed in [Mounting](#mounting), typed by `MountTarget` and `MountOptions`. The internal mount records (and `Container`'s mount list, which is private) are not part of it.
- **`oneOf` aggregation shape**: `IssueCode.ONE_OF_FAILED` group wrapping per-branch sub-groups (see [oneOf Branches](#oneof-branches)).

Extension points:

- **`IssueCode` widening**: `IssueItem.code` accepts any `string & {}` so consumers can use project-specific codes without ceremony. Define your own const that spreads `IssueCode` for typed autocomplete on your codes (see [Issue Codes](#issue-codes)).
- **`ValidatorFn<C, Out>`**: `C` (context) and `Out` (return type) generics participate in builder inference; defaults stay `unknown`.
- **`IContainer`**: opt-in interface; integration packages can implement it to be mountable as a nested container.
- **`isContainer` / `isValidupError`**: duck-typed guards that tolerate package duplicates and cross-realm throws. Prefer these over `instanceof` at boundaries.

Internal (no semver guarantee):

- Anything not re-exported from `src/index.ts`, including private helpers (`mountStep`, `foldOutcome`, `finalizeOutput`, etc.) and the `RunSyncViolationError` class.
- Default English `Issue.message` strings: re-render via `formatIssue` and a `code → template` map if you depend on specific wording.

Deprecation policy: a removal lands in at least one minor release as a deprecation (JSDoc `@deprecated` + console warning where feasible) before the next major drops it.

## License

Made with 💚

Published under [Apache 2.0 License](./LICENSE).

[npm-version-src]: https://badge.fury.io/js/validup.svg
[npm-version-href]: https://npmjs.com/package/validup
[workflow-src]: https://github.com/tada5hi/validup/actions/workflows/main.yml/badge.svg
[workflow-href]: https://github.com/tada5hi/validup/actions/workflows/main.yml
[codeql-src]: https://github.com/tada5hi/validup/actions/workflows/codeql.yml/badge.svg
[codeql-href]: https://github.com/tada5hi/validup/actions/workflows/codeql.yml
[snyk-src]: https://snyk.io/test/github/tada5hi/validup/badge.svg
[snyk-href]: https://snyk.io/test/github/tada5hi/validup
[conventional-src]: https://img.shields.io/badge/Conventional%20Commits-1.0.0-%23FE5196?logo=conventionalcommits&logoColor=white
[conventional-href]: https://conventionalcommits.org
