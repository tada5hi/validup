/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { defineValidatorAdapter } from 'validup';
import type { Validator, ValidupError } from 'validup';
import type { StringCheckOptions } from './types';

/**
 * Build a string representation suitable for validator.js. validator.js
 * functions expect strings; for numbers and booleans we use `String(...)`
 * so consumers can mount `isInt()` on a `number`-shaped field without
 * pre-stringifying.
 */
export function toValidatorString(value: unknown): string {
    if (typeof value === 'string') {
        return value;
    }

    if (typeof value === 'number' || typeof value === 'boolean') {
        return String(value);
    }

    if (value === null || value === undefined) {
        return '';
    }

    return String(value);
}

/**
 * The shared body of every validator.js validator: stringify the value,
 * run `check` synchronously (so the validator works under `runSync`), and
 * pass the value through unchanged on success. Internal plumbing, not
 * exported from the package barrel.
 */
export function defineStringCheck<C = unknown>(options: StringCheckOptions<C>): Validator<C> {
    return defineValidatorAdapter<C, undefined, ValidupError | undefined>({
        sideEffect: options.sideEffect,
        parse: (value, ctx) => options.check(toValidatorString(value), ctx),
        toIssues: (failure) => failure?.issues,
        output: (_failure, value) => value,
        describe: options.describe,
    });
}
