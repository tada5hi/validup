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
        expect(schemaOf(isEmail())).toEqual({ type: 'string', format: 'email' });
    });

    it('isEmail with display names accepted is plain string', () => {
        expect(schemaOf(isEmail({ allow_display_name: true }))).toEqual(STRING);
    });

    it('isURL stays plain (validator.js accepts protocol-less URLs)', () => {
        expect(schemaOf(isURL())).toEqual(STRING);
    });

    it('isUUID', () => {
        expect(schemaOf(isUUID())).toEqual({ type: 'string', format: 'uuid' });
        expect(schemaOf(isUUID({ version: '4' }))).toEqual({ type: 'string', format: 'uuid' });
    });

    it('isIP by version', () => {
        expect(schemaOf(isIP({ version: 4 }))).toEqual({ type: 'string', format: 'ipv4' });
        expect(schemaOf(isIP({ version: '6' }))).toEqual({ type: 'string', format: 'ipv6' });
        expect(schemaOf(isIP())).toEqual(STRING);
    });

    it('isDate / isISO8601 / numeric shapes are plain strings', () => {
        expect(schemaOf(isDate())).toEqual(STRING);
        expect(schemaOf(isISO8601())).toEqual(STRING);
        expect(schemaOf(isISO8601({ strict: true }))).toEqual(STRING);
        expect(schemaOf(isInt())).toEqual(STRING);
        expect(schemaOf(isFloat())).toEqual(STRING);
        expect(schemaOf(isNumeric())).toEqual(STRING);
        expect(schemaOf(isDecimal())).toEqual(STRING);
    });

    it('isLength', () => {
        expect(schemaOf(isLength({ min: 2, max: 5 }))).toEqual({
            type: 'string', 
            minLength: 2, 
            maxLength: 5, 
        });
        expect(schemaOf(isLength({ min: 2 }))).toEqual({ type: 'string', minLength: 2 });
        expect(schemaOf(isLength({ max: 5 }))).toEqual({ type: 'string', maxLength: 5 });
        expect(schemaOf(isLength())).toEqual(STRING);
    });

    it('matches', () => {
        expect(schemaOf(matches(/^a+$/))).toEqual({ type: 'string', pattern: '^a+$' });
        expect(schemaOf(matches('^a+$'))).toEqual({ type: 'string', pattern: '^a+$' });
        expect(schemaOf(matches(/x/i))).toEqual(STRING);
        expect(schemaOf(matches('x', { modifiers: 'i' }))).toEqual(STRING);
    });

    it('isAlpha / isAlphanumeric', () => {
        expect(schemaOf(isAlpha())).toEqual({ type: 'string', pattern: '^[A-Za-z]+$' });
        expect(schemaOf(isAlpha({ locale: 'en-US' }))).toEqual({ type: 'string', pattern: '^[A-Za-z]+$' });
        expect(schemaOf(isAlpha({ locale: 'de-DE' }))).toEqual(STRING);
        expect(schemaOf(isAlpha({ ignore: ' ' }))).toEqual(STRING);
        expect(schemaOf(isAlphanumeric())).toEqual({ type: 'string', pattern: '^[A-Za-z0-9]+$' });
        expect(schemaOf(isAlphanumeric({ locale: 'de-DE' }))).toEqual(STRING);
        expect(schemaOf(isAlphanumeric({ ignore: '-' }))).toEqual(STRING);
    });

    it('other factories are plain strings', () => {
        expect(schemaOf(isMACAddress())).toEqual(STRING);
        expect(schemaOf(isJSON())).toEqual(STRING);
        expect(schemaOf(isBase64())).toEqual(STRING);
        expect(schemaOf(isStrongPassword())).toEqual(STRING);
        expect(schemaOf(equals('password'))).toEqual(STRING);
    });

    it('createValidator defaults to a plain string, or takes an explicit schema', () => {
        const fn = validator.isCreditCard;

        expect(schemaOf(createValidator(fn, { code: 'x', message: 'm' }))).toEqual(STRING);
        expect(schemaOf(createValidator(fn, {
            code: 'x',
            message: 'm',
            describe: { type: 'string', format: 'x' },
        }))).toEqual({ type: 'string', format: 'x' });
    });

    it('Container.describe nests the schema', () => {
        const container = new Container<{ email: string }>();

        container.mount('email', isEmail());

        expect(container.describe().properties).toEqual({ email: { type: 'string', format: 'email' } });
    });
});
