/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { IssueCode, defineIssueItem } from '@ebec/core';
import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type { DescribeOptions, JSONSchema, Validator } from 'validup';
import { defineValidatorAdapter, isContainer } from 'validup';
import { buildIssuesForStandardSchemaIssues } from './error';

import type { StandardSchemaCreateFn, StandardSchemaCreateValidatorOptions } from './types';

/**
 * A container is a Standard Schema too, but `~standard` carries no `env`,
 * `signal` or cache, so it would silently run without them.
 */
function assertNoContainer(schema: unknown): void {
    if (isContainer(schema)) {
        throw new TypeError('createValidator does not accept a container: mount it directly (use withGroup() to fix its group).');
    }
}

function supportsJsonSchema(
    schema: StandardSchemaV1,
): schema is StandardSchemaV1 & StandardJSONSchemaV1 {
    try {
        const { jsonSchema } = schema['~standard'] as Partial<StandardJSONSchemaV1['~standard']>;

        return typeof jsonSchema?.input === 'function';
    } catch {
        // A throwing getter means "unsupported", never a create-time error.
        return false;
    }
}

/**
 * Wrap any Standard Schema validator (zod 3.24+, valibot, arktype,
 * effect-schema, …) as a validup `Validator`. The schema's
 * `~standard.validate` method is invoked with the mounted value; on
 * failure, its issues are translated into validup `IssueItem`s.
 *
 * Pass a function instead of a schema to build per-context schemas
 * (e.g. depending on the active group, sibling values, or
 * `ctx.env`).
 *
 * A validup container is refused with a `TypeError`: mount it directly.
 *
 * The returned descriptor infers its `Out` type from the schema's
 * `StandardSchemaV1.InferOutput<S>`, so the builder API
 * (`defineSchema`) picks up real per-field types from any
 * Standard-Schema-compatible library. Returned as a
 * {@link Validator} so it carries the `sideEffect` flag the
 * validup runtime consults for its result cache.
 */
export function createValidator<
    C = unknown,
    S extends StandardSchemaV1 = StandardSchemaV1,
>(
    input: S | StandardSchemaCreateFn<C, S>,
    options: StandardSchemaCreateValidatorOptions = {},
): Validator<C, StandardSchemaV1.InferOutput<S>> {
    assertNoContainer(input);

    return defineValidatorAdapter<C, S, StandardSchemaV1.Result<unknown>, StandardSchemaV1.InferOutput<S>>({
        schema: input,
        sideEffect: options.sideEffect,
        // `validate` may answer synchronously or with a promise; returned
        // as-is so a synchronous schema also runs under `runSync`.
        parse: (value, _ctx, schema) => {
            // Again for a factory, whose schema is only known here.
            assertNoContainer(schema);

            return schema['~standard'].validate(value);
        },
        toIssues: (result) => {
            if (!result.issues) {
                return undefined;
            }

            // The presence of `issues` marks a failure, even an empty list.
            return result.issues.length > 0 ?
                buildIssuesForStandardSchemaIssues(result.issues) :
                [defineIssueItem({
                    code: IssueCode.VALUE_INVALID,
                    message: 'Value is invalid',
                    path: [],
                })];
        },
        output: (result) => (result as StandardSchemaV1.SuccessResult<unknown>).value as StandardSchemaV1.InferOutput<S>,
        // A schema without `~standard.jsonSchema` cannot be converted and
        // leaves describe unset (as does a factory input, via the kit).
        describe: typeof input !== 'function' && supportsJsonSchema(input) ?
            // The default covers a validup that hands no options on.
            (_schema, { target = 'draft-2020-12' }: DescribeOptions = {}) => input['~standard'].jsonSchema.input({ target }) as JSONSchema :
            undefined,
    });
}
export type { StandardSchemaCreateValidatorOptions };
