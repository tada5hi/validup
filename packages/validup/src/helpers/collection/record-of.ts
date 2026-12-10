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

/**
 * A plain record: a non-null, non-array object whose prototype is
 * `Object.prototype` or `null`. `Date`, `Map`, `Set` and class instances
 * are rejected rather than passing vacuously and being replaced by `{}`.
 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }

    const proto = Object.getPrototypeOf(value);

    return proto === Object.prototype || proto === null;
}

const RECORD: CollectionKind = {
    name: 'recordOf',
    keys: (value) => (isPlainRecord(value) ? Object.keys(value) : undefined),
    message: 'Value must be an object.',
    keyword: 'additionalProperties',
    type: 'object',
    defsPrefix: 'values_',
    elementKey: (parent, key) => (parent ? `${parent}.${String(key)}` : String(key)),
    create: () => ({}),
};

/**
 * Validate every value of a plain object (a record) with one target. The
 * sibling of {@link arrayOf} for maps keyed by arbitrary strings.
 *
 * A value that is not a plain record (a non-null, non-array object whose
 * prototype is `Object.prototype` or `null`) fails with one
 * `VALUE_INVALID` issue at the mount path ("Value must be an object.").
 * Element failures are re-pathed with the record key
 * (`['hosts', 'a.example']`). `describe` is
 * `{ type: 'object', additionalProperties: <target schema> }`. Everything
 * else matches {@link arrayOf}.
 */
export function recordOf<C = unknown, T extends Record<string, any> = Record<string, any>>(
    target: IContainer<T, C>,
): ValidatorDescriptor<C, Record<string, T>>;
export function recordOf<C = unknown, Out = unknown>(
    target: CollectionTarget<C, Out>,
): ValidatorDescriptor<C, Record<string, CollectionElement<Out>>>;
export function recordOf<C = unknown>(target: CollectionTarget<C>): ValidatorDescriptor<C, Record<string, unknown>> {
    return buildCollectionValidator(target, RECORD) as ValidatorDescriptor<C, Record<string, unknown>>;
}
