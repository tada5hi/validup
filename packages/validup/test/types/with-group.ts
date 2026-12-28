/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

// Compile-time only: checked by `npm run test:types` (`tsc --noEmit`), never
// collected by vitest. A wrong expectation fails the type check.

import { expectTypeOf } from 'vitest';
import {
    Container,
    arrayOf,
    defineSchema,
    defineValidator,
    withGroup,
} from '../../src';
import type {
    IContainer,
    MountTarget,
    StandardProps,
    Validator,
    ValidatorContext,
} from '../../src';

type Role = { name: string };
type Env = { locale: string };
type StandardContainer<T extends Record<string, any>, C> = IContainer<T, C> & { readonly '~standard': StandardProps<T> };

// A container stays a container of the same `T` and `C`, and is a Standard
// Schema.
expectTypeOf(withGroup(new Container<Role, Env>(), 'a')).toEqualTypeOf<StandardContainer<Role, Env>>();

// A builder resolves to a container of the shape it accumulated.
expectTypeOf(withGroup(defineSchema().mount('name', () => 'x'), 'a'))
    .toEqualTypeOf<StandardContainer<{ name: string }, unknown>>();

// A `Validator` and a bare function both resolve to a `Validator` of the
// same output.
expectTypeOf(withGroup(defineValidator({ run: () => 1 }), 'a')).toEqualTypeOf<Validator<unknown, number>>();
expectTypeOf(withGroup((ctx: ValidatorContext<Env>) => ctx.env.locale, 'a'))
    .toEqualTypeOf<Validator<Env, string>>();

// The result is mountable wherever the target was.
expectTypeOf(withGroup(new Container<Role>(), 'a')).toMatchTypeOf<MountTarget>();
expectTypeOf(withGroup(() => 1, 'a')).toMatchTypeOf<MountTarget>();

// `arrayOf` keeps the container's `T` through the wrapper.
expectTypeOf(arrayOf(withGroup(new Container<Role>(), 'a'))).toEqualTypeOf<Validator<unknown, Role[]>>();

// The builder accumulates the wrapped container's shape.
const built = defineSchema()
    .mount('role', withGroup(new Container<Role>(), 'a'))
    .mount('count', withGroup(() => 1, 'a'))
    .build();

expectTypeOf(built.run({})).resolves.toEqualTypeOf<{ role: Role, count: number }>();

// A target typed as the union a mount accepts resolves to the union of both
// results, so a helper forwarding a `MountTarget` needs no cast.
declare const target: MountTarget<Env>;

expectTypeOf(withGroup(target, 'a')).toEqualTypeOf<IContainer<any, Env> | Validator<Env, any>>();

// A `Container` subclass resolves through the container overload.
class RoleContainer extends Container<Role, Env> {}

expectTypeOf(withGroup(new RoleContainer(), 'a')).toEqualTypeOf<StandardContainer<Role, Env>>();

// The group is required and a single string.
// @ts-expect-error a group is required
withGroup(new Container<Role>());
// @ts-expect-error a target runs under exactly one group
withGroup(new Container<Role>(), ['a', 'b']);
