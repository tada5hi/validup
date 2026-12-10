/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { TwinBody } from 'twinop';
import { isStructuralThrow } from '../container/structural-throw';
import type { IResultCache, ResultCacheSnapshot } from './types';

/**
 * Internal: the result cache's whole policy, wrapped around one mount's
 * twin body. Deliberately not re-exported from `cache/index.ts`.
 *
 * - Bypassed when there is no `cache` or the mount is not `eligible` (a
 *   container, or a validator declaring `sideEffect: true`).
 * - A stored entry whose snapshot matches (`Object.is` on value, context
 *   and group) is replayed: its value returned, its error rethrown.
 * - Otherwise `body` runs. Its outcome is stored, except a structural throw
 *   (the validator graph is wrong, not the input) and anything settling
 *   after the run was aborted.
 *
 * `path` is the mount's canonical absolute path, so one container instance
 * mounted at two keys, or run once per collection element, keeps one entry
 * per location instead of overwriting a shared one.
 */
export function* memo<T>(
    options: {
        cache: IResultCache | undefined,
        mount: object,
        path: string,
        snapshot: ResultCacheSnapshot,
        eligible: boolean,
        signal: AbortSignal | undefined,
    },
    body: () => TwinBody<T>,
): TwinBody<T> {
    const {
        cache,
        mount,
        path,
        snapshot,
    } = options;

    if (!cache || !options.eligible) {
        return yield* body();
    }

    const entry = cache.get(mount, path);

    if (
        entry &&
        Object.is(entry.snapshot.value, snapshot.value) &&
        Object.is(entry.snapshot.context, snapshot.context) &&
        Object.is(entry.snapshot.group, snapshot.group)
    ) {
        if (entry.outcome.ok) {
            return entry.outcome.value as T;
        }

        throw entry.outcome.error;
    }

    let result: T;

    try {
        result = yield* body();
    } catch (e) {
        if (!options.signal?.aborted && !isStructuralThrow(e, options.signal)) {
            cache.set(mount, path, { snapshot, outcome: { ok: false, error: e } });
        }

        throw e;
    }

    if (!options.signal?.aborted) {
        cache.set(mount, path, { snapshot, outcome: { ok: true, value: result } });
    }

    return result;
}
