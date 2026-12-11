/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import type { ContainerInput, ContainerRunOptions, Result } from '../../src';
import {
    isContainerUnit,
    isValidatorUnit,
    toUnit,
    unitSideEffect,
} from '../../src/container/unit';
import {
    Container,
    OptionalValue,
    arrayOf,
    compose,
    defineSchema,
    defineValidator,
    recordOf,
} from '../../src';

type Mode = 'run' | 'runSync' | 'parallel';

const MODES: Mode[] = ['run', 'runSync', 'parallel'];

function safeRunIn(
    mode: Mode,
    container: Container<any>,
    input: Record<string, any>,
    options: ContainerRunOptions = {},
): Promise<Result<any>> | Result<any> {
    if (mode === 'runSync') {
        return container.safeRunSync(input, options);
    }

    return container.safeRun(input, mode === 'parallel' ? { ...options, parallel: true } : options);
}

const OPTIONAL_EMPTY = {
    optionalValue: [
        OptionalValue.UNDEFINED,
        OptionalValue.NULL,
        OptionalValue.EMPTY_STRING,
    ],
};

function buildItem() {
    const item = new Container();

    item.mount('name', (ctx) => {
        if (typeof ctx.value !== 'string' || ctx.value.length === 0) {
            throw new Error('NAME_REQUIRED');
        }

        return ctx.value;
    });
    item.mount('note', { optional: true }, (ctx) => {
        if (ctx.value === '') {
            throw new Error('NOTE_EMPTY');
        }

        return ctx.value;
    });

    return item;
}

