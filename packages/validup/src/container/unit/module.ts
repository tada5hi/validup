/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { op } from 'twinop';
import { describeTarget } from '../../describe/helpers/target';
import type { DescribeOptions, JSONSchema } from '../../describe/types';
import { hasOwnProperty, isObject } from '../../utils';
import { isValidator } from '../../validator/check';
import type { ValidatorContext, ValidatorFn } from '../../validator/types';
import { isContainer } from '../check';
import { RunSyncViolationError, assertSyncOutcome } from '../run-sync-violation';
import type { ContainerRunOptions, IContainer, MountTarget } from '../types';
import type { Unit } from './types';

function isBuilderLike(value: unknown): value is { build(): IContainer<any, any> } {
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

/**
 * Normalise a mount target. Throws `TypeError` naming `label` for anything
 * else.
 */
export function toUnit<C>(target: unknown, label: string): Unit<C> {
    // A container is checked before a builder: every container has `mount`,
    // so a `Container` subclass that also defines `build()` would otherwise
    // be mistaken for a builder.
    if (isContainer(target)) {
        return containerUnit(target as IContainer<any, any>);
    }

    if (isBuilderLike(target)) {
        const built = target.build();

        if (!isContainer(built)) {
            throw new TypeError(`${label}: build() must return a container.`);
        }

        return containerUnit(built as IContainer<any, any>);
    }

    if (isValidator<C>(target)) {
        return validatorUnit(
            (ctx) => target.run(ctx),
            target.sideEffect,
            (options) => describeTarget(target, options),
        );
    }

    if (typeof target === 'function') {
        return validatorUnit(target as ValidatorFn<C>, undefined, () => undefined);
    }

    const kind = target === null ? 'null' : typeof target;

    throw new TypeError(`${label} must be a validator function, a Validator, a container or a builder, got ${kind}.`);
}

function containerUnit<C>(container: IContainer<any, any>): Unit<C> {
    return {
        kind: 'container',
        sideEffect: true,
        describe: (options) => describeTarget(container, options),
        * invoke(ctx, options, location) {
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
        },
    };
}

function validatorUnit<C>(
    call: ValidatorFn<C>,
    sideEffect: boolean | undefined,
    describe: (options: DescribeOptions) => JSONSchema | undefined,
): Unit<C> {
    return {
        kind: 'validator',
        sideEffect,
        describe,
        * invoke(ctx, _options, location) {
            return yield* op<unknown>(
                () => call(ctx),
                () => assertSyncOutcome(call(ctx), `runSync: ${location} returned a Promise`),
            );
        },
    };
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
    return {
        path,
        group: source.group,
        context: source.context as C,
        signal: source.signal,
        cache: source.cache,
        ...(source.parallel ? { parallel: true } : {}),
        ...(typeof source.optionalValue !== 'undefined' ? { optionalValue: source.optionalValue } : {}),
        // Presence, not value: the child must see the layer's intent
        // (emit-undefined vs. not-set) verbatim.
        ...(hasOwnProperty(source, 'optionalAs') ? { optionalAs: source.optionalAs } : {}),
    };
}
