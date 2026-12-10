/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { pathToArray } from 'pathtrace';
import type { Mount } from '../../container/types';
import { hasOwnProperty, isObject } from '../../utils';
import type { DescribeOptions, JSONSchema } from '../types';
import { JSON_SCHEMA_DIALECT } from './constants';
import type { HoistScope } from './types';
import { createHoistScope, hoistDefs, stripSchemaKeyword } from './hoist';
import { define } from './pointer';
import { describeTarget } from './target';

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
    scope: HoistScope,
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

    schema = hoistDefs(schema, scope, buildDefsPrefix(path));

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
        path: normalizeSegments([key]),
        schema: value,
        required: required && childRequired.includes(key),
    }));

    // A required name without a property schema still constrains the
    // parent: keep it, with `{}` as its schema.
    for (const key of childRequired) {
        if (typeof key === 'string' && !hasOwnProperty(properties, key)) {
            entries.push({
                path: normalizeSegments([key]),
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
    const scope = createHoistScope();
    const branches = mounts.map((item) => describeMount(item, options, scope));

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

    if (Object.keys(scope.defs).length > 0) {
        output.$defs = scope.defs;
    }

    return output;
}
