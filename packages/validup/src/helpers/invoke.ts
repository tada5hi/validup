/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import { IssueCode, defineIssueItem } from '@ebec/core';
import type { TwinBody } from 'twinop';
// Leaf modules, not the `../container` barrel: the barrel re-exports
// `container/module.ts`, which imports from `../helpers`.
import { isStructuralThrow } from '../container/structural-throw';
import type { Unit } from '../container/unit';
import { inheritRunOptions, invokeUnit, isContainerUnit } from '../container/unit';
import { ValidupError } from '../error/base';
import { isValidupError } from '../error/check';
import type { ValidatorContext } from '../validator/types';
import { buildErrorMessageForAttribute } from './error';
import { errorToIssues } from './error-to-issues';

/**
 * Internal module: shared element invocation for `compose` and the
 * collection combinators. Deliberately not re-exported from
 * `helpers/index.ts`.
 */

/**
 * Marks an issue raised by a container element. A container's issue tree
 * already carries its own per-mount `meta.optional` tagging, so the mount
 * that runs `arrayOf` / `recordOf` / `compose` must not deep-stamp it (the
 * "no inheritance" rule of a direct container mount). The mark is a
 * non-enumerable symbol property on copies made when the container throws,
 * so it stays out of the serialized issue shape and the container's own
 * issue objects stay unmarked. Copies made while re-pathing carry it
 * forward, at every depth, through {@link carryContainerOrigin}.
 */
const CONTAINER_ORIGIN = Symbol('validup.containerOrigin');

function markContainerOrigin(issue: Issue) {
    Object.defineProperty(issue, CONTAINER_ORIGIN, {
        value: true,
        enumerable: false,
        configurable: true,
    });
}

export function isContainerIssue(issue: Issue): boolean {
    return (issue as { [CONTAINER_ORIGIN]?: boolean })[CONTAINER_ORIGIN] === true;
}

/**
 * Copy an issue tree: a group's nested issues are copied too, so marking a
 * copy never marks an issue someone else holds.
 */
function copyIssue<I extends Issue>(issue: I): I {
    if (issue.type === 'group') {
        return { ...issue, issues: issue.issues.map((nested) => copyIssue(nested)) };
    }

    return { ...issue };
}

/**
 * Carry the container-origin mark from `source` onto `copy`, at every
 * depth: `prefixIssuePath` copies a group's nested issues too, and a mark
 * on a nested source issue (a container branch inside a `composeOneOf`
 * group, say) must survive on its nested copy. `copy` must have the same
 * tree shape as `source`, which `prefixIssuePath` and a shallow spread
 * both preserve.
 */
export function carryContainerOrigin<I extends Issue>(source: Issue, copy: I): I {
    if (isContainerIssue(source)) {
        markContainerOrigin(copy);
    }

    if (
        source !== copy &&
        source.type === 'group' &&
        copy.type === 'group' &&
        source.issues !== copy.issues
    ) {
        for (let i = 0; i < copy.issues.length; i++) {
            carryContainerOrigin(source.issues[i], copy.issues[i]);
        }
    }

    return copy;
}

function describeLocation(ctx: ValidatorContext<any>): string {
    // `ctx.path` is absolute and already ends in the mount key.
    return (ctx.path ?? []).map(String).join('.') || '<root>';
}

/**
 * Invoke one element (a `compose` / `arrayOf` / `recordOf` unit) against
 * `ctx` as a twin body yielding a single `op`.
 *
 * A container element inherits the run options a direct mount inherits
 * (see `inheritRunOptions`), read from `ctx`. Filters, defaults,
 * `pathsStrict` and `flat` are not forwarded: the parent narrows those per
 * mount key, which an element has no equivalent of. Its issues are marked
 * as container-origin so the optional stamp is not inherited.
 */
export function* invokeElement<C>(
    unit: Unit<C>,
    ctx: ValidatorContext<C>,
): TwinBody<unknown> {
    const location = describeLocation(ctx);

    if (!isContainerUnit(unit)) {
        return yield* invokeUnit(unit, ctx, {}, `element at "${location}"`);
    }

    try {
        return yield* invokeUnit(
            unit,
            ctx,
            inheritRunOptions(ctx, ctx.path),
            `container element at "${location}"`,
        );
    } catch (e) {
        if (!isStructuralThrow(e, ctx.signal) && isValidupError(e)) {
            const issues = e.issues.map((issue) => {
                const copy = carryContainerOrigin(issue, copyIssue(issue));

                markContainerOrigin(copy);

                return copy;
            });

            throw new ValidupError(issues);
        }

        throw e;
    }
}

/**
 * The issues a failed element contributes to an aggregate: `errorToIssues`,
 * except that a failure carrying no issues (a bare `new ValidupError()`)
 * becomes one `VALUE_INVALID` item at `path: []`. An aggregate that only
 * counted issues would otherwise read the failed element as a success.
 * `key` names the element in that item's message.
 */
export function elementFailureIssues(error: unknown, key: string): Issue[] {
    const issues = errorToIssues(error);

    if (issues.length > 0) {
        return issues;
    }

    return [defineIssueItem({
        code: IssueCode.VALUE_INVALID,
        message: key ? buildErrorMessageForAttribute(key) : 'Value is invalid',
        path: [],
        // `key` can end in a key of the input (`recordOf`).
        meta: { valueFree: false },
    })];
}
