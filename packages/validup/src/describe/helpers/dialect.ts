/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { hasOwnProperty } from '../../utils';
import type { DescribeOptions } from '../types';
import { JSON_SCHEMA_DIALECTS, JSON_SCHEMA_TARGET_DEFAULT } from './constants';

/**
 * The `$schema` value for the target of `options`. Throws a `TypeError` on
 * a target that cannot be described.
 */
export function resolveDialect(options: DescribeOptions): string {
    const target = options.target ?? JSON_SCHEMA_TARGET_DEFAULT;

    if (!hasOwnProperty(JSON_SCHEMA_DIALECTS, target)) {
        throw new TypeError(`Unsupported JSON Schema target "${String(target)}".`);
    }

    return JSON_SCHEMA_DIALECTS[target];
}
