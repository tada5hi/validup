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
import { hasOwnProperty } from '../../utils';

const VALUE_PLACEHOLDER_REGEX = /\{\{\s*value\s*\}\}/;

/**
 * Set on an issue whose validator ran on no value, so an outer validator
 * does not fill in `received` from its own, different input. Enumerable, so
 * the spread copies made while re-pathing keep it; JSON drops it.
 */
const VALUE_MISSING = Symbol('validup.valueMissing');

function define(value: unknown): PropertyDescriptor {
    return {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
    };
}

function lacksReceived(issue: Issue): boolean {
    if (issue.type === 'group') {
        return issue.issues.some((nested) => lacksReceived(nested));
    }

    return typeof issue.received === 'undefined' &&
        !hasOwnProperty(issue, VALUE_MISSING) &&
        // Text that quotes input can hold the placeholder by accident.
        issue.meta?.valueFree !== false &&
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
    // Copy by descriptor, not by spread: the container-origin mark of
    // `helpers/invoke.ts` is non-enumerable and must survive the copy.
    const descriptors: PropertyDescriptorMap = { ...Object.getOwnPropertyDescriptors(issue) };

    if (valueFree) {
        // An explicit `valueFree: false` on the issue wins over the validator's flag.
        descriptors.meta = define({ valueFree: true, ...issue.meta });
    }

    if (issue.type === 'group') {
        descriptors.issues = define(issue.issues.map((nested) => completeIssue(nested, value, valueFree)));
    } else if (lacksReceived(issue)) {
        const received = readValue(value, issue.path);

        if (typeof received === 'undefined') {
            Object.defineProperty(descriptors, VALUE_MISSING, define(define(true)));
        } else {
            descriptors.received = define(received);
        }
    }

    return Object.defineProperties({}, descriptors) as Issue;
}

/**
 * What a validator threw, completed with what only the runtime knows:
 *
 * - `received` on an issue whose message has a `{{value}}` placeholder and
 *   that lacks it, so `formatIssueMessage` can fill it in. No other issue
 *   gets it: a value must not show up where nobody asked for it. An issue
 *   with `meta.valueFree: false` does not either.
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

    const incomplete = issues.some((issue) => lacksReceived(issue));

    if (!valueFree && !incomplete) {
        return error;
    }

    return new ValidupError(issues.map((issue) => completeIssue(issue, value, valueFree)));
}
