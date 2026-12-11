/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Validator } from '../../validator/types';
import type { IContainer, MountOptions } from '../types';

/**
 * Internal: a mount target classified as a container. A builder is built
 * into one at classification time.
 */
export type ContainerUnit = {
    type: 'container',
    container: IContainer<any, any>,
};

/**
 * Internal: a mount target classified as a validator. A bare `ValidatorFn`
 * is normalised to a `Validator` without `sideEffect` or `describe`.
 */
export type ValidatorUnit<C = unknown> = {
    type: 'validator',
    validator: Validator<C>,
};

/**
 * Internal: everything that can be mounted, after classification, as one
 * discriminated union. Used by `Container.mount`, the run loop,
 * `compose` / `arrayOf` / `recordOf` and `describe`. Not re-exported from
 * `container/index.ts`.
 */
export type Unit<C = unknown> = ContainerUnit | ValidatorUnit<C>;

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
