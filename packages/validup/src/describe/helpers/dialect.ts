/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { hasOwnProperty } from '../../utils';
import type { DescribeOptions, JSONSchema } from '../types';
import { DEFS_REF_PREFIX, JSON_SCHEMA_DIALECTS, JSON_SCHEMA_TARGET_DEFAULT } from './constants';
import { define } from './pointer';
import { rewriteRefs } from './refs';

/**
 * The `$schema` value for the target of `options`. Throws a `TypeError` on
 * a target that cannot be described.
 */
export function resolveDialect(options: DescribeOptions): string {
    const target = options.target ?? JSON_SCHEMA_TARGET_DEFAULT;

    if (!hasOwnProperty(JSON_SCHEMA_DIALECTS, target)) {
        throw new TypeError(`Unsupported JSON Schema target "${String(target)}".`);
    }

    return JSON_SCHEMA_DIALECTS[target];
}

/**
 * Write the shared schemas of a finished document under the keyword its
 * draft defines: draft-07 names the map `definitions`. The composition works
 * on `$defs` for every target, so this runs once, on the whole document.
 */
export function renameDefs(schema: JSONSchema, options: DescribeOptions): JSONSchema {
    if (options.target !== 'draft-07' || !hasOwnProperty(schema, '$defs')) {
        return schema;
    }

    const rewritten = rewriteRefs(schema, (ref) => (ref.startsWith(DEFS_REF_PREFIX) ?
        `#/definitions/${ref.slice(DEFS_REF_PREFIX.length)}` :
        ref)) as JSONSchema;
    const output: JSONSchema = {};
    const keys = Object.keys(rewritten);

    for (const key of keys) {
        define(output, key === '$defs' ? 'definitions' : key, rewritten[key]);
    }

    return output;
}
