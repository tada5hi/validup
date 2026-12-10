/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

/**
 * Internal module: shared by `Container.describe()`, `compose` and the
 * collection combinators. Deliberately not re-exported from
 * `describe/index.ts`.
 */

export { JSON_SCHEMA_DIALECT } from './constants';
export { describeContainer, useDescribeContext } from './context';
export { createHoistScope, hoistDefs, stripSchemaKeyword } from './hoist';
export { describeMounts } from './mounts';
export { describeTarget } from './target';
export type { DescribeContext, HoistScope } from './types';
