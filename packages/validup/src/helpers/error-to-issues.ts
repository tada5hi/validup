/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isError, isValidupError } from '../error';
import { IssueCode, defineIssueItem } from '@ebec/core';
import type { Issue } from '@ebec/core';

import type { ErrorToIssuesOptions } from './types';

/**
 * Options for {@link errorToIssues}. Defaults match what the
 * orchestrating helpers (compose's collect-all catch, composeAnyOf's
 * branch-failure path) want out of the box.
 */

/**
 * The "given an unknown throw, produce `Issue[]`" cascade shared by
 * the validator-orchestrating helpers. The branching is identical
 * at each site — `ValidupError` fans out, `Error` becomes one item,
 * anything else gets a defensive stringify — so it lives here.
 *
 * - `ValidupError` → returns a fresh array containing each of its
 *   `issues` verbatim (callers can map/prefix after).
 * - `Error` → returns one `IssueItem` carrying the message + supplied
 *   code/path.
 * - Anything else (string, plain object, `null`, …) → returns one
 *   defensively-stringified `IssueItem` so the aggregate is never
 *   silently missing a contributing failure.
 *
 * Callers layer their own per-site concerns on top of the returned
 * issues: path prefixing, optional stamping, per-branch index
 * stamping, etc.
 */
export function errorToIssues(
    error: unknown,
    options: ErrorToIssuesOptions = {},
): Issue[] {
    const code = options.code ?? IssueCode.VALUE_INVALID;
    const path = options.path ?? [];

    if (isValidupError(error)) {
        return [...error.issues];
    }

    if (isError(error)) {
        return [defineIssueItem({
            path,
            code,
            message: error.message,
        })];
    }

    if (typeof error === 'string' && error.length > 0) {
        return [defineIssueItem({
            path,
            code,
            message: error,
        })];
    }

    return [defineIssueItem({
        path,
        code,
        message: `Non-Error throw: ${String(error)}`,
        // The text quotes the thrown value, which can hold the input.
        meta: { valueFree: false },
    })];
}
export type { ErrorToIssuesOptions };
