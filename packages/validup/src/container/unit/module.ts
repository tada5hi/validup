/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { TwinBody } from 'twinop';
import { op } from 'twinop';
import { describeTarget } from '../../describe/helpers/target';
import type { DescribeOptions, JSONSchema } from '../../describe/types';
import { hasOwnProperty, isObject } from '../../utils';
import { isValidator } from '../../validator/check';
import type { ValidatorContext } from '../../validator/types';
import { isContainer } from '../check';
import { RunSyncViolationError, assertSyncOutcome } from '../run-sync-violation';
import { isStructuralThrow } from '../structural-throw';
import type { ContainerRunOptions, MountTarget } from '../types';
import type { ContainerUnit, Unit, ValidatorUnit } from './types';
import { completeFailure } from './failure';
import { markNestedRun } from './render';

function isBuilderLike(value: unknown): value is { build(): unknown, mount(...args: unknown[]): unknown } {
    return isObject(value) &&
        typeof value.build === 'function' &&
        typeof value.mount === 'function';
}

/**
 * `true` for anything {@link toUnit} accepts.
 */
export function isMountTarget(value: unknown): value is MountTarget<any> {
    return typeof value === 'function' ||
        isBuilderLike(value) ||
        isContainer(value) ||
        isValidator(value);
}

export function isContainerUnit(unit: Unit<any>): unit is ContainerUnit {
    return unit.type === 'container';
}

export function isValidatorUnit<C>(unit: Unit<C>): unit is ValidatorUnit<C> {
    return unit.type === 'validator';
}

/**
 * Classify a mount target. Throws `TypeError` naming `label` for anything
 * else (the argument is `unknown`: JavaScript callers can pass anything).
 */
export function toUnit<C>(target: unknown, label: string): Unit<C> {
    // A container is checked before a builder: every container has `mount`,
    // so a `Container` subclass that also defines `build()` would otherwise
    // be mistaken for a builder.
    if (isContainer(target)) {
        return { type: 'container', container: target };
    }

    if (isBuilderLike(target)) {
        const built = target.build();

        if (!isContainer(built)) {
            throw new TypeError(`${label}: build() must return a container.`);
        }

        return { type: 'container', container: built };
    }

    if (isValidator<C>(target)) {
        return { type: 'validator', validator: target };
    }

    if (typeof target === 'function') {
        return { type: 'validator', validator: { run: (ctx) => target(ctx) } };
    }

    const kind = target === null ? 'null' : typeof target;

    throw new TypeError(`${label} must be a validator function, a Validator, a container or a builder, got ${kind}.`);
}

/**
 * `true` for a container (its mounts may read anything) and for a
 * validator that declared `sideEffect: true`. Only a unit without it is
 * eligible for the result cache.
 */
export function unitSideEffect(unit: Unit<any>): boolean | undefined {
    return isContainerUnit(unit) ? true : unit.validator.sideEffect;
}

/**
 * The unit's JSON Schema, or `undefined` when it cannot describe itself.
 */
export function describeUnit(unit: Unit<any>, options: DescribeOptions): JSONSchema | undefined {
    return describeTarget(isContainerUnit(unit) ? unit.container : unit.validator, options);
}

/**
 * Run the unit against `ctx` as a twin body yielding one `op`.
 *
 * A container receives `ctx.value` (normalised to `{}` for a non-object)
 * and `options`, always through its public `run` / `runSync`, so a
 * subclass override applies. A validator receives `ctx`. `location` names
 * the target in `RunSyncViolationError` messages.
 */
export function* invokeUnit<C>(
    unit: Unit<C>,
    ctx: ValidatorContext<C>,
    options: ContainerRunOptions<any, C>,
    location: string,
): TwinBody<unknown> {
    if (isContainerUnit(unit)) {
        const { container } = unit;
        const input = isObject(ctx.value) ? ctx.value : {};

        return yield* op<unknown>(
            () => container.run(input, options),
            () => {
                if (typeof container.runSync !== 'function') {
                    throw new RunSyncViolationError(`runSync: ${location} does not implement runSync`);
                }

                return container.runSync(input, options);
            },
        );
    }

    const { validator } = unit;

    try {
        return yield* op<unknown>(
            () => validator.run(ctx),
            () => assertSyncOutcome(validator.run(ctx), `runSync: ${location} returned a Promise`),
        );
    } catch (e) {
        throw isStructuralThrow(e, ctx.signal) ?
            e :
            completeFailure(e, ctx.value, validator.valueFreeMessages);
    }
}

/**
 * The run options every nested container inherits from its parent run,
 * whether it is mounted directly or reached as a `compose` / `arrayOf` /
 * `recordOf` element. `source` is either the parent's run options or a
 * validator context carrying them. Narrowing (filters, defaults,
 * `pathsStrict`, `flat`) is added by `Container` for direct mounts only.
 */
export function inheritRunOptions<C>(
    source: ContainerRunOptions<any, C> | ValidatorContext<C>,
    path: PropertyKey[],
): ContainerRunOptions<any, C> {
    return markNestedRun({
        path,
        group: source.group,
        env: source.env as C,
        signal: source.signal,
        cache: source.cache,
        ...(source.parallel ? { parallel: true } : {}),
        ...(typeof source.optionalValue !== 'undefined' ? { optionalValue: source.optionalValue } : {}),
        // Presence, not value: the child must see the layer's intent
        // (emit-undefined vs. not-set) verbatim.
        ...(hasOwnProperty(source, 'optionalAs') ? { optionalAs: source.optionalAs } : {}),
        ...(source.valueFreeMessages ? { valueFreeMessages: true } : {}),
    });
}
