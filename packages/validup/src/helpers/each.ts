/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import { IssueCode, defineIssueItem, prefixIssuePath } from '@ebec/core';
import type { TwinBody } from 'twinop';
import { runTwinAsync, runTwinSync } from 'twinop';
// Leaf modules, not the `../container` / `../describe` barrels: the
// container barrel re-exports `container/module.ts`, which imports from
// `../helpers`.
import { isStructuralThrow } from '../container/structural-throw';
import type { IContainer } from '../container/types';
import { describeTarget, hoistDefs } from '../describe/helpers';
import type { DescribeOptions, JSONSchema } from '../describe/types';
import { ValidupError } from '../error';
import type { ValidatorContext, ValidatorDescriptor } from '../validator/types';
import {
    assertElement,
    carryContainerOrigin,
    elementFailureIssues,
    invokeElement,
} from './invoke';
import type { EachTarget } from './types';

/**
 * How one collection kind is read, keyed and rebuilt.
 */
type CollectionKind = {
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

const ARRAY: CollectionKind = {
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
    keys: (value) => (isPlainRecord(value) ? Object.keys(value) : undefined),
    message: 'Value must be an object.',
    keyword: 'additionalProperties',
    type: 'object',
    defsPrefix: 'values_',
    elementKey: (parent, key) => (parent ? `${parent}.${String(key)}` : String(key)),
    create: () => ({}),
};

/**
 * Output type of one element. An element whose target returns `undefined`
 * keeps its input value, whose type is unknown here, so a target that may
 * return `undefined` (or `void`) yields `unknown`. An async target's
 * result is awaited per element, so `Out` is unwrapped first.
 */
type EachElement<Out> = [undefined] extends [Awaited<Out>] ? unknown : Awaited<Out>;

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
 *     container.mount('items', each(itemContainer));
 *     container.mount('tags', compose([minItems(1), each(isTag())]));
 */
export function each<C = unknown, T extends Record<string, any> = Record<string, any>>(
    target: IContainer<T, C>,
): ValidatorDescriptor<C, T[]>;
export function each<C = unknown, Out = unknown>(target: EachTarget<C, Out>): ValidatorDescriptor<C, EachElement<Out>[]>;
export function each<C = unknown>(target: EachTarget<C>): ValidatorDescriptor<C, unknown[]> {
    return buildDescriptor(target, ARRAY) as ValidatorDescriptor<C, unknown[]>;
}

/**
 * Validate every value of a plain object (a record) with one target. The
 * sibling of {@link each} for maps keyed by arbitrary strings.
 *
 * A value that is not a plain record (a non-null, non-array object whose
 * prototype is `Object.prototype` or `null`) fails with one
 * `VALUE_INVALID` issue at the mount path ("Value must be an object.").
 * Element failures are re-pathed with the record key
 * (`['hosts', 'a.example']`). `describe` is
 * `{ type: 'object', additionalProperties: <target schema> }`. Everything
 * else matches {@link each}.
 */
export function eachValue<C = unknown, T extends Record<string, any> = Record<string, any>>(
    target: IContainer<T, C>,
): ValidatorDescriptor<C, Record<string, T>>;
export function eachValue<C = unknown, Out = unknown>(
    target: EachTarget<C, Out>,
): ValidatorDescriptor<C, Record<string, EachElement<Out>>>;
export function eachValue<C = unknown>(target: EachTarget<C>): ValidatorDescriptor<C, Record<string, unknown>> {
    return buildDescriptor(target, RECORD) as ValidatorDescriptor<C, Record<string, unknown>>;
}

function buildDescriptor<C>(
    target: EachTarget<C>,
    kind: CollectionKind,
): ValidatorDescriptor<C> {
    assertElement(target, kind === ARRAY ? 'each: target' : 'eachValue: target');

    const descriptor: ValidatorDescriptor<C> = {
        run: (ctx) => (ctx.sync ?
            runTwinSync(eachBody(target, kind, ctx)) :
            runTwinAsync(eachBody(target, kind, ctx))),
        describe: (options) => describeCollection(target, kind, options),
        // Always: the result cache keys on `Object.is(ctx.value)`, and a
        // collection mutated in place (`data.tags[1] = 5`, the per-keystroke
        // pattern of `@validup/vue`) keeps its identity, so a cached verdict
        // would go stale. A container target's own mounts still use
        // `ctx.cache`.
        sideEffect: true,
    };

    return descriptor;
}

function describeCollection(
    target: EachTarget<any>,
    kind: CollectionKind,
    options: DescribeOptions,
): JSONSchema {
    const schema = describeTarget(target, options);

    if (typeof schema === 'undefined') {
        return { type: kind.type, [kind.keyword]: {} };
    }

    const defs: Record<string, JSONSchema> = {};
    const output: JSONSchema = {
        type: kind.type,
        [kind.keyword]: hoistDefs(schema, defs, kind.defsPrefix),
    };

    if (Object.keys(defs).length > 0) {
        output.$defs = defs;
    }

    return output;
}

/**
 * The collection walk as a twin body, shared by `each` and `eachValue`.
 */
function* eachBody<C>(
    target: EachTarget<C>,
    kind: CollectionKind,
    ctx: ValidatorContext<C>,
): TwinBody<unknown> {
    const keys = kind.keys(ctx.value);

    if (typeof keys === 'undefined') {
        throw new ValidupError([defineIssueItem({
            code: IssueCode.VALUE_INVALID,
            message: kind.message,
            path: [],
        })]);
    }

    const issues: Issue[] = [];
    const output = kind.create() as Record<PropertyKey, unknown>;
    const collection = ctx.value as Record<PropertyKey, unknown>;

    for (const key of keys) {
        ctx.signal?.throwIfAborted();

        try {
            // Read here so a throwing getter fails this element only.
            const element = collection[key];
            const result = yield* invokeElement(target, {
                ...ctx,
                value: element,
                key: kind.elementKey(ctx.key, key),
                path: [...ctx.path, key],
            });

            setOwn(output, key, typeof result === 'undefined' ? element : result);
        } catch (e) {
            if (isStructuralThrow(e, ctx.signal)) {
                throw e;
            }

            // Never zero issues per failed element: an element that threw
            // an empty `ValidupError` must still fail the collection.
            for (const issue of elementFailureIssues(e, kind.elementKey(ctx.key, key))) {
                issues.push(carryContainerOrigin(issue, prefixIssuePath(issue, [key])));
            }
        }

        // After the element settles too: an element that aborts and returns
        // normally must still cancel the collection, even the last one.
        ctx.signal?.throwIfAborted();
    }

    if (issues.length > 0) {
        throw new ValidupError(issues);
    }

    return output;
}

function setOwn(target: Record<PropertyKey, unknown>, key: PropertyKey, value: unknown) {
    // defineProperty, not assignment: a record key such as `__proto__` must
    // land as an own property instead of replacing the prototype.
    Object.defineProperty(target, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
    });
}

export type { EachTarget };
