/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import { defineIssueGroup, defineIssueItem, flattenIssueItems } from '@ebec/core';
import { describe, expect, it } from 'vitest';
import type { ContainerRunOptions, MountTarget, ValidatorContext } from '../../src';
import {
    Container,
    ResultCache,
    ValidupError,
    arrayOf,
    compose,
    createValidupError,
    defineValidator,
    recordOf,
    withGroup,
} from '../../src';
import { expectRunFailureParity } from '../helpers/parity';

const VALUE_FREE = { valueFreeMessages: true };

const fail = (error: unknown) => () => {
    throw error;
};

const flagged = (error: unknown) => defineValidator({ valueFreeMessages: true, run: fail(error) });

async function issuesOf(target: MountTarget, value: unknown, options?: ContainerRunOptions) {
    const container = new Container<Record<string, any>>();

    container.mount('a', target);

    return flattenIssueItems(await expectRunFailureParity(container, { a: value }, options) as Issue[]);
}

async function messagesOf(target: MountTarget, value: unknown, options?: ContainerRunOptions) {
    return (await issuesOf(target, value, options)).map((issue) => issue.message);
}

describe('message placeholders', () => {
    it('fills value, key, path and every data entry', async () => {
        const error = createValidupError(7, 'port', '{{key}} ({{path}}): {{value}} is bigger than {{ max }}', { max: 5 });

        expect(await messagesOf(fail(error), 7)).toEqual(['a (a): 7 is bigger than 5']);
        expect(await messagesOf(arrayOf(fail(error)), [7])).toEqual(['0 (a[0]): 7 is bigger than 5']);
    });

    it('fills the absolute path inside nested containers', async () => {
        const child = new Container<{ b: unknown }>();

        child.mount('b', fail(new Error('{{path}}: {{value}}')));

        expect(await messagesOf(child, { b: 1 })).toEqual(['a.b: 1']);
        expect(await messagesOf(withGroup(child, 'x'), { b: 1 })).toEqual(['a.b: 1']);
        expect(await messagesOf(compose([child]), { b: 1 })).toEqual(['a.b: 1']);
        expect(await messagesOf(recordOf(child), { r: { b: 1 } })).toEqual(['a.r.b: 1']);
    });

    it('takes the value of the stage or element that failed', async () => {
        const target = fail(new Error('{{value}} is too big'));

        expect(await messagesOf(arrayOf(target), [1, 2])).toEqual(['1 is too big', '2 is too big']);
        expect(await messagesOf(compose([() => 8, target]), 7)).toEqual(['8 is too big']);
        expect(await messagesOf(fail('{{value}} is too big'), 7)).toEqual(['7 is too big']);
    });

    it('takes the value at the path of the issue, or the received the validator set', async () => {
        const error = new ValidupError([defineIssueGroup({
            path: [],
            message: 'group',
            issues: [
                defineIssueItem({ path: ['b', 0], message: '{{value}} is too big' }),
                defineIssueItem({ path: ['missing', 'c'], message: '{{value}} is too big' }),
                defineIssueItem({
                    path: [], 
                    message: '{{value}} is too big', 
                    received: 'own', 
                }),
            ],
        })]);

        expect(await messagesOf(fail(error), { b: [7] })).toEqual([
            '7 is too big',
            '{{value}} is too big',
            'own is too big',
        ]);
    });

    it('does not take the value from another input when the failing validator saw undefined', async () => {
        const inner = new Container<{ x: unknown }>();

        inner.mount('x', fail(new Error('{{value}} required')));

        expect(await messagesOf(compose([() => ({ y: 1 }), inner]), { x: 'SECRET' })).toEqual(['{{value}} required']);
    });

    it('leaves no trace of the value on the issue', async () => {
        const [issue] = await issuesOf(fail(new Error('{{value}} is too big')), 7);

        expect(issue).not.toHaveProperty('received');
        expect(Object.getOwnPropertySymbols(issue)).toEqual([]);

        const [hidden] = await issuesOf(flagged(new Error('{{value}} is too big')), 7, VALUE_FREE);

        expect(hidden).toEqual(defineIssueItem({
            path: ['a'], 
            message: '*** is too big', 
            meta: { valueFree: true }, 
        }));
        expect(Object.getOwnPropertySymbols(hidden)).toEqual([]);
    });

    it('leaves finished text and unknown placeholders as they are', async () => {
        for (const message of ['must match /a{2}/', '{{unknown}} {{constructor}}']) {
            expect(await messagesOf(fail(new Error(message)), 7)).toEqual([message]);
        }
    });

    it('returns text that quotes input verbatim, braces included', async () => {
        const quoting = new ValidupError([defineIssueItem({
            path: [],
            message: 'Unrecognized key: "{{key}} {{value}}"',
            meta: { valueFree: false },
        })]);

        expect(await messagesOf(fail(quoting), 7)).toEqual(['Unrecognized key: "{{key}} {{value}}"']);
    });

    it('inserts values literally, in one pass', async () => {
        for (const value of ['$&', '$1', '{{max}}', '{{value}}']) {
            const error = createValidupError(value, 'port', '{{value}} > {{max}}', { max: 5 });

            expect(await messagesOf(fail(error), value)).toEqual([`${value} > 5`]);
        }
    });

    it('does not throw for a value without a string form', async () => {
        const target = fail(new Error('{{value}}'));

        expect(await messagesOf(target, Object.create(null))).toEqual(['{{value}}']);
        expect(await messagesOf(target, { toString: 1, valueOf: 1 })).toEqual(['{{value}}']);
        expect(await messagesOf(target, null)).toEqual(['null']);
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

        expect(await messagesOf(fail(error), input)).toEqual(['first', '{{value}} bad']);
    });

    it('does not mutate the error the validator threw', async () => {
        const error = createValidupError(7, 'port', '{{value}} is too big');

        expect(await messagesOf(fail(error), 7)).toEqual(['7 is too big']);
        expect(error.issues[0].message).toBe('{{value}} is too big');
        expect(error.issues[0].meta).toBeUndefined();
    });

    it('hands out finished messages through ~standard', async () => {
        const container = new Container<{ port: number }>();

        container.mount('port', fail(new Error('{{key}}: {{value}} is too big')));

        const result = await container['~standard'].validate({ port: 7 });

        expect(result.issues).toEqual([{ message: 'port: 7 is too big', path: ['port'] }]);
    });
});

