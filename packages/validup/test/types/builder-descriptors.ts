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
    recordOf,
} from '../../src';
import type { ValidatorDescriptor } from '../../src';

const child = new Container<{ id: string }>();

const schema = defineSchema()
    .mount('name', defineValidator({ run: (c) => String(c.value) }))
    .mount('tags', arrayOf(defineValidator({ run: (c) => String(c.value) })))
    .mount('meta', recordOf(defineValidator({ run: (c) => Number(c.value) })))
    .mount('kids', { optional: true }, arrayOf(child))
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

// arrayOf / recordOf keep an element's input value when the target returns
// `undefined`, so a target that may return `undefined` / `void` yields
// `unknown` elements. Definite transforms and containers stay precise.
expectTypeOf(arrayOf<unknown, undefined>(() => undefined)).toEqualTypeOf<ValidatorDescriptor<unknown, unknown[]>>();
expectTypeOf(recordOf<unknown, undefined>(() => undefined))
    .toEqualTypeOf<ValidatorDescriptor<unknown, Record<string, unknown>>>();

// An async target is awaited per element.
declare const asyncString: ValidatorDescriptor<unknown, Promise<string>>;
declare const asyncMaybe: ValidatorDescriptor<unknown, Promise<string | undefined>>;
expectTypeOf(arrayOf(asyncString)).toEqualTypeOf<ValidatorDescriptor<unknown, string[]>>();
expectTypeOf(recordOf(asyncString)).toEqualTypeOf<ValidatorDescriptor<unknown, Record<string, string>>>();
expectTypeOf(arrayOf(asyncMaybe)).toEqualTypeOf<ValidatorDescriptor<unknown, unknown[]>>();

const passThrough = defineSchema()
    .mount('voids', arrayOf((c) => {
        String(c.value);
    }))
    .mount('maybe', arrayOf((c) => (c.value ? String(c.value) : undefined)))
    .mount('maybeValues', recordOf((c) => (c.value ? String(c.value) : undefined)))
    .mount('strings', arrayOf((c) => String(c.value)))
    .mount('numbers', recordOf(defineValidator({ run: (c) => Number(c.value) })))
    .mount('children', arrayOf(child))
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
