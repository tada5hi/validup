/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import { 
    Container, 
    ValidupError, 
    defineSchema, 
    defineValidator, 
} from '../../src';

const str = defineValidator({
    run: (c): string => {
        if (typeof c.value !== 'string') {
            throw new TypeError('not a string');
        }

        return c.value;
    },
    describe: () => ({ type: 'string' }),
});

const address = defineSchema().mount('city', str).build();
const user = defineSchema()
    .mount('name', str)
    .mount('nick', { optional: true }, str)
    .mount('address', address)
    .build();

describe('Container as a Standard Schema', () => {
    it('is a version 1 schema of the vendor validup', () => {
        expect(user['~standard']).toMatchObject({ version: 1, vendor: 'validup' });
    });

    it('resolves the validated output without unknown keys', async () => {
        const result = await user['~standard'].validate({
            name: 'a', 
            address: { city: 'b', x: 1 }, 
            y: 2, 
        });

        expect(result).toEqual({ value: { name: 'a', address: { city: 'b' } } });
    });

    it('answers with a promise, also when every validator is synchronous', () => {
        expect(user['~standard'].validate({})).toBeInstanceOf(Promise);
    });

    it('reports flat issues with their full path', async () => {
        const result = await user['~standard'].validate({ name: 1, address: { city: 2 } });

        expect(result.issues).toEqual([
            { message: expect.any(String), path: ['name'] },
            { message: expect.any(String), path: ['address', 'city'] },
        ]);
    });

    it('reports a failure without leaf issues as one issue', async () => {
        const container = defineSchema()
            .mount('name', () => {
                throw new ValidupError([]);
            })
            .build();
        const result = await container['~standard'].validate({ name: 'a' });

        expect(result.issues).toEqual([{ message: expect.any(String), path: [] }]);
    });

    it('awaits an asynchronous validator', async () => {
        const container = defineSchema()
            .mount('id', async (ctx) => {
                await Promise.resolve();

                return String(ctx.value);
            })
            .build();

        await expect(container['~standard'].validate({ id: 1 })).resolves.toEqual({ value: { id: '1' } });
    });

    it.each([['str'], [null], [undefined], [[1]], [1]])('refuses %j, also when every mount is optional', async (value) => {
        const container = defineSchema().mount('nick', { optional: true }, str).build();
        const result = await container['~standard'].validate(value);

        expect(result.issues).toEqual([{ message: expect.any(String), path: [] }]);
    });

    it('runs and describes only the mounts active without a group', async () => {
        const container = new Container();

        container.mount('id', { group: 'update' }, str);
        container.mount('name', str);

        await expect(container['~standard'].validate({ name: 'a' })).resolves.toEqual({ value: { name: 'a' } });
        expect(container['~standard'].jsonSchema.input({ target: 'draft-07' })).toEqual(container.describe({ target: 'draft-07' }));
    });

    it('describes the input in the requested target and refuses any other', () => {
        const { jsonSchema } = user['~standard'];

        expect(jsonSchema.input({ target: 'draft-07' })).toEqual(user.describe({ target: 'draft-07' }));
        expect(jsonSchema.input({ target: 'draft-2020-12' })).toEqual(user.describe());
        expect(() => jsonSchema.input({ target: 'openapi-3.0' })).toThrow(/openapi-3\.0/);
    });

    it('has no output schema', () => {
        expect(() => user['~standard'].jsonSchema.output({ target: 'draft-07' })).toThrow(/output/);
    });
});
