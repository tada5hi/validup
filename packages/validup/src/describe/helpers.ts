/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { pathToArray } from 'pathtrace';
import { isContainer } from '../container/check';
import type { Mount } from '../container/types';
import { hasOwnProperty, isObject } from '../utils';
import { isValidatorDescriptor } from '../validator/check';
import type { DescribeOptions, JSONSchema } from './types';

/**
 * Internal module: shared by `Container.describe()`, `compose` and `each`.
 * Deliberately not re-exported from `describe/index.ts`.
 */

export const JSON_SCHEMA_DIALECT = 'https://json-schema.org/draft/2020-12/schema';

const DEFS_REF_PREFIX = '#/$defs/';

/**
 * Keywords whose values are instance data, not subschemas. A `$ref` key
 * inside them is literal data and must not be rewritten.
 */
const DATA_KEYWORDS = new Set(['const', 'enum', 'default', 'examples']);

/**
 * Keywords whose value is a name → subschema map. The map's own keys are
 * property names (a property may be called `const`), so each value is
 * walked as a schema without the data-keyword check at the map level.
 */
const SCHEMA_MAP_KEYWORDS = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas']);

function define<V>(target: Record<PropertyKey, V>, key: PropertyKey, value: V) {
    // defineProperty, not assignment: a key such as `__proto__` must land as
    // an own property instead of replacing the prototype.
    Object.defineProperty(target, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
    });
}

