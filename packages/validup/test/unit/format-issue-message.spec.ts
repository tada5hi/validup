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

        expect(formatIssueMessage(template, {
            value: '<hidden>',
            key: 'Port',
            max: '65k',
            extra: 1,
        })).toBe('Port: <hidden> is bigger than 65k (1)');
    });

    it('hides a value the issue data carries under the same name', () => {
        const template = issue('{{value}}', { data: { value: 'SECRET' } });

        expect(formatIssueMessage(template)).toBe('SECRET');
        expect(formatIssueMessage(template, { value: '<hidden>' })).toBe('<hidden>');
    });

    it('leaves finished text and unknown placeholders as they are', () => {
        expect(formatIssueMessage(issue('must match /a{2}/'))).toBe('must match /a{2}/');
        expect(formatIssueMessage(issue('{{unknown}} {{constructor}}'))).toBe('{{unknown}} {{constructor}}');
        expect(formatIssueMessage(issue('{{key}}', { path: [] }))).toBe('{{key}}');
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

    it('is not added to any other issue', async () => {
        const container = new Container<{ a: unknown }>();

        container.mount('a', fail(new Error('{{key}} is too big')));

        const [item] = await expectRunFailureParity(container, { a: 7 });

        expect(item).not.toHaveProperty('received');
    });
});
