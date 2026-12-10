/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import { IssueCode, defineIssueItem } from '@ebec/core';
import type { TwinBody } from 'twinop';
import { op } from 'twinop';
// Leaf modules, not the `../container` barrel: the barrel re-exports
// `container/module.ts`, which imports from `../helpers`.
import { isContainer } from '../container/check';
import { RunSyncViolationError, assertSyncOutcome } from '../container/run-sync-violation';
import { isStructuralThrow } from '../container/structural-throw';
import type { IContainer } from '../container/types';
import { ValidupError } from '../error/base';
import { isValidupError } from '../error/check';
import { isObject } from '../utils';
import { isValidatorDescriptor } from '../validator/check';
import type { Validator, ValidatorContext } from '../validator/types';
import { buildErrorMessageForAttribute } from './error';
import { errorToIssues } from './error-to-issues';
import type { ComposeElement } from './types';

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
    return ctx.path.map(String).join('.') || '<root>';
}

/**
 * Invoke one element against `ctx` as a twin body yielding a single `op`.
 *
 * - A container receives `ctx.value` as its input (normalised to `{}` for a
 *   non-object value, as `Container.run` does for a nested container) and
 *   the run options `path`, `group`, `context`, `signal` and `cache` from
 *   `ctx`. The async side calls `run`; the sync side calls `runSync` and
 *   throws `RunSyncViolationError` when the container lacks it.
 * - A descriptor's `run` or a bare validator receives `ctx` itself. The
 *   sync side throws `RunSyncViolationError` on a thenable return, after
 *   taking ownership of its rejection.
 *
 * Other run-level options (`pathsToInclude`, `pathsToExclude`, `defaults`,
 * `parallel`) are not forwarded: the parent narrows them per mount key,
 * which an element has no equivalent of.
 */
export function* invokeElement<C>(
    element: ComposeElement<C>,
    ctx: ValidatorContext<C>,
): TwinBody<unknown> {
    if (isContainer(element)) {
        const container = element as IContainer<any, any>;
        const input = isObject(ctx.value) ? ctx.value : {};
        const options = {
            path: ctx.path,
            group: ctx.group,
            context: ctx.context,
            signal: ctx.signal,
            cache: ctx.cache,
        };

        try {
            return yield* op<unknown>(
                () => container.run(input, options),
                () => {
                    if (typeof container.runSync !== 'function') {
                        throw new RunSyncViolationError(`runSync: container element at "${describeLocation(ctx)}" does not implement runSync`);
                    }

                    return container.runSync(input, options);
                },
            );
        } catch (e) {
            // Cancellation and structural throws keep their identity.
            if (!isStructuralThrow(e, ctx.signal) && isValidupError(e)) {
                // Mark copies, not the thrown issues: the same issue objects
                // may be thrown again by a mount that is not a container.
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

    const call = isValidatorDescriptor<C>(element) ?
        (input: ValidatorContext<C>) => element.run(input) :
        (element as Validator<C>);

    return yield* op<unknown>(
        () => call(ctx),
        () => assertSyncOutcome(
            call(ctx),
            `runSync: element at "${describeLocation(ctx)}" returned a Promise`,
        ),
    );
}

/**
 * `true` when invoking the element is not a pure function of
 * `(value, context, group)`: a container (whose mounts may read anything)
 * or a descriptor declaring `sideEffect: true`. `undefined` otherwise.
 */
export function elementSideEffect(element: ComposeElement<any>): boolean | undefined {
    if (isContainer(element)) {
        return true;
    }

    if (isValidatorDescriptor(element) && element.sideEffect === true) {
        return true;
    }

    return undefined;
}

/**
 * Throw a `TypeError` unless `element` is something `invokeElement` can
 * run: a function, a `ValidatorDescriptor` or an `IContainer`. Called at
 * factory time, so a misconfigured `arrayOf` / `compose` fails where it is
 * built instead of reporting a per-element issue at run time (or passing
 * vacuously on an empty collection).
 */
export function assertElement(element: unknown, label: string): void {
    if (
        typeof element === 'function' ||
        isContainer(element) ||
        isValidatorDescriptor(element)
    ) {
        return;
    }

    const kind = element === null ? 'null' : typeof element;

    throw new TypeError(`${label} must be a validator function, a ValidatorDescriptor or a container, got ${kind}.`);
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
    })];
}
