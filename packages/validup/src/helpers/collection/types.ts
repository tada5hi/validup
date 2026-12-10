/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IContainer } from '../../container/types';
import type { Validator, ValidatorDescriptor } from '../../validator/types';

/**
 * The per-element target of `arrayOf` / `recordOf`: a bare validator, a
 * `ValidatorDescriptor` or a container. For a container target the element
 * output is the container's `T`.
 */
export type CollectionTarget<C = unknown, Out = unknown> = Validator<C, Out> | ValidatorDescriptor<C, Out> | IContainer<any, C>;

/**
 * Output type of one element. An element whose target returns `undefined`
 * keeps its input value, whose type is unknown here, so a target that may
 * return `undefined` (or `void`) yields `unknown`. An async target's
 * result is awaited per element, so `Out` is unwrapped first.
 */
export type CollectionElement<Out> = [undefined] extends [Awaited<Out>] ? unknown : Awaited<Out>;

/**
 * How one collection kind is read, keyed and rebuilt.
 */
export type CollectionKind = {
    /**
     * Name used in error messages (`arrayOf: target ...`).
     */
    name: string,
    /**
     * Element keys, or `undefined` when the value has the wrong shape.
     * Values are read per element, inside that element's error boundary.
     */
    keys: (value: unknown) => (number | string)[] | undefined,
    message: string,
    keyword: 'items' | 'additionalProperties',
    type: 'array' | 'object',
    defsPrefix: string,
    elementKey: (parent: string, key: number | string) => string,
    create: () => unknown[] | Record<string, unknown>,
};