function escapePointer(input: string) {
    return input.replace(/~/g, '~0').replace(/\//g, '~1');
}

function unescapePointer(input: string) {
    return input.replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * A schema that declares `$id` is its own resource: a `#…` ref inside it
 * resolves against that schema, not against the document root.
 */
function isSchemaResource(input: unknown): boolean {
    return isObject(input) && typeof input.$id === 'string';
}

function rewriteRefs(input: unknown, rewrite: (ref: string) => string): unknown {
    if (Array.isArray(input)) {
        return input.map((el) => rewriteRefs(el, rewrite));
    }

    // An embedded resource keeps its refs: they are relative to it.
    if (!isObject(input) || isSchemaResource(input)) {
        return input;
    }

    const output: Record<string, unknown> = {};
    const keys = Object.keys(input);

    for (const key of keys) {
        const value = input[key];

        if (key === '$ref' && typeof value === 'string') {
            define(output, key, rewrite(value));
        } else if (DATA_KEYWORDS.has(key)) {
            define(output, key, value);
        } else if (SCHEMA_MAP_KEYWORDS.has(key) && isObject(value)) {
            const map: Record<string, unknown> = {};
            const names = Object.keys(value);

            for (const name of names) {
                define(map, name, rewriteRefs(value[name], rewrite));
            }

            define(output, key, map);
        } else {
            define(output, key, rewriteRefs(value, rewrite));
        }
    }

    return output;
}

function isRootRef(ref: string) {
    return ref === '#' || (ref.startsWith('#/') && !ref.startsWith(DEFS_REF_PREFIX));
}

function containsRootRef(input: unknown): boolean {
    let found = false;

    rewriteRefs(input, (ref) => {
        if (isRootRef(ref)) {
            found = true;
        }

        return ref;
    });

    return found;
}

function reserveName(defs: Record<string, JSONSchema>, base: string): string {
    let name = base;
    let i = 2;

    while (hasOwnProperty(defs, name)) {
        name = `${base}_${i++}`;
    }

    // Reserve immediately so a second local name cannot claim it.
    define(defs, name, {});

    return name;
}

/**
 * Remove the `$schema` keyword. Only the root `Container.describe()` result
 * carries a dialect; a nested schema must not.
 */
export function stripSchemaKeyword(schema: JSONSchema): JSONSchema {
    if (!hasOwnProperty(schema, '$schema')) {
        return schema;
    }

    const output: JSONSchema = {};
    const keys = Object.keys(schema);

    for (const key of keys) {
        if (key !== '$schema') {
            define(output, key, schema[key]);
        }
    }

    return output;
}

/**
 * Move a schema's `$defs` into the shared `defs` map under
 * `${prefix}${name}` (suffixed `_2`, `_3`, … on collision) and rewrite every
 * `$ref: '#/$defs/<name>'` inside it accordingly, so the schema stays
 * resolvable once nested below another document root.
 *
 * A schema that references its own root (`$ref: '#'` or a `#/…` pointer
 * outside `$defs`, as zod emits for recursive schemas) is moved whole into
 * `defs` under `${prefix}root`; its in-place replacement is a `$ref` to it.
 *
 * A local `$ref: '#/$defs/<name>'` whose name is not among the schema's own
 * `$defs` (a dangling ref) is passed through unchanged.
 *
 * A schema whose root declares `$id` is a self-contained resource: its refs
 * resolve against itself, so it is returned unchanged with its `$defs` in
 * place. Nested subschemas declaring `$id` are likewise not rewritten.
 *
 * Mutates `defs`; returns the schema to place.
 */
export function hoistDefs(
    schema: JSONSchema,
    defs: Record<string, JSONSchema>,
    prefix: string,
): JSONSchema {
    if (isSchemaResource(schema)) {
        return schema;
    }

    const local = schema.$defs;
    const body: JSONSchema = {};
    const keys = Object.keys(schema);

    for (const key of keys) {
        if (key !== '$defs') {
            define(body, key, schema[key]);
        }
    }

    const localNames = isObject(local) ? Object.keys(local) : [];
    const renames = new Map<string, string>();

    for (const name of localNames) {
        renames.set(name, reserveName(defs, `${prefix}${name}`));
    }

    const hasRootRefInDefs = localNames.some((name) => containsRootRef((local as Record<string, unknown>)[name]));
    let rootName: string | undefined;

    if (
        containsRootRef(body) ||
        hasRootRefInDefs
    ) {
        rootName = reserveName(defs, `${prefix}root`);
    }

    if (renames.size === 0 && typeof rootName === 'undefined') {
        return body;
    }

    const rewrite = (ref: string): string => {
        if (ref.startsWith(DEFS_REF_PREFIX)) {
            const rest = ref.slice(DEFS_REF_PREFIX.length);
            const index = rest.indexOf('/');
            const name = unescapePointer(index === -1 ? rest : rest.slice(0, index));
            const target = renames.get(name);

            if (typeof target === 'undefined') {
                return ref;
            }

            return `${DEFS_REF_PREFIX}${escapePointer(target)}${index === -1 ? '' : rest.slice(index)}`;
        }

        if (typeof rootName !== 'undefined' && isRootRef(ref)) {
            return `${DEFS_REF_PREFIX}${escapePointer(rootName)}${ref.slice(1)}`;
        }

        return ref;
    };

    for (const name of localNames) {
        define(defs, renames.get(name)!, rewriteRefs((local as Record<string, unknown>)[name], rewrite) as JSONSchema);
    }

    const rewritten = rewriteRefs(body, rewrite) as JSONSchema;

    if (typeof rootName === 'undefined') {
        return rewritten;
    }

    define(defs, rootName, rewritten);

    return { $ref: `${DEFS_REF_PREFIX}${escapePointer(rootName)}` };
}

// ----------------------------------------------------------------------------

/**
 * Containers whose `describe()` is on the call stack, with whether a nested
 * call re-entered them. `describe()` is synchronous, so module-level state
 * cannot interleave between two documents.
 */
const describing = new Map<object, { referenced: boolean }>();

type ContainerDefName = {
    /**
     * Preferred definition name, numbered from 1 in first-referenced order.
     */
    base: string,
    /**
     * Name used by refs while the graph is being traversed. It cannot match
     * an authored or hoisted definition, so a ref to the container is never
     * confused with one to another definition before its final name is known.
     */
    placeholder: string,
};

/**
 * Definition names of the outermost `describe()` call in progress. Created
 * with the first active container and discarded when the last one finishes,
 * so the same graph always yields the same document, whatever was described
 * before.
 */
let defNames: Map<object, ContainerDefName> | undefined;

function containerDefName(container: object): ContainerDefName {
    if (typeof defNames === 'undefined') {
        defNames = new Map();
    }

    let name = defNames.get(container);

    if (typeof name === 'undefined') {
        const index = defNames.size + 1;

        name = {
            base: `validup_container_${index}`,
            placeholder: `\0validup_container_${index}`,
        };
        defNames.set(container, name);
    }

    return name;
}

/**
 * Run `Container.describe()`'s body with cycle detection. A container
 * re-entered while it is being described (`c.mount('children', each(c))`,
 * mutual recursion, an ancestor mounted below a descendant) yields
 * `{ $ref: '#/$defs/<placeholder>' }` instead of recursing. Enclosing
 * `hoistDefs` calls pass that ref through as dangling. Once the re-entered
 * container's own body is done, it is moved into `$defs` under a name
 * reserved next to the definitions already hoisted (`validup_container_<n>`,
 * suffixed on collision), every placeholder ref is rewritten to that name,
 * and the result becomes `{ $schema, $ref, $defs }`, so the ref resolves from
 * this root and a parent nesting the result re-prefixes the name like any
 * other def. A container that was not re-entered returns its body unchanged.
 */
export function describeContainer(container: object, body: () => JSONSchema): JSONSchema {
    const active = describing.get(container);

    if (active) {
        active.referenced = true;

        return { $ref: `${DEFS_REF_PREFIX}${escapePointer(containerDefName(container).placeholder)}` };
    }

    const state = { referenced: false };

    describing.set(container, state);

    try {
        const output = body();

        if (!state.referenced) {
            return output;
        }

        const { base, placeholder } = containerDefName(container);
        const defs: Record<string, JSONSchema> = {};
        const schema: JSONSchema = {};
        const keys = Object.keys(output);

        for (const key of keys) {
            if (key !== '$schema' && key !== '$defs') {
                define(schema, key, output[key]);
            }
        }

        if (isObject(output.$defs)) {
            const names = Object.keys(output.$defs);

            for (const defName of names) {
                define(defs, defName, (output.$defs as Record<string, JSONSchema>)[defName]);
            }
        }

        const name = reserveName(defs, base);
        const from = `${DEFS_REF_PREFIX}${escapePointer(placeholder)}`;
        const to = `${DEFS_REF_PREFIX}${escapePointer(name)}`;
        const rewrite = (ref: string): string => {
            if (ref === from || ref.startsWith(`${from}/`)) {
                return `${to}${ref.slice(from.length)}`;
            }

            return ref;
        };

        const defNamesList = Object.keys(defs);

        for (const defName of defNamesList) {
            define(defs, defName, rewriteRefs(defs[defName], rewrite) as JSONSchema);
        }

        define(defs, name, rewriteRefs(schema, rewrite) as JSONSchema);

        return {
            $schema: JSON_SCHEMA_DIALECT,
            $ref: to,
            $defs: defs,
        };
    } finally {
        describing.delete(container);

        if (describing.size === 0) {
            defNames = undefined;
        }
    }
}

/**
 * Describe a mount target (validator descriptor or container) when it can
 * describe itself; `undefined` otherwise (bare function, descriptor without
 * `describe`, container without `describe`). The result never carries
 * `$schema`. `$defs` are left in place: the caller hoists them with the
 * prefix it knows.
 */
export function describeTarget(target: unknown, options: DescribeOptions): JSONSchema | undefined {
    if (
        (isValidatorDescriptor(target) || isContainer(target)) &&
        typeof target.describe === 'function'
    ) {
        return stripSchemaKeyword(target.describe(options));
    }

    return undefined;
}

// ----------------------------------------------------------------------------

/**
 * One schema placed below the object being built. `path: []` places it on
 * that object itself (a keyless container whose schema is not a plain
 * object schema).
 */
type DescribeEntry = {
    path: PropertyKey[],
    schema: JSONSchema,
    required: boolean,
};

type DescribeNode = {
    schemas: JSONSchema[],
    children: Map<PropertyKey, DescribeNode>,
    required: Set<PropertyKey>,
};

function createNode(): DescribeNode {
    return {
        schemas: [],
        children: new Map(),
        required: new Set(),
    };
}

function renderProperties(node: DescribeNode): JSONSchema {
    const properties: Record<PropertyKey, JSONSchema> = {};
    const required: string[] = [];

    for (const [key, child] of node.children) {
        const name = String(key);

        define(properties, name, renderNode(child));

        if (node.required.has(key)) {
            required.push(name);
        }
    }

    const output: JSONSchema = { type: 'object', properties };

    if (required.length > 0) {
        output.required = required;
    }

    return output;
}

function renderNode(node: DescribeNode): JSONSchema {
    let base: JSONSchema | undefined;

    if (node.children.size > 0) {
        // A numeric segment (`tags[0]`, `tags.0`) means the parent is an
        // array. A per-index mount cannot describe the element type, so no
        // `items`. Property children next to an index child are not
        // representable on an array and are left out (documented limit):
        // the result is looser, never an invented rule.
        // Plain loop rather than iterator helpers, which older browsers lack.
        let isArray = false;

        for (const key of node.children.keys()) {
            if (typeof key === 'number') {
                isArray = true;

                break;
            }
        }

        base = isArray ? { type: 'array' } : renderProperties(node);
    }

    if (!base) {
        if (node.schemas.length === 1) {
            return node.schemas[0];
        }

        return node.schemas.length === 0 ? {} : { allOf: node.schemas };
    }

    if (node.schemas.length > 0) {
        return { ...base, allOf: node.schemas };
    }

    return base;
}

/**
 * Compose entries into one `{ type: 'object', properties, required? }`
 * schema: shared path prefixes merge, a location receiving more than one
 * schema becomes `allOf`, and a required entry marks every segment on its
 * path as required in the enclosing object.
 */
function buildObjectSchema(entries: DescribeEntry[]): JSONSchema {
    const root = createNode();

    for (const entry of entries) {
        let node = root;

        for (const segment of entry.path) {
            if (entry.required) {
                node.required.add(segment);
            }

            let child = node.children.get(segment);

            if (!child) {
                child = createNode();
                node.children.set(segment, child);
            }

            node = child;
        }

        node.schemas.push(entry.schema);
    }

    const output = renderProperties(root);

    if (root.schemas.length > 0) {
        output.allOf = root.schemas;
    }

    return output;
}

/**
 * Whether a schema is exactly `{ type: 'object', properties?, required? }`,
 * i.e. safe to merge property by property into an enclosing object.
 */
function isMergeableObjectSchema(schema: JSONSchema): boolean {
    if (schema.type !== 'object') {
        return false;
    }

    if (typeof schema.properties !== 'undefined' && !isObject(schema.properties)) {
        return false;
    }

    if (typeof schema.required !== 'undefined' && !Array.isArray(schema.required)) {
        return false;
    }

    return Object.keys(schema).every((key) => key === 'type' || key === 'properties' || key === 'required');
}

/**
 * `$defs` name prefix for a schema nested at a mount path.
 */
function buildDefsPrefix(path: PropertyKey[]): string {
    if (path.length === 0) {
        return '';
    }

    return `${path.map(String).join('_').replace(/[^\w$-]/g, '_')}_`;
}

const CANONICAL_INDEX = /^(0|[1-9]\d*)$/;

/**
 * `tags.0` and `tags[0]` address the same array element, but pathtrace
 * yields `'0'` for the former and `0` for the latter. Canonical numeric
 * strings become numbers so both land on one node; non-canonical ones
 * (`'01'`) stay object keys, as they do at runtime.
 */
function normalizeSegments(segments: PropertyKey[]): PropertyKey[] {
    return segments.map((segment) => (typeof segment === 'string' && CANONICAL_INDEX.test(segment) ?
        Number(segment) :
        segment));
}

/**
 * Turn one mount into placement entries. Nested `$defs` are hoisted into
 * `defs`.
 */
function describeMount(
    item: Mount<any>,
    options: DescribeOptions,
    defs: Record<string, JSONSchema>,
): DescribeEntry[] {
    const path = item.path ? normalizeSegments(pathToArray(item.path)) : [];
    const required = !item.options.optional;

    let schema: JSONSchema | undefined;

    if (item.type === 'container') {
        schema = describeTarget(item.data, options);
    } else if (typeof item.describe === 'function') {
        schema = stripSchemaKeyword(item.describe(options));
    }

    if (typeof schema === 'undefined') {
        // A keyless child that cannot describe itself contributes nothing;
        // `allOf: [{}]` on the parent would say the same with more noise.
        if (path.length === 0) {
            return [];
        }

        return [{
            path,
            schema: {},
            required,
        }];
    }

    schema = hoistDefs(schema, defs, buildDefsPrefix(path));

    if (path.length > 0) {
        return [{
            path,
            schema,
            required,
        }];
    }

    if (Object.keys(schema).length === 0) {
        return [];
    }

    if (!isMergeableObjectSchema(schema)) {
        return [{
            path: [],
            schema,
            required: false,
        }];
    }

    // Keyless container: its properties live in the parent's namespace, so
    // they merge in (a colliding key becomes `allOf`).
    const properties = (schema.properties ?? {}) as Record<string, JSONSchema>;
    const childRequired = (schema.required ?? []) as unknown[];

    const entries: DescribeEntry[] = Object.entries(properties).map(([key, value]) => ({
        path: [key],
        schema: value,
        required: required && childRequired.includes(key),
    }));

    // A required name without a property schema still constrains the
    // parent: keep it, with `{}` as its schema.
    for (const key of childRequired) {
        if (typeof key === 'string' && !hasOwnProperty(properties, key)) {
            entries.push({
                path: [key],
                schema: {},
                required,
            });
        }
    }

    return entries;
}

/**
 * The body of `Container.describe()`, given the mounts already selected by
 * the group filter. Returns the root document: `$schema`, the object schema
 * (for a `oneOf` container, `type: 'object'` plus `anyOf`), and the shared `$defs` when any
 * nested schema contributed some.
 */
export function describeMounts(
    mounts: Mount<any>[],
    options: DescribeOptions,
    oneOf: boolean,
): JSONSchema {
    const defs: Record<string, JSONSchema> = {};
    const branches = mounts.map((item) => describeMount(item, options, defs));

    let body: JSONSchema;

    if (oneOf && branches.length > 0) {
        // `anyOf`, not `oneOf`: the runtime passes when *any* mount passes,
        // while JSON Schema `oneOf` rejects an input matching two branches.
        // The root stays `type: 'object'` like every container schema.
        body = { type: 'object', anyOf: branches.map((entries) => buildObjectSchema(entries)) };
    } else {
        body = buildObjectSchema(branches.flat());
    }

    const output: JSONSchema = { $schema: JSON_SCHEMA_DIALECT, ...body };

    if (Object.keys(defs).length > 0) {
        output.$defs = defs;
    }

    return output;
}
