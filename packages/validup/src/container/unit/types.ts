/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { TwinBody } from 'twinop';
import type { DescribeOptions, JSONSchema } from '../../describe/types';
import type { ValidatorContext } from '../../validator/types';
import type { ContainerRunOptions, MountOptions } from '../types';

/**
 * Internal: one normalised form for everything that can be mounted (a
 * container, a builder, a `Validator` or a bare `ValidatorFn`), used by
 * `Container.mount`, the run loop, `compose` / `arrayOf` / `recordOf` and
 * `describe`. Not re-exported from `container/index.ts`.
 */
export type Unit<C = unknown> = {
    kind: 'container' | 'validator',
    /**
     * `true` for a container (its mounts may read anything) and for a
     * validator that declared `sideEffect: true`. Only a validator without
     * it is eligible for the result cache.
     */
    sideEffect: boolean | undefined,
    describe(options: DescribeOptions): JSONSchema | undefined,
    /**
     * Run the target against `ctx` as a twin body yielding one `op`.
     *
     * A container receives `ctx.value` (normalised to `{}` for a non-object)
     * and `options`, always through its public `run` / `runSync`, so a
     * subclass override applies. A validator receives `ctx`. `location`
     * names the target in `RunSyncViolationError` messages.
     */
    invoke(
        ctx: ValidatorContext<C>,
        options: ContainerRunOptions<any, C>,
        location: string,
    ): TwinBody<unknown>,
};

/**
 * Internal: one registered mount. Its object identity is the result
 * cache's outer key.
 */
export type Mount<C = unknown> = {
    unit: Unit<C>,
    options: MountOptions,
    /**
     * Canonical mount path (`items[0].name`); `''` for a keyless mount.
     */
    path: string,
    /**
     * `path` parsed at mount time; empty for a keyless mount.
     */
    segments: PropertyKey[],
};
