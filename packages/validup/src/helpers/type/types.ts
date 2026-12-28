/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

export type TypeValidatorOptions = {
    /** Replaces the default message of every failure. Must not contain input. */
    message?: string,
    /** Written into the JSON Schema `describe()` returns. */
    description?: string,
};

export type IsStringOptions = TypeValidatorOptions & {
    /** Shortest allowed length (inclusive). */
    min?: number,
    /** Longest allowed length (inclusive). */
    max?: number,
};

export type IsNumberOptions = TypeValidatorOptions & {
    /** Refuse numbers with a fraction, and integers beyond the safe range. */
    integer?: boolean,
    /** Smallest allowed value (inclusive). */
    min?: number,
    /** Largest allowed value (inclusive). */
    max?: number,
};
