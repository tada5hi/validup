/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { JSONSchemaTarget } from '../types';

export const JSON_SCHEMA_TARGET_DEFAULT: JSONSchemaTarget = 'draft-2020-12';

/** The `$schema` value per target. */
export const JSON_SCHEMA_DIALECTS: Record<JSONSchemaTarget, string> = {
    'draft-2020-12': 'https://json-schema.org/draft/2020-12/schema',
    'draft-07': 'http://json-schema.org/draft-07/schema#',
};

export const DEFS_REF_PREFIX = '#/$defs/';

/**
 * Keywords whose values are instance data, not subschemas. A `$ref` key
 * inside them is literal data and must not be rewritten.
 */
export const DATA_KEYWORDS = new Set(['const', 'enum', 'default', 'examples']);

/**
 * Keywords whose value is a name → subschema map. The map's own keys are
 * property names (a property may be called `const`), so each value is
 * walked as a schema without the data-keyword check at the map level.
 */
export const SCHEMA_MAP_KEYWORDS = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas']);

/**
 * Reference keywords. Without a matching `$dynamicAnchor`, `$dynamicRef`
 * resolves like `$ref`, so both are relocated.
 */
export const REF_KEYWORDS = new Set(['$ref', '$dynamicRef']);

/**
 * Keywords declaring a plain-name fragment (`#Node`). Names are document
 * wide, so two hoisted copies of one schema would declare one twice.
 */
export const ANCHOR_KEYWORDS = new Set(['$anchor', '$dynamicAnchor']);

export const ANCHOR_REF = /^#([A-Za-z_][-A-Za-z0-9._]*)$/;
