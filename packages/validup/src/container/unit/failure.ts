/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import { getPathValue } from 'pathtrace';
import { ValidupError } from '../../error/base';
import { isError, isValidupError } from '../../error/check';
import { errorToIssues } from '../../helpers/error-to-issues';
import { ISSUE_VALUE, copyIssue, hasIssueValue } from './issue-value';

const VALUE_PLACEHOLDER_REGEX = /\{\{\s*value\s*\}\}/;

function lacksValue(issue: Issue): boolean {
    if (issue.type === 'group') {
        return issue.issues.some((nested) => lacksValue(nested));
    }

    return !hasIssueValue(issue) &&
        // Text that quotes input can hold the placeholder by accident.
        issue.meta?.valueFree !== false &&
        typeof issue.message === 'string' &&
        VALUE_PLACEHOLDER_REGEX.test(issue.message);
}

function readValue(value: unknown, path: PropertyKey[]): unknown {
    if (path.length === 0) {
        return value;
    }

    try {
        return getPathValue(value, path);
    } catch {
        // A throwing getter must not replace the validator's issues.
        return undefined;
    }
}

function completeIssue(issue: Issue, value: unknown, valueFree?: boolean): Issue {
    const changes: Parameters<typeof copyIssue>[1] = {};

    if (valueFree) {
        // An explicit `valueFree: false` on the issue wins over the validator's flag.
        changes.meta = { valueFree: true, ...issue.meta };
    }

    if (issue.type === 'group') {
        (changes as { issues: Issue[] }).issues = issue.issues.map((nested) => completeIssue(nested, value, valueFree));
    } else if (lacksValue(issue)) {
        changes[ISSUE_VALUE] = readValue(value, issue.path);
    }

    return copyIssue(issue, changes);
}

/**
 * What a validator threw, completed with what only the runtime knows:
 *
 * - the refused value, for an issue whose message has a `{{value}}`
 *   placeholder and that has no `received`. It travels under a symbol the
 *   outermost run removes, so it never shows up on the issue.
 * - `meta.valueFree: true` on every issue of a validator with
 *   `valueFreeMessages: true`, unless the issue states the opposite. Text
 *   validup generates from the input or a thrown value (see
 *   `errorToIssues`) states it, because the validator's author never
 *   worded it.
 *
 * An error that needs neither is returned as it is. The caller lets
 * structural throws pass before asking.
 *
 * @param value the value the validator ran on; issue paths are relative to it.
 */
export function completeFailure(error: unknown, value: unknown, valueFree?: boolean): unknown {
    if (!valueFree && !isValidupError(error) && !isError(error) && typeof error !== 'string') {
        return error;
    }

    const issues = errorToIssues(error);
    const incomplete = issues.some((issue) => lacksValue(issue));

    if (!valueFree && !incomplete) {
        return error;
    }

    return new ValidupError(issues.map((issue) => completeIssue(issue, value, valueFree)));
}
