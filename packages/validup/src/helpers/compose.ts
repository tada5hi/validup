/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import type { TwinBody } from 'twinop';
import { runTwinAsync, runTwinSync } from 'twinop';
// Leaf modules, not the `../container` / `../describe` barrels: the
// container barrel re-exports `container/module.ts`, which imports from
// `../helpers`.
import { isStructuralThrow } from '../container/structural-throw';
import { createHoistScope, describeTarget, hoistDefs } from '../describe/helpers';
import type { DescribeOptions, JSONSchema } from '../describe/types';
import { ValidupError } from '../error';
import type { ValidatorContext, ValidatorDescriptor } from '../validator/types';
import { errorToIssues } from './error-to-issues';
import {
    assertElement,
    carryContainerOrigin,
    elementFailureIssues,
    elementSideEffect,
    invokeElement,
} from './invoke';
import { buildOneOfFailedGroup } from './one-of-failed';

import type { ComposeElement, ComposeOptions } from './types';

/**
 * Compose multiple elements into a single `ValidatorDescriptor`.
 *
 * Default (`oneOf: false`): elements run in order; each stage's
 * return value feeds the next as `ctx.value`. A stage that returns
 * `undefined` is treated as a pass-through (upstream value continues
 * down the chain), so pure checks that don't re-emit `ctx.value`
 * compose cleanly with transformers. `bail: true` (default) stops at
 * the first failure; `bail: false` collects every failure into a
 * single `ValidupError`.
 *
 * `oneOf: true`: branches run as alternatives in registration order;
 * the first branch to succeed wins and subsequent branches are not
 * invoked. When every branch fails, the composed validator throws a
 * `ValidupError` whose first issue is an `IssueGroup` with
 * `code: IssueCode.ONE_OF_FAILED` carrying every branch's failures.
 *
 * Elements are bare `Validator<C>` functions, `ValidatorDescriptor`s or
 * `IContainer`s (see `invokeElement`). Containers participate with the
 * same transform-or-throw contract; their output replaces the threaded
 * value in the all-strategy chain, and a successful container wins the
 * branch in `oneOf` mode.
 *
 * The result is a descriptor, not a function:
 *
 * - `run` follows `ctx.sync`: under `runSync` every element runs
 *   synchronously (an element returning a thenable raises the structural
 *   `RunSyncViolationError`); otherwise it returns a promise.
 * - `describe` is `{ allOf: [...] }` (or `{ anyOf: [...] }` for `oneOf`)
 *   when every element describes itself, else `{}`. Element `$defs` are
 *   hoisted into the composed schema's own `$defs`, so it stays resolvable
 *   on its own.
 * - `sideEffect` is `true` when any element is a container or a
 *   side-effecting descriptor.
 *
 * Call it directly as `compose(...).run(ctx)`.
 *
 * @example
 *     // Fail-fast (default): sanitize then validate
 *     container.mount('email', compose([
 *         trim(),
 *         isEmail(),
 *         isLength({ max: 254 }),
 *     ]));
 *
 *     // Collect-all: surface every broken rule for a richer error UI
 *     container.mount('password', compose([
 *         isLength({ min: 8 }),
 *         isAlphanumeric(),
 *         matches(/[0-9]/),
 *     ], { bail: false }));
 *
 *     // Any-of with a container branch: accept a contact string OR a
 *     // nested address object validated by its own container.
 *     container.mount('contact', composeOneOf([
 *         isEmail(),
 *         isMobilePhone(),
 *         addressContainer,
 *     ]));
 *
 * Throws that aren't `ValidupError` / `Error` (raw strings, plain
 * objects, null) are synthesized into a single `IssueItem` so the
 * aggregate is never silently missing a contributing failure.
 */
export function compose<C = unknown>(
    elements: ComposeElement<C>[],
    options: ComposeOptions = {},
): ValidatorDescriptor<C> {
    if (!Array.isArray(elements)) {
        throw new TypeError('compose: elements must be an array.');
    }

    // One snapshot for validation, execution, `describe` and `sideEffect`:
    // a caller mutating its array afterwards must not change one without
    // the others.
    const snapshot = [...elements];

    snapshot.forEach((element, index) => assertElement(element, `compose: element ${index}`));

    if (options.oneOf === true) {
        return buildDescriptor(snapshot, (ctx) => composeAnyOfBody(snapshot, ctx), 'anyOf');
    }

    const bail = options.bail ?? true;

    return buildDescriptor(snapshot, (ctx) => composeAllBody(snapshot, ctx, bail), 'allOf');
}

/**
 * Sugar for `compose(elements, { oneOf: true })`. Reads more
 * naturally at the call site when the alternative semantic is the
 * intent, mirrors `Container`'s own `oneOf` option.
 */
export function composeOneOf<C = unknown>(
    elements: ComposeElement<C>[],
): ValidatorDescriptor<C> {
    return compose(elements, { oneOf: true });
}

function buildDescriptor<C>(
    elements: ComposeElement<C>[],
    body: (ctx: ValidatorContext<C>) => TwinBody<unknown>,
    keyword: 'allOf' | 'anyOf',
): ValidatorDescriptor<C> {
    const descriptor: ValidatorDescriptor<C> = {
        run: (ctx) => (ctx.sync ? runTwinSync(body(ctx)) : runTwinAsync(body(ctx))),
        describe: (describeOptions) => describeElements(elements, describeOptions, keyword),
    };

    const sideEffect = elements.some((element) => elementSideEffect(element) === true);

    if (sideEffect) {
        descriptor.sideEffect = true;
    }

    return descriptor;
}

