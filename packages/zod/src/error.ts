import type { $ZodIssue } from 'zod/v4/core';
/*
 * Copyright (c) 2024-2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import {
    IssueCode,
    defineIssueItem,
    isIssueItem,
} from '@ebec/core';
import { hasOwnProperty, isObject } from 'validup';
import { getPathValue } from 'pathtrace';

import type { ZodError } from 'zod';
import type { Issue } from '@ebec/core';
import type { ValidupError } from 'validup';

import type { ZodCreateValidatorOptions, ZodIssue } from './types';

/**
 * Names of zod 4 `too_small` / `too_big` issue `origin` values that
 * measure a sequence length (string, array, etc.) rather than a numeric
 * magnitude. Used to pick between validup's `MIN_LENGTH` / `MAX_LENGTH`
 * (length-shaped) and `MIN_VALUE` / `MAX_VALUE` (magnitude-shaped) codes.
 */
const LENGTH_LIKE_ORIGINS = new Set(['string', 'array', 'set', 'file']);

function isPlainObject(input: unknown): input is Record<string, unknown> {
    if (!isObject(input)) {
        return false;
    }

    const proto = Object.getPrototypeOf(input);

    return proto === Object.prototype || proto === null;
}

/**
 * Internal — picks a validup `IssueCode` for a zod issue and (when the
 * code calls for it) builds the structured `data` payload templates
 * rely on (`{{min}}`, `{{max}}`, `{{pattern}}`, …).
 *
 * Falls back to `VALUE_INVALID` for zod codes that don't have a clear
 * vocabulary match — the original zod `message` carries through on the
 * resulting validup `IssueItem.message` so consumer-side rendering still
 * has something to display.
 */
