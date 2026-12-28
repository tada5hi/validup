/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import {
    IssueCode,
} from '@ebec/core';
import {
    Container,
    arrayOf,
    defineSchema,
    isBoolean,
    isEnum,
    isNumber,
    isString,
} from '../../src';
import type { Validator } from '../../src';

async function check(validator: Validator<any, any>, value: unknown) {
    const container = new Container();

    container.mount('field', validator);

    const result = await container.safeRun({ field: value });

    return result.success ? result.data.field : result.error.issues[0];
}

const schemaOf = (validator: Validator<any, any>) => validator.describe!({});

describe('isString', () => {
    it('should pass a string through and refuse other types', async () => {
        expect(await check(isString(), '')).toBe('');

        for (const value of [1, true, null, undefined, [], {}]) {
            expect(await check(isString(), value)).toMatchObject({
                code: IssueCode.VALUE_INVALID, 
                path: ['field'], 
                message: 'The value must be a string', 
            });
        }
    });

    it('should bound the length inclusively', async () => {
        const validator = isString({ min: 2, max: 3 });

        expect(await check(validator, 'ab')).toBe('ab');
        expect(await check(validator, 'abc')).toBe('abc');
        expect(await check(validator, 'a')).toMatchObject({ code: IssueCode.MIN_LENGTH, data: { min: 2 } });
        expect(await check(validator, 'abcd')).toMatchObject({ code: IssueCode.MAX_LENGTH, data: { max: 3 } });
    });

    it('should describe itself', () => {
        expect(schemaOf(isString())).toEqual({ type: 'string' });
        expect(schemaOf(isString({
            min: 0, 
            max: 3, 
            description: 'A name', 
        }))).toEqual({
            type: 'string',
            minLength: 0,
            maxLength: 3,
            description: 'A name',
        });
    });
});

describe('isNumber', () => {
    it('should pass a finite number through and refuse other values', async () => {
        expect(await check(isNumber(), 0)).toBe(0);
        expect(await check(isNumber(), 1.5)).toBe(1.5);

        for (const value of ['1', NaN, Infinity, null, undefined]) {
            expect(await check(isNumber(), value)).toMatchObject({ code: IssueCode.NUMERIC });
        }
    });

    it('should refuse a fraction when an integer is asked for', async () => {
        expect(await check(isNumber({ integer: true }), 2)).toBe(2);
        expect(await check(isNumber({ integer: true }), 1.5)).toMatchObject({ code: IssueCode.INTEGER });
        expect(await check(isNumber({ integer: true }), 'x')).toMatchObject({ code: IssueCode.INTEGER });
    });

    it('should bound the value inclusively', async () => {
        const validator = isNumber({ min: 0, max: 3 });

        expect(await check(validator, 0)).toBe(0);
        expect(await check(validator, 3)).toBe(3);
        expect(await check(validator, -1)).toMatchObject({ code: IssueCode.MIN_VALUE, data: { min: 0 } });
        expect(await check(validator, 4)).toMatchObject({ code: IssueCode.MAX_VALUE, data: { max: 3 } });
    });

    it('should describe itself', () => {
        expect(schemaOf(isNumber())).toEqual({ type: 'number' });
        expect(schemaOf(isNumber({
            integer: true, 
            min: 0, 
            max: 3, 
        }))).toEqual({
            type: 'integer', 
            minimum: 0, 
            maximum: 3, 
        });
    });
});

describe('isBoolean', () => {
    it('should accept booleans only', async () => {
        expect(await check(isBoolean(), false)).toBe(false);
        expect(await check(isBoolean(), 'false')).toMatchObject({ code: IssueCode.VALUE_INVALID });
        expect(schemaOf(isBoolean())).toEqual({ type: 'boolean' });
    });
});

describe('isEnum', () => {
    it('should accept the listed values only', async () => {
        const validator = isEnum(['open', 'resolved']);

        expect(await check(validator, 'open')).toBe('open');
        expect(await check(validator, 'later')).toMatchObject({ code: IssueCode.VALUE_INVALID, message: 'The value must be one of "open", "resolved"' });
        expect(await check(isEnum([1, 2]), '1')).toMatchObject({ code: IssueCode.VALUE_INVALID });
    });

    it('should name the type when all values share one', () => {
        expect(schemaOf(isEnum(['a', 'b']))).toEqual({ type: 'string', enum: ['a', 'b'] });
        expect(schemaOf(isEnum([1, 2]))).toEqual({ type: 'number', enum: [1, 2] });
        expect(schemaOf(isEnum(['a', 1]))).toEqual({ enum: ['a', 1] });
    });

    it('should not follow a later change of the list or of a description', async () => {
        const values = ['a'];
        const validator = isEnum(values);

        values.push('b');
        (schemaOf(validator).enum as unknown[]).push('c');

        expect(schemaOf(validator).enum).toEqual(['a']);
        expect(await check(validator, 'b')).toMatchObject({ code: IssueCode.VALUE_INVALID });
    });
});

describe('type validators in a container', () => {
    it('should use a custom message for every failure', async () => {
        expect(await check(isString({ min: 2, message: 'Bad name' }), 1)).toMatchObject({ message: 'Bad name' });
        expect(await check(isString({ min: 2, message: 'Bad name' }), 'a')).toMatchObject({ message: 'Bad name' });
    });

    it('should mark its messages as free of input', async () => {
        expect(await check(isString(), 'x'.length)).toMatchObject({ meta: { valueFree: true } });
    });

    it('should work under runSync and describe the whole container', () => {
        const container = defineSchema()
            .mount('title', isString())
            .mount('status', isEnum(['open', 'resolved']))
            .mount('tags', { optional: true }, arrayOf(isString()))
            .build();

        expect(container.runSync({
            title: 'a', 
            status: 'open', 
            tags: ['x'], 
        })).toEqual({
            title: 'a', 
            status: 'open', 
            tags: ['x'], 
        });
        expect(container.describe({ target: 'draft-07' })).toMatchObject({
            properties: {
                title: { type: 'string' },
                status: { type: 'string', enum: ['open', 'resolved'] },
                tags: { type: 'array', items: { type: 'string' } },
            },
            required: ['title', 'status'],
        });
    });
});
