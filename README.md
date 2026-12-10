<p align="center">
    <img src="./assets/logo.svg" alt="Validup" width="128" height="128" />
</p>

<h1 align="center">Validup</h1>

<p align="center">
    <b>A composable, path-based validation library for TypeScript.</b>
</p>

[![Master Workflow][workflow-src]][workflow-href]
[![CodeQL][codeql-src]][codeql-href]
[![Known Vulnerabilities][snyk-src]][snyk-href]
[![Conventional Commits][conventional-src]][conventional-href]

Mount validators and nested containers onto object paths, run them in groups, collect structured issues, and bridge to your favorite validator (zod, validator.js) or framework (Vue), all without decorators or schema DSLs.

## Core Philosophy

Most validation libraries make you choose between two extremes: a schema DSL that bakes in every rule, or a hand-rolled function that tangles parsing, validation, and transformation. Validup picks a different point: **mount any validator function onto any path of any input, compose containers, and let the runtime handle collections, error aggregation, and group filtering.** You bring the validators (or wrap an existing library via an integration package); validup orchestrates them.

**Table of Contents**

- [Packages](#packages)
- [Installation](#installation)
- [At a Glance](#at-a-glance)
- [Vue Forms](#vue-forms)
- [Why Validup](#why-validup)
- [Repository Layout](#repository-layout)
- [Development](#development)
- [Contributing](#contributing)
- [License](#license)

## Packages

This monorepo publishes one core library and four integration packages:

| Package                                                      | Version                                       | Description                                                              |
|--------------------------------------------------------------|-----------------------------------------------|--------------------------------------------------------------------------|
| [`validup`](./packages/validup)                              | [![npm][validup-npm-src]][validup-npm-href]   | Core: `Container`, `ValidatorFn`, `Issue`, `ValidupError`                  |
| [`@validup/standard-schema`](./packages/standard-schema)     | [![npm][ss-npm-src]][ss-npm-href]             | Bridge to any [Standard Schema](https://standardschema.dev) library (zod, valibot, arktype, …) |
| [`@validup/zod`](./packages/zod)                             | [![npm][zod-npm-src]][zod-npm-href]           | Bridge to [zod](https://zod.dev) schemas (vendor-specific issue mapping) |
| [`@validup/validator-js`](./packages/validator-js)           | [![npm][vjs-npm-src]][vjs-npm-href]           | Pre-baked factories for [validator.js](https://github.com/validatorjs/validator.js) (`isEmail()`, `isLength()`, …) + a generic wrap |
| [`@validup/vue`](./packages/vue)                             | [![npm][vue-npm-src]][vue-npm-href]           | [Vue 3](https://vuejs.org) form composable: vuelidate-shaped state, nested forms, async + caching |

## Installation

Install the core package:

```bash
npm install validup --save
```

Optionally add an integration:

```bash
npm install @validup/standard-schema --save           # Standard Schema (zod 3.24+, valibot, arktype, …)
npm install @validup/zod --save                       # zod-specific (richer issue mapping)
npm install @validup/validator-js validator --save    # validator.js string validators
npm install @validup/vue --save                       # Vue 3 forms
```

Upgrading from validup 2? See [Migrating to 3.0](https://validup.tada5hi.net/guide/migration-3).

## At a Glance

```typescript
import { Container, ValidupError } from 'validup';
import { createValidator } from '@validup/zod';
import { z } from 'zod';

const user = new Container<{ name: string; email: string; age: number }>();

user.mount('name', createValidator(z.string().min(2)));
user.mount('email', createValidator(z.string().email()));
user.mount('age', { optional: true }, createValidator(z.number().int().positive()));

try {
    const valid = await user.run({
        name: 'Peter',
        email: 'peter@example.com',
    });
    // valid is { name, email }; `age` was optional and omitted
} catch (error) {
    if (error instanceof ValidupError) {
        console.error(error.issues);
    }
}
```

## Vue Forms

The same containers drive client-side forms. [`@validup/vue`](./packages/vue) wraps any `Container` in a single composable, `useValidup`, and returns a [vuelidate](https://vuelidate-next.netlify.app/)-shaped state object: per-field `$model` / `$dirty` / `$errors`, form-level `$invalid` / `$pending`, and `$validate()` for submit. Pair it with [`@validup/zod`](./packages/zod) and the schemas you already run on the server validate every keystroke in the browser:

```vue
<script setup lang="ts">
import { reactive } from 'vue';
import { Container } from 'validup';
import { useValidup } from '@validup/vue';
import { createValidator } from '@validup/zod';
import { z } from 'zod';

const signup = new Container<{ email: string; password: string }>();
signup.mount('email',    createValidator(z.string().email()));
signup.mount('password', createValidator(z.string().min(12)));

const state = reactive({ email: '', password: '' });
const v = useValidup(signup, state, { debounce: 200 });

async function submit() {
    const result = await v.$validate();
    if (result.success) {
        await save(result.data);
    }
}
</script>

<template>
    <form @submit.prevent="submit">
        <input v-model="v.fields.email.$model" />
        <p v-if="v.fields.email.$errors[0]">{{ v.fields.email.$errors[0].message }}</p>

        <input v-model="v.fields.password.$model" type="password" />
        <p v-if="v.fields.password.$errors[0]">{{ v.fields.password.$errors[0].message }}</p>

        <button :disabled="v.$invalid || v.$pending">Sign up</button>
    </form>
</template>
```

What you get beyond the basics:

- **Async-aware**: every scheduled run owns an `AbortController`, so keystrokes cancel stale runs and `debounce` collapses bursts; `$validate()` deliberately runs without a signal so submit can't be aborted mid-flight.
- **Result caching**: a per-form `ResultCache` replays unchanged fields, so editing `name` never re-fires the async uniqueness check on `email`.
- **Nested forms**: child components register with their ancestor form via `provide` / `inject`; the parent reads them reactively through `$getResultsForChild` for live aggregation.
- **Server errors**: feed a `ValidupError` from your API back with `setExternalIssues()`; the issues land on the matching fields and clear as the user retypes.
- **Severity**: `getSeverity(field)` renders optional-mount failures as warnings instead of errors, so pristine forms stay friendly.

See the [`@validup/vue` README](./packages/vue), the [Vue docs page](https://validup.tada5hi.net/integrations/vue), and the runnable [`playground/vite-vue`](./playground/vite-vue) demo (basic, groups, nested, async, server errors, and severity routes).

## Why Validup

| Feature                  | What it gives you                                                                            |
|--------------------------|----------------------------------------------------------------------------------------------|
| 🧩 **Composable**        | Mount validators and nested `Container`s on any path. Stay flat or nest as deep as you like. |
| 🌐 **Universal**         | Pure JS: runs in Node.js, browsers, Deno, Bun, and edge runtimes.                            |
| 🎭 **Integration-ready** | First-class bridges to Standard Schema, zod, validator.js, and Vue. Trivial to add more. |
| 🛤️ **Path-based**        | Mount via dotted paths (`a.b.c`) or brackets (`foo[0]`).                                          |
| 📚 **Collections**       | `arrayOf()` / `recordOf()` validate every array element or record value, with indexed issue paths (`['items', 2, 'name']`). |
| 🚦 **Group-aware**       | Run different validations for `create` / `update` / custom groups from the same container.   |
| ❓ **Optional handling** | Per-mount control over `undefined` / `null` / falsy semantics.                                 |
| 📋 **Structured errors** | Discriminated `Issue` items and groups with code, path, message, expected, received.          |
| 🛡️ **Type-safe**         | `Container<T>` propagates the output shape; mount paths are checked against `T`. The opt-in `defineSchema()` builder accumulates `T` from the registered mounts so `run()`'s static return type matches what was registered. |
| 📐 **Self-describing**   | `container.describe()` returns a JSON Schema (draft 2020-12) of the intended input, composed from each validator's optional `describe()`, so forms and API contracts follow the rules. A validator without `describe()` contributes `{}`, so the schema can be looser than `run()` (see the [limitations](https://validup.tada5hi.net/guide/describe#what-the-schema-promises)). |
| ⚡ **Cache-aware**        | Opt-in per-mount result cache (`{ cache: new ResultCache() }`); `defineValidator({ sideEffect: true })` opts the rare cross-field / async validator out so per-keystroke runs reuse fresh results without re-firing slow checks. |

## Repository Layout

```
validup/
├── packages/
│   ├── validup/              # Core library
│   ├── standard-schema/      # @validup/standard-schema
│   ├── zod/                  # @validup/zod
│   ├── validator-js/         # @validup/validator-js
│   └── vue/                  # @validup/vue
├── docs/                     # VitePress site (private)
├── playground/
│   └── vite-vue/             # Vite + Vue 3 demo app (private, multi-route)
├── nx.json                   # Nx caching for build / lint / test
└── release-please-config.json
```

The five packages are managed as an [Nx](https://nx.dev) workspace under npm workspaces. Integration packages depend on `validup`; the core depends on [`@ebec/core`](https://github.com/tada5hi/ebec) (which owns the issue model), [`pathtrace`](https://github.com/tada5hi/pathtrace), [`smob`](https://github.com/tada5hi/smob) and [`twinop`](https://github.com/tada5hi/twinop). `docs/` and every `playground/*` workspace are private, excluded from release-please and `monoship`.

The `Issue` model (`Issue`, `IssueItem`, `IssueGroup`, `IssueCode`, the factories, guards, tree walks, `prefixIssuePath`, `formatIssue` and `interpolate`) is defined in **[`@ebec/core`](https://github.com/tada5hi/ebec)**. It lives outside this repo so other libraries can share the shape without taking on validup's runtime; issue trees then compose across libraries because both sides reference the same types.

The integration packages import those symbols **directly from `@ebec/core`** and declare it as a dependency. As of validup v2.0.0, `validup` no longer re-exports the model: `import { IssueCode } from 'validup'` no longer resolves; import from `@ebec/core` instead.

The Vite + Vue playground lives at [`playground/vite-vue`](./playground/vite-vue) and exercises `@validup/vue` end-to-end (basic form, groups, nested forms, async + debounce, server errors, severity). Run it with `npm run dev --workspace=@validup-playground/vite-vue`.

## Development

```bash
# Install workspace dependencies
npm install

# Build every package (Nx topological build)
npm run build

# Run all test suites
npm run test

# Typecheck the specs (packages that opt in)
npm run test:types

# Lint
npm run lint
npm run lint:fix
```

- **Node.js**: `>=24.0.0` (CI runs on 24)
- **Test runner**: [Vitest 4](https://vitest.dev)
- **Bundler**: [tsdown](https://tsdown.dev); ESM-only output (`dist/index.mjs` + `dist/index.d.mts`)
- **Lint**: ESLint v10 flat config
- **Releases**: managed by [release-please](https://github.com/googleapis/release-please) (one component per package); published via [`tada5hi/monoship`](https://github.com/tada5hi/monoship)

## Contributing

Issues and pull requests are welcome. Please follow [Conventional Commits](https://conventionalcommits.org); commit messages are linted via `commitlint`. CI runs install → build → lint → test on every PR.

For security vulnerabilities, please email contact@tada5hi.net rather than opening a public issue (see [SECURITY.md](./SECURITY.md)).

## License

Made with 💚

Published under [Apache 2.0 License](./LICENSE).

[workflow-src]: https://github.com/tada5hi/validup/actions/workflows/main.yml/badge.svg
[workflow-href]: https://github.com/tada5hi/validup/actions/workflows/main.yml
[codeql-src]: https://github.com/tada5hi/validup/actions/workflows/codeql.yml/badge.svg
[codeql-href]: https://github.com/tada5hi/validup/actions/workflows/codeql.yml
[snyk-src]: https://snyk.io/test/github/tada5hi/validup/badge.svg
[snyk-href]: https://snyk.io/test/github/tada5hi/validup
[conventional-src]: https://img.shields.io/badge/Conventional%20Commits-1.0.0-%23FE5196?logo=conventionalcommits&logoColor=white
[conventional-href]: https://conventionalcommits.org

[validup-npm-src]: https://badge.fury.io/js/validup.svg
[validup-npm-href]: https://npmjs.com/package/validup
[ss-npm-src]: https://badge.fury.io/js/@validup%2Fstandard-schema.svg
[ss-npm-href]: https://npmjs.com/package/@validup/standard-schema
[zod-npm-src]: https://badge.fury.io/js/@validup%2Fzod.svg
[zod-npm-href]: https://npmjs.com/package/@validup/zod
[vjs-npm-src]: https://badge.fury.io/js/@validup%2Fvalidator-js.svg
[vjs-npm-href]: https://npmjs.com/package/@validup/validator-js
[vue-npm-src]: https://badge.fury.io/js/@validup%2Fvue.svg
[vue-npm-href]: https://npmjs.com/package/@validup/vue
