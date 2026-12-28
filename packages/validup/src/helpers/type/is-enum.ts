/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { IssueCode } from '@ebec/core';
import type { Validator } from '../../validator/types';
import { createValidupError } from '../create-error';
import type { TypeValidatorOptions } from './types';

/**
 * Accept one of the listed values; the output is typed as their union.
 *
 * @example
 *     container.mount('status', isEnum(['open', 'resolved']));
 */
export function isEnum<const T extends string | number>(
    values: readonly T[],
    options: TypeValidatorOptions = {},
): Validator<any, T> {
    const { message, description } = options;
    const allowed = [...values];
    const [type, ...otherTypes] = new Set(allowed.map((value) => typeof value as 'string' | 'number'));
    const expected = allowed.map((value) => JSON.stringify(value)).join(', ');

    return {
        valueFreeMessages: true,
        run: ({ value }) => {
            if (!allowed.includes(value as T)) {
                throw createValidupError(value, IssueCode.VALUE_INVALID, message ?? `The value must be one of ${expected}`);
            }

            return value as T;
        },
        describe: () => ({
            ...(type && otherTypes.length === 0 && { type }),
            enum: [...allowed],
            ...(description && { description }),
        }),
    };
}
