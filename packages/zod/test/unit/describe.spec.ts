/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { JSONSchema } from 'validup';
import { Container, arrayOf, compose } from 'validup';
import { createValidator } from '../../src';

function collectRefs(input: unknown, refs: string[] = []): string[] {
    if (Array.isArray(input)) {
        input.forEach((el) => collectRefs(el, refs));

        return refs;
    }

    if (input && typeof input === 'object') {
        for (const [key, value] of Object.entries(input)) {
            if (key === '$ref' && typeof value === 'string') {
                refs.push(value);
            } else {
                collectRefs(value, refs);
            }
        }
    }

    return refs;
}

function resolvePointer(root: JSONSchema, ref: string): unknown {
    expect(ref.startsWith('#')).toBe(true);

    const parts = ref.slice(1).split('/').filter((part) => part.length > 0);
    let current: unknown = root;

    for (const part of parts) {
        current = (current as Record<string, unknown>)[part.replace(/~1/g, '/').replace(/~0/g, '~')];
    }

    return current;
}

describe('zod describe', () => {
    it('describes the issue example (IpRangePolicyValidator)', () => {
        class V extends Container<{ cidrs: string[]; invert?: boolean }> {
            protected override initialize() {
                super.initialize();
                this.mount('cidrs', createValidator(z.array(z.cidrv4()).min(1)));
                this.mount('invert', { optional: true }, createValidator(z.boolean()));
            }
        }

        // zod 4 also emits a `pattern` for `cidrv4`, so match structurally.
        const schema = new V().describe();

        expect(schema.required).toEqual(['cidrs']);
        expect(schema).toMatchObject({
            $schema: 'https://json-schema.org/draft/2020-12/schema',
            type: 'object',
            properties: {
                cidrs: {
                    type: 'array',
                    items: { type: 'string', format: 'cidrv4' },
                    minItems: 1,
                },
                invert: { type: 'boolean' },
            },
            required: ['cidrs'],
        });
    });

    it('leaves describe unset for a function input', () => {
        const descriptor = createValidator(() => z.string());

        expect(descriptor.describe).toBeUndefined();

        const container = new Container<{ a: string }>();

        container.mount('a', descriptor);
        expect(container.describe().properties).toEqual({ a: {} });
    });

    it('describes input, not output, for transforms', () => {
        const schema = createValidator(z.string().transform(Number)).describe!({});

        expect(schema).toMatchObject({ type: 'string' });
    });

    it('describes the input side: defaults and optionals are not required', () => {
        const schema = createValidator(z.object({
            a: z.string().default('x'),
            b: z.string().optional(),
            c: z.string(),
        })).describe!({});

        expect(schema.required).toEqual(['c']);
    });

    it('returns {} instead of throwing when zod cannot convert the schema', () => {
        const bad = createValidator({} as any);

        expect(() => bad.describe!({})).not.toThrow();
        expect(bad.describe!({})).toEqual({});
    });

    it('keeps recursive z.lazy refs resolvable when nested', () => {
        type Node = { name: string; children: Node[] };
        const node: z.ZodType<Node> = z.lazy(() => z.object({
            name: z.string(),
            children: z.array(node),
        }));

        const container = new Container<{ tree: Node }>();

        container.mount('tree', createValidator(node));

        const schema = container.describe();
        const refs = collectRefs(schema);

        expect(refs.length).toBeGreaterThan(0);
        refs.forEach((ref) => {
            const target = resolvePointer(schema, ref);

            expect(target).toBeTypeOf('object');
            expect(target).not.toBeNull();
        });
    });

    it('hub pattern: compose(array schema, arrayOf(container))', () => {
        const child = new Container<{ name: string }>();

        child.mount('name', createValidator(z.string()));

        const parent = new Container<{ components: { name: string }[] }>();

        parent.mount('components', compose([
            createValidator(z.array(z.any()).min(1)),
            arrayOf(child),
        ]));

        const schema = parent.describe();
        const { components } = (schema.properties as any);

        expect(components.allOf).toHaveLength(2);
        expect(components.allOf[0]).toMatchObject({ type: 'array', minItems: 1 });
        expect(components.allOf[1]).toMatchObject({
            type: 'array',
            items: { type: 'object', properties: { name: { type: 'string' } } },
        });
        expect(components.allOf[0].$schema).toBeUndefined();
        expect(components.allOf[1].items.$schema).toBeUndefined();
    });
    it('describes undefined-only union members as never (authup optional boolean pattern)', () => {
        const container = new Container<{ invert?: boolean | null }>();

        container.mount('invert', { optional: true }, createValidator(
            z.boolean().or(z.null()).or(z.undefined()).optional(),
        ));

        const { invert } = container.describe().properties as Record<string, JSONSchema>;
        const members = (invert.anyOf ?? [invert]) as JSONSchema[];

        // No member admits everything, so `{ invert: 'banana' }` is rejected.
        expect(members).not.toContainEqual({});
        expect(members.every((member) => Object.keys(member).length > 0)).toBe(true);

        const accepts = (value: unknown) => members.some((member) => {
            if (Array.isArray(member.type)) {
                return member.type.includes(value === null ? 'null' : typeof value);
            }

            return member.type === (value === null ? 'null' : typeof value);
        });

        expect(accepts('banana')).toBe(false);
        expect(accepts(true)).toBe(true);
        expect(accepts(null)).toBe(true);
    });

    it('describes z.undefined() and z.void() as { not: {} }', () => {
        expect(createValidator(z.undefined()).describe!({})).toMatchObject({ not: {} });
        expect(createValidator(z.void()).describe!({})).toMatchObject({ not: {} });
    });
});

describe('zod describe target', () => {
    const compile = (schema: JSONSchema) => new Ajv({ strict: false }).compile(schema);

    it('emits draft-07 keywords for a tuple', () => {
        const container = new Container();

        container.mount('pair', createValidator(z.tuple([z.string(), z.number()])));

        const schema = container.describe({ target: 'draft-07' });

        expect(schema.properties).toMatchObject({ pair: { items: [{ type: 'string' }, { type: 'number' }] } });

        const validate = compile(schema);

        expect(validate({ pair: ['a', 1] })).toBe(true);
        expect(validate({ pair: [1, 'a'] })).toBe(false);
    });

    it('keeps the refs of recursive and reused schemas resolvable in draft-07', () => {
        const Tree = z.object({
            name: z.string(),
            get children() {
                return z.array(Tree);
            },
        });
        const Id = z.string().min(2).meta({ id: 'Id' });

        const container = new Container();

        container.mount('tree', createValidator(Tree));
        container.mount('ids', createValidator(z.object({ a: Id, b: Id })));

        const validate = compile(container.describe({ target: 'draft-07' }));
        const ids = { a: 'aa', b: 'bb' };

        expect(validate({ tree: { name: 'a', children: [{ name: 'b', children: [] }] }, ids })).toBe(true);
        expect(validate({ tree: { name: 'a', children: [{ name: 1, children: [] }] }, ids })).toBe(false);
        expect(validate({ tree: { name: 'a', children: [] }, ids: { a: 'aa', b: 'b' } })).toBe(false);
    });

    it('describes draft 2020-12 without a target', () => {
        const validator = createValidator(z.tuple([z.string()]));

        expect(validator.describe!({})).toHaveProperty('prefixItems');
    });

    it('describes draft 2020-12 when a validup without targets hands no options on', () => {
        const validator = createValidator(z.tuple([z.string()]));

        expect(validator.describe!(undefined as never)).toHaveProperty('prefixItems');
    });
});
