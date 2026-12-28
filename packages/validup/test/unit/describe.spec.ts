/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020';
import type { JSONSchema } from '../../src';
import {
    Container,
    arrayOf,
    compose,
    defineValidator,
    recordOf,
} from '../../src';
import {
    createHoistScope,
    describeTarget,
    hoistDefs,
    stripSchemaKeyword,
} from '../../src/describe/helpers';

const DIALECT = 'https://json-schema.org/draft/2020-12/schema';

const str = defineValidator({ run: (c) => c.value, describe: () => ({ type: 'string' }) });
const num = defineValidator({ run: (c) => c.value, describe: () => ({ type: 'number' }) });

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

describe('src/container/describe', () => {
    it('builds an object schema with required from non-optional mounts', () => {
        const c = new Container();

        c.mount('name', str);
        c.mount('age', { optional: true }, num);
        expect(c.describe()).toEqual({
            $schema: DIALECT,
            type: 'object',
            properties: { name: { type: 'string' }, age: { type: 'number' } },
            required: ['name'],
        });
    });

    it('treats a predicate optional as not required and optional: false as required', () => {
        const c = new Container();

        c.mount('a', { optional: (v) => v === '' }, str);
        c.mount('b', { optional: false }, str);
        expect(c.describe().required).toEqual(['b']);
    });

    it('describes a bare function or describe-less descriptor as {}', () => {
        const c = new Container();

        c.mount('x', (ctx) => ctx.value);
        c.mount('y', defineValidator({ run: (ctx) => ctx.value }));

        const schema = c.describe();

        expect(schema.properties).toEqual({ x: {}, y: {} });
        expect(schema.required).toEqual(['x', 'y']);
    });

    it('nests dotted paths and merges shared prefixes', () => {
        const c = new Container();

        c.mount('a.b', str);
        c.mount('a.c', num);
        expect(c.describe()).toEqual({
            $schema: DIALECT,
            type: 'object',
            properties: {
                a: {
                    type: 'object',
                    properties: { b: { type: 'string' }, c: { type: 'number' } },
                    required: ['b', 'c'],
                },
            },
            required: ['a'],
        });
    });

    it('does not require a parent whose nested mounts are all optional', () => {
        const c = new Container();

        c.mount('a.b', { optional: true }, str);
        expect(c.describe()).toEqual({
            $schema: DIALECT,
            type: 'object',
            properties: { a: { type: 'object', properties: { b: { type: 'string' } } } },
        });
    });

    it('describes a numeric path segment as an array without items', () => {
        const c = new Container();

        c.mount('tags[0]', str);
        expect(c.describe().properties).toEqual({ tags: { type: 'array' } });
    });

    it('treats a canonical numeric dotted segment as an array index', () => {
        const c = new Container();

        c.mount('tags.0', str);
        c.mount('codes.01', str);
        expect(c.describe().properties).toEqual({
            tags: { type: 'array' },
            codes: {
                type: 'object',
                properties: { '01': { type: 'string' } },
                required: ['01'],
            },
        });
    });

    it('merges tags.0 and tags[0] onto one array node', () => {
        const c = new Container();

        c.mount('tags.0', str);
        c.mount('tags[0]', num);
        expect(c.describe().properties).toEqual({ tags: { type: 'array' } });
    });

    it('keeps `this` for a method-style describe', () => {
        const descriptor = {
            schemaType: 'string',
            run: (ctx: { value: unknown }) => ctx.value,
            describe(this: { schemaType: string }) {
                return { type: this.schemaType };
            },
        };

        const c = new Container();

        c.mount('x', descriptor);
        expect(c.describe().properties).toEqual({ x: { type: 'string' } });
        expect(describeTarget(descriptor, {})).toEqual({ type: 'string' });
    });

    it('adds nothing for a keyless container without describe()', () => {
        const foreign = {
            run: async () => ({}),
            safeRun: async () => ({ success: true as const, data: {} }),
        };

        const c = new Container();

        c.mount('a', str);
        c.mount(foreign);

        const schema = c.describe();

        expect(schema).toEqual({
            $schema: DIALECT,
            type: 'object',
            properties: { a: { type: 'string' } },
            required: ['a'],
        });
        expect('allOf' in schema).toBe(false);
    });

    it('recurses into a keyed container mount without repeating $schema', () => {
        const child = new Container();

        child.mount('street', str);

        const c = new Container();

        c.mount('address', child);
        expect(c.describe()).toEqual({
            $schema: DIALECT,
            type: 'object',
            properties: {
                address: {
                    type: 'object',
                    properties: { street: { type: 'string' } },
                    required: ['street'],
                },
            },
            required: ['address'],
        });
    });

    it('merges a keyless container mount into the parent', () => {
        const child = new Container();

        child.mount('a', str);
        child.mount('shared', { optional: true }, num);

        const c = new Container();

        c.mount('shared', str);
        c.mount(child);
        expect(c.describe()).toEqual({
            $schema: DIALECT,
            type: 'object',
            properties: {
                shared: { allOf: [{ type: 'string' }, { type: 'number' }] },
                a: { type: 'string' },
            },
            required: ['shared', 'a'],
        });
    });

    it('keeps required names a keyless child declares without a property schema', () => {
        const foreign = {
            run: async () => ({}),
            safeRun: async () => ({ success: true as const, data: {} }),
            describe: () => ({
                type: 'object',
                properties: { a: { type: 'string' } },
                required: ['a', 'token'],
            }),
        };

        const c = new Container();

        c.mount(foreign);
        expect(c.describe()).toEqual({
            $schema: DIALECT,
            type: 'object',
            properties: { a: { type: 'string' }, token: {} },
            required: ['a', 'token'],
        });

        const optional = new Container();

        optional.mount({ optional: true }, foreign);
        expect(optional.describe()).toEqual({
            $schema: DIALECT,
            type: 'object',
            properties: { a: { type: 'string' }, token: {} },
        });
    });

    it('describes a container without describe() as {}', () => {
        const foreign = {
            run: async () => ({}),
            safeRun: async () => ({ success: true as const, data: {} }),
        };

        const c = new Container();

        c.mount('x', foreign);
        expect(c.describe().properties).toEqual({ x: {} });
    });

    it('selects mounts like run() for a group', () => {
        const c = new Container();

        c.mount('x', { group: 'create' }, str);
        c.mount('y', str);
        c.mount('z', { group: ['update', 'create'] }, num);
        c.mount('w', { group: '*' }, num);

        expect(Object.keys(c.describe({ group: 'update' }).properties as object)).toEqual(['y', 'z', 'w']);
        expect(Object.keys(c.describe({ group: 'create' }).properties as object)).toEqual(['x', 'y', 'z', 'w']);
        expect(Object.keys(c.describe().properties as object)).toEqual(['y', 'w']);
        expect(Object.keys(c.describe({ group: '*' }).properties as object)).toEqual(['x', 'y', 'z', 'w']);
    });

    it('applies container-level pathsToInclude like run() without run options', async () => {
        const c = new Container<{
            x: string, 
            y: number, 
            z: number 
        }>({ pathsToInclude: ['x', 'z'] });

        c.mount('x', str);
        c.mount('y', num);
        c.mount('z', num);

        const schema = c.describe();

        expect(Object.keys(schema.properties as object)).toEqual(['x', 'z']);
        expect(schema.required).toEqual(['x', 'z']);
        expect(Object.keys(await c.run({
            x: 'a', 
            y: 1, 
            z: 2, 
        }))).toEqual(['x', 'z']);
    });

    it('applies container-level pathsToExclude like run() without run options', async () => {
        const child = new Container<{ city: string }>();

        child.mount('city', str);

        const c = new Container<{
            x: string, 
            y: number, 
            address: { city: string } 
        }>({ pathsToExclude: ['y', 'address'] });

        c.mount('x', str);
        c.mount('y', num);
        c.mount('address', child);

        const schema = c.describe();

        expect(Object.keys(schema.properties as object)).toEqual(['x']);
        expect(schema.required).toEqual(['x']);
        expect(Object.keys(await c.run({
            x: 'a', 
            y: 1, 
            address: { city: 'b' }, 
        }))).toEqual(['x']);
    });

    it('forwards the group to nested containers and validator describe()', () => {
        const seen: (string | undefined)[] = [];
        const probe = defineValidator({
            run: (ctx) => ctx.value,
            describe: (options) => {
                seen.push(options.group);

                return {};
            },
        });

        const child = new Container();

        child.mount('a', { group: 'create' }, probe);

        const c = new Container();

        c.mount('child', child);
        c.mount('b', probe);

        c.describe({ group: 'create' });
        expect(seen).toEqual(['create', 'create']);
        expect(c.describe({ group: 'update' }).properties).toEqual({
            child: { type: 'object', properties: {} },
            b: {},
        });
    });

    it('uses allOf when a key is mounted twice', () => {
        const c = new Container();

        c.mount('x', str);
        c.mount('x', num);
        expect(c.describe().properties).toEqual({ x: { allOf: [{ type: 'string' }, { type: 'number' }] } });
    });

    it('describes a oneOf container as anyOf of single-key objects', () => {
        const c = new Container({ oneOf: true });

        c.mount('a', str);
        c.mount('b', num);
        expect(c.describe()).toEqual({
            $schema: DIALECT,
            type: 'object',
            anyOf: [
                {
                    type: 'object',
                    properties: { a: { type: 'string' } },
                    required: ['a'],
                },
                {
                    type: 'object',
                    properties: { b: { type: 'number' } },
                    required: ['b'],
                },
            ],
        });
    });

    it('strips $schema from a validator describe() result', () => {
        const withDialect = defineValidator({
            run: (ctx) => ctx.value,
            describe: () => ({ $schema: DIALECT, type: 'string' }),
        });

        const c = new Container();

        c.mount('x', withDialect);
        expect(c.describe().properties).toEqual({ x: { type: 'string' } });
    });

    it('hoists $defs from nested schemas and rewrites $ref', () => {
        const tree = defineValidator({
            run: (ctx) => ctx.value,
            describe: () => ({
                $schema: DIALECT,
                $ref: '#/$defs/Node',
                $defs: {
                    Node: {
                        type: 'object',
                        properties: { children: { type: 'array', items: { $ref: '#/$defs/Node' } } },
                    },
                },
            }),
        });

        const c = new Container();

        c.mount('tree', tree);

        const schema = c.describe();

        expect(schema.properties).toEqual({ tree: { $ref: '#/$defs/tree_Node' } });
        expect(schema.$defs).toEqual({
            tree_Node: {
                type: 'object',
                properties: { children: { type: 'array', items: { $ref: '#/$defs/tree_Node' } } },
            },
        });

        const refs = collectRefs(schema);

        expect(refs).toEqual(['#/$defs/tree_Node', '#/$defs/tree_Node']);
        refs.forEach((ref) => expect(resolvePointer(schema, ref)).toBeDefined());
    });

    it('hoists a nested schema that references its own root', () => {
        // zod emits `$ref: '#'` for a recursive schema without a registry id.
        const recursive = defineValidator({
            run: (ctx) => ctx.value,
            describe: () => ({
                $schema: DIALECT,
                type: 'object',
                properties: {
                    name: { $ref: '#/$defs/Name' },
                    children: { type: 'array', items: { $ref: '#' } },
                    first: { $ref: '#/properties/name' },
                },
                $defs: { Name: { type: 'string' } },
            }),
        });

        const c = new Container();

        c.mount('category', recursive);

        const schema = c.describe();

        expect(schema.properties).toEqual({ category: { $ref: '#/$defs/category_root' } });
        expect(schema.$defs).toEqual({
            category_Name: { type: 'string' },
            category_root: {
                type: 'object',
                properties: {
                    name: { $ref: '#/$defs/category_Name' },
                    children: { type: 'array', items: { $ref: '#/$defs/category_root' } },
                    first: { $ref: '#/$defs/category_root/properties/name' },
                },
            },
        });

        collectRefs(schema).forEach((ref) => expect(resolvePointer(schema, ref)).toBeDefined());
    });

    it('re-prefixes $defs from a keyed child container and keeps refs resolvable', () => {
        const tree = defineValidator({
            run: (ctx) => ctx.value,
            describe: () => ({
                $ref: '#/$defs/Node',
                $defs: { Node: { type: 'object', properties: { next: { $ref: '#/$defs/Node' } } } },
            }),
        });

        const child = new Container();

        child.mount('tree', tree);

        const c = new Container();

        c.mount('outer', child);
        c.mount('tree', tree);

        const schema = c.describe();

        expect(Object.keys(schema.$defs as object).sort()).toEqual(['outer_tree_Node', 'tree_Node']);
        expect(schema.properties).toEqual({
            outer: {
                type: 'object',
                properties: { tree: { $ref: '#/$defs/outer_tree_Node' } },
                required: ['tree'],
            },
            tree: { $ref: '#/$defs/tree_Node' },
        });
        collectRefs(schema).forEach((ref) => expect(resolvePointer(schema, ref)).toBeDefined());
    });

    it('omits required when empty', () => {
        const c = new Container();

        c.mount('a', { optional: true }, str);

        const schema = c.describe();

        expect(schema).toEqual({
            $schema: DIALECT,
            type: 'object',
            properties: { a: { type: 'string' } },
        });
        expect('required' in schema).toBe(false);
    });

    it('describes an empty container as an object with no properties', () => {
        expect(new Container().describe()).toEqual({
            $schema: DIALECT,
            type: 'object',
            properties: {},
        });
    });
});

