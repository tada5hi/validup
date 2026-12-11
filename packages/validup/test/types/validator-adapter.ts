/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

// Compile-time only: checked by `npm run test:types` (`tsc --noEmit`), never
// collected by vitest. A wrong expectation fails the type check.

import { defineValidatorAdapter } from '../../src';

type Schema = { parse(value: unknown): string };

const schema: Schema = { parse: (value) => String(value) };

// A schema-typed adapter must be given its schema.
defineValidatorAdapter<unknown, Schema, string, string>({
    schema,
    parse: (value, _ctx, schema) => schema.parse(value),
    toIssues: () => undefined,
    output: (result) => result,
});

// @ts-expect-error `schema` is required when `In` excludes `undefined`.
defineValidatorAdapter<unknown, Schema, string, string>({
    parse: (value, _ctx, schema) => schema.parse(value),
    toIssues: () => undefined,
    output: (result) => result,
});

// A predicate adapter (`In = undefined`) omits it.
defineValidatorAdapter<unknown, undefined, boolean, unknown>({
    parse: (value) => typeof value === 'string',
    toIssues: () => undefined,
    output: (_result, value) => value,
});