describe('run option valueFreeMessages', () => {
    it('hides the value and keeps the marker', async () => {
        const [issue] = await issuesOf(flagged(new Error('{{key}}: {{value}} is too big')), 'SECRET', VALUE_FREE);

        expect(issue.message).toBe('a: *** is too big');
        expect(issue.meta).toEqual({ valueFree: true });
    });

    it('hides a value the issue data carries under the same name', async () => {
        const error = createValidupError(7, 'port', '{{value}} is too big', { value: 'SECRET' });

        expect(await messagesOf(flagged(error), 7, VALUE_FREE)).toEqual(['*** is too big']);
    });

    it.each([undefined, { valueFree: false }, { valueFree: 'yes' }])('replaces a message not marked value-free (%o)', async (meta) => {
        const error = new ValidupError([defineIssueItem({
            path: [], 
            message: 'SECRET {{value}}', 
            meta, 
        })]);
        const [issue] = await issuesOf(fail(error), 'SECRET', VALUE_FREE);

        expect(issue.message).toBe('Value is invalid');
        expect(issue.meta).toEqual({ valueFree: true });
    });

    it('covers every node of the tree, nested containers included', async () => {
        const child = new Container<{ b: unknown, c: unknown }>();

        child.mount('b', flagged(new Error('{{path}}: {{value}}')));
        child.mount('c', fail(new Error('quotes SECRET')));

        const container = new Container<{ a: unknown }>();

        container.mount('a', child);

        const issues = await expectRunFailureParity(container, { a: { b: 'SECRET', c: 'SECRET' } }, VALUE_FREE);

        expect(JSON.stringify(issues)).not.toContain('SECRET');
        expect(flattenIssueItems(issues as Issue[]).map((issue) => issue.message)).toEqual(['a.b: ***', 'Value is invalid']);
    });

    it('takes the marker back once the value is in the text', async () => {
        const [withValue] = await issuesOf(flagged(new Error('{{value}} is too big')), 7);
        const [withoutValue] = await issuesOf(flagged(new Error('{{key}} is too big')), 7);

        expect(withValue.meta).toEqual({ valueFree: false });
        expect(withoutValue.meta).toEqual({ valueFree: true });
    });

    it('shares a cached failure between both kinds of run', async () => {
        const container = new Container<{ a: unknown }>();
        const cache = new ResultCache();
        let runs = 0;

        container.mount('a', defineValidator({
            valueFreeMessages: true,
            run: () => {
                runs++;

                throw new Error('{{value}} is too big');
            },
        }));

        const messages: string[] = [];

        for (const options of [{ cache }, { cache, ...VALUE_FREE }, { cache }]) {
            const result = await container.safeRun({ a: 7 }, options);

            messages.push(result.success ? '' : result.error.issues[0].message);
        }

        expect(runs).toBe(1);
        expect(messages).toEqual(['7 is too big', '*** is too big', '7 is too big']);
    });

    it('covers a container run by hand, whether or not the option is forwarded', async () => {
        const inner = new Container<{ b: unknown }>();

        inner.mount('b', flagged(new Error('{{value}} is too big')));

        const byHand = (forward: boolean) => defineValidator({
            valueFreeMessages: true,
            sideEffect: true,
            run: (ctx: ValidatorContext) => {
                const options = forward ? { valueFreeMessages: ctx.valueFreeMessages } : {};
                const input = ctx.value as Record<string, unknown>;

                return ctx.sync ? inner.runSync(input, options) : inner.run(input, options);
            },
        });

        expect(await messagesOf(byHand(true), { b: 'SECRET' }, VALUE_FREE)).toEqual(['*** is too big']);
        expect(await messagesOf(byHand(false), { b: 'SECRET' }, VALUE_FREE)).toEqual(['Value is invalid']);
        expect(await messagesOf(byHand(true), { b: 7 })).toEqual(['7 is too big']);
    });

    it('covers an error an overridden run throws itself, and keeps it without the option', async () => {
        const quoting = createValidupError('SECRET', 'x', 'quotes SECRET');

        class Broken extends Container<{ a: unknown }> {
            constructor(private error: Error) {
                super();
            }

            override async run(): Promise<{ a: unknown }> {
                throw this.error;
            }

            override runSync(): { a: unknown } {
                throw this.error;
            }
        }

        for (const error of [quoting, new Error('quotes SECRET')]) {
            const container = new Broken(error);

            for (const result of [await container.safeRun({}, VALUE_FREE), container.safeRunSync({}, VALUE_FREE)]) {
                expect(!result.success && result.error.issues.map((issue) => issue.message)).toEqual(['Value is invalid']);
            }
        }

        const plain = await new Broken(quoting).safeRun({});

        expect(!plain.success && plain.error).toBe(quoting);
    });
});

