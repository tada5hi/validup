/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */


/**
 * Thrown by `Container.runSync` when a validator returns a Promise or a
 * nested container does not implement `runSync`. Marked separately from
 * generic `Error` so the per-mount catch can re-throw it instead of folding
 * it into the issue list (otherwise users would get "Property X is invalid"
 * instead of the structural diagnostic).
 *
 * Internal — not exported from the package barrel.
 */
export class RunSyncViolationError extends Error {
    override readonly name = 'RunSyncViolationError';
}

/**
 * Duck-typed check — robust against `instanceof` mismatches when a duplicate
 * copy of the package exists in the dependency tree, or when the throw
 * crosses a realm boundary. Mirrors the `isValidupError` pattern.
 */
export function isRunSyncViolation(e: unknown): e is RunSyncViolationError {
    if (e instanceof RunSyncViolationError) {
        return true;
    }

    return (
        typeof e === 'object' &&
        e !== null &&
        (e as { name?: unknown }).name === 'RunSyncViolationError'
    );
}

/**
 * Structural thenable probe.
 */
export function isThenable(input: unknown): input is PromiseLike<unknown> {
    // Arrays and functions can be thenables too, so not `isObject`.
    return (
        (typeof input === 'object' && input !== null) ||
        typeof input === 'function'
    ) &&
        typeof (input as { then?: unknown }).then === 'function';
}

/**
 * The sync side of a validator call: return `outcome` unless it is a
 * thenable. A thenable is abandoned here, so its rejection is owned first
 * (an async validator that rejects later must not surface as an unhandled
 * rejection, fatal under Node's default mode); then `RunSyncViolationError`
 * is thrown with `message`. `Promise.resolve` subscribes on a later tick, so
 * a `then` that throws becomes a handled rejection instead of replacing the
 * structural error.
 */
export function assertSyncOutcome<T>(outcome: T | PromiseLike<T>, message: string): T {
    if (isThenable(outcome)) {
        Promise.resolve(outcome).catch(() => { /* ownership only */ });

        throw new RunSyncViolationError(message);
    }

    return outcome as T;
}
