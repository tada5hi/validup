/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/**
 * A JSON Schema (draft 2020-12) in its object form. `{}` accepts any value.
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
};
