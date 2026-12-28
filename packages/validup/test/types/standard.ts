/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

// Compile-time only: checked by `npm run test:types` (`tsc --noEmit`), never
// collected by vitest. A wrong expectation fails the type check.

import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import { expectTypeOf } from 'vitest';
import type { Container, IContainer, ValidatorFn } from '../../src';
import { defineSchema } from '../../src';

type User = {
    name: string; 
    nick?: string; 
    address: { city: string } 
};

const str: ValidatorFn<unknown, string> = (ctx) => String(ctx.value);
const user = defineSchema()
    .mount('name', str)
    .mount('nick', { optional: true }, str)
    .mount('address', defineSchema().mount('city', str))
    .build();

// The output type of the schema is the container's `T`.
expectTypeOf<StandardSchemaV1.InferOutput<typeof user>>().toEqualTypeOf<User>();
expectTypeOf<StandardSchemaV1.InferOutput<Container<User>>>().toEqualTypeOf<User>();
expectTypeOf(user).toExtend<StandardSchemaV1<unknown, User>>();
expectTypeOf(user).toExtend<StandardJSONSchemaV1>();

// `~standard` leaves a container assignable to the wider container types.
expectTypeOf<Container<User>>().toExtend<Container>();
expectTypeOf<Container<User>>().toExtend<IContainer<User>>();
