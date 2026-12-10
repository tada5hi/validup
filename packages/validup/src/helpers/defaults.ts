/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { matchPathKey } from './path-key';

/**
 * Slice a parent `defaults` map down to entries that target paths inside a
 * single nested container mount, with the mount-key prefix stripped so the
 * child sees them as local keys. Exact-key matches (the default targets the
 * mount root itself) are skipped — the parent's post-loop fill handles those
 * once the child has returned, since the child is run with `flat: true` and
 * cannot address its own root.
 *
 * Keys match segment by segment, so `foo.0.bar` and `foo[0].bar` both reach
 * a mount at `foo[0]`; the forwarded key is the canonical remainder.
 */
export function resolveDefaults(
    defaults: Record<string, any> | undefined,
    key: string,
): Record<string, any> | undefined {
    if (typeof defaults === 'undefined') {
        return undefined;
    }

    if (key.length === 0) {
        return defaults;
    }

    const output: Record<string, any> = {};
    let matched = false;
    const keys = Object.keys(defaults);

    for (const k of keys) {
        const remainder = matchPathKey(k, key);

        if (typeof remainder !== 'undefined' && remainder.length > 0) {
            output[remainder] = defaults[k];
            matched = true;
        }
    }

    return matched ? output : undefined;
}
