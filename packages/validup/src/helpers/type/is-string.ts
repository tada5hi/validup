/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { IssueCode } from '@ebec/core';
import type { Validator } from '../../validator/types';
import { createValidupError } from '../create-error';
import type { IsStringOptions } from './types';

/**
 * Accept a string, optionally of a bounded length. Nothing is converted.
 *
 * @example
 *     container.mount('title', isString({ min: 1, max: 128 }));
 */
export function isString<C = unknown>(options: IsStringOptions = {}): Validator<C, string> {
    const {
        min,
        max,
        message,
        description,
    } = options;

    return {
        valueFreeMessages: true,
        run: ({ value }) => {
            if (typeof value !== 'string') {
                throw createValidupError(value, IssueCode.VALUE_INVALID, message ?? 'The value must be a string');
            }

            if (typeof min === 'number' && value.length < min) {
                throw createValidupError(value, IssueCode.MIN_LENGTH, message ?? `The minimum length allowed is ${min}`, { min });
            }

            if (typeof max === 'number' && value.length > max) {
                throw createValidupError(value, IssueCode.MAX_LENGTH, message ?? `The maximum length allowed is ${max}`, { max });
            }

            return value;
        },
        describe: () => ({
            type: 'string',
            ...(typeof min === 'number' && { minLength: min }),
            ...(typeof max === 'number' && { maxLength: max }),
            ...(description && { description }),
        }),
    };
}