function mapZodIssue(
    raw: ZodIssue | $ZodIssue,
    input: unknown,
    inputProvided: boolean,
): {
    code: string,
    data?: Record<string, unknown>,
} {
    switch (raw.code) {
        case 'invalid_type': {
            // zod 4 strips `input` / `received` from the formatted issue
            // (only `expected` is populated), so structurally we can't tell
            // missing-key from wrong-type from the issue alone. When the
            // caller threads the original parsed input through, we can
            // recover REQUIRED by looking up the leaf value at the issue
            // path — if it's `undefined`, the field was absent (or
            // explicitly `undefined`), which is the REQUIRED case.
            // Wrong-type stays on VALUE_INVALID; the zod-supplied English
            // message still surfaces as the fallback display string in
            // both branches.
            if (inputProvided) {
                const path = raw.path ?? [];
                const leaf = path.length === 0 ?
                    input :
                    getPathValue(input, path as PropertyKey[]);

                if (typeof leaf === 'undefined') {
                    return { code: IssueCode.REQUIRED };
                }
            }

            return { code: IssueCode.VALUE_INVALID };
        }
        case 'too_small': {
            const origin = String(raw.origin ?? '');
            const min = Number(raw.minimum);

            if (LENGTH_LIKE_ORIGINS.has(origin)) {
                return { code: IssueCode.MIN_LENGTH, data: { min } };
            }

            return { code: IssueCode.MIN_VALUE, data: { min } };
        }
        case 'too_big': {
            const origin = String(raw.origin ?? '');
            const max = Number(raw.maximum);

            if (LENGTH_LIKE_ORIGINS.has(origin)) {
                return { code: IssueCode.MAX_LENGTH, data: { max } };
            }

            return { code: IssueCode.MAX_VALUE, data: { max } };
        }
        case 'invalid_format': {
            const format = String(raw.format ?? '');

            switch (format) {
                case 'email':
                    return { code: IssueCode.EMAIL };
                case 'url':
                    return { code: IssueCode.URL };
                case 'uuid':
                case 'guid':
                    return { code: IssueCode.UUID };
                // nanoid / cuid / cuid2 / ulid are distinct ID formats — an
                // i18n template keyed on `UUID` would render "must be a valid
                // UUID" against a nanoid field, which is wrong. Fall back to
                // the generic code so consumers can add catalog entries for
                // these formats explicitly if they care.
                case 'nanoid':
                case 'cuid':
                case 'cuid2':
                case 'ulid':
                    return { code: IssueCode.VALUE_INVALID };
                case 'date':
                case 'time':
                case 'datetime':
                case 'duration':
                    return { code: IssueCode.DATE };
                case 'ipv4':
                case 'ipv6':
                case 'cidrv4':
                case 'cidrv6':
                    return { code: IssueCode.IP_ADDRESS };
                case 'base64':
                case 'base64url':
                    return { code: IssueCode.BASE64 };
                case 'json_string':
                    return { code: IssueCode.JSON };
                case 'regex': {
                    const pattern = typeof raw.pattern === 'string' ?
                        raw.pattern :
                        String(raw.pattern ?? '');

                    return { code: IssueCode.PATTERN, data: { pattern } };
                }
                default:
                    return { code: IssueCode.VALUE_INVALID };
            }
        }
        case 'invalid_value':
            // zod 4 emits `invalid_value` for both enum (`z.enum([...])`)
            // and literal (`z.literal(...)`) mismatches — the value didn't
            // match any of a closed set of options. That's the same shape
            // as a failed `oneOf` container, so reuse the existing
            // vocabulary entry.
            return { code: IssueCode.ONE_OF_FAILED };
        case 'custom': {
            // A custom issue may carry its own validup code (and data) in
            // `params`, e.g. `params: { code: 'required' }` for a blank
            // string. The code is used verbatim and is not checked against
            // the vocabulary or its per-code `data` contract, so domain
            // codes like `numeric` pass, and a parameterized code sent
            // without its `data` renders its template without values.
            const params = isObject(raw.params) ? raw.params : {};

            if (typeof params.code === 'string' && params.code.length > 0) {
                return {
                    code: params.code,
                    data: isPlainObject(params.data) ? params.data : undefined,
                };
            }

            return { code: IssueCode.VALUE_INVALID };
        }
        // The remaining zod codes don't have a clean vocabulary match —
        // `invalid_union`, `invalid_key`, `invalid_element`,
        // `unrecognized_keys`, `not_multiple_of`. Fall back to
        // the generic code; the zod-supplied `message` still surfaces
        // verbatim on the IssueItem.
        default:
            return { code: IssueCode.VALUE_INVALID };
    }
}

/**
 * Does zod's `invalid_type` message quote the input? It names the received
 * type by `constructor.name` for an object that is not a plain one, and the
 * input can supply that `constructor` itself. A real class has a function
 * there, which data cannot hold.
 *
 * The value is the one zod reports with the issue (`reportInput`): the path
 * leads to another one after a preprocess or transform. Without it the path
 * is looked up, and a value that cannot be read counts as quoted.
 */
function quotesConstructorName(raw: ZodIssue | $ZodIssue, input: unknown): boolean {
    try {
        const path = (raw.path ?? []) as PropertyKey[];
        let value: unknown;

        if (hasOwnProperty(raw, 'input')) {
            value = raw.input;
        } else {
            value = path.length === 0 ? input : getPathValue(input, path);
        }

        return isObject(value) &&
            !Array.isArray(value) &&
            Object.getPrototypeOf(value) !== Object.prototype &&
            !!value.constructor &&
            typeof value.constructor !== 'function';
    } catch {
        return true;
    }
}

/**
 * The `meta.valueFree` marker for a zod issue, `undefined` for none. The
 * message of `unrecognized_keys` quotes the input's keys, so it is `false`
 * even without a promise: an outer `valueFreeMessages` must not mark it. A
 * custom issue states it in `params.valueFree`; otherwise the schema-wide
 * promise decides.
 */