describe('src/describe/helpers', () => {
    it('stripSchemaKeyword removes only $schema', () => {
        expect(stripSchemaKeyword({ $schema: DIALECT, type: 'string' })).toEqual({ type: 'string' });
    });

    it('describeTarget returns undefined for targets without describe()', () => {
        expect(describeTarget((ctx: any) => ctx.value, {})).toBeUndefined();
        expect(describeTarget(defineValidator({ run: (ctx) => ctx.value }), {})).toBeUndefined();
        expect(describeTarget({ type: 'string' }, {})).toBeUndefined();
    });

    it('describeTarget strips $schema from descriptors and containers', () => {
        expect(describeTarget(str, {})).toEqual({ type: 'string' });

        const c = new Container();

        c.mount('a', str);
        expect(describeTarget(c, {})).toEqual({
            type: 'object',
            properties: { a: { type: 'string' } },
            required: ['a'],
        });
    });

    it('hoistDefs passes a dangling local $ref through unchanged', () => {
        const scope = createHoistScope();
        const { defs } = scope;
        const out = hoistDefs({
            properties: { a: { $ref: '#/$defs/A' }, b: { $ref: '#/$defs/Missing' } },
            $defs: { A: { type: 'string' } },
        }, scope, 'p_');

        expect(out).toEqual({ properties: { a: { $ref: '#/$defs/p_A' }, b: { $ref: '#/$defs/Missing' } } });
    });

    it('hoistDefs suffixes colliding names', () => {
        const scope = createHoistScope();
        const { defs } = scope;

        defs.x_A = { type: 'null' };

        const out = hoistDefs({ $ref: '#/$defs/A', $defs: { A: { type: 'string' } } }, scope, 'x_');

        expect(out).toEqual({ $ref: '#/$defs/x_A_2' });
        expect(defs).toEqual({ x_A: { type: 'null' }, x_A_2: { type: 'string' } });
    });

    it('hoistDefs walks legacy definitions as a schema map', () => {
        const scope = createHoistScope();
        const { defs } = scope;
        const out = hoistDefs({
            $defs: { A: { type: 'string' } },
            definitions: { const: { $ref: '#/$defs/A' } },
            $ref: '#/definitions/const',
        }, scope, 'x_');

        expect(out).toEqual({ $ref: '#/$defs/x_root' });
        expect(defs).toEqual({
            x_A: { type: 'string' },
            x_root: {
                definitions: { const: { $ref: '#/$defs/x_A' } },
                $ref: '#/$defs/x_root/definitions/const',
            },
        });
    });

    it('hoistDefs leaves $ref-like data under const / enum / default untouched', () => {
        const scope = createHoistScope();
        const { defs } = scope;
        const out = hoistDefs({
            const: { $ref: '#/$defs/A' },
            enum: [{ $ref: '#/$defs/A' }],
            default: { $ref: '#' },
            properties: { a: { $ref: '#/$defs/A' } },
            $defs: { A: { type: 'string' } },
        }, scope, 'p_');

        expect(out).toEqual({
            const: { $ref: '#/$defs/A' },
            enum: [{ $ref: '#/$defs/A' }],
            default: { $ref: '#' },
            properties: { a: { $ref: '#/$defs/p_A' } },
        });
    });
});

