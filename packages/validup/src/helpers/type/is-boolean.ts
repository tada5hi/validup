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

/** Accept `true` or `false`. Nothing is converted. */
export function isBoolean<C = unknown>(options: TypeValidatorOptions = {}): Validator<C, boolean> {
    const { message, description } = options;

    return {
        valueFreeMessages: true,
        run: ({ value }) => {
            if (typeof value !== 'boolean') {
                throw createValidupError(value, IssueCode.VALUE_INVALID, message ?? 'The value must be a boolean');
            }

            return value;
        },
        describe: () => ({ type: 'boolean', ...(description && { description }) }),
    };
}