/**
 * `{ [keyword]: [...] }` when every element describes itself, else `{}`
 * (an empty element list is `{}` for `allOf` and `{ not: {} }` for `anyOf`).
 * Each element's `$defs` are hoisted under an `${index}_` prefix into the
 * composed schema's own `$defs`, so the result resolves on its own and is
 * re-hoisted by whichever document nests it.
 */
function describeElements(
    elements: ComposeElement<any>[],
    options: DescribeOptions,
    keyword: 'allOf' | 'anyOf',
): JSONSchema {
    if (elements.length === 0) {
        // `allOf` / `anyOf` must be non-empty. An empty chain passes
        // anything; an empty any-of always fails.
        return keyword === 'anyOf' ? { not: {} } : {};
    }

    const scope = createHoistScope();
    const schemas: JSONSchema[] = [];

    for (const [index, element] of elements.entries()) {
        const schema = describeTarget(element, options);

        if (typeof schema === 'undefined') {
            return {};
        }

        schemas.push(hoistDefs(schema, scope, `${index}_`));
    }

    const output: JSONSchema = { [keyword]: schemas };

    if (Object.keys(scope.defs).length > 0) {
        output.$defs = scope.defs;
    }

    return output;
}

/**
 * The all-strategy chain as a twin body.
 */
function* composeAllBody<C>(
    elements: ComposeElement<C>[],
    ctx: ValidatorContext<C>,
    bail: boolean,
): TwinBody<unknown> {
    const issues: Issue[] = [];
    let { value } = ctx;

    for (const element of elements) {
        try {
            // Spread a fresh ctx per stage so the threaded value
            // doesn't leak back to the caller via the input
            // reference: callers that compose inside their own
            // validator can keep reading `ctx.value` after the
            // composed call returns without seeing the post-thread
            // mutation.
            const result = yield* invokeElement(element, { ...ctx, value });

            if (typeof result !== 'undefined') {
                value = result;
            }
        } catch (e) {
            // `bail` re-raises everything, so the structural check only
            // matters for the `{ bail: false }` opt-in, which otherwise
            // folds a cancelled run or a misconfigured graph into the
            // aggregate `ValidupError` alongside real validation issues,
            // leaving the caller unable to tell them apart.
            if (bail || isStructuralThrow(e, ctx.signal)) {
                throw e;
            }

            // Failing stage doesn't get to mutate the threaded
            // value: `value` keeps whatever the last successful
            // stage produced. The shared `errorToIssues` cascade keeps
            // the fold in lockstep with the any-of path; a failure with no
            // issues (an empty `ValidupError`) still contributes one, so
            // the chain cannot fail silently.
            for (const issue of elementFailureIssues(e, ctx.key)) {
                issues.push(issue);
            }
        }
    }

    if (issues.length > 0) {
        throw new ValidupError(issues);
    }

    return value;
}

/**
 * The any-of path as a twin body.
 *
 * Each branch sees the original `ctx.value` (no threading across
 * alternatives). The first defined return wins; an `undefined` return
 * from a successful branch falls back to `ctx.value` so the
 * pass-through rule stays symmetric with the all-strategy path.
 */
function* composeAnyOfBody<C>(
    elements: ComposeElement<C>[],
    ctx: ValidatorContext<C>,
): TwinBody<unknown> {
    const branchIssues: Issue[] = [];

    for (const [index, element] of elements.entries()) {
        // Pre-branch abort check: short-circuits cleanly before we
        // enter the per-branch try/catch, so aborts never get
        // rewritten into branch-failure issues.
        ctx.signal?.throwIfAborted();

        try {
            const result = yield* invokeElement(element, { ...ctx });

            return typeof result === 'undefined' ? ctx.value : result;
        } catch (e) {
            // Cancellations and structural graph violations surface
            // verbatim instead of being folded into a branch failure.
            // A container element raising `PathsStrictViolationError` or
            // `RunSyncViolationError` is not a branch that "didn't match";
            // it is a bug in the composition, and burying it under
            // `ONE_OF_FAILED` hides the one diagnostic that identifies it.
            if (isStructuralThrow(e, ctx.signal)) {
                throw e;
            }

            for (const issue of wrapBranchIssues(e, index)) {
                branchIssues.push(issue);
            }
        }
    }

    // Every branch (including the empty-branch-list case) failed.
    throw new ValidupError([buildOneOfFailedGroup(branchIssues)]);
}

/**
 * Normalize one branch's failure into `Issue[]` ready to merge into
 * the outer `ONE_OF_FAILED` group. Each issue is tagged with
 * `data: { branch: index }` so a tree-walking consumer can report
 * "branch N failed because ..." without needing to reconstruct
 * registration order. Spread issues are shallow-cloned before stamping
 * so the caller's `ValidupError.issues` is not mutated.
 */
function wrapBranchIssues(error: unknown, index: number): Issue[] {
    const stamp = <I extends Issue>(issue: I): I => {
        issue.data = { ...(issue.data ?? {}), branch: index };

        return issue;
    };

    return errorToIssues(error).map((issue) => carryContainerOrigin(issue, stamp({ ...issue })));
}

export type { ComposeElement, ComposeOptions };
