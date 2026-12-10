/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import validator from 'validator';
import { describe, expect, it } from 'vitest';
import type { ValidatorDescriptor } from 'validup';
import { Container } from 'validup';
import {
    createValidator,
    equals,
    isAlpha,
    isAlphanumeric,
    isBase64,
    isDate,
    isDecimal,
    isEmail,
    isFloat,
    isIP,
    isISO8601,
    isInt,
    isJSON,
    isLength,
    isMACAddress,
    isNumeric,
    isStrongPassword,
    isURL,
    isUUID,
    matches,
} from '../../src';

const STRING = { type: 'string' };

function schemaOf(descriptor: ValidatorDescriptor<any>) {
    return descriptor.describe!({});
}

describe('describe()', () => {
    it('isEmail', () => {
        expect(schemaOf(isEmail())).toStrictEqual({ type: 'string', format: 'email' });
    });

    it('isEmail with display names accepted is plain string', () => {
        expect(schemaOf(isEmail({ allow_display_name: true }))).toStrictEqual(STRING);
        expect(schemaOf(isEmail({ require_display_name: true }))).toStrictEqual(STRING);
    });

    it('isURL stays plain (validator.js accepts protocol-less URLs)', () => {
        expect(schemaOf(isURL())).toStrictEqual(STRING);
    });

    it('isUUID', () => {
        expect(schemaOf(isUUID())).toStrictEqual({ type: 'string', format: 'uuid' });
        expect(schemaOf(isUUID({ version: '4' }))).toStrictEqual({ type: 'string', format: 'uuid' });
        expect(schemaOf(isUUID({ version: 'loose' }))).toStrictEqual({ type: 'string', format: 'uuid' });
        expect(schemaOf(isUUID({ version: 'nil' }))).toStrictEqual({ type: 'string', format: 'uuid' });
    });

    it('isIP by version', () => {
        expect(schemaOf(isIP({ version: '4' }))).toStrictEqual({ type: 'string', format: 'ipv4' });
        expect(schemaOf(isIP({ version: 6 }))).toStrictEqual({ type: 'string', format: 'ipv6' });
        expect(schemaOf(isIP({ version: 4 }))).toStrictEqual({ type: 'string', format: 'ipv4' });
        expect(schemaOf(isIP({ version: '6' }))).toStrictEqual({ type: 'string', format: 'ipv6' });
        expect(schemaOf(isIP())).toStrictEqual(STRING);
    });

    it('isDate / isISO8601 / numeric shapes are plain strings', () => {
        expect(schemaOf(isDate())).toStrictEqual(STRING);
        expect(schemaOf(isISO8601())).toStrictEqual(STRING);
        expect(schemaOf(isISO8601({ strict: true }))).toStrictEqual(STRING);
        expect(schemaOf(isInt())).toStrictEqual(STRING);
        expect(schemaOf(isFloat())).toStrictEqual(STRING);
        expect(schemaOf(isNumeric())).toStrictEqual(STRING);
        expect(schemaOf(isDecimal())).toStrictEqual(STRING);
    });

    it('isLength', () => {
        expect(schemaOf(isLength({ min: 2, max: 5 }))).toStrictEqual({
            type: 'string',
            minLength: 2,
            maxLength: 5,
        });
        expect(schemaOf(isLength({ min: 2 }))).toStrictEqual({ type: 'string', minLength: 2 });
        expect(schemaOf(isLength({ max: 5 }))).toStrictEqual({ type: 'string', maxLength: 5 });
        expect(schemaOf(isLength())).toStrictEqual(STRING);
    });

    it('isLength emits only non-negative integer bounds', () => {
        expect(schemaOf(isLength({ min: 2, max: Infinity }))).toStrictEqual({ type: 'string', minLength: 2 });
        expect(schemaOf(isLength({ min: -1, max: 5 }))).toStrictEqual({ type: 'string', maxLength: 5 });
        expect(schemaOf(isLength({ min: 1.5, max: NaN }))).toStrictEqual(STRING);
        expect(schemaOf(isLength({ min: 0 }))).toStrictEqual({ type: 'string', minLength: 0 });
    });

    it('matches', () => {
        expect(schemaOf(matches(/^a+$/))).toStrictEqual({ type: 'string', pattern: '^a+$' });
        expect(schemaOf(matches('^a+$'))).toStrictEqual({ type: 'string', pattern: '^a+$' });
        expect(schemaOf(matches(/x/i))).toStrictEqual(STRING);
        expect(schemaOf(matches('x', { modifiers: 'i' }))).toStrictEqual(STRING);
    });

    it('matches omits a pattern that does not compile in Unicode mode', () => {
        expect(schemaOf(matches(new RegExp('^\\-$')))).toStrictEqual(STRING);
        expect(schemaOf(matches('^\\-$'))).toStrictEqual(STRING);
        expect(schemaOf(matches(/^a+$/))).toStrictEqual({ type: 'string', pattern: '^a+$' });
    });

    it('isAlpha / isAlphanumeric', () => {
        expect(schemaOf(isAlpha())).toStrictEqual({ type: 'string', pattern: '^[A-Za-z]+$' });
        expect(schemaOf(isAlpha({ locale: 'en-US' }))).toStrictEqual({ type: 'string', pattern: '^[A-Za-z]+$' });
        expect(schemaOf(isAlpha({ locale: 'de-DE' }))).toStrictEqual(STRING);
        expect(schemaOf(isAlpha({ ignore: ' ' }))).toStrictEqual(STRING);
        expect(schemaOf(isAlphanumeric())).toStrictEqual({ type: 'string', pattern: '^[A-Za-z0-9]+$' });
        expect(schemaOf(isAlphanumeric({ locale: 'de-DE' }))).toStrictEqual(STRING);
        expect(schemaOf(isAlphanumeric({ ignore: '-' }))).toStrictEqual(STRING);
    });

    it('other factories are plain strings', () => {
        expect(schemaOf(isMACAddress())).toStrictEqual(STRING);
        expect(schemaOf(isJSON())).toStrictEqual(STRING);
        expect(schemaOf(isBase64())).toStrictEqual(STRING);
        expect(schemaOf(isStrongPassword())).toStrictEqual(STRING);
        expect(schemaOf(equals('password'))).toStrictEqual(STRING);
    });

    it('createValidator defaults to a plain string, or takes an explicit schema', () => {
        const fn = validator.isCreditCard;

        expect(schemaOf(createValidator(fn, { code: 'x', message: 'm' }))).toStrictEqual(STRING);
        expect(schemaOf(createValidator(fn, {
            code: 'x',
            message: 'm',
            schema: { type: 'string', format: 'x' },
        }))).toStrictEqual({ type: 'string', format: 'x' });
    });

    it('createValidator returns a fresh schema per describe() call', () => {
        const schema = { type: 'string', format: 'x' };
        const descriptor = createValidator(validator.isCreditCard, {
            code: 'x',
            message: 'm',
            schema,
        });

        const first = descriptor.describe!({});

        expect(first).not.toBe(schema);
        first.format = 'mutated';
        expect(descriptor.describe!({})).toStrictEqual({ type: 'string', format: 'x' });
        expect(schema.format).toBe('x');

        const fallback = createValidator(validator.isCreditCard, { code: 'x', message: 'm' });

        expect(fallback.describe!({})).not.toBe(fallback.describe!({}));
    });

    it('Container.describe nests the schema', () => {
        const container = new Container<{ email: string }>();

        container.mount('email', isEmail());

        expect(container.describe().properties).toStrictEqual({ email: { type: 'string', format: 'email' } });
    });
});
