/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import { IssueCode, defineIssueItem, flattenIssueItems } from '@ebec/core';
import {
    Container,
    ResultCache,
    ValidupError,
    arrayOf,
    compose,
    createValidupError,
    defineValidator,
    recordOf,
} from '../../src';
import type { JSONSchema, ValidatorFn } from '../../src';
import { RunSyncViolationError } from '../../src/container/run-sync-violation';

const str = defineValidator({
    run: (ctx) => {
        if (typeof ctx.value !== 'string') {
            throw createValidupError(ctx.value, IssueCode.VALUE_INVALID, 'must be a string');
        }

        return ctx.value;
    },
    describe: () => ({ type: 'string' }),
});

function createChild() {
    const child = new Container();

    child.mount('name', str);

    return child;
}

async function catchIssues(promise: Promise<unknown>) {
    try {
        await promise;
    } catch (e) {
        if (e instanceof ValidupError) {
            return flattenIssueItems(e.issues);
        }

        throw e;
    }

    throw new Error('expected a failure');
}

describe('arrayOf / recordOf', () => {
    it('validates every array element with a container and returns outputs', async () => {
        const c = new Container();

        c.mount('items', arrayOf(createChild()));

        expect(await c.run({ items: [{ name: 'a' }, { name: 'b' }] }))
            .toEqual({ items: [{ name: 'a' }, { name: 'b' }] });
    });

    it('collects every element failure with indexed paths', async () => {
        const c = new Container();

        c.mount('items', arrayOf(createChild()));

        const items = await catchIssues(c.run({ items: [{ name: 1 }, { name: 'ok' }, { name: null }] }));

        expect(items.map((item) => item.path)).toEqual([
            ['items', 0, 'name'],
            ['items', 2, 'name'],
        ]);
    });

    it('collects element failures from a bare validator', async () => {
        const c = new Container();

        c.mount('tags', arrayOf(str));

        const items = await catchIssues(c.run({ tags: ['a', 1, 'b', false] }));

        expect(items.map((item) => item.path)).toEqual([['tags', 1], ['tags', 3]]);
        expect(items[0].code).toEqual(IssueCode.VALUE_INVALID);
    });

    it('rejects a non-array with one VALUE_INVALID at the mount path', async () => {
        const c = new Container();

        c.mount('items', arrayOf(str));

        for (const value of [null, 'abc', { 0: 'a' }]) {
            const items = await catchIssues(c.run({ items: value }));

            expect(items).toHaveLength(1);
            expect(items[0].code).toEqual(IssueCode.VALUE_INVALID);
            expect(items[0].message).toEqual('Value must be an array.');
            expect(items[0].path).toEqual(['items']);
        }
    });

    it('accepts an empty array / empty record', async () => {
        const c = new Container();

        c.mount('items', arrayOf(str));
        c.mount('hosts', recordOf(str));

        expect(await c.run({ items: [], hosts: {} })).toEqual({ items: [], hosts: {} });
    });

    it('recordOf validates record values with key paths', async () => {
        const c = new Container();

        c.mount('hosts', recordOf(str));

        expect(await c.run({ hosts: { 'a.example': 'x', b: 'y' } }))
            .toEqual({ hosts: { 'a.example': 'x', b: 'y' } });

        const items = await catchIssues(c.run({ hosts: { 'a.example': 1, b: 'y' } }));

        expect(items).toHaveLength(1);
        expect(items[0].path).toEqual(['hosts', 'a.example']);
    });

    it('recordOf rejects an array and null', async () => {
        const c = new Container();

        c.mount('hosts', recordOf(str));

        for (const value of [[], null, 'abc']) {
            const items = await catchIssues(c.run({ hosts: value }));

            expect(items).toHaveLength(1);
            expect(items[0].code).toEqual(IssueCode.VALUE_INVALID);
            expect(items[0].message).toEqual('Value must be an object.');
            expect(items[0].path).toEqual(['hosts']);
        }
    });

    it('extends ctx.key and ctx.path per element', async () => {
        const seen: [string, PropertyKey[]][] = [];
        const spy: ValidatorFn = (ctx) => {
            seen.push([ctx.key, ctx.path]);
        };

        await arrayOf(spy).run({
            key: 'items',
            path: ['items'],
            value: ['a', 'b'],
            data: {},
            context: undefined,
        });
        await recordOf(spy).run({
            key: '',
            path: [],
            value: { x: 1 },
            data: {},
            context: undefined,
        });

        expect(seen).toEqual([
            ['items[0]', ['items', 0]],
            ['items[1]', ['items', 1]],
            ['x', ['x']],
        ]);
    });

    it('passes through undefined returns', async () => {
        const c = new Container();

        c.mount('items', arrayOf(() => undefined));
        c.mount('hosts', recordOf((ctx) => (ctx.value === 'up' ? 'UP' : undefined)));

        expect(await c.run({ items: [1, 'a'], hosts: { a: 'up', b: 'down' } }))
            .toEqual({ items: [1, 'a'], hosts: { a: 'UP', b: 'down' } });
    });

    it('works under runSync and raises RunSyncViolationError for an async child', () => {
        const c = new Container();

        c.mount('items', arrayOf(createChild()));
        c.mount('hosts', recordOf(str));

        expect(c.runSync({ items: [{ name: 'a' }], hosts: { a: 'b' } }))
            .toEqual({ items: [{ name: 'a' }], hosts: { a: 'b' } });

        const asyncChild = new Container();

        asyncChild.mount('name', async (ctx) => ctx.value);

        const d = new Container();

        d.mount('items', arrayOf(asyncChild));

        expect(() => d.runSync({ items: [{ name: 'a' }] })).toThrow(RunSyncViolationError);

        const e = new Container();

        e.mount('items', arrayOf(async (ctx) => ctx.value));

        expect(() => e.runSync({ items: ['a'] })).toThrow(RunSyncViolationError);
    });

    it('rethrows abort mid-collection', async () => {
        const controller = new AbortController();
        const reason = new Error('stop');
        const calls: number[] = [];

        const c = new Container();

        c.mount('items', arrayOf((ctx) => {
            calls.push(ctx.value as number);

            if (ctx.value === 1) {
                controller.abort(reason);
            }

            return ctx.value;
        }));

        await expect(c.run({ items: [0, 1, 2] }, { signal: controller.signal })).rejects.toBe(reason);
        expect(calls).toEqual([0, 1]);
    });

    it('rethrows abort raised by an element', async () => {
        const controller = new AbortController();
        const reason = new Error('stop');

        const c = new Container();

        c.mount('items', arrayOf((ctx) => {
            controller.abort(reason);

            throw reason;
        }));

        await expect(c.run({ items: [0, 1] }, { signal: controller.signal })).rejects.toBe(reason);
    });

    it('rethrows the original ValidupError when a container element aborts the run', async () => {
        for (const wrap of [(c: Container) => arrayOf(c), (c: Container) => compose([c])]) {
            const controller = new AbortController();
            const saved = new ValidupError([defineIssueItem({ path: ['x'], message: 'stop' })]);
            const child = new Container();

            child.mount('x', () => {
                controller.abort(saved);

                throw saved;
            });

            const c = new Container();

            c.mount('items', wrap(child));

            const input = { items: [{ x: 1 }] };

            await expect(c.run(input, { signal: controller.signal })).rejects.toBe(saved);
        }
    });

    it('rejects with signal.reason when the last element aborts and returns', async () => {
        const reason = new Error('stop');

        for (const factory of [arrayOf, recordOf]) {
            const controller = new AbortController();
            const c = new Container();

            c.mount('items', factory((ctx) => {
                controller.abort(reason);

                return ctx.value;
            }));

            const items = factory === arrayOf ? [0] : { a: 0 };

            await expect(c.run({ items }, { signal: controller.signal })).rejects.toBe(reason);
        }
    });

    it('reports a throwing element getter at the element path and runs siblings', async () => {
        const seen: unknown[] = [];
        const target = (ctx: { value: unknown }) => {
            seen.push(ctx.value);

            if (ctx.value === 'bad') {
                throw new Error('bad');
            }

            return ctx.value;
        };

        const array = ['bad', 'x', 'y'];

        Object.defineProperty(array, 1, {
            get() {
                throw new Error('getter');
            },
            enumerable: true,
        });

        const record = {
            a: 'bad',
            b: 'x',
            c: 'y',
        };

        Object.defineProperty(record, 'b', {
            get() {
                throw new Error('getter');
            },
            enumerable: true,
        });

        const c = new Container();

        c.mount('list', arrayOf(target));
        c.mount('map', recordOf(target));

        const items = await catchIssues(c.run({ list: array, map: record }));

        expect(items.map((item) => item.path)).toEqual([
            ['list', 0],
            ['list', 1],
            ['map', 'a'],
            ['map', 'b'],
        ]);
        expect(seen).toEqual(['bad', 'y', 'bad', 'y']);
    });

    it('describes as array items / additionalProperties', () => {
        expect(arrayOf(str).describe!({})).toEqual({ type: 'array', items: { type: 'string' } });
        expect(recordOf(str).describe!({})).toEqual({ type: 'object', additionalProperties: { type: 'string' } });
        expect(arrayOf((c) => c.value).describe!({})).toEqual({ type: 'array', items: {} });
        expect(arrayOf(createChild()).describe!({})).toEqual({
            type: 'array',
            items: {
                type: 'object',
                properties: { name: { type: 'string' } },
                required: ['name'],
            },
        });
    });

    it('describes self-contained when the target schema has $defs and a root ref', () => {
        const tree = defineValidator({
            run: (ctx) => ctx.value,
            describe: () => ({
                $schema: 'https://json-schema.org/draft/2020-12/schema',
                type: 'object',
                properties: {
                    leaf: { $ref: '#/$defs/Leaf' },
                    children: { type: 'array', items: { $ref: '#' } },
                },
                $defs: { Leaf: { type: 'string' } },
            }),
        });

        for (const [schema, prefix] of [
            [arrayOf(tree).describe!({}), 'items_'],
            [recordOf(tree).describe!({}), 'values_'],
        ] as [JSONSchema, string][]) {
            expect(schema.$schema).toBeUndefined();
            expect(Object.keys(schema.$defs as object).every((name) => name.startsWith(prefix))).toBe(true);

            const refs: string[] = [];
            const walk = (input: unknown) => {
                if (Array.isArray(input)) {
                    input.forEach(walk);
                } else if (input && typeof input === 'object') {
                    for (const [key, value] of Object.entries(input)) {
                        if (key === '$ref' && typeof value === 'string') {
                            refs.push(value);
                        } else {
                            walk(value);
                        }
                    }
                }
            };

            walk(schema);

            expect(refs.length).toBeGreaterThan(0);

            for (const ref of refs) {
                expect(ref.startsWith('#/$defs/')).toBe(true);

                const resolved = ref.slice(2).split('/')
                    .reduce<any>((acc, segment) => (acc ? acc[segment] : undefined), schema);

                expect(resolved).toBeDefined();
            }
        }
    });

    it('omits $defs when the target has none', () => {
        expect(arrayOf(str).describe!({})).not.toHaveProperty('$defs');
    });

    it('is always sideEffect: true, whatever the target', () => {
        expect(arrayOf(createChild()).sideEffect).toBe(true);
        expect(recordOf(createChild()).sideEffect).toBe(true);
        expect(arrayOf(defineValidator({ run: (ctx) => ctx.value, sideEffect: true })).sideEffect).toBe(true);
        expect(arrayOf(str).sideEffect).toBe(true);
        expect(recordOf(str).sideEffect).toBe(true);
        expect(arrayOf((ctx) => ctx.value).sideEffect).toBe(true);
    });

    it('re-validates a collection mutated in place under a shared ResultCache', async () => {
        const cache = new ResultCache();
        const c = new Container();

        c.mount('tags', arrayOf(str));
        c.mount('hosts', recordOf(str));

        const data = { tags: ['a', 'b'], hosts: { x: 'y' } as Record<string, unknown> };

        expect(await c.run(data, { cache })).toEqual({ tags: ['a', 'b'], hosts: { x: 'y' } });

        (data.tags as unknown[])[1] = 5;
        data.hosts.x = 6;

        const items = await catchIssues(c.run(data, { cache }));

        expect(items.map((item) => item.path)).toEqual([['tags', 1], ['hosts', 'x']]);

        (data.tags as unknown[])[1] = 'c';
        data.hosts.x = 'z';

        expect(await c.run(data, { cache })).toEqual({ tags: ['a', 'c'], hosts: { x: 'z' } });
    });

    it('recordOf rejects non-plain objects', async () => {
        class Point {
            x = 'a';
        }

        const c = new Container();

        c.mount('hosts', recordOf(str));

        for (const value of [new Date(), new Map([['a', 'b']]), new Set(['a']), new Point()]) {
            const items = await catchIssues(c.run({ hosts: value }));

            expect(items).toHaveLength(1);
            expect(items[0].code).toEqual(IssueCode.VALUE_INVALID);
            expect(items[0].message).toEqual('Value must be an object.');
            expect(items[0].path).toEqual(['hosts']);
        }
    });

    it('recordOf accepts a null-prototype record', async () => {
        const hosts = Object.create(null) as Record<string, unknown>;

        hosts.a = 'b';

        const c = new Container();

        c.mount('hosts', recordOf(str));

        expect(await c.run({ hosts })).toEqual({ hosts: { a: 'b' } });
    });

    it('visits array holes as undefined and returns a dense array', async () => {
        const sparse: unknown[] = [];

        sparse[0] = 'a';
        sparse[2] = 'c';

        const output = await arrayOf((ctx) => (ctx.value === undefined ? 'hole' : ctx.value)).run({
            key: 'items',
            path: ['items'],
            value: sparse,
            data: {},
            context: undefined,
        });

        expect(output).toEqual(['a', 'hole', 'c']);
        expect(Object.keys(output as unknown[])).toEqual(['0', '1', '2']);
    });

    it('composes with an array-level schema (hub pattern)', async () => {
        const minItems1: ValidatorFn = (ctx) => {
            if (!Array.isArray(ctx.value) || ctx.value.length < 1) {
                throw createValidupError(ctx.value, IssueCode.VALUE_INVALID, 'at least one item');
            }
        };

        const c = new Container();

        c.mount('items', compose([minItems1, arrayOf(createChild())]));

        expect(await c.run({ items: [{ name: 'a' }] })).toEqual({ items: [{ name: 'a' }] });

        const empty = await catchIssues(c.run({ items: [] }));

        expect(empty.map((item) => item.message)).toEqual(['at least one item']);

        const bad = await catchIssues(c.run({ items: [{ name: 'a' }, { name: 2 }] }));

        expect(bad.map((item) => item.path)).toEqual([['items', 1, 'name']]);
    });
});