describe('describe: $id schema resources', () => {
    const withId = defineValidator({
        run: (ctx) => ctx.value,
        describe: () => ({
            $schema: DIALECT,
            $id: 'https://example.test/value',
            $ref: '#/$defs/Value',
            $defs: { Value: { type: 'string' } },
        }),
    });

    it('keeps a schema whose root carries $id intact (its own $defs and refs)', () => {
        const c = new Container();

        c.mount('x', withId);

        const schema = c.describe();

        expect(schema.properties).toEqual({
            x: {
                $id: 'https://example.test/value',
                $ref: '#/$defs/Value',
                $defs: { Value: { type: 'string' } },
            },
        });
        expect(schema.$defs).toBeUndefined();
    });

    it('compiles with Ajv when an $id schema refers to its own $defs', () => {
        // `$ref` one level below the `$id`: Ajv 8 overflows its stack on a
        // nested `$id` with a sibling `$ref` (a resolver limitation, not a
        // schema error), so the previous case is asserted structurally.
        const resource = defineValidator({
            run: (ctx) => ctx.value,
            describe: () => ({
                $schema: DIALECT,
                $id: 'https://example.test/value',
                allOf: [{ $ref: '#/$defs/Value' }],
                $defs: { Value: { type: 'string' } },
            }),
        });

        const c = new Container();

        c.mount('x', resource);

        const schema = c.describe();

        expect(schema.$defs).toBeUndefined();

        const validate = new Ajv2020({ strict: false }).compile(schema);

        expect(validate({ x: 'a' })).toBe(true);
        expect(validate({ x: 1 })).toBe(false);
    });

    it('does not rewrite refs inside a nested subschema that declares its own $id', () => {
        const nested = defineValidator({
            run: (ctx) => ctx.value,
            describe: () => ({
                type: 'object',
                properties: {
                    a: { $ref: '#/$defs/A' },
                    b: {
                        $id: 'https://example.test/b',
                        allOf: [{ $ref: '#/$defs/A' }],
                        $defs: { A: { type: 'number' } },
                    },
                },
                $defs: { A: { type: 'string' } },
            }),
        });

        const c = new Container();

        c.mount('n', nested);

        const schema = c.describe();

        expect(schema.$defs).toEqual({ n_A: { type: 'string' } });
        expect((schema.properties as any).n.properties).toEqual({
            a: { $ref: '#/$defs/n_A' },
            b: {
                $id: 'https://example.test/b',
                allOf: [{ $ref: '#/$defs/A' }],
                $defs: { A: { type: 'number' } },
            },
        });

        const validate = new Ajv2020({ strict: false }).compile(schema);

        expect(validate({ n: { a: 'x', b: 1 } })).toBe(true);
        expect(validate({ n: { a: 'x', b: 'y' } })).toBe(false);
    });
});

