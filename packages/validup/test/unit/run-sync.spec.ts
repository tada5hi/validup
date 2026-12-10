/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import type { ValidatorFn } from '../../src';
import { Container, ValidupError, compose } from '../../src';
// Imported by direct module path on purpose: `run-sync-violation.ts` is
// deliberately left out of `container/index.ts` (internal plumbing, not public
// API — the exported counterpart is `isPathsStrictViolation`). Do not "fix"
// this by adding a barrel line.
import { RunSyncViolationError, isRunSyncViolation } from '../../src/container/run-sync-violation';

const isString: ValidatorFn = (ctx) => {
    if (typeof ctx.value !== 'string') {
        throw new Error('Value is not a string');
    }

    return ctx.value;
};

const isNumber: ValidatorFn = (ctx) => {
    if (typeof ctx.value !== 'number') {
        throw new Error('Value is not a number');
    }

    return ctx.value;
};

describe('Container.runSync', () => {
    it('should validate synchronously when every mount is sync', () => {
        const container = new Container<{ name: string, age: number }>();

        container.mount('name', isString);
        container.mount('age', isNumber);

        const out = container.runSync({ name: 'Peter', age: 30 });

        expect(out.name).toEqual('Peter');
        expect(out.age).toEqual(30);
    });

    it('should throw when a validator returns a Promise', () => {
        const container = new Container<{ name: string }>();

        container.mount('name', async (ctx) => ctx.value);

        expect(() => container.runSync({ name: 'Peter' })).toThrow(/returned a Promise/);
    });

    it('should aggregate sync validator failures into a ValidupError', () => {
        const container = new Container<{ name: string, age: number }>();

        container.mount('name', isString);
        container.mount('age', isNumber);

        try {
            container.runSync({ name: 42, age: 'thirty' });
            expect.fail('expected runSync to throw');
        } catch (e) {
            expect(e).toBeInstanceOf(ValidupError);

            if (e instanceof ValidupError) {
                expect(e.issues).toHaveLength(2);
            }
        }
    });

    it('should descend into nested containers that implement runSync', () => {
        const inner = new Container<{ city: string }>();

        inner.mount('city', isString);

        const outer = new Container<{ address: { city: string } }>();

        outer.mount('address', inner);

        const out = outer.runSync({ address: { city: 'Berlin' } });

        expect(out.address?.city).toEqual('Berlin');
    });

    it('should throw when a nested container does not implement runSync', () => {
        const child: any = {
            run: async (input: any) => input,
            safeRun: async () => ({ success: true, data: {} }),
        };

        const parent = new Container<{ nested: Record<string, unknown> }>();

        parent.mount('nested', child);

        expect(() => parent.runSync({ nested: { a: 1 } })).toThrow(/does not implement runSync/);
    });

    it('should respect group filtering', () => {
        const container = new Container<{ name: string, code: string }>();

        container.mount('name', { group: 'create' }, isString);
        container.mount('code', { group: 'update' }, isString);

        const out = container.runSync({ name: 'Peter', code: 42 } as any, { group: 'create' });

        expect(out.name).toEqual('Peter');
        expect(out.code).toBeUndefined();
    });

    it('should fill defaults', () => {
        const container = new Container<{ role: string }>();
        const out = container.runSync({}, { defaults: { role: 'user' } });

        expect(out.role).toEqual('user');
    });

    it('should surface a RunSyncViolationError the guard recognises', () => {
        expect.assertions(3);

        const container = new Container<{ name: string }>();

        container.mount('name', async (ctx) => ctx.value);

        try {
            container.runSync({ name: 'Peter' });
        } catch (e) {
            // The production throw site must stay recognisable by the guard —
            // `collectExecutionFailure` / `wrapSafeRunError` both branch on it
            // to rethrow structurally instead of folding into an issue.
            expect(isRunSyncViolation(e)).toBe(true);
            expect(e).toBeInstanceOf(RunSyncViolationError);
            expect(e).not.toBeInstanceOf(ValidupError);
        }
    });

    it('should expose runSync on safeRunSync as a Result wrapper', () => {
        const container = new Container<{ name: string }>();

        container.mount('name', isString);

        const ok = container.safeRunSync({ name: 'Peter' });

        expect(ok.success).toBe(true);

        if (ok.success) {
            expect(ok.data.name).toEqual('Peter');
        }

        const fail = container.safeRunSync({ name: 42 } as any);

        expect(fail.success).toBe(false);
    });

    it('should rethrow a RunSyncViolationError out of safeRunSync', () => {
        expect.assertions(1);

        const container = new Container<{ name: string }>();

        container.mount('name', async (ctx) => ctx.value);

        try {
            container.safeRunSync({ name: 'Peter' });
        } catch (e) {
            // Structural violations escape the Result wrapper — they mean the
            // graph can't be run synchronously, not that the input is invalid.
            expect(isRunSyncViolation(e)).toBe(true);
        }
    });
});

