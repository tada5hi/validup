/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { hasOwnProperty, isObject } from '../../utils';
import type { JSONSchema } from '../types';
import { ANCHOR_REF, DEFS_REF_PREFIX } from './constants';
import {
    decodeFragment,
    define,
    encodeFragment,
    escapePointer,
    unescapePointer,
} from './pointer';
import {
    collectAnchors,
    containsRootRef,
    isRootRef,
    isSchemaResource,
    rewriteRefs,
} from './refs';
import type { HoistScope } from './types';

export function createHoistScope(): HoistScope {
    return { defs: {}, anchors: new Set() };
}

function reserveAnchor(scope: HoistScope, base: string): string {
    let stem = base.replace(/[^-A-Za-z0-9._]/g, '_');

    if (!/^[A-Za-z_]/.test(stem)) {
        stem = `_${stem}`;
    }

    let name = stem;
    let i = 2;

    while (scope.anchors.has(name)) {
        name = `${stem}_${i++}`;
    }

    scope.anchors.add(name);

    return name;
}

export function reserveName(defs: Record<string, JSONSchema>, base: string): string {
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
 * Move a schema's `$defs` into the scope's shared `defs` map under
 * `${prefix}${name}` (suffixed `_2`, `_3`, … on collision) and rewrite every
 * `$ref: '#/$defs/<name>'` inside it accordingly, so the schema stays
 * resolvable once nested below another document root.
 *
 * A schema that references its own root (`$ref: '#'` or a `#/…` pointer
 * outside `$defs`, as zod emits for recursive schemas) is moved whole into
 * `defs` under `${prefix}root`; its in-place replacement is a `$ref` to it.
 *
 * A local `$ref: '#/$defs/<name>'` whose name is not among the schema's own
 * `$defs` (a dangling ref) is passed through unchanged. `$dynamicRef` is
 * relocated like `$ref`, and a percent-encoded fragment is decoded first.
 *
 * Anchors (`$anchor`, `$dynamicAnchor`) are renamed to `${prefix}${name}`,
 * unique in the scope's document, and `#<name>` refs follow, so
 * one schema placed twice does not declare one anchor twice.
 *
 * A schema whose root declares `$id` is a self-contained resource: its refs
 * resolve against itself, so it is returned unchanged with its `$defs` in
 * place. Nested subschemas declaring `$id` are likewise not rewritten.
 *
 * Mutates `scope`; returns the schema to place.
 */
export function hoistDefs(
    schema: JSONSchema,
    scope: HoistScope,
    prefix: string,
): JSONSchema {
    const { defs } = scope;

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

    const anchors = new Set<string>();

    collectAnchors(body, anchors);

    for (const name of localNames) {
        collectAnchors((local as Record<string, unknown>)[name], anchors);
    }

    const anchorRenames = new Map<string, string>();

    for (const anchor of anchors) {
        anchorRenames.set(anchor, reserveAnchor(scope, `${prefix}${anchor}`));
    }

    if (
        containsRootRef(body) ||
        hasRootRefInDefs
    ) {
        rootName = reserveName(defs, `${prefix}root`);
    }

    if (renames.size === 0 && typeof rootName === 'undefined' && anchorRenames.size === 0) {
        return body;
    }

    const rewrite = (ref: string): string => {
        const decoded = decodeFragment(ref);

        if (decoded.startsWith(DEFS_REF_PREFIX)) {
            const rest = decoded.slice(DEFS_REF_PREFIX.length);
            const index = rest.indexOf('/');
            const name = unescapePointer(index === -1 ? rest : rest.slice(0, index));
            const target = renames.get(name);

            if (typeof target === 'undefined') {
                return ref;
            }

            return encodeFragment(`${DEFS_REF_PREFIX}${escapePointer(target)}${index === -1 ? '' : rest.slice(index)}`);
        }

        if (typeof rootName !== 'undefined' && isRootRef(ref)) {
            return encodeFragment(`${DEFS_REF_PREFIX}${escapePointer(rootName)}${decoded.slice(1)}`);
        }

        const anchor = ANCHOR_REF.exec(decoded);

        if (anchor) {
            const target = anchorRenames.get(anchor[1]);

            if (typeof target !== 'undefined') {
                return `#${target}`;
            }
        }

        return ref;
    };
    const rewriteAnchor = (name: string): string => anchorRenames.get(name) ?? name;

    for (const name of localNames) {
        define(defs, renames.get(name)!, rewriteRefs((local as Record<string, unknown>)[name], rewrite, rewriteAnchor) as JSONSchema);
    }

    const rewritten = rewriteRefs(body, rewrite, rewriteAnchor) as JSONSchema;

    if (typeof rootName === 'undefined') {
        return rewritten;
    }

    define(defs, rootName, rewritten);

    return { $ref: encodeFragment(`${DEFS_REF_PREFIX}${escapePointer(rootName)}`) };
}
