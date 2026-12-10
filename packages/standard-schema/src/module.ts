/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type { JSONSchema, ValidatorDescriptor } from 'validup';
import { ValidupError, defineValidator } from 'validup';
import { buildIssuesForStandardSchemaIssues } from './error';

import type { StandardSchemaCreateFn, StandardSchemaCreateValidatorOptions } from './types';

/**
 * Options accepted by {@link createValidator}.
 */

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
 * effect-schema, …) as a validup `ValidatorDescriptor`. The schema's
 * `~standard.validate` method is invoked with the mounted value; on
 * failure, its issues are translated into validup `IssueItem`s.
 *
 * Pass a function instead of a schema to build per-context schemas
 * (e.g. depending on the active group, sibling values, or
 * `ctx.context`).
 *
 * The returned descriptor infers its `Out` type from the schema's
 * `StandardSchemaV1.InferOutput<S>`, so the builder API
 * (`defineSchema`) picks up real per-field types from any
 * Standard-Schema-compatible library. Returned as a
 * {@link ValidatorDescriptor} so it carries the `sideEffect` flag the
 * validup runtime consults for its result cache.
 */
export function createValidator<
    C = unknown,
    S extends StandardSchemaV1 = StandardSchemaV1,
>(
    input: S | StandardSchemaCreateFn<C, S>,
    options: StandardSchemaCreateValidatorOptions = {},
): ValidatorDescriptor<C, StandardSchemaV1.InferOutput<S>> {
    return defineValidator<C, StandardSchemaV1.InferOutput<S>>({
        sideEffect: options.sideEffect,
        // A factory input depends on the run context and a schema without
        // `~standard.jsonSchema` cannot be converted: both leave describe unset.
        describe: typeof input !== 'function' && supportsJsonSchema(input) ?
            () => {
                try {
                    return input['~standard'].jsonSchema.input({ target: 'draft-2020-12' }) as JSONSchema;
                } catch {
                    return {};
                }
            } :
            undefined,
        run: async (ctx) => {
            const schema = typeof input === 'function' ? input(ctx) : input;
            const result = await schema['~standard'].validate(ctx.value);

            if (!result.issues) {
                return result.value as StandardSchemaV1.InferOutput<S>;
            }

            throw new ValidupError(buildIssuesForStandardSchemaIssues(result.issues));
        },
    });
}
export type { StandardSchemaCreateValidatorOptions };
