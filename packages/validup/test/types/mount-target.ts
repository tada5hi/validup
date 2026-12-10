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
    defineSchema,
    defineValidator,
} from '../../src';
import type { MountOptions, MountTarget, ValidatorFn } from '../../src';

// Every kind `Container.mount` accepts is a `MountTarget`.
expectTypeOf<ValidatorFn<unknown, string>>().toMatchTypeOf<MountTarget>();
expectTypeOf(defineValidator({ run: () => 'x' })).toMatchTypeOf<MountTarget>();
expectTypeOf(new Container()).toMatchTypeOf<MountTarget>();
expectTypeOf(defineSchema().mount('a', () => 1)).toMatchTypeOf<MountTarget>();

// A plain options object is not.
expectTypeOf<MountOptions>().not.toMatchTypeOf<MountTarget>();

// `Container.mount` accepts a builder, keyed and keyless.
const container = new Container<{ child: { a: number } }>();

container.mount('child', defineSchema().mount('a', () => 1));
container.mount(defineSchema().mount('a', () => 1));
