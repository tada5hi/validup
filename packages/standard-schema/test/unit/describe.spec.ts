/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { StandardSchemaV1 } from '@standard-schema/spec';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { Container } from 'validup';
import { createValidator } from '../../src';

describe('standard-schema describe', () => {
    it('describes a schema that implements StandardJSONSchemaV1 (zod)', () => {
        const schema = createValidator(z.string().min(2)).describe!({});

        expect(schema).toMatchObject({ type: 'string', minLength: 2 });
        // The adapter returns the converter output as-is; the core strips it when nesting.
        expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    });

    it('nests the described schema in a container', () => {
        const container = new Container<{ name: string }>();

        container.mount('name', createValidator(z.string().min(2)));

        expect(container.describe().properties).toMatchObject({ name: { type: 'string', minLength: 2 } });
    });

    it('leaves describe unset without jsonSchema support', () => {
        const plain: StandardSchemaV1<string> = {
            '~standard': {
                version: 1,
                vendor: 'test',
                validate: (value) => ({ value: value as string }),
            },
        };

        expect(createValidator(plain).describe).toBeUndefined();
    });

    it('returns {} when jsonSchema.input throws', () => {
        const throwing = {
            '~standard': {
                version: 1,
                vendor: 'test',
                validate: (value: unknown) => ({ value }),
                jsonSchema: {
                    input: () => {
                        throw new Error('nope');
                    },
                    output: () => ({}),
                },
            },
        } as unknown as StandardSchemaV1;

        expect(createValidator(throwing).describe!({})).toEqual({});
    });

    it('does not throw at create time when ~standard throws', () => {
        const hostile = {
            get '~standard'(): never {
                throw new Error('boom');
            },
        } as unknown as StandardSchemaV1;

        expect(() => createValidator(hostile)).not.toThrow();
        expect(createValidator(hostile).describe).toBeUndefined();
    });

    it('leaves describe unset for a function input', () => {
        expect(createValidator(() => z.string()).describe).toBeUndefined();
    });
});

describe('standard-schema describe target', () => {
    it('hands the target to jsonSchema.input, draft-2020-12 by default', () => {
        const validator = createValidator(z.tuple([z.string()]));

        expect(validator.describe!({ target: 'draft-07' })).toMatchObject({ items: [{ type: 'string' }] });
        expect(validator.describe!({})).toHaveProperty('prefixItems');
    });

    it('describes draft 2020-12 when a validup without targets hands no options on', () => {
        const validator = createValidator(z.tuple([z.string()]));

        expect(validator.describe!(undefined as never)).toHaveProperty('prefixItems');
    });
});

describe('a recursive container wrapped by the adapter', () => {
    it.each(['draft-2020-12', 'draft-07'] as const)('is described by a $ref in %s', (target) => {
        const node = new Container();

        node.mount('name', createValidator(z.string()));
        node.mount('next', { optional: true }, createValidator(node));

        const schema = node.describe({ target });

        expect(Object.keys(schema.$defs as object)).toEqual(['validup_container_1']);
        expect(schema.$defs).toMatchObject({
            validup_container_1: {
                properties: {
                    name: { type: 'string' },
                    next: { $ref: '#/$defs/validup_container_1' },
                },
            },
        });
    });

    it('is described without the group of the outer container, as it validates', async () => {
        const inner = new Container();

        inner.mount('id', { group: 'update' }, createValidator(z.string()));
        inner.mount('name', createValidator(z.string()));

        const outer = new Container();

        outer.mount('inner', createValidator(inner));

        await expect(outer.run({ inner: { id: 'x', name: 'a' } }, { group: 'update' })).resolves.toEqual({ inner: { name: 'a' } });
        expect(outer.describe({ group: 'update' }).properties).toMatchObject({ inner: { properties: { name: { type: 'string' } }, required: ['name'] } });
        expect(outer.describe({ group: 'update' })).not.toHaveProperty('properties.inner.properties.id');
    });
});
