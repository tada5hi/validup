/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';

/**
 * The `~standard` property of a container: a
 * [Standard Schema](https://standardschema.dev) that also converts its
 * input to JSON Schema.
 *
 * `T` is the output type and stands in for the input type, which a container
 * does not track: a validator that converts its value accepts another type
 * than `T` names. `validate` itself takes any value.
 */
export type StandardProps<T> = StandardSchemaV1.Props<T, T> & StandardJSONSchemaV1.Props<T, T>;
