/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isObject } from '../../utils';
import type { DescribeOptions, JSONSchema } from '../types';
import { DEFS_REF_PREFIX } from './constants';
import { resolveDialect } from './dialect';
import { reserveName } from './hoist';
import { define, escapePointer } from './pointer';
import { rewriteRefs } from './refs';
import type { ActiveDescribe, ContainerDefName, DescribeContext } from './types';

/**
 * Key under which the context of the outermost `describe()` call travels
 * in `DescribeOptions`. A symbol, so it is not part of the public option
 * shape, and object spread (`{ ...options }`) still carries it.
 */
const DESCRIBE_CONTEXT = Symbol('validup.describeContext');

type DescribeOptionsWithContext = DescribeOptions & { [DESCRIBE_CONTEXT]?: DescribeContext };

/**
 * The context `options` carries, or a new one for an outermost call. The
 * returned options carry the context, so nested `describe()` calls that
 * pass them on (as `compose`, `arrayOf` and `recordOf` do) join it. A
 * descriptor that builds fresh options starts a separate document.
 */
export function useDescribeContext(options: DescribeOptions): {
    context: DescribeContext,
    options: DescribeOptions,
} {
    const existing = (options as DescribeOptionsWithContext)[DESCRIBE_CONTEXT];

    if (existing) {
        return { context: existing, options };
    }

    const context: DescribeContext = {
        active: new Map(),
        defNames: new Map(),
        count: 0,
    };

    return {
        context,
        options: { ...options, [DESCRIBE_CONTEXT]: context } as DescribeOptions,
    };
}

function groupKey(group: string | undefined): string {
    return typeof group === 'string' ? `group:${group}` : 'none';
}

function containerDefName(context: DescribeContext, container: object, group: string | undefined): ContainerDefName {
    let byGroup = context.defNames.get(container);

    if (!byGroup) {
        byGroup = new Map();
        context.defNames.set(container, byGroup);
    }

    const key = groupKey(group);
    let name = byGroup.get(key);

    if (typeof name === 'undefined') {
        const index = ++context.count;

        name = {
            base: `validup_container_${index}`,
            placeholder: `\0validup_container_${index}`,
        };
        byGroup.set(key, name);
    }

    return name;
}

/**
 * Run `Container.describe()`'s body with cycle detection. The recursion
 * identity is the container and the group it is described for: the same
 * container described for another group selects other mounts, so it is a
 * different schema, not a cycle.
 *
 * A (container, group) pair re-entered while it is being described
 * (`c.mount('children', arrayOf(c))`, mutual recursion, an ancestor
 * mounted below a descendant) yields `{ $ref: '#/$defs/<placeholder>' }`
 * instead of recursing. Enclosing `hoistDefs` calls pass that ref through
 * as dangling. Once the re-entered container's own body is done, it is
 * moved into `$defs` under a name reserved next to the definitions already
 * hoisted (`validup_container_<n>`, suffixed on collision), every
 * placeholder ref is rewritten to that name, and the result becomes
 * `{ $schema, $ref, $defs }` (draft-07: the ref inside `allOf`), so the ref resolves from this root and a
 * parent nesting the result re-prefixes the name like any other def. A
 * container that was not re-entered returns its body unchanged.
 */
export function describeContainer(
    context: DescribeContext,
    container: object,
    options: DescribeOptions,
    body: () => JSONSchema,
): JSONSchema {
    const { group } = options;
    let byGroup = context.active.get(container);

    if (!byGroup) {
        byGroup = new Map();
        context.active.set(container, byGroup);
    }

    const key = groupKey(group);
    const active = byGroup.get(key);

    if (active) {
        active.referenced = true;

        return { $ref: `${DEFS_REF_PREFIX}${escapePointer(containerDefName(context, container, group).placeholder)}` };
    }

    const state: ActiveDescribe = { referenced: false };

    byGroup.set(key, state);

    try {
        const output = body();

        if (!state.referenced) {
            return output;
        }

        const { base, placeholder } = containerDefName(context, container, group);
        const defs: Record<string, JSONSchema> = {};
        const schema: JSONSchema = {};
        const keys = Object.keys(output);

        for (const outputKey of keys) {
            if (outputKey !== '$schema' && outputKey !== '$defs') {
                define(schema, outputKey, output[outputKey]);
            }
        }

        if (isObject(output.$defs)) {
            const names = Object.keys(output.$defs);

            for (const defName of names) {
                define(defs, defName, (output.$defs as Record<string, JSONSchema>)[defName]);
            }
        }

        const name = reserveName(defs, base);
        const from = `${DEFS_REF_PREFIX}${escapePointer(placeholder)}`;
        const to = `${DEFS_REF_PREFIX}${escapePointer(name)}`;
        const rewrite = (ref: string): string => {
            if (ref === from || ref.startsWith(`${from}/`)) {
                return `${to}${ref.slice(from.length)}`;
            }

            return ref;
        };

        const defNamesList = Object.keys(defs);

        for (const defName of defNamesList) {
            define(defs, defName, rewriteRefs(defs[defName], rewrite) as JSONSchema);
        }

        define(defs, name, rewriteRefs(schema, rewrite) as JSONSchema);

        return {
            $schema: resolveDialect(options),
            // draft-07 ignores the siblings of a `$ref`, `$defs` included.
            ...(options.target === 'draft-07' ? { allOf: [{ $ref: to }] } : { $ref: to }),
            $defs: defs,
        };
    } finally {
        byGroup.delete(key);
    }
}
