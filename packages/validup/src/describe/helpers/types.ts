/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { JSONSchema } from '../types';

export type ContainerDefName = {
    /**
     * Preferred definition name, numbered from 1 in first-referenced order.
     */
    base: string,
    /**
     * Name used by refs while the graph is being traversed. It cannot match
     * an authored or hoisted definition, so a ref to the container is never
     * confused with one to another definition before its final name is known.
     */
    placeholder: string,
};

export type ActiveDescribe = {
    /**
     * Whether a nested call re-entered this container (for this group).
     */
    referenced: boolean,
};

/**
 * State of one outermost `describe()` call: the (container, group) pairs
 * on the call stack and the definition names handed out so far. Created
 * per call, so the same graph always yields the same document, whatever
 * was described before.
 */
export type DescribeContext = {
    active: Map<object, Map<string, ActiveDescribe>>,
    defNames: Map<object, Map<string, ContainerDefName>>,
    count: number,
};

/**
 * The document schemas are hoisted into: its shared `$defs` map and the
 * anchor names already declared in it. Every schema placed in one
 * document passes through `hoistDefs` with the same scope.
 */
export type HoistScope = {
    defs: Record<string, JSONSchema>,
    anchors: Set<string>,
};
