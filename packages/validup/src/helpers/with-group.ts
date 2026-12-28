/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { IBuilder } from '../builder/types';
import type { IContainer, MountTarget } from '../container/types';
// Leaf module, not the `../container` barrel: it re-exports
// `container/module.ts`, which imports from `../helpers`.
import { isContainerUnit, toUnit } from '../container/unit';
import type { StandardProps } from '../standard';
import { createStandardProps } from '../standard/module';
import type { Validator, ValidatorFn } from '../validator/types';

/**
 * Run a target under a fixed group, whatever group the surrounding run was
 * given. Accepts anything a mount accepts and returns the same kind, so the
 * result fits wherever the target did: a mount, `arrayOf` / `recordOf`,
 * `compose` / `composeOneOf`.
 *
 * - A container (or builder, built here) becomes a container whose `run` /
 *   `safeRun` / `runSync` / `safeRunSync` / `describe` replace the `group`
 *   option and pass every other option on. `runSync`, `safeRunSync` and
 *   `describe` exist only when the target has them. The result is a Standard
 *   Schema (`~standard`) that runs and is described under the group.
 * - A `Validator` (or bare function) becomes a `Validator` that is called
 *   with `ctx.group` replaced. `sideEffect` and `describe` are kept.
 *
 * Not to be confused with `MountOptions.group`, which decides whether a
 * mount is active for the group of the run. Nested calls: the innermost
 * group reaches the target. `group` is a non-empty string (`'*'` runs every
 * mount of the target).
 *
 * @example
 *     container.mount('roles', arrayOf(withGroup(roleContainer, 'provisioning')));
 *     container.mount('settings', withGroup(settingsContainer, 'provisioning'));
 */
export function withGroup<T extends Record<string, any> = Record<string, any>, C = unknown>(
    target: IContainer<T, C> | IBuilder<T, C>,
    group: string,
): IContainer<T, C> & { readonly '~standard': StandardProps<T> };
export function withGroup<C = unknown, Out = unknown>(
    target: Validator<C, Out> | ValidatorFn<C, Out>,
    group: string,
): Validator<C, Out>;
export function withGroup<C = unknown>(
    target: MountTarget<C>,
    group: string,
): IContainer<any, C> | Validator<C, any>;
export function withGroup(target: unknown, group: string): IContainer<any, any> | Validator<any, any> {
    // An empty string would be "no group" for the mount filter and yet a
    // defined `ctx.group`: reject it instead of running half of each.
    if (typeof group !== 'string' || group.length === 0) {
        throw new TypeError('withGroup: group must be a non-empty string.');
    }

    const unit = toUnit<any>(target, 'withGroup: target');

    if (!isContainerUnit(unit)) {
        const { validator } = unit;
        const { describe } = validator;

        const output: Validator<any, any> = { run: (ctx) => validator.run({ ...ctx, group }) };

        if (typeof validator.sideEffect !== 'undefined') {
            output.sideEffect = validator.sideEffect;
        }

        if (typeof validator.valueFreeMessages !== 'undefined') {
            output.valueFreeMessages = validator.valueFreeMessages;
        }

        if (typeof describe === 'function') {
            output.describe = (options) => describe.call(validator, { ...options, group });
        }

        return output;
    }

    const { container } = unit;
    const wrapped: IContainer<any, any> & { readonly '~standard': StandardProps<any> } = {
        get '~standard'() {
            return createStandardProps(wrapped);
        },
        run: (input, options) => container.run(input, { ...options, group }),
        safeRun: (input, options) => container.safeRun(input, { ...options, group }),
    };

    if (typeof container.runSync === 'function') {
        wrapped.runSync = (input, options) => container.runSync!(input, { ...options, group });
    }

    if (typeof container.safeRunSync === 'function') {
        wrapped.safeRunSync = (input, options) => container.safeRunSync!(input, { ...options, group });
    }

    if (typeof container.describe === 'function') {
        wrapped.describe = (options) => container.describe!({ ...options, group });
    }

    return wrapped;
}
