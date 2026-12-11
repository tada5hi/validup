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
// Leaf modules, not the `../../container` barrel: it re-exports
// `container/module.ts`, which imports from `../helpers`.
import { isStructuralThrow } from '../../container/structural-throw';
import type { Unit } from '../../container/unit';
import { describeUnit, toUnit } from '../../container/unit';
import { createHoistScope, hoistDefs } from '../../describe/helpers';
import type { DescribeOptions, JSONSchema } from '../../describe/types';
import { ValidupError } from '../../error';
import type { Validator, ValidatorContext } from '../../validator/types';
import {
    carryContainerOrigin,
    elementFailureIssues,
    invokeElement,
} from '../invoke';
import { appendPathKey } from '../path-key';
import type { CollectionKind, CollectionTarget } from './types';

export function buildCollectionValidator<C>(
    target: CollectionTarget<C>,
    kind: CollectionKind,
): Validator<C> {
    const unit = toUnit<C>(target, `${kind.name}: target`);

    const descriptor: Validator<C> = {
        run: (ctx) => (ctx.sync ?
            runTwinSync(collectionBody(unit, kind, ctx)) :
            runTwinAsync(collectionBody(unit, kind, ctx))),
        describe: (options) => describeCollection(unit, kind, options),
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
    unit: Unit<any>,
    kind: CollectionKind,
    options: DescribeOptions,
): JSONSchema {
    const schema = describeUnit(unit, options);

    if (typeof schema === 'undefined') {
        return { type: kind.type, [kind.keyword]: {} };
    }

    const scope = createHoistScope();
    const output: JSONSchema = {
        type: kind.type,
        [kind.keyword]: hoistDefs(schema, scope, kind.defsPrefix),
    };

    if (Object.keys(scope.defs).length > 0) {
        output.$defs = scope.defs;
    }

    return output;
}

/**
 * The collection walk as a twin body, shared by `arrayOf` and `recordOf`.
 */
function* collectionBody<C>(
    unit: Unit<C>,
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
            const result = yield* invokeElement(unit, {
                ...ctx,
                value: element,
                key: appendPathKey(ctx.key, key),
                path: [...ctx.path, key],
            });

            setOwn(output, key, typeof result === 'undefined' ? element : result);
        } catch (e) {
            if (isStructuralThrow(e, ctx.signal)) {
                throw e;
            }

            // Never zero issues per failed element: an element that threw
            // an empty `ValidupError` must still fail the collection.
            for (const issue of elementFailureIssues(e, appendPathKey(ctx.key, key))) {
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
