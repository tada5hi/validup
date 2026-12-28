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
import { isObject } from '../utils';
import type { StandardProps } from './types';

/**
 * A container as a Standard Schema, run and described without a group.
 *
 * - `validate` always returns a promise: whether a mount is asynchronous is
 *   only known by running it. A value that is no object is refused here,
 *   since `run()` reads one like an object without keys.
 * - `jsonSchema.input` is `describe()` and throws on a target it does not
 *   support. `jsonSchema.output` always throws: validators describe their
 *   input only.
 */
export function createStandardProps<T extends Record<string, any>>(
    container: IContainer<T, any> & Required<Pick<IContainer<T, any>, 'describe'>>,
): StandardProps<T> {
    return {
        version: 1,
        vendor: 'validup',
        validate: async (value): Promise<StandardSchemaV1.Result<T>> => {
            if (!isObject(value)) {
                return { issues: [{ message: 'Value must be an object', path: [] }] };
            }

            const result = await container.safeRun(value as Partial<T>);

            if (result.success) {
                return { value: result.data };
            }

            const issues = flattenIssueItems(result.error.issues)
                .map(({ message, path }) => ({ message, path: [...path] }));

            // A validator may fail with an empty issue list.
            return { issues: issues.length > 0 ? issues : [{ message: result.error.message, path: [] }] };
        },
        jsonSchema: {
            input: ({ target }) => container.describe({ target: target as JSONSchemaTarget }),
            output: () => {
                throw new TypeError('A container has no JSON Schema of its output, only of its input.');
            },
        },
    };
}
