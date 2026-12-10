/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

export function define<V>(target: Record<PropertyKey, V>, key: PropertyKey, value: V) {
    // defineProperty, not assignment: a key such as `__proto__` must land as
    // an own property instead of replacing the prototype.
    Object.defineProperty(target, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
    });
}

export function escapePointer(input: string) {
    return input.replace(/~/g, '~0').replace(/\//g, '~1');
}

export function unescapePointer(input: string) {
    return input.replace(/~1/g, '/').replace(/~0/g, '~');
}

/**
 * A ref's fragment is a URI fragment: a JSON Pointer inside it is
 * percent-encoded (RFC 6901, section 6), so it is decoded before its tokens
 * are read. A malformed escape leaves the ref as written.
 */
export function decodeFragment(ref: string): string {
    try {
        return decodeURIComponent(ref);
    } catch {
        return ref;
    }
}

/**
 * Percent-encode what a URI fragment cannot hold literally in a `#…` ref;
 * `/` and `~` stay, so the result is still a readable pointer.
 */
export function encodeFragment(ref: string): string {
    return `#${ref.slice(1).replace(/[^\w\-.~!$&'()*+,;=:@/?]/gu, (char) => encodeURIComponent(char))}`;
}