describe('mount targets', () => {
    describe.each(MODES)('%s', (mode) => {
        it('should let an arrayOf element container inherit the run-level optionalValue', async () => {
            const parent = new Container();

            parent.mount('items', arrayOf(buildItem()));

            const result = await safeRunIn(mode, parent, { items: [{ name: 'x', note: '' }] }, OPTIONAL_EMPTY);

            expect(result.success).toBe(true);
        });

        it('should let a recordOf element container inherit the run-level optionalValue', async () => {
            const parent = new Container();

            parent.mount('items', recordOf(buildItem()));

            const result = await safeRunIn(mode, parent, { items: { a: { name: 'x', note: '' } } }, OPTIONAL_EMPTY);

            expect(result.success).toBe(true);
        });

        it('should let a compose element container inherit the run-level optionalValue', async () => {
            const parent = new Container();

            parent.mount('item', compose([buildItem()]));

            const result = await safeRunIn(mode, parent, { item: { name: 'x', note: '' } }, OPTIONAL_EMPTY);

            expect(result.success).toBe(true);
        });

        it('should keep a required mount inside an element required', async () => {
            const parent = new Container();

            parent.mount('items', arrayOf(buildItem()));

            const result = await safeRunIn(mode, parent, { items: [{ name: '' }] }, OPTIONAL_EMPTY);

            expect(result.success).toBe(false);
        });

        it('should invoke an overridden run of a subclass mounted as a child and as an element', async () => {
            const calls: string[] = [];

            class Overriding extends Container<any> {
                override async run(input?: ContainerInput<any>, options?: ContainerRunOptions<any>): Promise<any> {
                    calls.push('run');

                    return { overridden: true, path: options?.path };
                }

                override runSync(input?: ContainerInput<any>, options?: ContainerRunOptions<any>): any {
                    calls.push('runSync');

                    return { overridden: true, path: options?.path };
                }
            }

            const parent = new Container();

            parent.mount('child', new Overriding());
            parent.mount('list', arrayOf(new Overriding()));

            const result = await safeRunIn(mode, parent, { child: {}, list: [{}] });

            expect(result.success).toBe(true);
            expect(calls).toEqual(mode === 'runSync' ? ['runSync', 'runSync'] : ['run', 'run']);
            expect(result.data).toEqual({
                child: { overridden: true, path: ['child'] },
                list: [{ overridden: true, path: ['list', 0] }],
            });
        });

        it('should mount a builder on a container', async () => {
            const parent = new Container();

            parent.mount('child', defineSchema().mount('name', (ctx) => `${ctx.value}!`));

            const result = await safeRunIn(mode, parent, { child: { name: 'a' } });

            expect(result.data).toEqual({ child: { name: 'a!' } });
        });
    });

    it('should expose the inherited run options on the validator context', async () => {
        const seen: Record<string, unknown>[] = [];
        const parent = new Container();

        parent.mount('a', (ctx) => {
            seen.push({
                optionalValue: ctx.optionalValue,
                hasOptionalAs: Object.prototype.hasOwnProperty.call(ctx, 'optionalAs'),
                parallel: ctx.parallel,
            });

            return ctx.value;
        });

        await parent.run({ a: 1 }, {
            optionalValue: OptionalValue.NULL, 
            optionalAs: undefined, 
            parallel: true, 
        });
        await parent.run({ a: 1 });

        expect(seen).toEqual([
            {
                optionalValue: OptionalValue.NULL, 
                hasOptionalAs: true, 
                parallel: true, 
            },
            {
                optionalValue: undefined, 
                hasOptionalAs: false, 
                parallel: undefined, 
            },
        ]);
    });

    it('should not report parallel on the context under runSync', () => {
        const seen: unknown[] = [];
        const item = new Container();

        item.mount('a', (ctx) => {
            seen.push(ctx.parallel);

            return ctx.value;
        });

        const parent = new Container();

        parent.mount('a', (ctx) => {
            seen.push(ctx.parallel);

            return ctx.value;
        });
        parent.mount('items', arrayOf(item));

        parent.runSync({ a: 1, items: [{ a: 1 }] }, { parallel: true });

        expect(seen).toEqual([undefined, undefined]);
    });

    it('should reject a non-mountable target with a TypeError at mount time', () => {
        const parent = new Container();

        expect(() => parent.mount('a', 42 as any)).toThrow(SyntaxError);
        expect(() => arrayOf(42 as any)).toThrow(TypeError);
    });

    it('should treat an object that is both a builder and a container as a container', async () => {
        const built = new Container();

        built.mount('x', () => 'from-build');

        const hybrid = {
            run: async () => ({ x: 'from-run' }),
            safeRun: async () => ({ success: true, data: { x: 'from-run' } }),
            mount: () => hybrid,
            build: () => built,
        };

        const parent = new Container();

        parent.mount('child', hybrid as any);

        expect(await parent.run({ child: {} })).toEqual({ child: { x: 'from-run' } });
    });

    it('should mount a Container subclass that defines build() as a container', async () => {
        // Same shape as a subclass declaring `build()`: a real container that
        // also exposes `build` + `mount`.
        const entity = new Container<{ name: string }>();

        entity.mount('name', (ctx) => `${ctx.value}!`);
        Object.assign(entity, { build: () => ({ name: 'not-a-container' }) });

        const parent = new Container();

        parent.mount('entity', entity);

        expect(await parent.run({ entity: { name: 'a' } })).toEqual({ entity: { name: 'a!' } });
    });

    it('should reject a builder whose build() does not return a container', () => {
        const builder = {
            mount: () => builder,
            build: () => ({ name: 'not-a-container' }),
        };

        expect(() => new Container().mount('a', builder as any)).toThrow(TypeError);
    });

    it('should classify every mount target into a tagged unit', () => {
        const container = new Container();
        const builder = defineSchema().mount('a', () => 1);
        const fn = () => 1;
        const validator = defineValidator({ sideEffect: true, run: () => 1 });

        const units = [toUnit(container, 'x'), toUnit(builder, 'x'), toUnit(fn, 'x'), toUnit(validator, 'x')];

        expect(units.map((unit) => unit.type)).toEqual(['container', 'container', 'validator', 'validator']);
        expect(units.map((unit) => isContainerUnit(unit))).toEqual([true, true, false, false]);
        expect(units.map((unit) => isValidatorUnit(unit))).toEqual([false, false, true, true]);
        expect(units.map((unit) => unitSideEffect(unit))).toEqual([true, true, undefined, true]);
    });
});