describe('isRunSyncViolation', () => {
    // Duck-typed by design: a violation thrown by a *duplicate* copy of the
    // package (or across a realm boundary) fails `instanceof`, so the guard
    // also accepts anything carrying the class's `name`.

    it('accepts a real RunSyncViolationError', () => {
        const error = new RunSyncViolationError('boom');

        expect(isRunSyncViolation(error)).toBe(true);
        expect(error.name).toBe('RunSyncViolationError');
    });

    it('accepts a foreign error carrying the same name', () => {
        expect(isRunSyncViolation({ name: 'RunSyncViolationError' })).toBe(true);
        expect(isRunSyncViolation(
            Object.assign(new Error('boom'), { name: 'RunSyncViolationError' }),
        )).toBe(true);
    });

    it('rejects everything else', () => {
        expect(isRunSyncViolation(new Error('boom'))).toBe(false);
        expect(isRunSyncViolation(new ValidupError([]))).toBe(false);
        expect(isRunSyncViolation({ name: 'ValidupError' })).toBe(false);
        // The bare string is NOT a violation — the guard reads `.name` off an
        // object, and `'x'.name` is undefined.
        expect(isRunSyncViolation('RunSyncViolationError')).toBe(false);
        expect(isRunSyncViolation(null)).toBe(false);
        expect(isRunSyncViolation(undefined)).toBe(false);
    });
});

describe('ValidatorContext.sync', () => {
    const record = (seen: unknown[]): ValidatorFn => (ctx) => {
        seen.push(ctx.sync);

        return ctx.value;
    };

    it('should be true under runSync / safeRunSync and false under run / safeRun', async () => {
        const seen: unknown[] = [];
        const container = new Container();

        container.mount('name', record(seen));

        container.runSync({ name: 'a' });
        container.safeRunSync({ name: 'a' });
        await container.run({ name: 'a' });
        await container.safeRun({ name: 'a' });

        expect(seen).toEqual([true, true, false, false]);
    });

    it('should be false under runParallel', async () => {
        const seen: unknown[] = [];
        const container = new Container();

        container.mount('name', record(seen));

        await container.run({ name: 'a' }, { parallel: true });

        expect(seen).toEqual([false]);
    });

    it('should be inherited by a nested container', async () => {
        const seen: unknown[] = [];
        const child = new Container();

        child.mount('name', record(seen));

        const parent = new Container();

        parent.mount('child', child);

        parent.runSync({ child: { name: 'a' } });
        await parent.run({ child: { name: 'a' } });

        expect(seen).toEqual([true, false]);
    });

    it('should reach validators and container elements inside compose', async () => {
        const seen: unknown[] = [];
        const branch = new Container();

        branch.mount('name', record(seen));

        const parent = new Container();

        parent.mount('child', compose([record(seen), branch]));

        // compose follows ctx.sync, so the sync run completes and both
        // elements observe the mode.
        expect(parent.runSync({ child: { name: 'a' } })).toEqual({ child: { name: 'a' } });
        await parent.run({ child: { name: 'a' } });

        expect(seen).toEqual([true, true, false, false]);
    });
});

describe('Container.runSync thenable ownership', () => {
    it('should not leak an unhandled rejection from a rejected thenable', async () => {
        const unhandled: unknown[] = [];
        const listener = (reason: unknown) => {
            unhandled.push(reason);
        };

        process.on('unhandledRejection', listener);

        try {
            const container = new Container();

            container.mount('name', () => Promise.reject(new Error('boom')));

            expect(() => container.runSync({ name: 'a' })).toThrow(RunSyncViolationError);

            await new Promise((resolve) => {
                setTimeout(resolve, 10); 
            });
        } finally {
            process.off('unhandledRejection', listener);
        }

        expect(unhandled).toEqual([]);
    });

    it('should report the structural error when then() of the thenable throws', () => {
        const container = new Container();

        container.mount('name', () => ({
            then() {
                throw new Error('subscription failed');
            },
        }));

        expect(() => container.runSync({ name: 'a' })).toThrow(RunSyncViolationError);
    });

    it('should reject an array or function thenable, directly and as a compose element', () => {
        const arrayThenable = () => Object.assign([], {
            then(resolve: (v: unknown) => void) {
                resolve('done'); 
            }, 
        });
        const fnThenable = () => Object.assign(() => undefined, {
            then(resolve: (v: unknown) => void) {
                resolve('done'); 
            }, 
        });

        for (const validator of [arrayThenable, fnThenable]) {
            const direct = new Container();

            direct.mount('name', validator);
            expect(() => direct.runSync({ name: 'a' })).toThrow(RunSyncViolationError);

            const composed = new Container();

            composed.mount('name', compose([validator]));
            expect(() => composed.runSync({ name: 'a' })).toThrow(RunSyncViolationError);
        }
    });

    it('should accept a plain array or function returned synchronously', () => {
        const fn = () => 1;
        const container = new Container();

        container.mount('list', () => [1, 2]);
        container.mount('fn', () => fn);

        expect(container.runSync({ list: 'x', fn: 'y' })).toEqual({ list: [1, 2], fn });
    });
});
