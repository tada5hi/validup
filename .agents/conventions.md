# Conventions

## Documentation surfaces

Three audiences read documentation in this repo. After any code, tooling, or API change, update every surface that mentions the changed thing — in the **same pass** as the code change, not as a follow-up.

| Surface                                        | Audience                | Update when …                                                                                                |
|------------------------------------------------|-------------------------|--------------------------------------------------------------------------------------------------------------|
| Root `README.md` + each `packages/*/README.md` | npm / GitHub readers    | Public API, exports, install, scripts, supported Node versions, integration list, dependency layers change.  |
| VitePress site under `docs/src/**`             | End users on the docs site | New / removed concepts, options, run modes, integrations; user-facing examples; signatures; cross-links.  |
| `AGENTS.md` + `.agents/{structure,architecture,testing,conventions}.md` (this file) | Future agents & human contributors | Repo layout, package roles, runtime behavior, testing setup, lint/format rules, release/CI mechanics change. |

When adding a new VitePress page, slot it into the sidebar in `docs/src/.vitepress/config.mts` and cross-link it from neighboring pages (the guide overview's "where to next" list, related-page `::: tip` blocks). When adding a new package or moving a module between packages, update `.agents/structure.md` and `.agents/architecture.md` so the dependency-layer diagram and per-package tables stay accurate. Stale docs are treated as a defect, not a separate task — verify all three surfaces before reporting the change as done.

## Prose Style

- **No em dashes (`—`) in prose.** Rewrite the sentence instead: put a colon before an explanation, set an aside off with commas or parentheses, or split the sentence in two. Never substitute a bare or spaced hyphen as punctuation.
- In tables, use `-` as the empty/none cell marker.
- In headings, replace an em dash with a colon and keep every word unchanged, so the generated anchor slug stays stable (slugs ignore punctuation but not words).
- The rule covers every reader-facing surface: the root and per-package READMEs, the VitePress site under `docs/src/**` (markdown, theme-component copy, and the site config's description strings), GitHub release notes, and issue/PR text. The agent docs (`AGENTS.md`, `.agents/*.md`) follow it for new and edited text; legacy occurrences there are rewritten when a section is touched anyway, not in bulk.
- Inside code fences, the rule applies to comments and display copy. Never change a string that mirrors real runtime output.
- Check before reporting a docs change as done: `grep -rn '—' README.md packages/*/README.md playground/*/README.md docs/src --include='*.md' --include='*.vue' --include='*.mts'` must come back empty.

## TypeScript

- Each package has a single `tsconfig.json` extending the root. The root extends `@tada5hi/tsconfig` and overrides:
  - `module: ESNext`, `moduleResolution: bundler`, `target: ES2022`
  - `experimentalDecorators` + `emitDecoratorMetadata`, `strictPropertyInitialization: false`
  - Strictness additions from the upstream config are intentionally relaxed: `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`, `noImplicitOverride` are all `false`.
  - `noEmit: true` and `allowImportingTsExtensions: true`.
- Source under `src/`, JS bundles + `.d.mts` declarations emit to `dist/` via tsdown. Never commit `dist/`.
- Build is split: `tsc --noEmit` typechecks; `tsdown` produces both `.mjs` and `.d.mts` from the same `src/index.ts` entry.

## Linting

`eslint.config.js` is an ESLint v10 flat config. It composes `@tada5hi/eslint-config` (which bundles javascript, stylistic, imports via `eslint-plugin-import-lite`, and unicorn rule sets) plus a small project override block:

- Ignored: `**/dist/**`, `**/*.d.ts`
- `NodeJS` is a declared global
- `@typescript-eslint/no-unused-vars`: off
- `@typescript-eslint/no-use-before-define`: off (forward references are common in container/issue modules)

Note: `import/no-cycle` is **not** available (`eslint-plugin-import-lite` ships only `first` / `newline-after-import` / `no-duplicates` / `no-mutable-exports`). If circular-import enforcement is needed back, install `eslint-plugin-import` separately.

Run: `npm run lint` (root, lints the whole workspace via flat config) or `npm run lint:fix`.

## Code Style

- **Indent**: 4 spaces, LF line endings, UTF-8, final newline (`.editorconfig`).
- **No raw control characters in source — write them as escapes.** A fixture string needing a NUL, a bell, or similar must use `\u0000` / `\x07`, never the literal byte. A single raw `0x00` makes `file(1)` report the file as `data` and makes **`grep` skip it**: `grep -r` prints `Binary file … matches` instead of the matching lines, and inside an `&&` chain the non-zero exit silently breaks the chain. Nothing in lint, `tsc`, or CI notices — the file just quietly drops out of every grep-based audit. This bit exactly once (a `validator-js` spec fixture, caught during the `008` pass) and nearly put a wrong fact into `testing.md`, because the verifying grep came back *empty* rather than *failing*. Check with `file src/**/*.ts test/**/*.ts` if a grep result looks implausibly empty.
- **Single quotes**, trailing commas, semicolons (inherited from the shared config).
- **`@stylistic/object-curly-newline`** from the shared config requires single-line braces for objects with fewer than 3 properties — `npm run lint:fix` handles this automatically.
- **Copyright header** on every `.ts` / `.tsx` / `.js` / `.jsx` / `.mjs` / `.cjs` file in the repo — this includes `src/`, `test/`, and build/test config files (`tsdown.config.ts`, `test/vitest.config.ts`, `eslint.config.js`, `commitlint.config.mjs`):
  ```ts
  /*
   * Copyright (c) <year>.
   * Author Peter Placzek (tada5hi)
   * For the full copyright and license information,
   * view the LICENSE file that was distributed with this source code.
   */
  ```
  New files must include this header. Update the year on substantive rewrites (existing files mix `2024`, `2025`, `2026`).
- **Index barrels**: every directory under `src/` has an `index.ts` re-exporting its members. Keep this pattern when adding modules: `src/index.ts` re-exports each subdir wholesale. Nine modules are deliberately excluded because they are internal plumbing, not API: `validup`'s `container/run-sync-violation.ts`, `container/structural-throw.ts`, the `container/unit/` folder, `cache/memo.ts`, the `describe/helpers/` folder, `helpers/invoke.ts` and `helpers/path-key.ts`, plus `@validup/vue`'s `helpers/collector.ts` and `helpers/projection.ts`. Don't "fix" them by adding a barrel line: a line in a re-exported barrel is a semver-protected public export. Specs reach these modules by direct path (`import { … } from '../../src/helpers/projection'`).
- **Imports**: prefer `import type { ... }` for type-only imports. The codebase is consistent about this (see `container/module.ts`).
- **Never hand-write a second run loop.** `run`, `runSync` and `run({ parallel: true })` drive one private twin generator, `Container.mountStep` (see [Architecture](topics/architecture-1.md#the-syncasync-twin-body-mountstep)). A new run option goes into the step, plus `inheritRunOptions` in `container/unit/module.ts` if nested containers inherit it, and gets a case in `test/unit/run-parity.spec.ts`.

## Commit Messages

- **Conventional Commits** enforced via `commitlint.config.mjs` extending `@tada5hi/commitlint-config`.
- Common types in this repo's history: `feat`, `fix`, `chore`, `chore(deps)`, `fix(deps)`.
- Scope is optional but used (e.g. `fix(deps)`, `feat: container safe-parse method`).
- Releases are managed by **release-please** — do not edit `CHANGELOG.md` by hand. Each package is a release-please component (`validup`, `validator-js`, `vue`, `zod`, `standard-schema`), and each computes its next version from the Conventional Commit types since its last release.
- **`release-as` is a one-shot override — remove it in the same PR that consumes it.** All five packages carried `"release-as": "1.0.0"` to force the coordinated 1.0.0 release, and it was left behind afterwards. A stale pin makes every subsequent run try to re-cut a version that is already published, so no further release can happen until it's removed. If you add one, delete it as soon as that release lands.
- Publishing is performed by [`tada5hi/monoship`](https://github.com/tada5hi/monoship) in the release workflow — it walks the workspace and publishes only packages whose version is missing from the registry. It authenticates through npm trusted publishing (`id-token: write`), without a token: run `npx monoship trust` for a new package before its first release.

## Branching & CI

- Tracked branches: `develop`, `master`, `next`, `beta`, `alpha`.
- `.github/workflows/main.yml` runs `install → build → (lint, tests)` on push/PR to those branches using the development runtime selected in AGENTS.md.
- `.github/workflows/release.yml` runs release-please on push to `master`; on a release commit it builds and invokes the `tada5hi/monoship@v2` action to publish.
- `.github/workflows/docs.yml` builds the VitePress site under `docs/` and deploys it to GitHub Pages on push to `master` (uses `peaceiris/actions-gh-pages@v4`, which pushes the built site to the `gh-pages` branch and writes a `CNAME` for `validup.tada5hi.net`; Pages source must be set to "Deploy from a branch" → `gh-pages` in repo settings).
- `.github/workflows/continuous-release.yml` runs `npx pkg-pr-new publish './packages/*'` on push to tracked branches and on PR open/synchronize to publish per-commit preview packages via the [pkg-pr-new GitHub App](https://github.com/apps/pkg-pr-new). The App must be installed on the repo for the publish step to authenticate; it comments PRs with the preview install URLs.
- CodeQL and snyk also gate the project (badges in `README.md`).

## Husky

`prepare: husky` (v9 syntax) runs on `npm install`. The `.husky/_/` stubs are present, but no project-level hooks (e.g. `.husky/pre-commit`) are committed at the moment. If you add hooks, place them at `.husky/<hook-name>` (not under `_/`).

## Adding a New Package

1. Create `packages/<name>/` mirroring an existing integration package: `src/{module,error,index}.ts`, `test/{vitest.config.ts,unit/}`, `package.json`, `tsconfig.json`, `tsdown.config.ts`.
2. `package.json` essentials: `"type": "module"`, `main: "dist/index.mjs"`, `types: "dist/index.d.mts"`, `exports` with `import` + `types`, `engines.node: ">=22.0.0"`, build/test scripts identical to other packages so `nx run-many` picks them up.
3. Register the package in `release-please-config.json` under `packages` with a unique `component` name.
4. Add an entry to `.release-please-manifest.json` with the initial version.
5. Re-export everything via `src/index.ts`.

## References
External project references live in .agents/references/. When looking up source code in a referenced project (e.g., vuelidate), always update the corresponding reference file with:

The source file path / function name in the external project
The corresponding Validup file path / function name
Any behavioral differences between the implementations
This builds a cumulative mapping over time so future work can quickly find corresponding code without re-searching.