describe('unusual issues', () => {
    it.each([undefined, 42])('keeps every issue when the message of one is %s', async (message) => {
        const broken = {
            type: 'item', 
            code: 'x', 
            path: [], 
            message, 
        } as unknown as Issue;
        const error = new ValidupError([broken, defineIssueItem({ path: [], message: '{{value}} bad' })]);

        const container = new Container<{ a: unknown }>();

        container.mount('a', flagged(error));

        const messages = [{}, VALUE_FREE].map((options) => {
            const result = container.safeRunSync({ a: 7 }, options);
            const [group] = result.success ? [] : result.error.issues;

            return group.type === 'group' ? group.issues.map((issue) => issue.message) : [];
        });

        expect(messages).toEqual([[message, '7 bad'], ['Value is invalid', '*** bad']]);
    });

    it('copies an issue with accessor properties', async () => {
        const issue = {
            type: 'item',
            code: 'x',
            path: [],
            get message() {
                return '{{value}} bad';
            },
        } as unknown as Issue;

        expect(await messagesOf(flagged(new ValidupError([issue])), 7)).toEqual(['7 bad']);
    });

    it('carries the value under a symbol another copy of the package knows', async () => {
        const { ISSUE_VALUE } = await import('../../src/container/unit/issue-value');

        expect(Symbol.keyFor(ISSUE_VALUE)).toBe('validup.issueValue');
    });
});
