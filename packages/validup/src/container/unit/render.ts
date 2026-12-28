/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import { stringifyPath } from '../../helpers/path-stringify';
import { hasOwnProperty } from '../../utils';
import type { ContainerRunOptions } from '../types';
import { ISSUE_VALUE, copyIssue, readIssueValue } from './issue-value';

const PLACEHOLDER_REGEX = /\{\{([^{}]+)\}\}/g;
const VALUE_HIDDEN = '***';
const MESSAGE_GENERIC = 'Value is invalid';

/**
 * Set on the options a container hands to a nested one. Only the outermost
 * run renders messages: a nested one does not know the full path yet, and
 * its failures can be cached and replayed under other options. A registered
 * symbol, so a nested container of another copy of the package sees it.
 */
const NESTED_RUN = Symbol.for('validup.nestedRun');

export function markNestedRun<O extends ContainerRunOptions<any, any>>(options: O): O {
    return Object.assign(options, { [NESTED_RUN]: true });
}

function fillPlaceholders(issue: Issue, valueFree: boolean): { message: string, valueUsed: boolean } {
    const values: Record<string, unknown> = {
        ...(issue.type === 'item' ? { value: readIssueValue(issue) } : {}),
        ...(issue.path.length > 0 ? {
            key: String(issue.path[issue.path.length - 1]),
            path: stringifyPath(issue.path),
        } : {}),
        ...issue.data,
        ...(valueFree ? { value: VALUE_HIDDEN } : {}),
    };

    let valueUsed = false;

    // One pass with a callback: the values are raw input, so neither `$&`
    // nor braces in them may be interpreted.
    const message = issue.message.replace(PLACEHOLDER_REGEX, (placeholder, name: string) => {
        const key = name.trim();

        if (!hasOwnProperty(values, key) || typeof values[key] === 'undefined') {
            return placeholder;
        }

        try {
            const text = String(values[key]);

            valueUsed = valueUsed || key === 'value';

            return text;
        } catch {
            // An input object can lack a usable `toString`.
            return placeholder;
        }
    });

    return { message, valueUsed };
}

function renderIssue(issue: Issue, valueFree: boolean): Issue {
    const changes: Partial<Issue> = {};
    const marker = issue.meta?.valueFree;

    // A message that is no text cannot be rendered, but must not cost the
    // run its other issues.
    const isText = typeof issue.message === 'string';

    if (valueFree && (marker !== true || !isText)) {
        changes.message = MESSAGE_GENERIC;
        changes.meta = { ...issue.meta, valueFree: true };
    } else if (isText && marker !== false) {
        // `false` says the text quotes input, so braces in it are input.
        const { message, valueUsed } = fillPlaceholders(issue, valueFree);

        changes.message = message;

        if (valueUsed && !valueFree) {
            changes.meta = { ...issue.meta, valueFree: false };
        }
    }

    if (issue.type === 'group') {
        (changes as { issues: Issue[] }).issues = issue.issues.map((nested) => renderIssue(nested, valueFree));
    }

    const output = copyIssue(issue, changes);

    delete (output as { [ISSUE_VALUE]?: unknown })[ISSUE_VALUE];

    return output;
}

/**
 * The issues a run fails with, with finished messages:
 *
 * - `{{value}}` is the refused value, `{{key}}` the last path segment,
 *   `{{path}}` the whole path and `{{<name>}}` an entry of `issue.data`. A
 *   placeholder nothing fills stays as it is.
 * - Under `valueFreeMessages` no message contains an input value:
 *   `{{value}}` becomes `***`, and a message not marked with
 *   `meta.valueFree: true` becomes `Value is invalid`.
 * - Otherwise a message the value was filled into is marked
 *   `meta.valueFree: false`, since a promise made for the template does not
 *   hold for the text.
 *
 * A nested run returns its issues as they are; the outermost one renders.
 */
export function renderIssues(issues: Issue[], options: ContainerRunOptions<any, any>): Issue[] {
    if (hasOwnProperty(options, NESTED_RUN)) {
        return issues;
    }

    return issues.map((issue) => renderIssue(issue, !!options.valueFreeMessages));
}