describe('describe: recursive container graphs', () => {
    const VALID_TREE = { name: 'root', children: [{ name: 'a', children: [] }] };
    const INVALID_TREE = { name: 'root', children: [{ children: [] }] };

    function expectResolvable(schema: JSONSchema) {
        const refs = collectRefs(schema);

        expect(refs.length).toBeGreaterThan(0);
        refs.forEach((ref) => expect(resolvePointer(schema, ref)).toBeDefined());
    }

    function compile(schema: JSONSchema) {
        return new Ajv2020({ strict: false }).compile(schema);
    }

    it('describes a self-recursive tree through arrayOf() via $defs', () => {
        const c = new Container();

        c.mount('name', str);
        c.mount('children', arrayOf(c));

        const schema = c.describe();

        expect(schema.$schema).toBe(DIALECT);
        expect(typeof schema.$ref).toBe('string');

        const body = resolvePointer(schema, schema.$ref as string);

        expect(body).toEqual({
            type: 'object',
            properties: {
                name: { type: 'string' },
                children: { type: 'array', items: { $ref: schema.$ref } },
            },
            required: ['name', 'children'],
        });
        expectResolvable(schema);

        const validate = compile(schema);

        expect(validate(VALID_TREE)).toBe(true);
        expect(validate(INVALID_TREE)).toBe(false);
    });

    it('describes mutual recursion A <-> B', () => {
        const a = new Container();
        const b = new Container();

        a.mount('name', str);
        a.mount('children', arrayOf(b));
        b.mount('name', str);
        b.mount('children', arrayOf(a));

        for (const schema of [a.describe(), b.describe()]) {
            expectResolvable(schema);

            const validate = compile(schema);

            expect(validate(VALID_TREE)).toBe(true);
            expect(validate(INVALID_TREE)).toBe(false);
        }
    });

    it('describes recursion through recordOf', () => {
        const c = new Container();

        c.mount('name', str);
        c.mount('children', recordOf(c));

        const schema = c.describe();

        expectResolvable(schema);

        const validate = compile(schema);

        expect(validate({ name: 'root', children: { a: { name: 'a', children: {} } } })).toBe(true);
        expect(validate({ name: 'root', children: { a: { children: {} } } })).toBe(false);
    });

    it('describes recursion through compose and a keyed mount of an ancestor', () => {
        const a = new Container();
        const b = new Container();

        a.mount('name', str);
        a.mount('child', { optional: true }, compose([b]));
        b.mount('name', str);
        b.mount('parent', { optional: true }, a);

        const schema = a.describe();

        expectResolvable(schema);

        const validate = compile(schema);

        expect(validate({ name: 'a', child: { name: 'b', parent: { name: 'a2' } } })).toBe(true);
        expect(validate({ name: 'a', child: { name: 'b', parent: {} } })).toBe(false);
    });

    it('describes recursion through a keyless mount', () => {
        const a = new Container();
        const b = new Container();

        a.mount('name', str);
        a.mount(b);
        b.mount('next', { optional: true }, a);

        const schema = a.describe();

        expectResolvable(schema);

        const validate = compile(schema);

        expect(validate({ name: 'a', next: { name: 'b' } })).toBe(true);
        expect(validate({ name: 'a', next: {} })).toBe(false);
    });

    it('keeps a recursive container resolvable when nested under a parent key', () => {
        const c = new Container();

        c.mount('name', str);
        c.mount('children', arrayOf(c));

        const parent = new Container();

        parent.mount('tree', c);
        parent.mount('trees', arrayOf(c));

        const schema = parent.describe();

        expect(schema.$schema).toBe(DIALECT);
        expectResolvable(schema);

        const validate = compile(schema);

        expect(validate({ tree: VALID_TREE, trees: [VALID_TREE] })).toBe(true);
        expect(validate({ tree: INVALID_TREE, trees: [] })).toBe(false);
        expect(validate({ tree: VALID_TREE, trees: [INVALID_TREE] })).toBe(false);
    });

    it('names definitions per describe() call, independent of earlier calls', () => {
        const build = () => {
            const c = new Container();

            c.mount('name', str);
            c.mount('children', arrayOf(c));

            return c;
        };

        const c = build();
        const first = c.describe();

        expect(first.$ref).toBe('#/$defs/validup_container_1');

        build().describe();

        expect(c.describe()).toEqual(first);
        expect(build().describe()).toEqual(first);
    });

    it('numbers definitions in first-referenced order', () => {
        const a = new Container();
        const b = new Container();

        a.mount('name', str);
        a.mount('children', arrayOf(b));
        b.mount('name', str);
        b.mount('children', arrayOf(b));
        b.mount('parents', arrayOf(a));

        const schema = a.describe();

        expect(schema.$ref).toBe('#/$defs/validup_container_2');
        expect(Object.keys(schema.$defs as object).sort())
            .toEqual(['children_items_validup_container_1', 'validup_container_2']);
    });

    it('describes a container mounted directly under one of its own keys', () => {
        const c = new Container();

        c.mount('name', str);
        c.mount('next', { optional: true }, c);

        const schema = c.describe();

        expectResolvable(schema);

        const validate = compile(schema);

        expect(validate({ name: 'a', next: { name: 'b' } })).toBe(true);
        expect(validate({ name: 'a', next: {} })).toBe(false);
    });

    it('does not let a generated definition overwrite a hoisted one of the same name', () => {
        const c = new Container();

        c.mount('validup', defineValidator({
            run: (ctx) => ctx.value,
            describe: () => ({
                $ref: '#/$defs/container_1',
                $defs: { container_1: { type: 'string' } },
            }),
        }));
        c.mount('children', arrayOf(c));

        const schema = c.describe();

        expectResolvable(schema);
        expect(schema.$defs).toHaveProperty('validup_container_1', { type: 'string' });

        const validate = compile(schema);

        expect(validate({ validup: 'ok', children: [] })).toBe(true);
        expect(validate({ validup: 'ok', children: [{ validup: 'ok', children: [] }] })).toBe(true);
        expect(validate({ validup: 1, children: [] })).toBe(false);
        expect(validate({ validup: 'ok', children: [{ validup: 1, children: [] }] })).toBe(false);
    });

    it('keeps the output of an unreferenced container unchanged', () => {
        const child = new Container();

        child.mount('name', str);

        const c = new Container();

        c.mount('a', child);
        c.mount('b', arrayOf(child));

        const schema = c.describe();

        expect(schema.$ref).toBeUndefined();
        expect(schema.$defs).toBeUndefined();
    });
});

