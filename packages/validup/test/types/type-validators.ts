/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

// Compile-time only: checked by `npm run test:types` (`tsc --noEmit`), never
// collected by vitest. A wrong expectation fails the type check.

import type { StandardSchemaV1 } from '@standard-schema/spec';
import { expectTypeOf } from 'vitest';
import {
    Container,
    arrayOf,
    defineSchema,
    isBoolean,
    isEnum,
    isNumber,
    isString,
} from '../../src';

const issue = defineSchema()
    .mount('title', isString({ min: 1 }))
    .mount('number', isNumber({ integer: true }))
    .mount('locked', { optional: true }, isBoolean())
    .mount('status', isEnum(['open', 'resolved']))
    .mount('labels', arrayOf(isString()))
    .build();

expectTypeOf<StandardSchemaV1.InferOutput<typeof issue>>().toEqualTypeOf<{
    title: string;
    number: number;
    locked?: boolean;
    status: 'open' | 'resolved';
    labels: string[];
}>();

// They mount on a container with a context type of its own.
defineSchema<{ user: string }>().mount('title', isString()).mount('status', isEnum(['open']));

// A factory mounted without calling it would return a validator as the value.
// @ts-expect-error a factory is not a validator
new Container().mount('title', isString);
// @ts-expect-error a factory is not a validator
new Container().mount('number', isNumber);
// @ts-expect-error a factory is not a validator
new Container().mount('locked', isBoolean);
// @ts-expect-error a factory is not a validator
new Container().mount('status', isEnum);
