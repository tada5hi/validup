/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { IssueCode } from '@ebec/core';
import type { Validator } from '../../validator/types';
import { createValidupError } from '../create-error';
import type { IsNumberOptions } from './types';

/**
 * Accept a finite number, optionally an integer or within bounds. Nothing
 * is converted: the string `'1'` is refused.
 *
 * @example
 *     container.mount('age', isNumber({ integer: true, min: 18 }));
 */
export function isNumber<C = unknown>(options: IsNumberOptions = {}): Validator<C, number> {
    const {
        integer,
        min,
        max,
        message,
        description,
    } = options;

    return {
        valueFreeMessages: true,
        run: ({ value }) => {
            if (integer && !Number.isSafeInteger(value)) {
                throw createValidupError(value, IssueCode.INTEGER, message ?? 'The value must be an integer');
            }

            if (typeof value !== 'number' || !Number.isFinite(value)) {
                throw createValidupError(value, IssueCode.NUMERIC, message ?? 'The value must be a number');
            }

            if (typeof min === 'number' && value < min) {
                throw createValidupError(value, IssueCode.MIN_VALUE, message ?? `The value must be greater than or equal to ${min}`, { min });
            }

            if (typeof max === 'number' && value > max) {
                throw createValidupError(value, IssueCode.MAX_VALUE, message ?? `The value must be less than or equal to ${max}`, { max });
            }

            return value;
        },
        describe: () => ({
            type: integer ? 'integer' : 'number',
            ...(typeof min === 'number' && { minimum: min }),
            ...(typeof max === 'number' && { maximum: max }),
            ...(description && { description }),
        }),
    };
}
