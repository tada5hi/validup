/*
 * Copyright (c) 2024.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import { IssueCode } from '@ebec/core';
import type { ValidatorContext } from '../../src';
import { Container, defineSchema } from '../../src';

describe('module/mount-key', () => {
    it('should mount nested container', async () => {
        const childContainer = new Container();

        childContainer.mount('foo.bar', ((ctx) => ctx));

        const container = new Container();

        container.mount('baz', childContainer);

        const output = await container.run({ baz: { foo: { bar: 1 } } }, { flat: true });

        expect(output['baz.foo.bar']).toMatchObject({
            path: ['baz', 'foo', 'bar'],
            value: 1,
        } satisfies Partial<ValidatorContext>);
    });

    it('should mount container on same level', async () => {
        const childContainer = new Container();

        childContainer.mount('foo', ((ctx) => ctx));

        const container = new Container();

        container.mount('bar', ((ctx) => ctx));
        container.mount(childContainer);

        const output = await container.run({
            foo: 'bar',
            bar: 'baz',
        });

        expect(output.foo).toMatchObject({
            path: ['foo'],
            value: 'bar',
        } satisfies Partial<ValidatorContext>);

        expect(output.bar).toMatchObject({
            path: ['bar'],
            value: 'baz',
        } satisfies Partial<ValidatorContext>);
    });

    it('should support nested key with dot notation', async () => {
        const container = new Container();

        container.mount('foo.bar', ((ctx) => ctx));

        const output = await container.run({ foo: { bar: 1 } }, { flat: true });

        expect(output['foo.bar']).toMatchObject({
            path: ['foo', 'bar'],
            value: 1,
        } satisfies Partial<ValidatorContext>);
    });

    it('should support key with square brackets notation', async () => {
        const container = new Container();

        container.mount('foo[1]', ((ctx) => ctx));

        const output = await container.run({ foo: ['bar', 'baz'] }, { flat: true });

        expect(output['foo[1]']).toMatchObject({
            path: ['foo', 1],
            value: 'baz',
        } satisfies Partial<ValidatorContext>);
    });

    it('should support key with non existent value', async () => {
        const container = new Container();

        container.mount('foo.bar.baz', ((ctx) => ctx));

        const output = await container.run({}, { flat: true });

        expect(output['foo.bar.baz']).toMatchObject({
            path: ['foo', 'bar', 'baz'],
            value: undefined,
        } satisfies Partial<ValidatorContext>);
    });

    it('should support primitive key property', async () => {
        const container = new Container();

        container.mount('foo.toFixed', ((ctx) => ctx));

        const output = await container.run({ foo: 1 });

        expect(output.foo.toFixed).toMatchObject({
            path: ['foo', 'toFixed'],
            value: expect.any(Function),
        } satisfies Partial<ValidatorContext>);
    });

    it.each(['*', 'items.*', 'items.*.name', 'tags[*]', '**.foo', 'foo.**.bar'])('rejects wildcard path %s at mount time', (path) => {
        const container = new Container();

        expect(() => container.mount(path, (ctx) => ctx.value)).toThrow(SyntaxError);
        expect(() => container.mount(path, (ctx) => ctx.value)).toThrow(/arrayOf\(\)/);
    });

    it('rejects wildcard path through the builder', () => {
        expect(() => defineSchema().mount('a.*', (ctx) => ctx.value).build()).toThrow(SyntaxError);
    });

    it('still accepts a literal numeric index', async () => {
        const container = new Container();

        container.mount('foo[1]', (ctx) => ctx.value);
        expect(await container.run({ foo: ['a', 'b'] }, { flat: true })).toEqual({ 'foo[1]': 'b' });
    });

    it('should reject an unsafe path segment at mount time', () => {
        const container = new Container();

        expect(() => container.mount('__proto__.polluted', (ctx) => ctx.value)).toThrow(SyntaxError);
        expect(() => container.mount('a.constructor', (ctx) => ctx.value)).toThrow(SyntaxError);
    });

    it('should accept an escaped literal dot in a mount path', async () => {
        const container = new Container();

        container.mount(String.raw`name\.`, (ctx) => `${ctx.value}!`);
        container.mount(String.raw`a\..b`, (ctx) => `${ctx.value}?`);

        expect(await container.run({ 'name.': 'x', 'a.': { b: 'y' } } as any))
            .toEqual({ 'name.': 'x!', 'a.': { b: 'y?' } });
    });

    it('should give a dotted and a bracketed index mount the same context path and issues', async () => {
        const paths: PropertyKey[][] = [];
        const build = (key: string) => {
            const container = new Container();

            container.mount(key, (ctx) => {
                paths.push(ctx.path);

                throw new Error('bad');
            });

            return container;
        };

        const dotted = await build('items.0.name').safeRun({ items: [{ name: 'x' }] });
        const bracketed = await build('items[0].name').safeRun({ items: [{ name: 'x' }] });

        expect(paths[0]).toEqual(['items', 0, 'name']);
        expect(paths[1]).toEqual(['items', 0, 'name']);
        expect(dotted.success || bracketed.success).toBe(false);

        if (!dotted.success && !bracketed.success) {
            expect(dotted.error.issues).toEqual(bracketed.error.issues);
        }
    });

    it('should not let a returned issue path alias the mount path', async () => {
        const paths: PropertyKey[][] = [];
        const container = new Container();

        container.mount('name', (ctx) => {
            paths.push([...ctx.path]);

            throw new Error('bad');
        });

        const first = await container.safeRun({ name: 'x' });

        if (!first.success) {
            (first.error.issues[0].path as PropertyKey[]).push('detail');
        }

        await container.safeRun({ name: 'x' });

        expect(paths).toEqual([['name'], ['name']]);
    });

    it('should keep a literal bracket in a mount key', async () => {
        const child = new Container();

        child.mount(String.raw`a\[0\]`, (ctx) => `${ctx.value}!`);

        const parent = new Container();

        parent.mount('obj', child);

        expect(await child.run({ 'a[0]': 'x' } as any)).toEqual({ 'a[0]': 'x!' });
        expect(await parent.run({ obj: { 'a[0]': 'y' } } as any)).toEqual({ obj: { 'a[0]': 'y!' } });
    });

    it('should reject an empty path segment at mount time', () => {
        const container = new Container();

        expect(() => container.mount('a..b', (ctx) => ctx.value)).toThrow(SyntaxError);
    });

    it('should reject mount() with no arguments', () => {
        const container = new Container();

        // @ts-expect-error — testing runtime validation, not type-level
        expect(() => container.mount()).toThrow(SyntaxError);
    });

    it('should reject mount() with more than three arguments', () => {
        const container = new Container();
        const validator = (ctx: ValidatorContext) => ctx.value;

        expect(
            () => (container.mount as (...args: unknown[]) => void)('foo', { optional: true }, validator, 'extra'),
        ).toThrow(/at most 3 arguments/);
    });

    it('should reject mount() with multiple string arguments', () => {
        const container = new Container();
        const validator = (ctx: ValidatorContext) => ctx.value;

        expect(
            () => (container.mount as (...args: unknown[]) => void)('foo', 'bar', validator),
        ).toThrow(/multiple string arguments/);
    });

    it('should reject mount() with multiple validator/container arguments', () => {
        const container = new Container();
        const validator = (ctx: ValidatorContext) => ctx.value;

        expect(
            () => (container.mount as (...args: unknown[]) => void)('foo', validator, validator),
        ).toThrow(/multiple validator\/container arguments/);
    });

    it('should reject mount() with multiple options objects', () => {
        const container = new Container();

        // Three args (path + two options objects) stays within the arity
        // guard so the duplicate-options branch is the one that fires.
        // Passing a fourth (validator) would trip the >3 args guard first.
        expect(
            () => (container.mount as (...args: unknown[]) => void)('foo', { optional: true }, { group: 'a' }),
        ).toThrow(/multiple options objects/);
    });

    it('should give dotted and bracketed spellings of one path the same identity', async () => {
        const trim = (ctx: ValidatorContext) => (ctx.value as string).trim();
        const exact = (ctx: ValidatorContext) => {
            if (ctx.value !== 'b') {
                throw new Error(`untrimmed: ${String(ctx.value)}`);
            }

            return ctx.value;
        };

        const container = new Container();

        container.mount('foo[1]', trim);
        container.mount('foo.1', exact);

        await expect(container.run({ foo: ['a', ' b '] }, { flat: true })).resolves.toEqual({ 'foo[1]': 'b' });
        expect(container.runSync({ foo: ['a', ' b '] }, { flat: true })).toEqual({ 'foo[1]': 'b' });

        const nested = new Container();

        nested.mount('foo.0.bar', trim);
        nested.mount('foo[0].bar', exact);

        await expect(nested.run({ foo: [{ bar: ' b ' }] }, { flat: true })).resolves.toEqual({ 'foo[0].bar': 'b' });
        // Parallel captures every value before any mount runs, so the
        // second mount sees the untrimmed input.
        await expect(nested.run({ foo: [{ bar: ' b ' }] }, { parallel: true, flat: true })).rejects.toMatchObject({
            issues: [{
                path: ['foo', 0, 'bar'],
                code: IssueCode.VALUE_INVALID,
                message: 'untrimmed:  b ',
            }],
        });
    });

    it('should keep a spelling whose canonical form would change its meaning', async () => {
        const container = new Container();

        container.mount('codes.01', (ctx) => ctx.value);

        await expect(container.run({ codes: { '01': 'x' } }, { flat: true })).resolves.toEqual({ 'codes.01': 'x' });
    });

    describe('path filters match either spelling', () => {
        const spellings = [['foo.1', 'foo[1]'], ['foo[1]', 'foo.1'], ['foo.1', 'foo.1'], ['foo[1]', 'foo[1]']];

        for (const [mountPath, filterPath] of spellings) {
            for (const pathsStrict of [false, true]) {
                it(`mount ${mountPath}, filter ${filterPath}, pathsStrict ${pathsStrict}`, async () => {
                    const container = new Container();

                    container.mount('foo[0]', (ctx) => ctx.value);
                    container.mount(mountPath, (ctx) => ctx.value);

                    await expect(container.run({ foo: ['a', 'b'] }, {
                        flat: true,
                        pathsStrict,
                        pathsToInclude: [filterPath],
                    })).resolves.toEqual({ 'foo[1]': 'b' });

                    await expect(container.run({ foo: ['a', 'b'] }, {
                        flat: true,
                        pathsStrict,
                        pathsToExclude: [filterPath],
                    })).resolves.toEqual({ 'foo[0]': 'a' });
                });
            }
        }

        it('forwards a remainder of either spelling into a child container', async () => {
            const child = new Container();

            child.mount('bar', (ctx) => ctx.value);
            child.mount('baz', (ctx) => ctx.value);

            for (const mountPath of ['foo.0', 'foo[0]']) {
                const container = new Container();

                container.mount(mountPath, child);

                for (const filterPath of ['foo.0.bar', 'foo[0].bar']) {
                    for (const pathsStrict of [false, true]) {
                        await expect(container.run({ foo: [{ bar: 1, baz: 2 }] }, {
                            flat: true,
                            pathsStrict,
                            pathsToInclude: [filterPath],
                        })).resolves.toEqual({ 'foo[0].bar': 1 });

                        await expect(container.run({ foo: [{ bar: 1, baz: 2 }] }, {
                            flat: true,
                            pathsStrict,
                            pathsToExclude: [filterPath],
                        })).resolves.toEqual({ 'foo[0].baz': 2 });
                    }
                }
            }
        });

        it('applies either spelling to describe()', () => {
            for (const mountPath of ['foo.1', 'foo[1]']) {
                for (const filterPath of ['foo.1', 'foo[1]']) {
                    const included = new Container({ pathsToInclude: [filterPath] });

                    included.mount('a', (ctx) => ctx.value);
                    included.mount(mountPath, (ctx) => ctx.value);
                    expect(Object.keys(included.describe().properties as object)).toEqual(['foo']);

                    const excluded = new Container({ pathsToExclude: [filterPath] });

                    excluded.mount('a', (ctx) => ctx.value);
                    excluded.mount(mountPath, (ctx) => ctx.value);
                    expect(Object.keys(excluded.describe().properties as object)).toEqual(['a']);
                }
            }
        });
    });
});