describe('describe: review round 3 edge cases', () => {
    const compile = (schema: JSONSchema) => new Ajv2020({ strict: false }).compile(schema);

    it('relocates a $dynamicRef to the schema root', () => {
        const node = defineValidator({
            run: (c) => c.value,
            describe: () => ({
                type: 'object',
                properties: { name: { type: 'string' }, next: { $dynamicRef: '#' } },
                required: ['name'],
            }),
        });
        const c = new Container();

        c.mount('tree', node);

        const validate = compile(c.describe());

        expect(validate({ tree: { name: 'r', next: { name: 's' } } })).toBe(true);
        expect(validate({ tree: { name: 'r', next: { next: {} } } })).toBe(false);
    });

    it('decodes a percent-encoded $defs ref before renaming it', () => {
        const spaced = defineValidator({
            run: (c) => c.value,
            describe: () => ({ $defs: { 'A B': { type: 'string' } }, $ref: '#/$defs/A%20B' }),
        });
        const c = new Container();

        c.mount('x', spaced);

        const schema = c.describe();
        const validate = compile(schema);

        expect((schema.properties as Record<string, JSONSchema>).x).toEqual({ $ref: '#/$defs/x_A%20B' });
        expect(validate({ x: 'a' })).toBe(true);
        expect(validate({ x: 1 })).toBe(false);
    });

    it('keeps anchors distinct when one descriptor is mounted twice', () => {
        const anchored = defineValidator({
            run: (c) => c.value,
            describe: () => ({
                $ref: '#Node',
                $defs: {
                    Node: {
                        $anchor: 'Node', 
                        type: 'object', 
                        properties: { id: { type: 'string' } }, 
                    }, 
                },
            }),
        });
        const c = new Container();

        c.mount('a', anchored);
        c.mount('b', anchored);

        const validate = compile(c.describe());

        expect(validate({ a: { id: 'x' }, b: { id: 'y' } })).toBe(true);
        expect(validate({ a: { id: 1 }, b: { id: 'y' } })).toBe(false);
        expect(validate({ a: { id: 'x' }, b: { id: 1 } })).toBe(false);
    });

    it('does not treat the same container described for another group as recursion', () => {
        const c = new Container();

        c.mount('value', { group: 'update' }, str);
        c.mount('outer', { group: 'create' }, defineValidator({
            run: (ctx) => ctx.value,
            describe: () => c.describe({ group: 'update' }),
        }));

        const schema = c.describe({ group: 'create' });
        const validate = compile(schema);

        expect(validate({ outer: { value: 'x' } })).toBe(true);
        expect(validate({ outer: { value: 1 } })).toBe(false);
        expect(schema.$defs).toBeUndefined();
    });

    it('merges a keyless child key with the same numeric-looking direct key', () => {
        const child = new Container();
        const c = new Container();

        child.mount('0', str);
        c.mount('0', num);
        c.mount(child);

        const schema = c.describe();

        expect(schema.required).toEqual(['0']);
        expect((schema.properties as Record<string, JSONSchema>)['0']).toEqual({ allOf: [{ type: 'number' }, { type: 'string' }] });
        expect(() => compile(schema)).not.toThrow();
    });
});

