/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import { hasOwnProperty } from '../utils';
import { stringifyPath } from './path-stringify';
import type { FormatIssueMessageOptions } from './types';

const PLACEHOLDER_REGEX = /\{\{([^{}]+)\}\}/g;

const VALUE_HIDDEN = '***';

/**
 * The message of an issue with its `{{name}}` placeholders filled in:
 *
 * - `{{value}}`: the refused value (`issue.received`)
 * - `{{key}}`: the last segment of `issue.path`
 * - `{{path}}`: the whole path, e.g. `user.tags[0]`
 * - `{{<name>}}`: any entry of `issue.data`, e.g. `{{max}}`
 *
 * A placeholder nothing fills stays as it is, and so does a message without
 * placeholders or one marked with `meta.valueFree: false`, whose text quotes
 * input.
 *
 * With `valueFree: true` the result contains no input value: `{{value}}`
 * becomes `***`, and a message that is not marked with
 * `meta.valueFree: true` is replaced by `Value is invalid`, because it may
 * quote the value in its text.
 *
 * @example
 * // message: '{{key}}: {{value}} is bigger than {{max}}', meta: { valueFree: true }
 * formatIssueMessage(issue);                        // 'port: 99999 is bigger than 65535'
 * formatIssueMessage(issue, { valueFree: true });   // 'port: *** is bigger than 65535'
 */
export function formatIssueMessage(issue: Issue, options: FormatIssueMessageOptions = {}): string {
    if (options.valueFree && issue.meta?.valueFree !== true) {
        return 'Value is invalid';
    }

    // The text quotes input, so braces in it are input and no placeholder.
    if (issue.meta?.valueFree === false) {
        return issue.message;
    }

    const values: Record<string, unknown> = {
        ...(issue.type === 'item' ? { value: issue.received } : {}),
        ...(issue.path.length > 0 ? {
            key: String(issue.path[issue.path.length - 1]),
            path: stringifyPath(issue.path),
        } : {}),
        ...issue.data,
        ...(options.valueFree ? { value: VALUE_HIDDEN } : {}),
        ...options.data,
    };

    return issue.message.replace(PLACEHOLDER_REGEX, (placeholder, name: string) => {
        const key = name.trim();

        if (!hasOwnProperty(values, key) || typeof values[key] === 'undefined') {
            return placeholder;
        }

        try {
            return String(values[key]);
        } catch {
            // An input object can lack a usable `toString`.
            return placeholder;
        }
    });
}
