/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import type { ValidatorFn } from '../../src';
import {
    Container,
    ResultCache,
    ValidupError,
    arrayOf,
} from '../../src';

describe('Container.run parallel mode', () => {
    it('should run independent async validators concurrently', async () => {
        // Barrier-style assertion: prove both validators have *started* before
        // either is allowed to finish. If the runtime were sequential the
        // second `started` resolution would block on the first validator's
        // completion, which can't happen until the test releases it.
        const { promise: release, resolve: releaseAll } = Promise.withResolvers<void>();
        const startedSignals: Promise<void>[] = [];
        const startedResolvers: Array<() => void> = [];

        const barrier = (label: string): ValidatorFn => {
            const idx = startedSignals.length;

            startedSignals.push(new Promise<void>((resolve) => {
                startedResolvers[idx] = resolve;
            }));

            return async () => {
                startedResolvers[idx]?.();
                await release;

                return label;
            };
        };

        const container = new Container<{ a: string, b: string }>();

        container.mount('a', barrier('A'));
        container.mount('b', barrier('B'));

        const runPromise = container.run({ a: 1, b: 1 }, { parallel: true });

        // If `parallel: true` is honored, both validators start before either
        // is released — `Promise.all(startedSignals)` resolves immediately.
        // In sequential mode this `await` would deadlock (the second
        // validator hasn't been called yet), so we cap with a short timeout
        // that clearly distinguishes the two.
        await Promise.race([
            Promise.all(startedSignals),
            new Promise<void>((_, reject) => {
                setTimeout(() => reject(new Error('timeout: validators did not start in parallel')), 200);
            }),
        ]);

        releaseAll?.();

        const out = await runPromise;

        expect(out.a).toEqual('A');
        expect(out.b).toEqual('B');
    });

    it('should aggregate failures from all parallel validators', async () => {
        const failing: ValidatorFn = async () => {
            throw new Error('boom');
        };

        const container = new Container<{ a: string, b: string }>();

        container.mount('a', failing);
        container.mount('b', failing);

        try {
            await container.run({ a: 1, b: 1 }, { parallel: true });
            expect.fail('expected ValidupError');
        } catch (e) {
            expect(e).toBeInstanceOf(ValidupError);

            if (e instanceof ValidupError) {
                expect(e.issues).toHaveLength(2);
            }
        }
    });

    it('should preserve registration order when issuing failures', async () => {
        const failingFirst: ValidatorFn = async () => {
            await new Promise<void>((r) => {
                setTimeout(r, 20);
            });

            throw new Error('first');
        };
        const failingSecond: ValidatorFn = async () => {
            // Resolves earlier than first, but should still come second
            // in `issues[]` because `a` was registered first.
            throw new Error('second');
        };

        const container = new Container<{ a: string, b: string }>();

        container.mount('a', failingFirst);
        container.mount('b', failingSecond);

        try {
            await container.run({ a: 1, b: 1 }, { parallel: true });
            expect.fail('expected ValidupError');
        } catch (e) {
            if (e instanceof ValidupError) {
                expect(e.issues[0]?.path).toEqual(['a']);
                expect(e.issues[1]?.path).toEqual(['b']);
            }
        }
    });

    it('should propagate abort across parallel mounts', async () => {
        const controller = new AbortController();
        const stallable: ValidatorFn = async (ctx) => {
            await new Promise((resolve, reject) => {
                const t = setTimeout(resolve, 100);

                ctx.signal?.addEventListener('abort', () => {
                    clearTimeout(t);
                    reject(ctx.signal!.reason);
                });
            });

            return ctx.value;
        };

        const container = new Container<{ a: string, b: string }>();

        container.mount('a', stallable);
        container.mount('b', stallable);

        setTimeout(() => controller.abort(), 10);

        try {
            await container.run({ a: 1, b: 1 }, { parallel: true, signal: controller.signal });
            expect.fail('expected abort');
        } catch (e) {
            expect((e as Error).name).toEqual('AbortError');
        }
    });

    it('should forward parallel into nested containers', async () => {
        const seenOptions: any[] = [];
        const child = {
            run: async (input: any, opts: any = {}) => {
                seenOptions.push(opts);

                return input;
            },
            safeRun: async () => ({ success: true, data: {} }),
        };

        const parent = new Container<{ nested: Record<string, unknown> }>();

        parent.mount('nested', child as any);

        await parent.run({ nested: {} }, { parallel: true });

        expect(seenOptions).toHaveLength(1);
        expect(seenOptions[0].parallel).toBe(true);
    });

    it('should still honor oneOf in parallel mode', async () => {
        const fail: ValidatorFn = async () => {
            throw new Error('nope');
        };
        const ok: ValidatorFn = async (ctx) => ctx.value;

        const container = new Container<{ a: string, b: string }>({ oneOf: true });

        container.mount('a', fail);
        container.mount('b', ok);

        const out = await container.run({ a: 1, b: 'good' }, { parallel: true });

        expect(out.b).toEqual('good');
    });

    it('should honor abort even when validators ignore ctx.signal', async () => {
        // Regression: runParallel only checked the signal at the gate before
        // kicking off promises and via recordMountError on rejected tasks. A
        // validator that ignored `ctx.signal` would let an aborted run resolve
        // to a successful result. The fix adds explicit `throwIfAborted()`
        // checks after `Promise.all` settles and before `finalizeOutput`.
        const controller = new AbortController();
        const signalDeaf: ValidatorFn = async (ctx) => {
            // Abort lands while the validator is asleep — and the validator
            // never observes ctx.signal. Mid-flight abort must still surface.
            await new Promise<void>((resolve) => {
                setTimeout(resolve, 20);
            });

            return ctx.value;
        };

        const container = new Container<{ a: string, b: string }>();

        container.mount('a', signalDeaf);
        container.mount('b', signalDeaf);

        setTimeout(() => controller.abort(), 5);

        try {
            await container.run({ a: 1, b: 1 }, { parallel: true, signal: controller.signal });
            expect.fail('expected abort');
        } catch (e) {
            expect((e as Error).name).toEqual('AbortError');
        }
    });

    it('should not leak an unhandled rejection when a pre-dispatch read throws', async () => {
        // `runParallel` kicks every mount's promise off eagerly and only
        // attaches `Promise.allSettled` after the whole scheduling loop. A
        // throw raised later in that loop used to escape before any handler
        // existed, leaving the already-scheduled rejections unowned — which,
        // under Node's default `--unhandled-rejections=throw` (this package
        // requires Node >= 24), takes the process down. `README.md` recommends
        // `parallel: true` for exactly the server workload that would then die
        // on an invalid request.
        //
        // The issue-tree half of this is covered in
        // `pre-dispatch-throw.spec.ts`; what is asserted here is that nothing
        // reaches the process-level handler.
        const captured: unknown[] = [];
        const onUnhandled = (reason: unknown) => {
            captured.push(reason);
        };

        process.on('unhandledRejection', onUnhandled);

        try {
            const container = new Container<any>();

            container.mount('scheduled', async () => {
                throw new Error('REAL_ISSUE');
            });
            container.mount('lazy', (ctx) => ctx.value);

            const result = await container.safeRun({
                scheduled: 'x',
                get lazy(): unknown {
                    throw new Error('GETTER_BOOM');
                },
            }, { parallel: true });

            expect(result.success).toBe(false);

            // Node reports an unhandled rejection on a later turn of the event
            // loop, so drain a macrotask before concluding there was none.
            await new Promise((resolve) => {
                setTimeout(resolve, 10);
            });
        } finally {
            process.off('unhandledRejection', onUnhandled);
        }

        expect(captured).toEqual([]);
    });

    it('should still honor group filtering in parallel mode', async () => {
        const seen: string[] = [];
        const tag = (name: string): ValidatorFn => async (ctx) => {
            seen.push(name);

            return ctx.value;
        };

        const container = new Container<{ a: string, b: string }>();

        container.mount('a', { group: 'create' }, tag('a'));
        container.mount('b', { group: 'update' }, tag('b'));

        await container.run({ a: 1, b: 1 }, { parallel: true, group: 'create' });

        expect(seen).toEqual(['a']);
    });

    it('should run an arrayOf() mount and collect element failures', async () => {
        expect.assertions(3);

        const container = new Container();

        container.mount('tags', arrayOf(async (ctx) => {
            if (typeof ctx.value !== 'string') {
                throw new Error('not a string');
            }

            return ctx.value.toUpperCase();
        }));

        await expect(container.run({ tags: ['a', 'b'] }, { parallel: true }))
            .resolves.toEqual({ tags: ['A', 'B'] });

        try {
            await container.run({ tags: ['a', 1] }, { parallel: true });
        } catch (e) {
            expect(e).toBeInstanceOf(ValidupError);
            expect((e as ValidupError).issues[0].path).toEqual(['tags', 1]);
        }
    });

    it('should reject with the abort reason and write nothing to the cache when aborted mid-run', async () => {
        const controller = new AbortController();
        const cache = new ResultCache();
        const container = new Container<{ a: string, b: string }>();

        container.mount('a', (ctx) => {
            controller.abort(new Error('STOP'));

            return ctx.value;
        });
        container.mount('b', (ctx) => ctx.value);

        await expect(container.run({ a: 'x', b: 'y' }, {
            parallel: true,
            cache,
            signal: controller.signal,
        })).rejects.toThrow('STOP');

        expect((cache as any).store.size).toBe(0);
    });
});
