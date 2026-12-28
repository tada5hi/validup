/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import type { Issue } from '@ebec/core';
import { IssueCode, defineIssueItem } from '@ebec/core';
import type { ValidatorContext } from '../../src';
import { Container, defineValidatorAdapter, isValidupError } from '../../src';
import { RunSyncViolationError } from '../../src/container/run-sync-violation';

type Outcome = { ok: boolean, value: unknown };

function toIssues(result: Outcome): Issue[] | undefined {
    if (result.ok) {
        return undefined;
    }

    return [defineIssueItem({
        path: [],
        code: IssueCode.VALUE_INVALID,
        message: 'not ok',
    })];
}

function output(result: Outcome) {
    return result.value;
}

const isFoo = (value: unknown): Outcome => ({ ok: value === 'foo', value: `${value}!` });

describe('src/validator/adapter', () => {
    it('should map a synchronous parse under runSync', () => {
        const container = new Container();

        container.mount('name', defineValidatorAdapter({
            parse: isFoo, 
            toIssues, 
            output, 
        }));

        expect(container.runSync({ name: 'foo' })).toEqual({ name: 'foo!' });
    });

    it('should return a plain value (no promise) for a synchronous parse', () => {
        const validator = defineValidatorAdapter({
            parse: isFoo, 
            toIssues, 
            output, 
        });
        const out = validator.run({ value: 'foo' } as ValidatorContext);

        expect(out).toEqual('foo!');
    });

    it('should raise RunSyncViolationError once for an async parse under runSync', () => {
        let calls = 0;
        const container = new Container();

        container.mount('name', defineValidatorAdapter({
            parse: async (value) => {
                calls++;

                return isFoo(value);
            },
            toIssues,
            output,
        }));

        expect(() => container.runSync({ name: 'foo' })).toThrow(RunSyncViolationError);
        expect(calls).toEqual(1);
    });

    it('should own a rejected async parse under runSync', async () => {
        const container = new Container();

        container.mount('name', defineValidatorAdapter({
            parse: async () => {
                throw new Error('async boom');
            },
            toIssues,
            output,
        }));

        expect(() => container.runSync({ name: 'foo' })).toThrow(RunSyncViolationError);

        // Give an unowned rejection the chance to surface (vitest fails the run on it).
        await new Promise((resolve) => {
            setTimeout(resolve, 0); 
        });
    });

    it('should await an async parse under run', async () => {
        const container = new Container();

        container.mount('name', defineValidatorAdapter({
            parse: async (value) => isFoo(value),
            toIssues,
            output,
        }));

        await expect(container.run({ name: 'foo' })).resolves.toEqual({ name: 'foo!' });
    });

    it('should throw the mapped issues for a failed result', async () => {
        const container = new Container();

        container.mount('name', defineValidatorAdapter({
            parse: isFoo, 
            toIssues, 
            output, 
        }));

        const sync = container.safeRunSync({ name: 'bar' });
        const async = await container.safeRun({ name: 'bar' });

        for (const outcome of [sync, async]) {
            expect(outcome.success).toBe(false);

            if (outcome.success) {
                continue;
            }

            expect(isValidupError(outcome.error)).toBe(true);
            expect(outcome.error.issues).toHaveLength(1);
            expect(outcome.error.issues[0]).toMatchObject({
                path: ['name'],
                code: IssueCode.VALUE_INVALID,
                message: 'not ok',
            });
        }
    });

    it('should treat an empty issue list as success', () => {
        const validator = defineValidatorAdapter({
            parse: isFoo,
            toIssues: () => [],
            output,
        });

        expect(validator.run({ value: 'bar' } as ValidatorContext)).toEqual('bar!');
    });

    it('should call a schema factory with the context and pass the result to parse', () => {
        const seen: unknown[] = [];
        const validator = defineValidatorAdapter<{ suffix: string }, string, Outcome>({
            schema: (ctx) => ctx.env.suffix,
            parse: (value, ctx, input) => {
                seen.push(ctx, input);

                return { ok: true, value: `${value}${input}` };
            },
            toIssues,
            output,
        });

        const ctx = { value: 'a', env: { suffix: '?' } } as ValidatorContext<{ suffix: string }>;

        expect(validator.run(ctx)).toEqual('a?');
        expect(seen).toEqual([ctx, '?']);
    });

    it('should describe a static input', () => {
        const validator = defineValidatorAdapter({
            schema: 'string',
            parse: isFoo,
            toIssues,
            output,
            describe: (input) => ({ type: input }),
        });

        expect(validator.describe?.({})).toEqual({ type: 'string' });
    });

    it('should leave describe unset for a factory input', () => {
        const validator = defineValidatorAdapter({
            schema: () => 'string',
            parse: isFoo,
            toIssues,
            output,
            describe: (input) => ({ type: input }),
        });

        expect(validator.describe).toBeUndefined();
    });

    it('should leave describe unset without a describe option', () => {
        const validator = defineValidatorAdapter({
            parse: isFoo, 
            toIssues, 
            output, 
        });

        expect(validator.describe).toBeUndefined();
    });

    it('should describe as {} when describe throws', () => {
        const validator = defineValidatorAdapter({
            parse: isFoo,
            toIssues,
            output,
            describe: () => {
                throw new Error('boom');
            },
        });

        expect(validator.describe?.({})).toEqual({});
    });

    it('should omit sideEffect unless given', () => {
        const plain = defineValidatorAdapter({
            parse: isFoo, 
            toIssues, 
            output, 
        });
        const marked = defineValidatorAdapter({
            parse: isFoo,
            toIssues,
            output,
            sideEffect: true,
        });

        expect(Object.hasOwn(plain, 'sideEffect')).toBe(false);
        expect(marked.sideEffect).toBe(true);
    });
});

describe('defineValidatorAdapter describe options', () => {
    it('hands the describe options to the adapter', () => {
        const validator = defineValidatorAdapter({
            schema: 'x',
            parse: (value) => value,
            toIssues: () => undefined,
            output: (value) => value,
            describe: (schema, options) => ({ title: `${schema}:${options.target}` }),
        });

        expect(validator.describe!({ target: 'draft-07' })).toEqual({ title: 'x:draft-07' });
    });
});
