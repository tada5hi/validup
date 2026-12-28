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
    ResultCache,
    ValidupError,
    arrayOf,
    compose,
    composeOneOf,
    defineValidator,
    recordOf,
    withGroup,
} from '../../src';
import { expectRunFailureParity } from '../helpers/parity';

const item = (message: string, meta?: Record<string, unknown>) => defineIssueItem({
    path: [],
    message,
    ...(meta ? { meta } : {}),
});

const failing = (error: unknown, valueFreeMessages?: boolean) => defineValidator({
    valueFreeMessages,
    run: () => {
        throw error;
    },
});

/**
 * `[message, meta]` of every leaf, after asserting all run modes agree.
 */
async function leaves(target: MountTarget, value: unknown = 'x', optional = false) {
    const container = new Container<{ a: unknown }>();

    container.mount('a', { optional }, target);

    const issues = await expectRunFailureParity(container, { a: value }) as Issue[];

    return flattenIssueItems(issues).map((issue) => [issue.message, issue.meta]);
}

describe('valueFreeMessages', () => {
    it('leaves issues unmarked without the flag', async () => {
        expect(await leaves(failing(new Error('must be a port')))).toEqual([['must be a port', undefined]]);
        expect(await leaves(failing(new Error('must be a port'), false))).toEqual([['must be a port', undefined]]);
    });

    it('keeps a marker the author set on a single issue', async () => {
        const error = new ValidupError([item('rule', { valueFree: true }), item('quotes x')]);

        expect(await leaves(failing(error))).toEqual([
            ['rule', { valueFree: true }],
            ['quotes x', undefined],
        ]);
    });

    it('marks the issue built from a thrown Error, at the mount path', async () => {
        const container = new Container<{ a: unknown }>();

        container.mount('a', failing(new Error('must be a port'), true));

        expect(await expectRunFailureParity(container, { a: 1 })).toEqual([
            defineIssueItem({
                path: ['a'], 
                message: 'must be a port', 
                meta: { valueFree: true }, 
            }),
        ]);
    });

    it('marks the issue built from a rejected promise', async () => {
        const container = new Container<{ a: unknown }>();

        container.mount('a', defineValidator({
            valueFreeMessages: true,
            run: async () => {
                throw new Error('must be a port');
            },
        }));

        const result = await container.safeRun({ a: 1 });

        expect(result.success).toBe(false);
        expect(!result.success && result.error.issues[0].meta).toEqual({ valueFree: true });
    });

    it('marks every node of a thrown issue tree and keeps other meta', async () => {
        const container = new Container<{ a: unknown }>();
        const group = defineIssueGroup({
            path: [],
            message: 'group',
            issues: [item('leaf', { source: 'test' })],
        });

        container.mount('a', failing(new ValidupError([group]), true));

        const [issue] = await expectRunFailureParity(container, { a: 1 }) as Issue[];

        expect(issue.meta).toEqual({ valueFree: true });
        expect(issue.type === 'group' && issue.issues[0].meta).toEqual({ source: 'test', valueFree: true });
    });

    it('does not override an explicit valueFree: false', async () => {
        const error = new ValidupError([item('rule'), item('quotes x', { valueFree: false })]);

        expect(await leaves(failing(error, true))).toEqual([
            ['rule', { valueFree: true }],
            ['quotes x', { valueFree: false }],
        ]);
    });

    it('does not mutate the issues the validator threw', async () => {
        const original = item('rule', { source: 'test' });

        await leaves(failing(new ValidupError([original]), true));

        expect(original.meta).toEqual({ source: 'test' });
    });

    it('marks a thrown string, but not the text generated for another non-Error throw', async () => {
        expect(await leaves(failing('must be a port', true))).toEqual([['must be a port', { valueFree: true }]]);
        expect(await leaves(failing({ toString: () => 'SECRET' }, true))).toEqual([['Non-Error throw: SECRET', { valueFree: false }]]);
    });

    it('never marks generated text that quotes input, whatever wraps it', async () => {
        const inner = failing({ toString: () => 'SECRET' });
        const child = new Container<{ b: unknown }>();
        const flag = (target: ReturnType<typeof compose>) => defineValidator({ ...target, valueFreeMessages: true });
        const expected = [['Non-Error throw: SECRET', { valueFree: false }]];

        child.mount('b', inner);

        expect(await leaves(flag(compose([inner], { bail: false })))).toEqual(expected);
        expect(await leaves(flag(composeOneOf([inner])))).toEqual(expected);
        expect(await leaves(flag(arrayOf(inner)), ['x'])).toEqual(expected);
        expect(await leaves(flag(compose([child])), { b: 1 })).toEqual(expected);
        expect(await leaves(flag(recordOf(failing(new ValidupError()))), { SECRET: 1 })).toEqual([
            ['Property a.SECRET is invalid', { valueFree: false }],
        ]);
    });

    it('marks frozen issues', async () => {
        const leaf = Object.freeze(item('rule', { source: 'test' }));
        const group = Object.freeze(defineIssueGroup({
            path: [],
            message: 'group',
            meta: {},
            issues: [leaf],
        }));

        expect(await leaves(failing(new ValidupError([leaf, group]), true))).toEqual([
            ['rule', { source: 'test', valueFree: true }],
            ['rule', { source: 'test', valueFree: true }],
        ]);
    });

    it('adds the optional stamp next to the marker', async () => {
        expect(await leaves(failing(new Error('rule'), true), 'x', true)).toEqual([
            ['rule', { valueFree: true, optional: true }],
        ]);
    });

    it('marks per element inside compose and arrayOf', async () => {
        const marked = failing(new Error('rule'), true);
        const unmarked = failing(new Error('quotes x'));

        expect(await leaves(compose([marked, unmarked], { bail: false }))).toEqual([
            ['rule', { valueFree: true }],
            ['quotes x', undefined],
        ]);
        expect(await leaves(arrayOf(marked), ['x'])).toEqual([['rule', { valueFree: true }]]);
    });

    it('does not give a container element the optional stamp of the outer mount', async () => {
        const child = new Container<{ b: unknown }>();

        child.mount('b', failing(new Error('rule')));

        const flagged = defineValidator({ ...compose([child]), valueFreeMessages: true });

        expect(await leaves(flagged, { b: 1 }, true)).toEqual([['rule', { valueFree: true }]]);
    });

    it('is kept by withGroup', async () => {
        expect(await leaves(withGroup(failing(new Error('rule'), true), 'fixed'))).toEqual([
            ['rule', { valueFree: true }],
        ]);
        expect(withGroup(failing(new Error('rule')), 'fixed')).not.toHaveProperty('valueFreeMessages');
    });

    it('is kept when the failure is replayed from the cache', async () => {
        const container = new Container<{ a: unknown }>();
        const cache = new ResultCache();
        let runs = 0;

        container.mount('a', defineValidator({
            valueFreeMessages: true,
            run: () => {
                runs++;

                throw new Error('rule');
            },
        }));

        const first = await container.safeRun({ a: 1 }, { cache });
        const second = await container.safeRun({ a: 1 }, { cache });

        expect(runs).toBe(1);
        expect(!first.success && first.error.issues[0].meta).toEqual({ valueFree: true });
        expect(!second.success && second.error.issues).toEqual(!first.success && first.error.issues);
    });

    it('rethrows verbatim when the run was aborted', async () => {
        const container = new Container<{ a: unknown }>();
        const controller = new AbortController();
        const error = new Error('rule');

        container.mount('a', defineValidator({
            valueFreeMessages: true,
            run: () => {
                controller.abort();

                throw error;
            },
        }));

        await expect(container.run({ a: 1 }, { signal: controller.signal })).rejects.toBe(error);
    });

    it('still raises the structural error for an async validator under runSync', () => {
        const container = new Container<{ a: unknown }>();

        container.mount('a', defineValidator({ valueFreeMessages: true, run: async () => 1 }));

        expect(() => container.safeRunSync({ a: 1 })).toThrow(/returned a Promise/);
    });
});
