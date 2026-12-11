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

function isFaithful(path: string, segments: PropertyKey[]): boolean {
    const reparsed = pathToArray(path);

    return reparsed.length === segments.length &&
        reparsed.every((segment, index) => isSameSegment(segment, segments[index]));
}

/**
 * Render segments in pathtrace's canonical spelling (`foo[1].bar`). When
 * re-parsing that spelling would change the segments (`['codes', '01']`
 * would become `codes[01]`, i.e. index 1), each segment is rendered on its
 * own instead: a digits-only key keeps the dotted form (`codes.01`), every
 * other segment keeps pathtrace's escaping (`obj.\[0]`).
 */
export function segmentsToPath(segments: PropertyKey[]): string {
    const canonical = arrayToPath(segments);

    if (isFaithful(canonical, segments)) {
        return canonical;
    }

    let output = '';

    for (const segment of segments) {
        let piece = typeof segment === 'string' && /^\d+$/.test(segment) ?
            segment :
            arrayToPath([segment]);

        // pathtrace leaves a bracket inside a key unescaped (`a[0]` for the
        // literal key `a[0]`), which re-parses as an index: escape it.
        if (typeof segment === 'string' && !isFaithful(piece, [segment])) {
            piece = segment.replace(/[\\.[\]]/g, '\\$&');
        }

        if (piece.startsWith('[')) {
            output += piece;
        } else {
            output += output.length > 0 ? `.${piece}` : piece;
        }
    }

    return output;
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

/**
 * A mount path parsed once, at `mount()` time: the canonical key string
 * (`items[0].name`) and its segments.
 */
type CompiledPath = {
    key: string,
    segments: PropertyKey[],
};

/**
 * The keys pathtrace refuses to traverse. A mount over one of them could
 * never read or write its value, so it is rejected up front.
 */
const UNSAFE_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

const WILDCARD_SEGMENTS = new Set(['*', '**', '[*]']);

/**
 * Parse and validate a mount path. Throws `SyntaxError` for a wildcard, an
 * unsafe or an empty segment, so a path that could never resolve fails at
 * `mount()` instead of on every run.
 */
export function compilePath(input: string): CompiledPath {
    if (hasEmptySegment(input)) {
        throw new SyntaxError(`Mount path "${input}" contains an empty segment.`);
    }

    const parsed = pathToArray(input);

    for (const segment of parsed) {
        if (WILDCARD_SEGMENTS.has(String(segment))) {
            throw new SyntaxError(`Wildcard mount paths are not supported (got "${input}"). Mount the collection key and use arrayOf() for arrays or recordOf() for records.`);
        }

        if (UNSAFE_SEGMENTS.has(String(segment))) {
            throw new SyntaxError(`Mount path "${input}" contains the unsafe segment "${String(segment)}".`);
        }
    }

    // Segments are re-parsed from the canonical key, so `items.0` and
    // `items[0]` both yield a numeric index: pathtrace parses a dotted
    // numeric segment as a string and a bracketed one as a number.
    const key = segmentsToPath(parsed);

    return { key, segments: pathToArray(key) };
}

/**
 * `true` when an unescaped `.` starts or ends the path or follows another
 * one. A backslash escapes the next character (`name\.` is the literal key
 * `name.`), so only separators count.
 */
function hasEmptySegment(input: string): boolean {
    let previousWasSeparator = true;

    for (let i = 0; i < input.length; i++) {
        const char = input[i];

        if (char === '\\') {
            i++;
            previousWasSeparator = false;

            continue;
        }

        if (char === '.') {
            if (previousWasSeparator) {
                return true;
            }

            previousWasSeparator = true;

            continue;
        }

        previousWasSeparator = false;
    }

    return previousWasSeparator && input.length > 0;
}

/**
 * Join two canonical path keys into one canonical key. An empty side is the
 * identity, so a keyless child contributes its own keys unchanged.
 */
export function joinPathKey(parent: string, child: string): string {
    if (parent.length === 0) {
        return child;
    }

    if (child.length === 0) {
        return parent;
    }

    return segmentsToPath([...pathToArray(parent), ...pathToArray(child)]);
}

/**
 * Append one raw segment (an array index or a record key) to a canonical
 * path key. The segment is taken verbatim, so a record key containing a dot
 * stays one segment (`meta["a.b"]`) instead of splitting in two.
 */
export function appendPathKey(parent: string, segment: PropertyKey): string {
    return segmentsToPath([...(parent ? pathToArray(parent) : []), segment]);
}
