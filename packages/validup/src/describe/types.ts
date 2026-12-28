/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/**
 * The JSON Schema draft a description is written in.
 */
export type JSONSchemaTarget = 'draft-2020-12' | 'draft-07';

/**
 * A JSON Schema (draft 2020-12 unless described for another target) in its object form. `{}` accepts any value.
 *
 * Kept as a minimal structural alias so the core takes no dependency on a
 * JSON Schema typing package; adapters return their library's output as-is.
 */
export type JSONSchema = { [key: string]: unknown };

export type DescribeOptions = {
    /**
     * Describe only the mounts active for this group, using the same
     * selection rule as `run()`: `'*'` selects every mount, and no group
     * selects only ungrouped and `'*'`-grouped mounts.
     */
    group?: string,

    /**
     * The JSON Schema draft to describe in (default `'draft-2020-12'`).
     * `Container.describe()` throws on an unknown target; a validator's
     * `describe` returns a schema of this draft.
     */
    target?: JSONSchemaTarget,
};
