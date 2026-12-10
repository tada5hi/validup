/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { arrayToPath, pathToArray } from 'pathtrace';

/**
 * Internal module: one path identity for mount keys and path filters.
 * Deliberately not re-exported from `helpers/index.ts`.
 */

function isSameSegment(a: PropertyKey, b: PropertyKey): boolean {
    return String(a) === String(b);
}

/**
 * Render segments in pathtrace's canonical spelling (`foo[1].bar`). When
 * re-parsing that spelling would change the segments (`['codes', '01']`
 * would become `codes[01]`, i.e. index 1), the segments are joined with
 * dots instead, which keeps their meaning.
 */
export function segmentsToPath(segments: PropertyKey[]): string {
    const canonical = arrayToPath(segments);
    const reparsed = pathToArray(canonical);
    const faithful = reparsed.length === segments.length &&
        reparsed.every((segment, index) => isSameSegment(segment, segments[index]));

    return faithful ? canonical : segments.map(String).join('.');
}

/**
 * Canonical spelling of a mount path: `foo.1` and `foo[1]` both become
 * `foo[1]`.
 */
export function canonicalizePath(path: string): string {
    return segmentsToPath(pathToArray(path));
}

/**
 * Match a filter path against a mount key segment by segment, so either
 * spelling of an index matches. Returns `''` for an exact match, the
 * remainder below the key for a deeper path, or `undefined` when the path
 * is not at or below the key.
 */
export function matchPathKey(path: string, key: string): string | undefined {
    const pathSegments = pathToArray(path);
    const keySegments = pathToArray(key);

    if (pathSegments.length < keySegments.length) {
        return undefined;
    }

    for (const [i, keySegment] of keySegments.entries()) {
        if (!isSameSegment(pathSegments[i], keySegment)) {
            return undefined;
        }
    }

    return segmentsToPath(pathSegments.slice(keySegments.length));
}