describe('arrayOf / recordOf: target validation', () => {
    it.each([
        ['undefined', undefined],
        ['null', null],
        ['a string', 'isString'],
        ['a plain object', { name: 'x' }],
        ['a number', 1],
    ])('throws a TypeError at factory time for %s', (_, target) => {
        expect(() => arrayOf(target as any)).toThrow(TypeError);
        expect(() => recordOf(target as any)).toThrow(TypeError);
    });

    it('accepts a function, a descriptor and a container', () => {
        expect(() => arrayOf((ctx) => ctx.value)).not.toThrow();
        expect(() => arrayOf(str)).not.toThrow();
        expect(() => recordOf(new Container())).not.toThrow();
    });
});

describe('arrayOf / recordOf: a failure that carries no issues', () => {
    const empty: ValidatorFn = () => {
        throw new ValidupError();
    };

    it('arrayOf fails under run and runSync with one VALUE_INVALID at the element path', async () => {
        const c = new Container();

        c.mount('items', arrayOf(empty));

        const items = await catchIssues(c.run({ items: [1] }));

        expect(items).toHaveLength(1);
        expect(items[0]?.code).toBe(IssueCode.VALUE_INVALID);
        expect(items[0]?.path).toEqual(['items', 0]);
        expect(items[0]?.message).toBe('Property items[0] is invalid');

        const result = c.safeRunSync({ items: [1] });

        expect(result.success).toBe(false);
        expect(result.success ? [] : flattenIssueItems(result.error.issues).map((item) => item.path))
            .toEqual([['items', 0]]);
    });

    it('recordOf fails under run and runSync with one VALUE_INVALID at the record key', async () => {
        const c = new Container();

        c.mount('hosts', recordOf(empty));

        const items = await catchIssues(c.run({ hosts: { a: 1 } }));

        expect(items).toHaveLength(1);
        expect(items[0]?.code).toBe(IssueCode.VALUE_INVALID);
        expect(items[0]?.path).toEqual(['hosts', 'a']);
        expect(items[0]?.message).toBe('Property hosts.a is invalid');

        const result = c.safeRunSync({ hosts: { a: 1 } });

        expect(result.success).toBe(false);
        expect(result.success ? [] : flattenIssueItems(result.error.issues).map((item) => item.path))
            .toEqual([['hosts', 'a']]);
    });
});
