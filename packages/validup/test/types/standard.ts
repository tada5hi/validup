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
import { defineSchema, withGroup } from '../../src';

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
expectTypeOf(user).toExtend<StandardSchemaV1<User, User>>();
expectTypeOf(user).toExtend<StandardJSONSchemaV1>();

// The input type is `T` as well, so a library that constrains or fixes the
// input of the schema it accepts takes a container.
declare function generic<I extends Record<string, any>, O>(schema: StandardSchemaV1<I, O>): [I, O];
declare function form<D>(data: D, schema: StandardSchemaV1<D, unknown>): void;
declare const data: User;

expectTypeOf<StandardSchemaV1.InferInput<typeof user>>().toEqualTypeOf<User>();
expectTypeOf(generic(user)).toEqualTypeOf<[User, User]>();
form<User>(data, user);

// `withGroup` keeps a container a Standard Schema of the same type.
expectTypeOf<StandardSchemaV1.InferOutput<ReturnType<typeof groupedUser>>>().toEqualTypeOf<User>();

function groupedUser() {
    return withGroup(user, 'update');
}

// `~standard` leaves a container assignable to the wider container types.
expectTypeOf<Container<User>>().toExtend<Container>();
expectTypeOf<Container<User>>().toExtend<IContainer<User>>();
