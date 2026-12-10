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
import type { ValidatorDescriptor } from '../../src';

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

// Mounted branch ordering: IBuilder, IContainer, descriptor, Validator.
const nested = defineSchema().mount('city', (c) => String(c.value));
const asyncDescriptor = defineValidator({ run: async (c) => Number(c.value) });

const targets = defineSchema()
    .mount('container', child)
    .mount('builder', nested)
    .mount('builtBuilder', nested.build())
    .mount('fn', (c) => String(c.value))
    .mount('optDescriptor', { optional: true }, defineValidator({ run: (c) => String(c.value) }))
    .mount('optPredicate', { optional: (v: unknown) => v === null }, asyncDescriptor)
    .build();

type Targets = typeof targets extends Container<infer U> ? U : never;

expectTypeOf<Targets>().toEqualTypeOf<{
    container: { id: string },
    builder: { city: string },
    builtBuilder: { city: string },
    fn: string,
    optDescriptor?: string,
    optPredicate?: number,
}>();

// each / eachValue keep an element's input value when the target returns
// `undefined`, so a target that may return `undefined` / `void` yields
// `unknown` elements. Definite transforms and containers stay precise.
expectTypeOf(each<unknown, undefined>(() => undefined)).toEqualTypeOf<ValidatorDescriptor<unknown, unknown[]>>();
expectTypeOf(eachValue<unknown, undefined>(() => undefined))
    .toEqualTypeOf<ValidatorDescriptor<unknown, Record<string, unknown>>>();

// An async target is awaited per element.
declare const asyncString: ValidatorDescriptor<unknown, Promise<string>>;
declare const asyncMaybe: ValidatorDescriptor<unknown, Promise<string | undefined>>;
expectTypeOf(each(asyncString)).toEqualTypeOf<ValidatorDescriptor<unknown, string[]>>();
expectTypeOf(eachValue(asyncString)).toEqualTypeOf<ValidatorDescriptor<unknown, Record<string, string>>>();
expectTypeOf(each(asyncMaybe)).toEqualTypeOf<ValidatorDescriptor<unknown, unknown[]>>();

const passThrough = defineSchema()
    .mount('voids', each((c) => {
        String(c.value);
    }))
    .mount('maybe', each((c) => (c.value ? String(c.value) : undefined)))
    .mount('maybeValues', eachValue((c) => (c.value ? String(c.value) : undefined)))
    .mount('strings', each((c) => String(c.value)))
    .mount('numbers', eachValue(defineValidator({ run: (c) => Number(c.value) })))
    .mount('children', each(child))
    .build();

type PassThrough = typeof passThrough extends Container<infer U> ? U : never;

expectTypeOf<PassThrough>().toEqualTypeOf<{
    voids: unknown[],
    maybe: unknown[],
    maybeValues: Record<string, unknown>,
    strings: string[],
    numbers: Record<string, number>,
    children: { id: string }[],
}>();
