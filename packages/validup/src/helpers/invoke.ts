/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { TwinBody } from 'twinop';
import { op } from 'twinop';
// Leaf modules, not the `../container` barrel: the barrel re-exports
// `container/module.ts`, which imports from `../helpers`.
import { isContainer } from '../container/check';
import { RunSyncViolationError } from '../container/run-sync-violation';
import type { IContainer } from '../container/types';
import { isObject } from '../utils';
import { isValidatorDescriptor } from '../validator/check';
import type { Validator, ValidatorContext } from '../validator/types';
import type { ComposeElement } from './types';

/**
 * Internal module: shared element invocation for `compose` and the
 * collection combinators. Deliberately not re-exported from
 * `helpers/index.ts`.
 */

function isThenable(input: unknown): input is PromiseLike<unknown> {
    return isObject(input) &&
        typeof (input as { then?: unknown }).then === 'function';
}

function describeLocation(ctx: ValidatorContext<any>): string {
    return [...ctx.path.map(String), ctx.key].filter(Boolean).join('.') || '<root>';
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

        return yield* op<unknown>(
            () => container.run(input, options),
            () => {
                if (typeof container.runSync !== 'function') {
                    throw new RunSyncViolationError(`runSync: container element at "${describeLocation(ctx)}" does not implement runSync`);
                }

                return container.runSync(input, options);
            },
        );
    }

    const call = isValidatorDescriptor<C>(element) ?
        (input: ValidatorContext<C>) => element.run(input) :
        (element as Validator<C>);

    return yield* op<unknown>(
        () => call(ctx),
        () => {
            const outcome = call(ctx);

            if (isThenable(outcome)) {
                // Abandoned here, so own its rejection: a later rejection
                // must not surface as an unhandled rejection.
                Promise.resolve(outcome).catch(() => { /* ownership only */ });

                throw new RunSyncViolationError(`runSync: element at "${describeLocation(ctx)}" returned a Promise`);
            }

            return outcome;
        },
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