describe('describe: per-call state', () => {
    it('leaves nothing behind when a describe throws mid-recursion', () => {
        const broken = new Container();

        broken.mount('self', arrayOf(broken));
        broken.mount('boom', defineValidator({
            run: (c) => c.value,
            describe: () => {
                throw new Error('boom');
            },
        }));

        expect(() => broken.describe()).toThrow('boom');

        const tree = new Container();

        tree.mount('children', arrayOf(tree));

        expect(tree.describe().$ref).toBe('#/$defs/validup_container_1');
        expect(tree.describe()).toEqual(tree.describe());
    });
});

describe('describe target', () => {
    const DRAFT_07 = 'http://json-schema.org/draft-07/schema#';
    const compile = (schema: JSONSchema) => new Ajv({ strict: false }).compile(schema);

    it('names the draft-07 dialect at the root only', () => {
        const child = new Container();

        child.mount('city', str);

        const container = new Container();

        container.mount('name', str);
        container.mount('address', child);

        expect(container.describe({ target: 'draft-07' })).toEqual({
            $schema: DRAFT_07,
            type: 'object',
            properties: {
                name: { type: 'string' },
                address: {
                    type: 'object',
                    properties: { city: { type: 'string' } },
                    required: ['city'],
                },
            },
            required: ['name', 'address'],
        });
    });

    it('keeps draft 2020-12 as the default', () => {
        const container = new Container();

        container.mount('name', str);

        expect(container.describe().$schema).toBe(DIALECT);
        expect(container.describe({ target: 'draft-2020-12' })).toEqual(container.describe());
    });

    it('hands the target to every validator, also through combinators and children', () => {
        const targets: unknown[] = [];
        const spy = defineValidator({
            run: (c) => c.value,
            describe: (options) => {
                targets.push(options.target);

                return {};
            },
        });
        const child = new Container();

        child.mount('a', spy);

        const container = new Container();

        container.mount('a', spy);
        container.mount('b', arrayOf(spy));
        container.mount('c', recordOf(spy));
        container.mount('d', compose([spy]));
        container.mount('e', child);
        container.describe({ target: 'draft-07' });

        expect(targets).toEqual(Array.from({ length: 5 }, () => 'draft-07'));
    });

    it('describes a recursive container a draft-07 validator resolves', () => {
        const tree = new Container();

        tree.mount('name', str);
        tree.mount('children', { optional: true }, arrayOf(tree));

        const schema = tree.describe({ target: 'draft-07' });

        // draft-07 ignores the siblings of a `$ref`
        expect(schema).not.toHaveProperty('$ref');
        // and names the map of shared schemas `definitions`
        expect(schema).toMatchObject({
            allOf: [{ $ref: '#/definitions/validup_container_1' }],
            definitions: { validup_container_1: { type: 'object' } },
        });
        expect(JSON.stringify(schema)).not.toContain('$defs');

        const validate = compile(schema);

        expect(validate({ name: 'a', children: [{ name: 'b' }] })).toBe(true);
        expect(validate({ name: 'a', children: [{ name: 1 }] })).toBe(false);

        const parent = new Container();

        parent.mount('tree', tree);

        const nested = compile(parent.describe({ target: 'draft-07' }));

        expect(nested({ tree: { name: 'a', children: [{ name: 'b' }] } })).toBe(true);
        expect(nested({ tree: { name: 'a', children: [{ name: 1 }] } })).toBe(false);
    });

    it('refuses an unknown target', () => {
        expect(() => new Container().describe({ target: 'openapi-3.0' as 'draft-07' })).toThrow(/openapi-3\.0/);
    });
});
