/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import { ValidupError } from '../../error/base';
import { errorToIssues } from '../../helpers/error-to-issues';

function define(value: unknown): PropertyDescriptor {
    return {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
    };
}

function markIssue(issue: Issue): Issue {
    // Copy by descriptor, not by spread: the container-origin mark of
    // `helpers/invoke.ts` is non-enumerable and must survive the copy.
    const descriptors: PropertyDescriptorMap = {
        ...Object.getOwnPropertyDescriptors(issue),
        // An explicit `valueFree: false` on the issue wins over the validator's flag.
        meta: define({ valueFree: true, ...issue.meta }),
    };

    if (issue.type === 'group') {
        descriptors.issues = define(issue.issues.map((nested) => markIssue(nested)));
    }

    return Object.defineProperties({}, descriptors) as Issue;
}

/**
 * What a validator with `valueFreeMessages: true` threw, as a `ValidupError`
 * with `meta.valueFree: true` on every issue that does not state the
 * opposite. Text validup generates from the input or a thrown value (see
 * `errorToIssues`) states it, because the validator's author never worded it.
 *
 * The caller lets structural throws pass before asking.
 */
export function markValueFree(error: unknown): ValidupError {
    return new ValidupError(errorToIssues(error).map((issue) => markIssue(issue)));
}
