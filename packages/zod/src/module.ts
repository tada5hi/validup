/*
 * Copyright (c) 2024.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { DescribeOptions, JSONSchema, Validator } from 'validup';
import { defineValidatorAdapter } from 'validup';
import type { output as ZodOutput, ZodType } from 'zod';
import { $ZodAsyncError, toJSONSchema } from 'zod/v4/core';
import { buildIssuesForZodError } from './error';

import type { ZodCreateFn, ZodCreateValidatorOptions } from './types';

// Hands the failing value to `buildIssuesForZodError`, which only inspects it.
const PARSE_CONTEXT = { reportInput: true };

/**
 * Options accepted by {@link createValidator}.
 */

/**
 * Wrap a zod schema as a validup `Validator`. The returned
 * descriptor infers its `Out` type from the schema, so the builder API
 * (`defineSchema`) and any caller using the second `ValidatorFn<C, Out>`
 * generic see the parsed shape (`z.output<Z>`) rather than `unknown`.
 *
 * Pass a factory `(ctx) => schema` to build per-context schemas.
 *
 * The parse entry point follows the run mode (`ctx.sync`): under
 * `runSync` / `safeRunSync` the schema is parsed with `safeParse` and the
 * result is returned (or thrown) synchronously; otherwise `safeParseAsync`
 * is used and a promise is returned. A schema that needs async parsing
 * (async refine / transform) cannot run synchronously: in sync mode it
 * yields an already-rejected promise, which the container reports as a
 * structural `RunSyncViolationError` instead of a validation issue.
 *
 * Returned as a {@link Validator} (not a bare function) so it
 * can carry the `sideEffect` flag the validup runtime consults for its
 * result cache. Mounts unchanged via the same `container.mount(...)`
 * signatures — bare-function and descriptor inputs are interchangeable
 * at the mount site.
 */
export function createValidator<
    C = unknown,
    Z extends ZodType = ZodType,
>(
    input: Z | ZodCreateFn<C, Z>,
    options: ZodCreateValidatorOptions = {},
): Validator<C, ZodOutput<Z>> {
    type Outcome = ReturnType<Z['safeParse']>;

    return defineValidatorAdapter<C, Z, Outcome, ZodOutput<Z>>({
        schema: input,
        sideEffect: options.sideEffect,
        parse: (value, ctx, zod) => {
            if (!ctx.sync) {
                return zod.safeParseAsync(value, PARSE_CONTEXT) as Promise<Outcome>;
            }

            try {
                return zod.safeParse(value, PARSE_CONTEXT) as Outcome;
            } catch (e) {
                if (e instanceof $ZodAsyncError) {
                    // An async schema cannot be parsed synchronously. A
                    // rejected thenable makes `runSync` raise its structural
                    // `RunSyncViolationError` (never folded into issues); the
                    // kit owns the rejection.
                    return Promise.reject(e);
                }

                throw e;
            }
        },
        toIssues: (outcome, value) => (outcome.success ?
            undefined :
            buildIssuesForZodError(outcome.error, value, { valueFreeMessages: options.valueFreeMessages })),
        output: (outcome) => outcome.data as ZodOutput<Z>,
        // Only consulted for a static schema: a factory schema leaves
        // describe unset.
        // The default covers a validup that hands no options on.
        describe: (zod, { target }: DescribeOptions = {}) => toJSONSchema(zod, {
            target: target === 'draft-07' ? 'draft-7' : 'draft-2020-12',
            io: 'input',
            unrepresentable: 'any',
            override: describeUndefinedAsNever,
        }) as JSONSchema,
    });
}
export type { ZodCreateValidatorOptions };

/**
 * `z.undefined()` / `z.void()` admit only a missing value, which JSON
 * Schema expresses through `required`, not through a value schema. zod
 * renders them as `{}` (accept anything), so a union member such as
 * `z.boolean().or(z.undefined())` would make the whole union accept any
 * value. Describe them as `{ not: {} }` instead: the member contributes
 * nothing and key absence stays governed by `required`.
 */
function describeUndefinedAsNever(ctx: { zodSchema: { _zod: { def: { type: string } } }, jsonSchema: Record<string, unknown> }) {
    const { type } = ctx.zodSchema._zod.def;

    if (type !== 'undefined' && type !== 'void') {
        return;
    }

    for (const key of Object.keys(ctx.jsonSchema)) {
        delete ctx.jsonSchema[key];
    }

    ctx.jsonSchema.not = {};
}
