/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue, IssueItem } from '@ebec/core';
import { hasOwnProperty } from '../../utils';

/**
 * Carries the refused value from the validator that failed to the run that
 * renders the `{{value}}` placeholder, which removes it again. Present with
 * `undefined` when the validator ran on no value, so an outer validator does
 * not fill it in from its own, different input. Enumerable, so the spread
 * copies made while re-pathing keep it. A registered symbol, so the outermost
 * run removes it even when another copy of the package set it.
 */
export const ISSUE_VALUE = Symbol.for('validup.issueValue');

type IssueWithValue = Issue & { [ISSUE_VALUE]?: unknown };

export function readIssueValue(issue: IssueItem): unknown {
    return typeof issue.received === 'undefined' ?
        (issue as IssueWithValue)[ISSUE_VALUE] :
        issue.received;
}

/**
 * Whether the value for `{{value}}` was already settled, by the validator
 * itself (`received`) or by an earlier look-up.
 */
export function hasIssueValue(issue: IssueItem): boolean {
    return typeof issue.received !== 'undefined' || hasOwnProperty(issue, ISSUE_VALUE);
}

/**
 * Copy an issue with changed properties. By own key, not by spread: the
 * container-origin mark of `helpers/invoke.ts` is non-enumerable and must
 * survive the copy, and a frozen issue must yield a writable one.
 */
export function copyIssue(issue: Issue, changes: Partial<Issue> & { [ISSUE_VALUE]?: unknown }): Issue {
    const output = Object.defineProperties({}, Object.fromEntries(
        Reflect.ownKeys(issue).map((key) => [key, {
            value: (issue as Record<PropertyKey, any>)[key],
            enumerable: Object.prototype.propertyIsEnumerable.call(issue, key),
            configurable: true,
            writable: true,
        }]),
    ));

    return Object.assign(output, changes) as Issue;
}
