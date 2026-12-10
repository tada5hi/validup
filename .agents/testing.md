# Testing

## Runner

- **Vitest 5** with the v8 coverage provider.
- Each package has its own `test/vitest.config.ts` — there is no root-level Vitest config. Run from the package directory or via `npm run test` (which delegates to `nx run-many -t test`).
- Every config sets `injectCjsGlobals: false`, so specs see no `require` / `module` / `exports` / `__dirname` / `__filename`, matching the ESM-only packages consumers install. Keep it when adding a package.
- `globals: true` is set in four of the five packages (`@validup/validator-js` omits it deliberately), but **specs must import `describe` / `it` / `expect` explicitly from `vitest` regardless**. Every spec in the repo does; don't lean on the globals.

## Layout

```
packages/<pkg>/test/
├── vitest.config.ts
├── unit/
│   └── *.spec.ts        # one spec per concern
├── data/                # shared fixtures (validup core only)
└── helpers/             # assertion helpers, not collected (validup core only)
```

Spec discovery (`test.include`): `test/unit/**/*.{test,spec}.{js,ts}`. New specs should live under `test/unit/` and end in `.spec.ts`. `test/data/` and `test/helpers/` sit outside that glob on purpose, so nothing in them is collected as a suite.

Specs reach package source via relative imports — `import { Container } from '../../src';` from inside `test/unit/`.

## Coverage Thresholds

All five packages use the same thresholds (`coverage.thresholds` in `vitest.config.ts`):

| Metric     | Threshold |
|------------|-----------|
| branches   | 59        |
| functions  | 77        |
| lines      | 73        |
| statements | 74        |

Run with `npm run test:coverage` inside the package. CI does **not** fail on coverage today (only `npm run test`), but lowering thresholds without justification is a smell.

## Cross-cutting test contracts

### Guard-ordering specs

Every mount target is classified by the internal `toUnit` / `isMountTarget` (`container/unit/module.ts`), shared by `Container.mount`, `Builder.build`, `compose`, `arrayOf` and `recordOf`. Several duck-typed predicates overlap on the same value, so the branch order is load-bearing. `mount-dispatch.spec.ts` and `mount-target.spec.ts` pin it:

- `toUnit` order is container (`run` + `safeRun`) > builder (`build` + `mount`) > `Validator` (`run`, no `safeRun`) > bare function. Container and builder genuinely overlap: every `Container` has `mount`, so a subclass defining `build()` is both, and the container must win. A builder whose `build()` does not return a container is a `TypeError`. Container and `Validator` are mutually exclusive by construction; the spec pins that negative check directly.
- `Container.mount` checks `isMountTarget` before the generic `isObject` MountOptions branch: every target except a bare function is an object too.
- A `compose` / `composeOneOf` result is a plain `Validator`, so it must take the validator branch and keep `describe` and `sideEffect` once mounted.

When adding a predicate to the chain, add its row here: a spec that only asserts "the happy shape works" will not catch a reorder.

### Type-level checks

Each package has **two** TypeScript configs: `tsconfig.build.json` (`src/**/*` only: what `npm run build:types` and therefore the published declarations read) and `tsconfig.json` (what `npx tsc --noEmit` and your editor read). Test coverage in these configs is explicit; keep each package’s `test:types` command wired to its test configuration. `validup` scopes `tsconfig.json` to `src/**` plus `test/types/**/*.ts` (compile-time-only assertions using `expectTypeOf`, not collected by vitest); validator-js and vue include all their specs.

**`test:types` runs in CI.** Root `npm run test:types` → `nx run-many -t test:types`, wired as its own step in the `tests` job of `.github/workflows/main.yml`.

When a type-level helper is load-bearing, assert what it resolves *to*, not only what it rejects.

### Run-mode parity

`run`, `runSync` and `run({ parallel: true })` drive one shared mount step (`Container.mountStep`), so a mount-resolution rule that holds for one must hold for all three. Assert that once via the helpers in `test/helpers/parity.ts` rather than hand-duplicating each `it()` per variant:

```ts
import { expectRunFailureParity, expectRunParity } from '../helpers/parity';

// success: all three run, outputs must be deeply equal
const output = await expectRunParity(container, input, options);

// the sequential chain-read (a mount reading an earlier mount's output for
// the same key) is the one documented asymmetry: opt the parallel leg out
await expectRunParity(container, input, options, { parallel: false });

// failure: all three must fail with deeply-equal issue trees
const issues = await expectRunFailureParity(container, input, options);
```

Parity specs need **synchronous** validators: `runSync` rejects any thenable return. Use `stringValidatorSync` from `test/data`, not the async `stringValidator`.

## Focused testing reference

Read [the focused testing reference](topics/testing-reference.md) for suite ownership, boundary-specific regressions and detailed type-test cases.

## Writing Tests

Specs import directly from the package source, not the built dist:

```ts
import { Container, type ValidatorFn } from '../../src';
```

- Use `expect.assertions(n)` when asserting in `catch` blocks (see `module.spec.ts`) — the codebase is consistent about this.
- Integration-package tests instantiate the foreign library inline (zod, validator.js); `vue` uses `@vue/test-utils` + `happy-dom`.
- **Prefer a DOM-free spec when the unit under test is DOM-free.** `@validup/vue` has two framework-free units, `helpers/projection.ts` and `helpers/severity.ts`, but only one DOM-free spec so far. `test/unit/projection.spec.ts` covers the projection layer with plain function calls against literal fixtures and adds a `// @vitest-environment node` docblock (matched anywhere in the file, so it sits below the copyright header) to opt out of the package-wide `happy-dom` env; it asserts `typeof globalThis.document === 'undefined'` so a framework dependency leaking back into the projection layer fails loudly. `test/unit/severity.spec.ts` drives `getSeverity` by direct call for its branch table but still `mount()`s a component for one end-to-end case, so it stays on `happy-dom` — converting it is an open opportunity, not a description of today. The mounted specs stay as integration nets; move a case down to a pure suite only when it exists purely to reach a pure branch.
- Coverage is collected only from `src/**/*.{ts,tsx,js,jsx}`.

### Assert the serialized shape, not just the read-back

`Container.finalizeOutput` expands its flat dotted output into a nested object with `setPathValue` whenever `flat` is false — the default. A path with numeric segments can therefore reconstruct as `{ items: { '0': [] } }`: the value lands on an array as a non-index property, which **reads back fine in memory but is dropped by `JSON.stringify` and `structuredClone`**, i.e. in any API response body.

A pathtrace bug of exactly that shape ([tada5hi/pathtrace#200](https://github.com/tada5hi/pathtrace/issues/200), fixed in 2.2.3) went unnoticed here for that reason: the specs of that era passed `{ flat: true }` (the branch that skips `setPathValue` entirely), and every fixture used object keys rather than array indices.

So when a spec covers output reconstruction, assert `JSON.parse(JSON.stringify(output))` (and `structuredClone` where it matters) rather than reading a property off the result. `output-shape.spec.ts` is the dedicated home for those cases.

Note also that flat keys keep pathtrace's bracket notation for indices (`items[0].name`, not `items.0.name`).
