/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { isContainer } from '../../container/check';
import { isValidatorDescriptor } from '../../validator/check';
import type { DescribeOptions, JSONSchema } from '../types';
import { stripSchemaKeyword } from './hoist';


/**
 * Describe a mount target (validator descriptor or container) when it can
 * describe itself; `undefined` otherwise (bare function, descriptor without
 * `describe`, container without `describe`). The result never carries
 * `$schema`. `$defs` are left in place: the caller hoists them with the
 * prefix it knows.
 */
export function describeTarget(target: unknown, options: DescribeOptions): JSONSchema | undefined {
    if (
        (isValidatorDescriptor(target) || isContainer(target)) &&
        typeof target.describe === 'function'
    ) {
        return stripSchemaKeyword(target.describe(options));
    }

    return undefined;
}
