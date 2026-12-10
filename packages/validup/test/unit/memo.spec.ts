/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import type { TwinBody } from 'twinop';
import { op, runTwinSync } from 'twinop';
import { ResultCache } from '../../src';
import { memo } from '../../src/cache/memo';
import { RunSyncViolationError } from '../../src/container/run-sync-violation';

function counted<T>(calls: { count: number }, produce: () => T): () => TwinBody<T> {
    return function* body() {
        calls.count++;

        return yield* op(() => produce(), () => produce());
    };
}

function run<T>(cache: ResultCache, options: {
    value?: unknown,
    eligible?: boolean,
    signal?: AbortSignal,
}, body: () => TwinBody<T>): T {
    return runTwinSync(memo({
        cache,
        mount: MOUNT,
        path: 'a',
        snapshot: {
            value: options.value ?? 1,
            context: undefined,
            group: undefined,
        },
        eligible: options.eligible ?? true,
        signal: options.signal,
    }, body));
}

const MOUNT = {};

describe('cache/memo', () => {
    it('should replay a success for an equal snapshot', () => {
        const cache = new ResultCache();
        const calls = { count: 0 };
        const body = counted(calls, () => 'x');

        expect(run(cache, {}, body)).toBe('x');
        expect(run(cache, {}, body)).toBe('x');
        expect(calls.count).toBe(1);
    });

    it('should re-run when the snapshot value changes', () => {
        const cache = new ResultCache();
        const calls = { count: 0 };
        const body = counted(calls, () => 'x');

        run(cache, { value: 1 }, body);
        run(cache, { value: 2 }, body);

        expect(calls.count).toBe(2);
    });

    it('should replay a failure by rethrowing it', () => {
        const cache = new ResultCache();
        const calls = { count: 0 };
        const error = new Error('BAD');
        const body = counted(calls, () => {
            throw error;
        });

        expect(() => run(cache, {}, body)).toThrow(error);
        expect(() => run(cache, {}, body)).toThrow(error);
        expect(calls.count).toBe(1);
    });

    it('should not remember a structural throw', () => {
        const cache = new ResultCache();
        const body = counted({ count: 0 }, () => {
            throw new RunSyncViolationError('runSync: nope');
        });

        expect(() => run(cache, {}, body)).toThrow(RunSyncViolationError);
        expect(cache.get(MOUNT, 'a')).toBeUndefined();
    });

    it('should not write once the signal is aborted', () => {
        const cache = new ResultCache();
        const controller = new AbortController();
        const body = counted({ count: 0 }, () => {
            controller.abort();

            return 'x';
        });

        run(cache, { signal: controller.signal }, body);

        expect(cache.get(MOUNT, 'a')).toBeUndefined();
    });

    it('should bypass the cache for an ineligible mount', () => {
        const cache = new ResultCache();
        const calls = { count: 0 };
        const body = counted(calls, () => 'x');

        run(cache, { eligible: false }, body);
        run(cache, { eligible: false }, body);

        expect(calls.count).toBe(2);
        expect(cache.get(MOUNT, 'a')).toBeUndefined();
    });
});
