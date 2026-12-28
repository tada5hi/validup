/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { defineIssueItem, flattenIssueItems } from '@ebec/core';
import { Container, defineValidator, formatIssueMessage } from 'validup';
import { describe, expect, it } from 'vitest';
import type { ZodType } from 'zod';
import { ZodError, z } from 'zod';
import type { ZodCreateValidatorOptions } from '../../src';
import { buildIssuesForZodError, buildZodIssuesForIssue, createValidator } from '../../src';

function leaves(schema: ZodType, value: unknown, options?: ZodCreateValidatorOptions) {
    const container = new Container<{ a: unknown }>();

    container.mount('a', createValidator(schema, options));

    const result = container.safeRunSync({ a: value });

    return result.success ? [] : flattenIssueItems(result.error.issues).map((issue) => [issue.message, issue.meta]);
}

const VALUE_FREE = { valueFreeMessages: true };

describe('valueFreeMessages', () => {
    it('is off by default', () => {
        expect(leaves(z.number().max(65535), 99999)).toEqual([
            ['Too big: expected number to be <=65535', undefined],
        ]);
    });

    it('marks built-in and custom messages', () => {
        expect(leaves(z.number().max(65535), 99999, VALUE_FREE)).toEqual([
            ['Too big: expected number to be <=65535', { valueFree: true }],
        ]);
        expect(leaves(z.enum(['error', 'warn']), 'x', VALUE_FREE)).toEqual([
            ['Invalid option: expected one of "error"|"warn"', { valueFree: true }],
        ]);
        expect(leaves(z.string().refine(() => false, 'must be a port'), 'x', VALUE_FREE)).toEqual([
            ['must be a port', { valueFree: true }],
        ]);
    });

    it('marks unrecognized_keys as not value-free, because its message quotes input keys', () => {
        expect(leaves(z.strictObject({}), { SECRET: 1 }, VALUE_FREE)).toEqual([
            ['Unrecognized key: "SECRET"', { valueFree: false }],
        ]);
    });

    it('does not mark an invalid_type message that quotes the input through constructor.name', () => {
        const value = Object.assign(Object.create(null), { constructor: { name: 'SECRET' } });

        expect(leaves(z.string(), value, VALUE_FREE)).toEqual([
            ['Invalid input: expected string, received SECRET', { valueFree: false }],
        ]);
        expect(leaves(z.object({ b: z.string() }), { b: value }, VALUE_FREE)).toEqual([
            ['Invalid input: expected string, received SECRET', { valueFree: false }],
        ]);
        expect(leaves(z.string(), { b: 1 }, VALUE_FREE)).toEqual([
            ['Invalid input: expected string, received object', { valueFree: true }],
        ]);
    });

    it.each([VALUE_FREE, {}])('keeps unrecognized_keys at false under an outer valueFreeMessages (%o)', (options) => {
        const container = new Container<{ a: unknown }>();

        container.mount('a', defineValidator({
            ...createValidator(z.strictObject({}), options),
            valueFreeMessages: true,
        }));

        const result = container.safeRunSync({ a: { SECRET: 1 } });

        expect(!result.success && result.error.issues[0].meta).toEqual({ valueFree: false });
    });

    it('reads params.valueFree of a custom issue, over the option', () => {
        const schema = (valueFree: unknown) => z.string().refine(() => false, { message: 'rule', params: { valueFree } });

        expect(leaves(schema(true), 'x')).toEqual([['rule', { valueFree: true }]]);
        expect(leaves(schema(false), 'x', VALUE_FREE)).toEqual([['rule', { valueFree: false }]]);
        expect(leaves(schema('yes'), 'x')).toEqual([['rule', undefined]]);
    });

    it.each([true, false])('round-trips the marker (%s) through zod issues', (valueFree) => {
        const issue = defineIssueItem({
            path: ['a'],
            code: 'numeric',
            message: 'rule',
            meta: { valueFree },
        });

        const [restored] = buildIssuesForZodError(new ZodError(buildZodIssuesForIssue(issue) as any));

        expect(restored).toMatchObject({
            code: 'numeric', 
            message: 'rule', 
            meta: { valueFree }, 
        });
    });

    it('does not add the marker to the zod issue of an unmarked issue', () => {
        const [issue] = buildZodIssuesForIssue(defineIssueItem({
            path: ['a'], 
            message: 'rule', 
            meta: { optional: true }, 
        }));

        expect(issue.params).toEqual({ code: 'value_invalid' });
    });
});

describe('message placeholders', () => {
    it('fills {{value}} in a zod message', () => {
        const container = new Container<{ a: unknown }>();
        const schema = z.object({ port: z.number().max(5, '{{key}}: {{value}} is bigger than {{max}}') });

        container.mount('a', createValidator(schema, VALUE_FREE));

        const result = container.safeRunSync({ a: { port: 7 } });
        const [issue] = result.success ? [] : flattenIssueItems(result.error.issues);

        expect(formatIssueMessage(issue)).toBe('port: 7 is bigger than 5');
        expect(formatIssueMessage(issue, { valueFree: true })).toBe('port: *** is bigger than 5');
    });
});
