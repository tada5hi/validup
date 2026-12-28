/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import { defineIssueGroup, defineIssueItem, flattenIssueItems } from '@ebec/core';
import { describe, expect, it } from 'vitest';
import type { MountTarget } from '../../src';
import {
    Container,
    ValidupError,
    arrayOf,
    compose,
    createValidupError,
    defineValidator,
    formatIssueMessage,
} from '../../src';
import { expectRunFailureParity } from '../helpers/parity';

const issue = (message: string, extra: Record<string, unknown> = {}) => defineIssueItem({
    code: 'port',
    path: ['server', 'ports', 0],
    message,
    data: { max: 65535 },
    received: 99999,
    ...extra,
});

describe('formatIssueMessage', () => {
    it('fills value, key, path and every data entry', () => {
        expect(formatIssueMessage(issue('{{value}} is bigger than {{ max }}'))).toBe('99999 is bigger than 65535');
        expect(formatIssueMessage(issue('{{key}} / {{path}}'))).toBe('0 / server.ports[0]');
        expect(formatIssueMessage(issue('{{key}} is invalid', { path: ['server', 'port'] }))).toBe('port is invalid');
    });

    it('lets the caller override every placeholder', () => {
        const template = issue('{{key}}: {{value}} is bigger than {{max}} ({{extra}})');
        const data = {
            value: 'it',
            key: 'Port',
            max: '65k',
            extra: 1,
        };

        expect(formatIssueMessage(template, { data })).toBe('Port: it is bigger than 65k (1)');
    });

    it('hides the value of a value-free message, also when data carries one', () => {
        const meta = { valueFree: true };
        const template = issue('{{key}}: {{value}} is bigger than {{max}}', { meta });

        expect(formatIssueMessage(template)).toBe('0: 99999 is bigger than 65535');
        expect(formatIssueMessage(template, { valueFree: true })).toBe('0: *** is bigger than 65535');
        expect(formatIssueMessage(template, { valueFree: true, data: { value: 'the value' } })).toBe('0: the value is bigger than 65535');
        expect(formatIssueMessage(issue('{{value}}', { meta, data: { value: 'SECRET' } }), { valueFree: true })).toBe('***');
    });

    it.each([undefined, {}, { valueFree: false }, { valueFree: 'yes' }])('replaces a message not marked value-free (%o)', (meta) => {
        const quoting = issue('SECRET is bigger than {{max}}', { meta });

        expect(formatIssueMessage(quoting, { valueFree: true })).toBe('Value is invalid');
        expect(formatIssueMessage(quoting)).toMatch(/^SECRET is bigger than/);
    });

    it('leaves finished text and unknown placeholders as they are', () => {
        expect(formatIssueMessage(issue('must match /a{2}/'))).toBe('must match /a{2}/');
        expect(formatIssueMessage(issue('{{unknown}} {{constructor}}'))).toBe('{{unknown}} {{constructor}}');
        expect(formatIssueMessage(issue('{{key}}', { path: [] }))).toBe('{{key}}');
    });

    it('returns a message that quotes input verbatim, braces included', () => {
        const quoting = issue('Unrecognized key: "{{key}}"', { meta: { valueFree: false } });

        expect(formatIssueMessage(quoting)).toBe('Unrecognized key: "{{key}}"');
        expect(formatIssueMessage(quoting, { data: { key: 'Port' } })).toBe('Unrecognized key: "{{key}}"');
    });

    it('inserts values literally, in one pass', () => {
        for (const received of ['$&', '$1', '{{max}}', '{{value}}']) {
            expect(formatIssueMessage(issue('{{value}} > {{max}}', { received }))).toBe(`${received} > 65535`);
        }
    });

    it('does not throw for a value without a string form', () => {
        expect(formatIssueMessage(issue('{{value}}', { received: Object.create(null) }))).toBe('{{value}}');
        expect(formatIssueMessage(issue('{{value}}', { received: { toString: 1, valueOf: 1 } }))).toBe('{{value}}');
        expect(formatIssueMessage(issue('{{value}}', { received: null }))).toBe('null');
    });

    it('formats a group', () => {
        expect(formatIssueMessage(defineIssueGroup({
            path: ['a'], 
            message: '{{key}} is invalid', 
            issues: [], 
        }))).toBe('a is invalid');
    });
});

