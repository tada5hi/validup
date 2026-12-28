/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import { hasOwnProperty } from '../utils';
import { stringifyPath } from './path-stringify';

const PLACEHOLDER_REGEX = /\{\{([^{}]+)\}\}/g;

/**
 * The message of an issue with its `{{name}}` placeholders filled in:
 *
 * - `{{value}}`: the refused value (`issue.received`)
 * - `{{key}}`: the last segment of `issue.path`
 * - `{{path}}`: the whole path, e.g. `user.tags[0]`
 * - `{{<name>}}`: any entry of `issue.data`, e.g. `{{max}}`
 *
 * `data` overrides any of them, so `{ value: '<hidden>' }` renders the
 * message without the value and `{ key: 'Port' }` puts a label in place of
 * the key. A placeholder nothing fills stays as it is, and so does a
 * message without placeholders.
 *
 * @example
 * // message: '{{key}}: {{value}} is bigger than {{max}}'
 * formatIssueMessage(issue);                          // 'port: 99999 is bigger than 65535'
 * formatIssueMessage(issue, { value: '<hidden>' });   // 'port: <hidden> is bigger than 65535'
 */
export function formatIssueMessage(issue: Issue, data: Record<string, unknown> = {}): string {
    const values: Record<string, unknown> = {
        ...(issue.type === 'item' ? { value: issue.received } : {}),
        ...(issue.path.length > 0 ? {
            key: String(issue.path[issue.path.length - 1]),
            path: stringifyPath(issue.path),
        } : {}),
        ...issue.data,
        ...data,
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
