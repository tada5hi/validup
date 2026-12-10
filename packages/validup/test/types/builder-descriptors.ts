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
    each,
    eachValue,
} from '../../src';

const child = new Container<{ id: string }>();

const schema = defineSchema()
    .mount('name', defineValidator({ run: (c) => String(c.value) }))
    .mount('tags', each(defineValidator({ run: (c) => String(c.value) })))
    .mount('meta', eachValue(defineValidator({ run: (c) => Number(c.value) })))
    .mount('kids', { optional: true }, each(child))
    .build();

type T = typeof schema extends Container<infer U> ? U : never;

expectTypeOf<T>().toEqualTypeOf<{
    name: string,
    tags: string[],
    meta: Record<string, number>,
    kids?: { id: string }[],
}>();
