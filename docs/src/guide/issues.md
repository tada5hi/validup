# Issues & Errors

`Issue = IssueItem | IssueGroup` is the structured failure record validup produces. They're discriminated by `type`, recursive (groups can wrap groups), and carry a structured payload (`data`) so the message can be re-rendered later in another locale.

Every node carries an **absolute** path: a leaf three groups deep still reads `['user', 'contact', 'email']`, never a path relative to its parent. That's what lets [`flattenIssueItems`](#helpers) produce a directly indexable list without walking the tree to reassemble prefixes.

::: tip The issue model is its own package: import it from `@ebec/core`
`Issue`, `IssueItem`, `IssueGroup`, `IssueCode`, `IssueDataByCode`, the `defineIssue*` factories, the `isIssue*` guards, `flattenIssue*`, `prefixIssuePath`, `formatIssue` and `interpolate` are defined in [**`@ebec/core`**](https://github.com/tada5hi/ebec), a standalone package with zero dependencies and no `engines` floor.

They live outside validup so other libraries can share the shape without taking on validup's runtime, which means issue trees compose across libraries instead of needing a translation layer.

```bash
npm install @ebec/core --save
```

`validup` used to re-export the whole model, so `import { IssueCode } from 'validup'` kept working; **that re-export was removed in validup v2.0.0**. Import from `@ebec/core` instead. The examples on this page do. Every `@validup/*` integration package already depends on `@ebec/core` directly.
:::

## `IssueItem`

`IssueItem` is a discriminated union over three branches keyed on the vocabulary `code`. The `defineIssueItem` factory uses TypeScript overloads to enforce the right `data` shape per code at compile time:

```typescript
// Parameterized: `data` required and typed
type IssueItemTyped = {
    type: 'item';
    code: 'min_length';                  // (or another parameterized vocabulary code)
    data: { min: number };             // typed per `IssueDataByCode`
    path: PropertyKey[];
    message: string;
    received?: unknown;
    expected?: unknown;
    meta?: Record<string, unknown>;
};

// Bare: `data` must be absent
type IssueItemBare = {
    type: 'item';
    code: 'email';                       // (or another param-less vocabulary code)
    data?: undefined;
    path: PropertyKey[];
    message: string;
    /* …received / expected / meta… */
};

// Raw: ad-hoc string code, open `data`
type IssueItemRaw = {
    type: 'item';
    code: string & {};                   // anything outside the vocabulary
    data?: Record<string, unknown>;
    /* …same surrounding fields… */
};

type IssueItem = IssueItemTyped | IssueItemBare | IssueItemRaw;
```

Consumers usually don't write these out; narrow on `code` and TypeScript picks the right branch:

```typescript
import { IssueCode, isIssueItem, flattenIssueItems } from '@ebec/core';

for (const issue of flattenIssueItems(err.issues)) {
    if (issue.code === IssueCode.MIN_LENGTH) {
        // issue.data.min is typed as `number` after narrowing
        console.log(`min: ${issue.data?.min}`);
    }
}
```

## `IssueGroup`

```typescript
interface IssueGroup {
    type: 'group';
    code?: IssueCode | (string & {}); // e.g. IssueCode.ONE_OF_FAILED
    path: PropertyKey[];
    message: string;
    issues: Issue[]; // recursive
    data?: Record<string, unknown>;
    meta?: Record<string, unknown>;
}
```

## Constructing issues

Always use the factories; they set `type`, default the `code` to `VALUE_INVALID` when omitted, and gatekeep the `data` shape per code:

```typescript
import { defineIssueItem, defineIssueGroup, IssueCode } from '@ebec/core';

// Bare code: no data accepted (default fallback)
const fallback = defineIssueItem({
    path: ['email'],
    message: 'Invalid email address',
    received: 'not-an-email',
});

// Parameterized code: `data` required and typed
const tooShort = defineIssueItem({
    code: IssueCode.MIN_LENGTH,
    path: ['password'],
    message: 'Password must be at least 12 characters',
    data: { min: 12 },                  // type-checked against IssueDataByCode
});

// Ad-hoc string code: open `data`
const taken = defineIssueItem({
    code: 'email_taken',
    path: ['email'],
    message: 'Email already in use',
    data: { existingUserId: 'u_42' },
});

const group = defineIssueGroup({
    path: ['credentials'],
    message: 'Credentials are invalid',
    issues: [fallback, tooShort, taken],
});
```

The same gatekeep applies to the `createValidupError` sugar: `createValidupError(value, IssueCode.MIN_LENGTH, msg)` is a compile error (missing `{ min }`); `createValidupError(value, IssueCode.EMAIL, msg, { … })` is a compile error (EMAIL is bare).

## Message placeholders

::: v-pre
A message can name what it is about with `{{...}}` placeholders. `formatIssueMessage` fills them in, so whoever displays the message decides whether the value appears:
:::

```typescript
import { createValidupError, defineValidator, formatIssueMessage } from 'validup';

const isPort = defineValidator({
    valueFreeMessages: true,
    run: ({ value }) => {
        if ((value as number) > 65535) {
            throw createValidupError(value, 'port', '{{key}}: {{value}} is bigger than {{max}}', { max: 65535 });
        }

        return value;
    },
});

formatIssueMessage(issue);                             // 'port: 99999 is bigger than 65535'
formatIssueMessage(issue, { valueFree: true });        // 'port: *** is bigger than 65535'
formatIssueMessage(issue, { data: { key: 'Port' } });  // 'Port: 99999 is bigger than 65535'
```

::: v-pre
| Placeholder | Filled with |
|-------------|-------------|
| `{{value}}` | The refused value, `issue.received`. A message that uses it gets `received` from the runtime when the validator did not set it (except with `meta.valueFree: false`), so a plain `throw new Error('{{value}} is too big')` works. |
| `{{key}}`   | The last segment of `issue.path` |
| `{{path}}`  | The whole path, e.g. `user.tags[0]` |
| `{{max}}`, ... | The entry of that name in `issue.data` |
:::

`data` overrides any of them. A placeholder nothing fills stays as it is, and a message without placeholders is returned unchanged. So is one marked with `meta.valueFree: false`: its text quotes input, so braces in it are input too.

::: v-pre
With `valueFree: true` the result contains no input value (`issue.received`). `{{value}}` becomes `***` (or what `data.value` says), and a message that is not marked with `meta.valueFree: true` is replaced by `Value is invalid`, because its text may quote the value. An author who uses `{{value}}` therefore still sets `valueFreeMessages: true`. `{{key}}` and `{{path}}` are still filled in: under `recordOf` or `z.record` they can name a key of the input, so override them through `data` if keys are secret too.
:::

`issue.message` itself keeps the placeholders, so once a validator uses them, display its issues through `formatIssueMessage`. `formatIssue` from `@ebec/core` does not fill them in either. A container used as a Standard Schema (`~standard`) hands out filled-in messages, because its consumer cannot do it.

## `meta` conventions

`meta` is an open `Record<string, unknown>` because issues travel across package boundaries: integration adapters, frameworks, and apps each have provenance the core can't know about. To keep the bag focused, **library-owned `meta` keys are limited to provenance the consumer cannot reconstruct from `path` + container config.** Presentation tokens (e.g. severity) and reconstructible facts (e.g. the active `group`) don't qualify.

Three keys are library-owned today:

| Key             | Set by                                                          | What it means                                                                                       |
|-----------------|-----------------------------------------------------------------|-----------------------------------------------------------------------------------------------------|
| `optional?: true` | Core runtime, when the originating mount's `optional` declaration resolves truthy for the current value. `optional: true` always tags; `optional: false` and `undefined` never do; `optional: (v) => boolean` is invoked with the value and tags iff truthy (in practice always false at error time, since the validator would have been skipped otherwise). | The mount permits this field being skipped. Useful for downgrading UX severity (e.g. show a warning instead of an error when an optional field's content is invalid). |
| `external?: true` | Frameworks injecting server-side issues (e.g. `@validup/vue`'s `setExternalIssues`).        | Distinguishes server-supplied from validator-supplied so themes can render the distinction.        |
| `valueFree?: boolean` | The validator: on a single issue, or on all of them through [`valueFreeMessages: true`](/guide/validator#value-free-messages). `@validup/zod` sets it through its option of the same name. | `true` promises that `message` contains no input value, so it can be shown where values must not be. Absent or `false`: nothing is promised. |

### `meta.optional`: no inheritance

`meta.optional` reflects only the **most-local** mount's config. Inside a child container mounted as optional, the child's own mounts retain their own `optional` status independently:

```typescript
const role = new Container<{ name: string }>();
role.mount('name', stringValidator);                  // required inside Role

const user = new Container();
user.mount('role', { optional: true }, role);         // role itself is optional

await user.run({ role: { name: 42 } });               // throws ValidupError
// - issue at ['role']: type 'group', meta: { optional: true }   ← parent's optional config
// - leaf at ['role', 'name']: meta: undefined                   ← child's own mount was required
```

The rationale: "role is optional" means *you don't have to provide a role*. Once you do, the role's own required fields stay required. The wrapping group at `['role']` carries the parent's optional flag; the leaf at `['role', 'name']` does not, because its own mount declared no optional config.

The same rule holds for a container used as an element of [`arrayOf` / `recordOf`](/guide/collections) or [`compose`](/guide/validator#composing-validators-compose): `mount('addresses', { optional: true }, arrayOf(address))` leaves the required leaf at `['addresses', 0, 'street']` unmarked, exactly like a direct container mount. Issues the optional mount produces itself (the shape check, a non-container element or stage) carry the flag.

### `meta.valueFree`: what it covers

::: v-pre
`meta.valueFree: true` is a statement about `message` only. `received` and `data` may still hold the input, and `path` may contain keys of the input, so a consumer that serializes the whole issue has to drop those itself. A [`{{value}}` placeholder](#message-placeholders) keeps the promise, because the consumer decides what to fill in; an entry of `data` the message names must not hold input:
:::

```typescript
for (const issue of flattenIssueItems(error.issues)) {
    const text = formatIssueMessage(issue, { valueFree: true });

    console.error(`${issue.path.join('.')}: ${text}`);
}
```

The groups validup builds around the issues of a mount carry no marker, so read the leaves.

Apps and third-party validators may add their own `meta` keys (e.g. `meta.componentId: 'role-name-input'`); the open shape is intentional. Naming clashes are the responsibility of the producer.

## `ValidupError`

```typescript
class ValidupError extends BaseError {
    readonly code = 'VALIDUP_ERROR';
    readonly issues: Issue[];
    toJSON(): unknown;
}
```

`ValidupError` extends `@ebec/core`'s `BaseError`. It carries a `code`, an optional `cause`, the collected `issues`, and a `toJSON()` overridden to include `issues`. The `.message` is auto-built from issue paths, useful as a default human-readable summary.

## `isValidupError`

Use the duck-type guard rather than `instanceof`; it works across realm boundaries (e.g. multiple bundled copies of the package, or thrown from a worker):

```typescript
import { formatIssueMessage, isValidupError } from 'validup';

try {
    await container.run(data);
} catch (e) {
    if (isValidupError(e)) {
        for (const issue of e.issues) {
            console.error(issue.path.join('.'), '→', formatIssueMessage(issue));
        }
    }
}
```

The guard returns `true` for `e instanceof ValidupError`, for an error carrying the `ValidupError` `@instanceof` marker (a duplicate `validup` copy, or an error rehydrated from `toJSON()`), Any other error that carries an `@instanceof` chain belongs to a different class and is rejected, even when it carries valid `issues`: every `@ebec/core` `BaseError` can, so a permission or HTTP error with issues is not mistaken for a validation failure. Only an error without a chain, such as plain JSON, falls back to its shape: a non-empty `issues` array of valid issues counts, and so does an empty one on an error whose `code` is `'VALIDUP_ERROR'`. A bare empty `issues` array with any other code does not.

## Helpers

```typescript
import {
    isIssue, isIssueItem, isIssueGroup,
    flattenIssueItems, flattenIssueGroups,
    prefixIssuePath,
    formatIssue,
} from '@ebec/core';
import {
    buildErrorMessageForAttribute, buildErrorMessageForAttributes,
    buildOneOfFailedGroup,
    errorToIssues,
    formatIssueMessage,
    stringifyPath,
} from 'validup';
```

| Helper                     | Purpose                                                             |
|----------------------------|---------------------------------------------------------------------|
| `isIssue(x)`               | Discriminate any value                                              |
| `isIssueItem(x)`           | Narrow to `IssueItem`                                               |
| `isIssueGroup(x)`          | Narrow to `IssueGroup`                                              |
| `flattenIssueItems(issues)`| Recurse into groups, return only the leaf items                     |
| `flattenIssueGroups(issues)`| Recurse, return only the groups                                    |
| `prefixIssuePath(issue, prefix)` | Rebase an issue onto a parent path, recursing into groups     |
| `formatIssue(issue, templates?)` | Re-render `message` using `data` against your templates       |
| `buildErrorMessageForAttribute('email')` | `'Property email is invalid'`                             |
| `errorToIssues(error, { code?, path? })` | Fold any thrown value into `Issue[]`: a `ValidupError`'s issues as-is, anything else as one `IssueItem` |
| `buildOneOfFailedGroup(issues, { path?, message? })` | Wrap every branch's failures in a `ONE_OF_FAILED` group |
| `formatIssueMessage(issue, { valueFree?, data? })` | Fill in the [placeholders](#message-placeholders) of `issue.message` |
| `stringifyPath([...])`     | Render a `PropertyKey[]` as `'a.b[0].c'`                            |

`prefixIssuePath` is the one you need when writing a validator that runs its own nested validation and merges the result. The children come back with paths relative to the sub-structure, and every node has to be rebased so the tree keeps its absolute-path invariant, including inside groups, which is why the function recurses:

```typescript
// issues from validating `address` alone carry paths like ['street']
const rebased = childIssues.map((issue) => prefixIssuePath(issue, ['user', 'address']));
// → ['user', 'address', 'street'], at every depth
```

`Container` does this for you on nested container mounts; you only call it directly inside a hand-written validator.

## Issue code vocabulary

validup ships a vocabulary of well-known issue codes that adapter packages (`@validup/zod`, `@validup/validator-js`) map onto and that i18n catalogs (`@ilingo/validup`) translate from. The vocabulary tracks the common ground across vuelidate, zod, joi, and yup, enough that a translation catalog can ship one localized string per code instead of a generic "invalid value" fallback.

| Theme | Code | When | `data` |
|-------|------|------|----------|
| **Generic / structural** | `VALUE_INVALID` | Default for any `defineIssueItem(...)` without a code | - |
|                          | `ONE_OF_FAILED` | All branches of a `oneOf` container failed | - |
| **Presence**             | `REQUIRED` | Value is missing, `undefined`, `null`, or empty | - |
| **Type assertions**      | `ALPHA` | Value contains characters outside the alphabetical set | - |
|                          | `ALPHA_NUM` | Value contains characters outside the alphanumeric set | - |
|                          | `NUMERIC` | Value is not a number | - |
|                          | `INTEGER` | Value is not an integer | - |
|                          | `DECIMAL` | Value is not a decimal number | - |
| **Length**               | `MIN_LENGTH` | Value is shorter than the configured minimum | `{ min: number }` |
|                          | `MAX_LENGTH` | Value is longer than the configured maximum | `{ max: number }` |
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

Adapters are responsible for mapping foreign codes onto the vocabulary. When a foreign code has no direct match, the adapter falls back to `IssueCode.VALUE_INVALID` and the consumer-side template uses the eagerly-rendered English `issue.message`.

## Custom codes

`IssueItem.code` is widened to `IssueCode | (string & {})`, so any literal string works at runtime:

```typescript
defineIssueItem({ code: 'email_taken', path: ['email'], message: 'Already taken.' });
// → accepted; downstream code paths treat it like any other code
```

For typed autocomplete on project-specific codes, define your own const that spreads the shipped vocabulary:

```typescript
import { IssueCode } from '@ebec/core';

export const AppCode = {
    ...IssueCode,
    EMAIL_TAKEN: 'email_taken',
    RATE_LIMITED: 'rate_limited',
} as const;

export type AppCode = typeof AppCode[keyof typeof AppCode];

throw new ValidupError([
    defineIssueItem({
        code: AppCode.EMAIL_TAKEN,
        path: ['email'],
        message: 'Email already in use.',
    }),
]);
```

### Typed `data` for custom codes

`IssueDataByCode` is an `interface`, so consumers can augment it via TypeScript declaration merging; `defineIssueItem` / `createValidupError` then gatekeep the custom code the same way they do the built-ins:

```typescript
// Anywhere in your codebase (e.g. an ambient `app-types.d.ts`):
declare module '@ebec/core' {
    interface IssueDataByCode {
        email_taken: { existingUserId: string };
        rate_limited: { retryAfterMs: number };
    }
}

// At a producer call site:
defineIssueItem({
    code: 'email_taken',
    path: ['email'],
    message: 'Already in use',
    data: { existingUserId: 'u_42' },   // ✓ typed and required
});

defineIssueItem({
    code: 'email_taken',
    path: ['email'],
    message: 'Already in use',
    // @ts-expect-error: data required for a parameterized code
});
```

Augment only with codes you own; adding entries you don't control collides with future vocabulary expansions and other consumers' merges.

Target `'@ebec/core'`, since that is where `IssueDataByCode` is declared. Do **not** target `'validup'`: validup no longer re-exports the issue model, so an augmentation against `'validup'` compiles but silently creates a fresh, unrelated interface inside validup's own module scope. `ParameterizedIssueCode` in `@ebec/core` never sees your custom code, so `defineIssueItem` / `createValidupError` quietly fall back to the ad-hoc-string branch, where `data` is optional and untyped instead of gatekept. There is no compiler error to notice; the type-level gate just stops applying.
