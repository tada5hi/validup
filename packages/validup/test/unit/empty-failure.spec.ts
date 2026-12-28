/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { IssueCode, flattenIssueItems } from '@ebec/core';
import { describe, expect, it } from 'vitest';
import type { IContainer } from '../../src';
import { Container, ValidupError, composeOneOf } from '../../src';
import { expectRunFailureParity } from '../helpers/parity';

const fail = () => {
    throw new ValidupError([]);
};

describe('a mount that fails without issues', () => {
    it('is reported by one issue at its path', async () => {
        const container = new Container();

        container.mount('a.b', fail);

        expect(await expectRunFailureParity(container, { a: { b: 1 } })).toMatchObject([
            {
                type: 'item',
                code: IssueCode.VALUE_INVALID,
                path: ['a', 'b'],
                message: 'Property b is invalid',
            },
        ]);
    });

    it('carries the optional mark of its mount', async () => {
        const container = new Container();

        container.mount('a', { optional: true }, fail);

        expect(await expectRunFailureParity(container, { a: 1 })).toMatchObject([{ path: ['a'], meta: { optional: true } }]);
    });

    it('is reported below the group of a container mount', async () => {
        const child: IContainer = {
            run: async () => fail(),
            safeRun: async () => ({ success: false, error: new ValidupError([]) }),
            runSync: fail,
        };
        const container = new Container();

        container.mount('a', child);

        const issues = await expectRunFailureParity(container, { a: {} });

        expect(flattenIssueItems(issues)).toMatchObject([{ path: ['a'] }]);
    });

    it('is reported at the root for a keyless container', async () => {
        const container = new Container();

        container.mount({
            run: async () => fail(),
            safeRun: async () => ({ success: false, error: new ValidupError([]) }),
            runSync: fail,
        });

        expect(await expectRunFailureParity(container, {})).toMatchObject([{ path: [], message: 'Value is invalid' }]);
    });

    it('is reported for every branch of composeOneOf', async () => {
        const container = new Container();

        container.mount('a', composeOneOf([fail, fail]));

        const issues = await expectRunFailureParity(container, { a: 1 });

        expect(flattenIssueItems(issues)).toMatchObject([
            { path: ['a'], code: IssueCode.VALUE_INVALID },
            { path: ['a'], code: IssueCode.VALUE_INVALID },
        ]);
    });
});
