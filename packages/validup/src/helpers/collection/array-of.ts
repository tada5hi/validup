/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IContainer } from '../../container/types';
import type { ValidatorDescriptor } from '../../validator/types';
import { buildCollectionValidator } from './body';
import type { CollectionElement, CollectionKind, CollectionTarget } from './types';

const ARRAY: CollectionKind = {
    name: 'arrayOf',
    // Every index up to `length`, holes included (visited as `undefined`).
    // `Array.from({ length })` rather than `Array.from(value)`, which would
    // read every element up front, outside the per-element error boundary.
    keys: (value) => (Array.isArray(value) ?
        Array.from({ length: value.length }, (_, index) => index) :
        undefined),
    message: 'Value must be an array.',
    keyword: 'items',
    type: 'array',
    defsPrefix: 'items_',
    elementKey: (parent, index) => `${parent}[${String(index)}]`,
    create: () => [],
};

/**
 * Validate every element of an array with one target: a bare validator,
 * a `ValidatorDescriptor` or a container (see `compose` for how each is
 * invoked).
 *
 * - A value that is not an array fails with one `VALUE_INVALID` issue at
 *   the mount path ("Value must be an array.").
 * - Every element runs (collect-all). Element failures are re-pathed with
 *   the element index (`['items', 2, 'name']`) and thrown together as one
 *   `ValidupError`. Cancellation and structural violations rethrow verbatim.
 * - The output is a new array of the per-element outputs; an element whose
 *   target returns `undefined` keeps its input value.
 * - `run` follows `ctx.sync`, like `compose`.
 * - `describe` is `{ type: 'array', items: <target schema> }` (`items: {}`
 *   when the target cannot describe itself).
 * - `sideEffect` is always `true`: the cache compares the collection by
 *   identity, which in-place mutation keeps.
 *
 * @example
 *     container.mount('items', arrayOf(itemContainer));
 *     container.mount('tags', compose([minItems(1), arrayOf(isTag())]));
 */
export function arrayOf<C = unknown, T extends Record<string, any> = Record<string, any>>(
    target: IContainer<T, C>,
): ValidatorDescriptor<C, T[]>;
export function arrayOf<C = unknown, Out = unknown>(target: CollectionTarget<C, Out>): ValidatorDescriptor<C, CollectionElement<Out>[]>;
export function arrayOf<C = unknown>(target: CollectionTarget<C>): ValidatorDescriptor<C, unknown[]> {
    return buildCollectionValidator(target, ARRAY) as ValidatorDescriptor<C, unknown[]>;
}