describe('received for a message with {{value}}', () => {
    const fail = (error: unknown) => () => {
        throw error;
    };

    async function render(target: MountTarget, value: unknown) {
        const container = new Container<{ a: unknown }>();

        container.mount('a', target);

        const issues = await expectRunFailureParity(container, { a: value }) as Issue[];

        return flattenIssueItems(issues).map((item) => formatIssueMessage(item));
    }

    it('is set for a thrown Error and a thrown string', async () => {
        expect(await render(fail(new Error('{{key}}: {{value}} is too big')), 7)).toEqual(['a: 7 is too big']);
        expect(await render(fail('{{ value }} is too big'), 7)).toEqual(['7 is too big']);
    });

    it('is set next to the value-free marker', async () => {
        const container = new Container<{ a: unknown }>();

        container.mount('a', defineValidator({ valueFreeMessages: true, run: fail(new Error('{{value}} is too big')) }));

        expect(await expectRunFailureParity(container, { a: 7 })).toEqual([defineIssueItem({
            path: ['a'],
            message: '{{value}} is too big',
            received: 7,
            meta: { valueFree: true },
        })]);
    });

    it('is the value at the path of the issue', async () => {
        const error = new ValidupError([defineIssueGroup({
            path: [],
            message: 'group',
            issues: [
                defineIssueItem({ path: ['b', 0], message: '{{value}} is too big' }),
                defineIssueItem({ path: ['missing', 'c'], message: '{{value}} is too big' }),
            ],
        })]);

        expect(await render(fail(error), { b: [7] })).toEqual(['7 is too big', '{{value}} is too big']);
        expect(await render(fail(error), 'text')).toEqual(['{{value}} is too big', '{{value}} is too big']);
    });

    it('is the element or stage value inside compose and arrayOf', async () => {
        const target = fail(new Error('{{value}} is too big'));

        expect(await render(arrayOf(target), [1, 2])).toEqual(['1 is too big', '2 is too big']);
        expect(await render(compose([() => 8, target]), 7)).toEqual(['8 is too big']);
    });

    it('keeps a received the validator set', async () => {
        expect(await render(fail(createValidupError('own', 'port', '{{value}} is too big')), 7)).toEqual(['own is too big']);
    });

    it('is not looked up again by an outer validator when the failing one saw undefined', async () => {
        const inner = new Container<{ x: unknown }>();

        inner.mount('x', fail(new Error('{{value}} required')));

        const input = { x: 'SECRET' };

        expect(await render(compose([() => ({ y: 1 }), inner]), input)).toEqual(['{{value}} required']);
        expect(await render(() => inner.runSync({}), input)).toEqual(['{{value}} required']);
    });

    it('is not added to an issue that quotes input, where {{value}} can be input too', async () => {
        const container = new Container<{ a: unknown }>();

        container.mount('a', fail(new ValidupError([
            defineIssueItem({
                path: [], 
                message: 'Unrecognized key: "{{value}}"', 
                meta: { valueFree: false }, 
            }),
        ])));

        const [item] = await expectRunFailureParity(container, { a: { p: 'SECRET' } });

        expect(item).not.toHaveProperty('received');
    });

    it('keeps the issues when reading the value throws', async () => {
        const input = Object.defineProperty({}, 'x', {
            enumerable: true,
            get: () => {
                throw new Error('getter');
            },
        });
        const error = new ValidupError([
            defineIssueItem({ path: ['ok'], message: 'first' }),
            defineIssueItem({ path: ['x'], message: '{{value}} bad' }),
        ]);

        expect(await render(fail(error), input)).toEqual(['first', '{{value}} bad']);
    });

    it('is not added to any other issue', async () => {
        const container = new Container<{ a: unknown }>();

        container.mount('a', fail(new Error('{{key}} is too big')));

        const [item] = await expectRunFailureParity(container, { a: 7 });

        expect(item).not.toHaveProperty('received');
    });
});

describe('Standard Schema', () => {
    it('hands out finished messages', async () => {
        const container = new Container<{ port: number }>();

        container.mount('port', () => {
            throw createValidupError(7, 'port', '{{key}}: {{value}} is bigger than {{max}}', { max: 5 });
        });

        expect(await container['~standard'].validate({ port: 7 })).toEqual({ issues: [{ message: 'port: 7 is bigger than 5', path: ['port'] }] });
    });
});
