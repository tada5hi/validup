/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { flattenIssueItems } from '@ebec/core';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { IContainer } from '../container';
import type { JSONSchemaTarget } from '../describe';
import { formatIssueMessage } from '../helpers/format-issue-message';
import type { StandardProps } from './types';

/**
 * Whether a value can be read as keyed input: a plain object, a class
 * instance or an object without a prototype, but no array and no built-in
 * like `Date` or `Map`, whose content is not in its keys. A class with its
 * own `Symbol.toStringTag` counts as a built-in.
 */
function isKeyedObject(value: unknown): value is Record<string, any> {
    return Object.prototype.toString.call(value) === '[object Object]';
}

/**
 * A container as a Standard Schema, run and described without a group
 * (`withGroup` hands in a container that fixes one).
 *
 * - `validate` always returns a promise: whether a mount is asynchronous is
 *   only known by running it. A value that is no object is refused here,
 *   since `run()` reads one like an object without keys.
 * - `jsonSchema.input` is `describe()` and throws on a target it does not
 *   support, or when the container has no `describe()`. `jsonSchema.output`
 *   always throws: validators describe their input only.
 */
export function createStandardProps<T extends Record<string, any>>(
    container: IContainer<T, any>,
): StandardProps<T> {
    return {
        version: 1,
        vendor: 'validup',
        validate: async (value): Promise<StandardSchemaV1.Result<T>> => {
            if (!isKeyedObject(value)) {
                return { issues: [{ message: 'Value must be an object', path: [] }] };
            }

            const result = await container.safeRun(value as Partial<T>);

            if (result.success) {
                return { value: result.data };
            }

            const issues = flattenIssueItems(result.error.issues)
                // Rendered here: a foreign consumer cannot fill in placeholders.
                .map((issue) => ({ message: formatIssueMessage(issue), path: [...issue.path] }));

            // A foreign container may fail with an empty issue list.
            return { issues: issues.length > 0 ? issues : [{ message: result.error.message, path: [] }] };
        },
        jsonSchema: {
            input: ({ target }) => {
                if (!container.describe) {
                    throw new TypeError('The container does not implement describe().');
                }

                return container.describe({ target: target as JSONSchemaTarget });
            },
            output: () => {
                throw new TypeError('A container has no JSON Schema of its output, only of its input.');
            },
        },
    };
}
