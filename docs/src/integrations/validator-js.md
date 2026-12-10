# @validup/validator-js

Pre-baked factories for [validator.js](https://github.com/validatorjs/validator.js) string validators (`isEmail`, `isLength`, `isInt`, `isURL`, …) plus a generic `createValidator(fn, { code, message })` for the long tail. Each factory stamps the right `IssueCode` on failure with structured `data`, so consumer-side i18n catalogs (`@ilingo/validup`) can translate per code.

```bash
npm install @validup/validator-js validator validup --save
```

| Peer dependency | Supported versions |
|-----------------|--------------------|
| `validup`       | `^3.0.0`           |
| `validator`     | `^13.0.0`          |

## Quick Start

```typescript
import { Container } from 'validup';
import {
    isEmail,
    isLength,
    isInt,
    isURL,
    matches,
    equals,
} from '@validup/validator-js';

const container = new Container<{
    email: string;
    name: string;
    age: number;
    site: string;
    zip: string;
    password: string;
    confirm: string;
}>();

container.mount('email',   isEmail());
container.mount('name',    isLength({ min: 3, max: 50 }));
container.mount('age',     isInt({ min: 18, max: 120 }));
container.mount('site',    isURL({ require_protocol: true }));
container.mount('zip',     matches(/^\d{5}$/));
container.mount('confirm', equals('password')); // compares ctx.value against ctx.data.password
```

## Factories

Every factory takes a single flat options object: the validup-side `message` override sits alongside the validator.js options for that rule (`BaseFactoryOptions & validator.Is*Options`).

| Factory | Emits | `data` payload |
|---------|-------|------------------|
| `isEmail(opts?)` | `EMAIL` | - |
| `isURL(opts?)` | `URL` | - |
| `isUUID(opts?)` | `UUID` | - |
| `isIP(opts?)` | `IP_ADDRESS` | - |
| `isMACAddress(opts?)` | `MAC_ADDRESS` | - |
| `isDate(opts?)` | `DATE` | - |
| `isISO8601(opts?)` | `DATE` | - |
| `isJSON(opts?)` | `JSON` | - |
| `isBase64(opts?)` | `BASE64` | - |
| `isStrongPassword(opts?)` | `STRONG_PASSWORD` | `{ minLength?, minLowercase?, … }` |
| `isAlpha(opts?)` | `ALPHA` | - |
| `isAlphanumeric(opts?)` | `ALPHA_NUM` | - |
| `isNumeric(opts?)` | `NUMERIC` | - |
| `isDecimal(opts?)` | `DECIMAL` | - |
| `isInt(opts?)` | `INTEGER` *or* `MIN_VALUE` / `MAX_VALUE` | `{ min }` / `{ max }` on range failure |
| `isFloat(opts?)` | `DECIMAL` *or* `MIN_VALUE` / `MAX_VALUE` | `{ min }` / `{ max }` on range failure |
| `isLength(opts?)` | `MIN_LENGTH` *or* `MAX_LENGTH` (detects which bound failed) | `{ min }` / `{ max }` |
| `matches(pattern, opts?)` | `PATTERN` | `{ pattern: string }` |
| `equals(key, opts?)` | `SAME_AS` | `{ other: string }` |

`isInt` / `isFloat` / `isLength` distinguish type-failure vs. range-failure on output, so i18n catalogs can ship distinct messages ("must be between 18 and 120" ≠ "must be an integer").

`equals(key)` reads the comparison target from `ctx.data` at the `key` path (pathtrace), so `equals('password')` mounted on `confirm` compares against `ctx.data.password`. Pass `{ expectedValue: 'literal' }` to compare against a fixed string instead; `key` still supplies the `{ other }` label for i18n templates.

## Result caching

Every factory returns a validup `Validator`, so factories participate in the [result cache](/guide/caching) automatically; no opt-in flag required. All shipped factories are deterministic functions of `ctx.value`, so cached `(value, context, group)` snapshots replay without re-running validator.js.

**Exception: `equals(key)` without `expectedValue`.** When `expectedValue` is omitted the comparison target is read from `ctx.data[key]`, a sibling field the cache snapshot does NOT capture. The factory therefore stamps `sideEffect: true` automatically in that branch so the framework re-runs it on every invocation; otherwise a `passwordConfirm` mount would stay stale after `password` changes. When `expectedValue` IS supplied, `equals` is pure and participates in the cache like the rest.

```typescript
container.mount('confirm', equals('password'));                                // sideEffect: true (reads ctx.data)
container.mount('captcha', equals('captcha', { expectedValue: 'expected' })); // cache-eligible
```

The generic `createValidator(fn, options)` accepts an optional `sideEffect?: boolean` for the rare case where the wrapped predicate captures external state.

## Describing the input

Every validator carries a `describe()` schema for [`Container.describe()`](/guide/describe). Schemas are always `type: 'string'` (the runtime stringifies numbers and booleans first) and add only constraints the factory enforces:

| Factory | Schema |
|---------|--------|
| `isEmail()` | `format: 'email'` (plain string with `allow_display_name` or `require_display_name`) |
| `isUUID()` | `format: 'uuid'` |
| `isIP({ version })` | `format: 'ipv4'` for `4`, `'ipv6'` for `6`, plain string otherwise |
| `isLength({ min, max })` | `minLength` / `maxLength`, each only for a non-negative integer bound |
| `matches(re)` | `pattern: re.source`, only when the RegExp has no flags (or the string form has no `modifiers`) and the source compiles in Unicode mode |
| `isAlpha()` / `isAlphanumeric()` | `pattern` for the default `en-US` locale without `ignore` |
| everything else | `{ type: 'string' }` |

`isURL`, `isInt`, `isFloat`, `isNumeric`, `isDecimal`, `isDate` and `isISO8601` are plain strings on purpose: validator.js accepts shapes (a URL without a protocol, `1e5`, partial dates) that the matching JSON Schema `format` or `pattern` would reject. `isEmail` defaults accept UTF-8 local parts (`josé@example.com`) that `format: 'email'` (ASCII) rejects, so that schema is stricter than the runtime there. `isLength` counts code points for `minLength` / `maxLength`, while validator.js also discounts presentation sequences, so the schema can be looser for emoji such as `❤️`. `matches` emits the RegExp source verbatim, and some validators (ajv) compile `pattern` with the `u` flag, so a source that is not valid in Unicode mode (such as `/^\-$/`) is described as a plain string instead. The `format: 'ipv6'` schema is stricter than validator.js, which also accepts zone ids (`fe80::1%eth0`). Pass `schema` to `createValidator` to supply your own JSON Schema (`describe()` returns a fresh copy per call):

```typescript
createValidator(validator.isCreditCard, {
    code: 'credit_card',
    message: 'Invalid card',
    schema: { type: 'string', pattern: '^[0-9 -]+$' },
});
```

## Generic wrap: `createValidator`

<!-- verify: adapter kit -->
Every factory, and the generic `createValidator`, is built on validup's [`defineValidatorAdapter`](/integrations/#writing-your-own): the predicate runs synchronously, so each factory works under `runSync()`. The factory signatures are unchanged.

For validators not pre-baked (`isCreditCard`, `isJWT`, `isMobilePhone`, `isPostalCode`, …):

```typescript
import validator from 'validator';
import { createValidator } from '@validup/validator-js';

container.mount('card', createValidator(validator.isCreditCard, {
    code: 'credit_card',
    message: 'Invalid credit card number',
}));
```

Accepts any `(value: string, ...args: any[]) => boolean` predicate. Takes `{ code, message, data? }`. Throws a `ValidupError` carrying a single `IssueItem` on failure.

## Composing factories

For fields that need multiple checks, use validup's `compose` helper. It accepts the factories' descriptors directly, works under `runSync()`, and is itself a descriptor (call `.run(ctx)` to invoke it by hand):

```typescript
import { compose } from 'validup';
import {
    isAlphanumeric,
    isEmail,
    isLength,
    matches,
} from '@validup/validator-js';

// Fail-fast (default): first failure stops the chain, output threads through.
container.mount('email', compose([isEmail(), isLength({ max: 254 })]));

// Collect-all: every rule runs against ctx.value; failures aggregate.
container.mount('password', compose([
    isLength({ min: 8 }),
    isAlphanumeric(),
    matches(/[0-9]/),
], { bail: false }));
```

## License

Apache-2.0 © Peter Placzek