function resolveValueFree(raw: ZodIssue | $ZodIssue, input: unknown, promised?: boolean): boolean | undefined {
    if (
        raw.code === 'unrecognized_keys' ||
        (raw.code === 'invalid_type' && quotesConstructorName(raw, input))
    ) {
        return false;
    }

    if (
        raw.code === 'custom' &&
        isObject(raw.params) &&
        typeof raw.params.valueFree === 'boolean'
    ) {
        return raw.params.valueFree;
    }

    return promised ? true : undefined;
}

/**
 * Translate a `ZodError` into validup `Issue`s. Each zod issue gets:
 *
 * - `code` — mapped onto the validup `IssueCode` vocabulary where
 *   possible (see {@link mapZodIssue} for the table); falls back to
 *   `IssueCode.VALUE_INVALID` for zod codes that don't have a vocabulary
 *   equivalent.
 * - `message` — zod's own message, verbatim. Consumer-side i18n
 *   catalogs override this via the `code` lookup; `message` is the
 *   English fallback when no translation is registered.
 * - `data` — structured payload for code-aware templates
 *   (`{{min}}` / `{{max}}` / `{{pattern}}`); absent when the code
 *   carries no parameters.
 * - `expected` / `received` — vendor-specific zod fields, passed
 *   through when present.
 * - `meta.valueFree`: `true` when `options.valueFreeMessages` or a custom
 *   issue's `params.valueFree` promises that the message contains no input
 *   value, `false` when zod's message quotes the input.
 *
 * Pass the original parsed input as the second argument to enable the
 * `invalid_type` → `REQUIRED` promotion: zod 4's formatted issues don't
 * carry `received`, so we recover the missing-key signal by looking up
 * the issue's path against the input and checking whether the leaf is
 * `undefined`. {@link createValidator} threads `ctx.value` through
 * automatically; ad-hoc callers can opt in by passing it explicitly.
 */
export function buildIssuesForZodError(
    error: ZodError,
    input?: unknown,
    options: Pick<ZodCreateValidatorOptions, 'valueFreeMessages'> = {},
): Issue[] {
    const issues : Issue[] = [];
    const inputProvided = arguments.length > 1;

    for (let i = 0; i < error.issues.length; i++) {
        const issue = error.issues[i];

        const { code, data } = mapZodIssue(issue, input, inputProvided);

        let expected : unknown;

        if (hasOwnProperty(issue, 'expected')) {
            expected = issue.expected;
        }

        let received : unknown;

        if (hasOwnProperty(issue, 'received')) {
            received = issue.received;
        }

        const valueFree = resolveValueFree(issue, input, options.valueFreeMessages);

        issues.push(defineIssueItem({
            path: issue.path || [],
            message: issue.message,
            code,
            data,
            expected,
            received,
            ...(typeof valueFree === 'undefined' ? {} : { meta: { valueFree } }),
        }));
    }

    return issues;
}

/**
 * Build Zod Issues for validup issue. Each leaf item becomes a zod
 * `custom` issue carrying the validup `code` (and `data` and
 * `meta.valueFree`, when present) in `params`, so
 * {@link buildIssuesForZodError} restores them.
 *
 * @param issue
 */
export function buildZodIssuesForIssue(issue: Issue) : ZodIssue[] {
    if (isIssueItem(issue)) {
        return [
            {
                code: 'custom',
                message: issue.message,
                path: issue.path,
                input: issue.received,
                params: {
                    code: issue.code,
                    ...(typeof issue.data === 'undefined' ? {} : { data: issue.data }),
                    ...(typeof issue.meta?.valueFree === 'boolean' ? { valueFree: issue.meta.valueFree } : {}),
                },
            },
        ];
    }

    const output : ZodIssue[] = [];

    for (let i = 0; i < issue.issues.length; i++) {
        const child = issue.issues[i];

        output.push(...buildZodIssuesForIssue(child));
    }

    return output;
}

export function buildZodIssuesForError(error: ValidupError) : ZodIssue[] {
    return error.issues
        .flatMap((issue) => buildZodIssuesForIssue(issue));
}
export type { ZodIssue };
