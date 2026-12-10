/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import { defineIssueItem } from '@ebec/core';
import type { ValidatorFn } from '../../src';
import { Container, ValidupError } from '../../src';

describe('container abort-signal propagation', () => {
    it('should expose ctx.signal to validators', async () => {
        const seen: (AbortSignal | undefined)[] = [];

        const container = new Container<{ foo: string }>();
        const validator: ValidatorFn = (ctx) => {
            seen.push(ctx.signal);

            return ctx.value;
        };

        container.mount('foo', validator);

        const controller = new AbortController();

        await container.run({ foo: 'bar' }, { signal: controller.signal });

        expect(seen).toHaveLength(1);
        expect(seen[0]).toBe(controller.signal);
    });

    it('should not break runs when no signal is supplied', async () => {
        const seen: (AbortSignal | undefined)[] = [];

        const container = new Container<{ foo: string }>();
        const validator: ValidatorFn = (ctx) => {
            seen.push(ctx.signal);

            return ctx.value;
        };

        container.mount('foo', validator);

        await container.run({ foo: 'bar' });

        expect(seen).toEqual([undefined]);
    });

    it('should short-circuit between mounts when aborted', async () => {
        const calls: string[] = [];
        const controller = new AbortController();

        const container = new Container<{ foo: string, bar: string }>();

        container.mount('foo', (ctx) => {
            calls.push('foo');
            controller.abort();

            return ctx.value;
        });
        container.mount('bar', (ctx) => {
            calls.push('bar');

            return ctx.value;
        });

        expect.assertions(2);

        try {
            await container.run({ foo: 'a', bar: 'b' }, { signal: controller.signal });
        } catch (e) {
            expect((e as Error).name).toEqual('AbortError');
        }

        expect(calls).toEqual(['foo']);
    });

    it('should rethrow validator-side aborts instead of wrapping them as issues', async () => {
        const controller = new AbortController();

        const container = new Container<{ foo: string }>();

        container.mount('foo', async (ctx) => {
            controller.abort(new Error('cancelled'));
            ctx.signal?.throwIfAborted();

            return ctx.value;
        });

        expect.assertions(1);

        try {
            await container.run({ foo: 'a' }, { signal: controller.signal });
        } catch (e) {
            expect((e as Error).message).toEqual('cancelled');
        }
    });

    it('should forward signal into nested containers', async () => {
        const childSeen: (AbortSignal | undefined)[] = [];

        const child = new Container<{ inner: string }>();

        child.mount('inner', (ctx) => {
            childSeen.push(ctx.signal);

            return ctx.value;
        });

        const parent = new Container<{ nested: { inner: string } }>();

        parent.mount('nested', child);

        const controller = new AbortController();

        await parent.run(
            { nested: { inner: 'x' } },
            { signal: controller.signal },
        );

        expect(childSeen).toHaveLength(1);
        expect(childSeen[0]).toBe(controller.signal);
    });

    it('should rethrow abort from safeRun instead of returning a failure result', async () => {
        const controller = new AbortController();

        const container = new Container<{ foo: string, bar: string }>();

        container.mount('foo', (ctx) => {
            controller.abort();

            return ctx.value;
        });
        container.mount('bar', (ctx) => ctx.value);

        expect.assertions(1);

        try {
            await container.safeRun({ foo: 'a', bar: 'b' }, { signal: controller.signal });
        } catch (e) {
            expect((e as Error).name).toEqual('AbortError');
        }
    });

    it('should rethrow a ValidupError raised by a mount that aborted mid-flight', async () => {
        // `collectExecutionFailure`'s structural carve-out is a *run-state*
        // read, so it covers a plain validation `ValidupError` too. Narrow it
        // to `isStructuralThrow(error, signal) && !isValidupError(error)` and
        // the error is folded into issues instead, the loop continues, the
        // next mount's `throwIfAborted()` fires — and the caller gets a bare
        // `AbortError` with the validation diagnostic gone entirely.
        const controller = new AbortController();
        const thrown = new ValidupError([
            defineIssueItem({ path: ['inner'], message: 'raced the abort' }),
        ]);

        const container = new Container<{ foo: string, bar: string }>();

        container.mount('foo', () => {
            controller.abort();

            throw thrown;
        });
        container.mount('bar', (ctx) => ctx.value);

        await expect(container.safeRun({ foo: 'a', bar: 'b' }, { signal: controller.signal }))
            .rejects.toBe(thrown);
    });
});
