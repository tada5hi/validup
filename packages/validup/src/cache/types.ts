/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/**
 * The three context fields that determine a cached validator's output.
 * Equality is checked by the run loop with `Object.is` (so primitives
 * compare by value, objects/arrays/functions by reference) — a
 * non-side-effect validator's contract is that these three values
 * fully determine its result, so a fresh object literal in `context`
 * invalidates the cache even when its contents are equivalent.
 */
export type ResultCacheSnapshot = {
    value: unknown,
    context: unknown,
    group: string | undefined,
};

/**
 * Raw outcome of a validator invocation, captured before any
 * issue-path post-processing the surrounding run loop performs.
 *
 * The cache stores the validator's *return value* (success) or
 * *thrown error* (failure), not the processed `Issue[]`. On replay,
 * the run loop rebuilds issues via `collectExecutionFailure` using
 * the current `keyParts`.
 */
export type ResultCacheOutcome = { ok: true, value: unknown } |
    { ok: false, error: unknown };

/**
 * One cache slot for a (mount, path) pair. Stores the
 * snapshot used to gate reuse and the raw outcome to replay.
 */
export type ResultCacheEntry = {
    snapshot: ResultCacheSnapshot,
    outcome: ResultCacheOutcome,
};

/**
 * Storage contract for the per-mount result cache. Treated as opaque
 * key/value storage by the run loop: the policy (snapshot equality,
 * side-effect bypass, never storing a structural throw or an aborted
 * outcome) lives in the runtime, not the cache.
 *
 * Implementations are free to add LRU eviction, TTLs, persistence,
 * etc. on top of the default Map-backed {@link ResultCache}.
 *
 * Keys are (mount, path) pairs:
 * - `mount` is the framework-internal mount reference (treated as an
 *   opaque object); use a `WeakMap` keyed on it so cache entries are
 *   GC'd alongside the owning container.
 * - `path` is the mount's canonical absolute path for this run
 *   (`items[2].street`, or `''` for the root). One container instance
 *   mounted at two keys, or run once per `arrayOf` element, therefore
 *   keeps one entry per location.
 */
export interface IResultCache {
    get(mount: object, path: string): ResultCacheEntry | undefined;
    set(mount: object, path: string, entry: ResultCacheEntry): void;
    /**
     * Remove a single (mount, path) entry. When `path` is omitted, drop
     * every entry for the mount (useful when a mount is being
     * structurally invalidated).
     */
    delete(mount: object, path?: string): void;
    clear(): void;
}
