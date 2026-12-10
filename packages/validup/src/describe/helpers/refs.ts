/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isObject } from '../../utils';
import {
    ANCHOR_KEYWORDS,
    DATA_KEYWORDS,
    DEFS_REF_PREFIX,
    REF_KEYWORDS,
    SCHEMA_MAP_KEYWORDS,
} from './constants';
import { decodeFragment, define } from './pointer';

/**
 * A schema that declares `$id` is its own resource: a `#…` ref inside it
 * resolves against that schema, not against the document root.
 */
export function isSchemaResource(input: unknown): boolean {
    return isObject(input) && typeof input.$id === 'string';
}

export function rewriteRefs(
    input: unknown,
    rewrite: (ref: string) => string,
    rewriteAnchor?: (name: string) => string,
): unknown {
    if (Array.isArray(input)) {
        return input.map((el) => rewriteRefs(el, rewrite, rewriteAnchor));
    }

    // An embedded resource keeps its refs: they are relative to it.
    if (!isObject(input) || isSchemaResource(input)) {
        return input;
    }

    const output: Record<string, unknown> = {};
    const keys = Object.keys(input);

    for (const key of keys) {
        const value = input[key];

        if (REF_KEYWORDS.has(key) && typeof value === 'string') {
            define(output, key, rewrite(value));
        } else if (ANCHOR_KEYWORDS.has(key) && typeof value === 'string' && rewriteAnchor) {
            define(output, key, rewriteAnchor(value));
        } else if (DATA_KEYWORDS.has(key)) {
            define(output, key, value);
        } else if (SCHEMA_MAP_KEYWORDS.has(key) && isObject(value)) {
            const map: Record<string, unknown> = {};
            const names = Object.keys(value);

            for (const name of names) {
                define(map, name, rewriteRefs(value[name], rewrite, rewriteAnchor));
            }

            define(output, key, map);
        } else {
            define(output, key, rewriteRefs(value, rewrite, rewriteAnchor));
        }
    }

    return output;
}

export function isRootRef(ref: string) {
    const decoded = decodeFragment(ref);

    return decoded === '#' || (decoded.startsWith('#/') && !decoded.startsWith(DEFS_REF_PREFIX));
}

export function containsRootRef(input: unknown): boolean {
    let found = false;

    rewriteRefs(input, (ref) => {
        if (isRootRef(ref)) {
            found = true;
        }

        return ref;
    });

    return found;
}

export function collectAnchors(input: unknown, anchors: Set<string>) {
    rewriteRefs(input, (ref) => ref, (name) => {
        anchors.add(name);

        return name;
    });
}
