/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isThenable } from '../container/run-sync-violation';
import type { DescribeOptions, JSONSchema } from '../describe/types';
import { ValidupError } from '../error';
import type { Validator, ValidatorAdapterOptions, ValidatorContext } from './types';

/**
 * Build a {@link Validator} over an external validation library. The
 * adapter supplies how to parse a value and how to read the result; the
 * kit owns everything else: resolving a per-run `schema` factory, keeping
 * a synchronous parse synchronous (so the validator works under
 * `runSync`), owning an async parse that `runSync` abandons, turning
 * issues into a thrown `ValidupError`, and guarding `describe`.
 *
 * @example
 * const validator = defineValidatorAdapter({
 *     schema,
 *     parse: (value, ctx, schema) => schema.safeParse(value),
 *     toIssues: (result) => (result.success ? undefined : toValidupIssues(result.error)),
 *     output: (result) => result.data,
 *     describe: (schema) => schema.toJSONSchema(),
 * });
 */
export function defineValidatorAdapter<C = unknown, In = undefined, R = unknown, Out = unknown>(
    options: ValidatorAdapterOptions<C, In, R, Out>,
): Validator<C, Out> {
    const { schema, describe } = options;

    const map = (result: R, value: unknown): Out => {
        const issues = options.toIssues(result, value);

        if (issues && issues.length > 0) {
            throw new ValidupError(issues);
        }

        return options.output(result, value);
    };

    // Keys are written in `describe`, `sideEffect`, `run` order, the shape
    // a literal `defineValidator({ describe, sideEffect, run })` has.
    const validator = {} as Validator<C, Out>;

    if (describe && typeof schema !== 'function') {
        validator.describe = (describeOptions: DescribeOptions): JSONSchema => {
            try {
                return describe(schema as In, describeOptions);
            } catch {
                return {};
            }
        };
    }

    if (typeof options.sideEffect !== 'undefined') {
        validator.sideEffect = options.sideEffect;
    }

    validator.run = (ctx: ValidatorContext<C>) => {
        const resolved = typeof schema === 'function' ?
            (schema as (ctx: ValidatorContext<C>) => In)(ctx) :
            schema as In;

        const result = options.parse(ctx.value, ctx, resolved);

        if (!isThenable(result)) {
            return map(result, ctx.value);
        }

        const mapped = Promise.resolve(result)
            .then((resolvedResult) => map(resolvedResult, ctx.value));

        if (ctx.sync) {
            // `runSync` abandons the thenable and raises its structural
            // `RunSyncViolationError`. Own the rejection here as well so
            // it is never reported as unhandled, whatever the caller does.
            mapped.catch(() => { /* ownership only */ });
        }

        return mapped;
    };

    return validator;
}
