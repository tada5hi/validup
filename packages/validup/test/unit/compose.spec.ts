/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import { IssueCode, flattenIssueItems, isIssueGroup } from '@ebec/core';
import {
    Container,
    ResultCache,
    ValidupError,
    compose,
    composeOneOf,
    createValidupError,
    defineValidator,
    isPathsStrictViolation,
} from '../../src';
import type { Validator, ValidatorFn } from '../../src';

function isString(): ValidatorFn {
    return (ctx) => {
        if (typeof ctx.value !== 'string') {
            throw createValidupError(ctx.value, IssueCode.VALUE_INVALID, 'must be a string');
        }

        return ctx.value;
    };
}

function minLength(min: number): ValidatorFn {
    return (ctx) => {
        const s = String(ctx.value);

        if (s.length < min) {
            throw createValidupError(
                ctx.value,
                IssueCode.MIN_LENGTH,
                `min length is ${min}`,
                { min },
            );
        }

        return ctx.value;
    };
}

function matchesPattern(pattern: RegExp): ValidatorFn {
    return (ctx) => {
        if (!pattern.test(String(ctx.value))) {
            throw createValidupError(
                ctx.value,
                IssueCode.PATTERN,
                'pattern mismatch',
                { pattern: pattern.source },
            );
        }

        return ctx.value;
    };
}

function trim(): ValidatorFn {
    // A sanitizer — transforms ctx.value (only relevant for compose's
    // threading semantic, not composeAll).
    return (ctx) => String(ctx.value).trim();
}

async function run(validator: Validator, value: unknown): Promise<unknown> {
    return validator.run({
        key: '',
        path: [],
        value,
        data: {},
        context: undefined,
    });
}

async function captureFail(validator: Validator, value: unknown): Promise<ValidupError> {
    try {
        await run(validator, value);
    } catch (e) {
        if (e instanceof ValidupError) {
            return e;
        }

        throw e;
    }

    throw new Error('expected validator to throw');
}

describe('compose (default — bail: true, fail-fast + threaded)', () => {
    it('returns the (final-stage) value on success', async () => {
        const out = await run(compose([trim(), isString(), minLength(3)]), '  hello  ');

        // trim ran first, so the IS-STRING + MIN-LENGTH stages saw the
        // trimmed value, and `compose` returns the threaded result.
        expect(out).toBe('hello');
    });

    it('stops at the first failure (fail-fast)', async () => {
        const err = await captureFail(compose([isString(), minLength(3)]), 42);
        const items = flattenIssueItems(err.issues);

        // Only the isString failure surfaces — minLength didn't run.
        expect(items).toHaveLength(1);
        expect(items[0]?.message).toBe('must be a string');
    });

    it('threads the value through (output of one → input of next)', async () => {
        // trim() returns the trimmed string; minLength(3) must see 'ab' (2
        // chars) not '  ab  ' (6 chars), so the chain fails on length.
        const err = await captureFail(compose([trim(), minLength(3)]), '  ab  ');
        const items = flattenIssueItems(err.issues);

        expect(items[0]?.code).toBe(IssueCode.MIN_LENGTH);
    });

    it('treats an undefined-returning validator as pass-through', async () => {
        // `voidCheck` is a pure validator that throws on a bad value but
        // doesn't bother re-emitting `ctx.value`. Without the
        // pass-through rule it would clobber the threaded value to
        // `undefined` and the downstream `minLength` check would see
        // `'undefined'` (the string), passing length 9. With the rule,
        // the trimmed value from the prior stage flows through and the
        // chain returns it cleanly.
        const voidCheck: ValidatorFn = (ctx) => {
            if (typeof ctx.value !== 'string') {
                throw new Error('not a string');
            }
            // no return — implicit undefined
        };
        const out = await run(
            compose([trim(), voidCheck, minLength(3)]),
            '  hello  ',
        );

        expect(out).toBe('hello');
    });
});

describe('compose with { bail: false } — collect-all', () => {
    it('passes when all validators pass', async () => {
        const out = await run(
            compose([isString(), minLength(3)], { bail: false }),
            'hello',
        );

        expect(out).toBe('hello');
    });

    it('aggregates multiple failures into one ValidupError', async () => {
        // 'a' fails minLength AND fails the digit-pattern.
        const err = await captureFail(
            compose([
                minLength(3),
                matchesPattern(/[0-9]/),
            ], { bail: false }),
            'a',
        );
        const items = flattenIssueItems(err.issues);

        expect(items).toHaveLength(2);

        const codes = items.map((i) => i.code).sort();

        expect(codes).toEqual([IssueCode.MIN_LENGTH, IssueCode.PATTERN].sort());
    });

    it('threads the value — downstream validators see the transformed input', async () => {
        // trim() runs first and produces 'ab' (length 2). The threaded
        // value flows into minLength(3), which fails because 2 < 3, and
        // into matchesPattern(/[0-9]/), which also fails. Both issues
        // are collected.
        const err = await captureFail(
            compose([
                trim(),
                minLength(3),
                matchesPattern(/[0-9]/),
            ], { bail: false }),
            '  ab  ',
        );
        const items = flattenIssueItems(err.issues);

        expect(items).toHaveLength(2);

        const codes = items.map((i) => i.code).sort();

        expect(codes).toEqual([IssueCode.MIN_LENGTH, IssueCode.PATTERN].sort());
    });

    it('continues past failures', async () => {
        // First validator fails; second still runs and contributes its
        // own failure to the aggregate.
        const err = await captureFail(
            compose([isString(), minLength(10)], { bail: false }),
            42,
        );
        const items = flattenIssueItems(err.issues);

        expect(items.length).toBeGreaterThanOrEqual(2);
    });

    it('synthesizes an IssueItem for non-Error throws', async () => {
        const bad: ValidatorFn = () => {
            // eslint-disable-next-line no-throw-literal
            throw 'plain string failure';
        };
        const err = await captureFail(compose([bad], { bail: false }), 'x');
        const items = flattenIssueItems(err.issues);

        expect(items).toHaveLength(1);
        expect(items[0]?.message).toBe('plain string failure');
        // Synthesized issues must always carry a code so consumer-side
        // i18n catalogs have something to key off.
        expect(items[0]?.code).toBe(IssueCode.VALUE_INVALID);
    });

    it('synthesizes an IssueItem for plain Error throws (not ValidupError)', async () => {
        const bad: ValidatorFn = () => {
            throw new Error('plain error failure');
        };
        const err = await captureFail(compose([bad], { bail: false }), 'x');
        const items = flattenIssueItems(err.issues);

        expect(items).toHaveLength(1);
        expect(items[0]?.message).toBe('plain error failure');
        expect(items[0]?.code).toBe(IssueCode.VALUE_INVALID);
    });

    it('returns the threaded value on full success', async () => {
        // Symmetric with bail: true — a trim() stage's transformed
        // value flows through and is what the composed validator
        // returns when every stage passes.
        const out = await run(compose([trim()], { bail: false }), '  hello  ');

        expect(out).toBe('hello');
    });

    it('a throwing stage does not retro-mutate the threaded value', async () => {
        // trim() produces 'ab' → minLength(3) THROWS and so its return
        // never lands; matchesPattern receives the value from the last
        // successful stage ('ab'), not whatever minLength might have
        // tried to mutate. Both failures still surface in the aggregate.
        const err = await captureFail(
            compose([
                trim(),
                minLength(5),         // throws on 'ab'
                matchesPattern(/[0-9]/), // sees 'ab', fails
            ], { bail: false }),
            '  ab  ',
        );
        const items = flattenIssueItems(err.issues);
        const codes = items.map((i) => i.code).sort();

        expect(codes).toEqual([IssueCode.MIN_LENGTH, IssueCode.PATTERN].sort());
    });
});

describe('compose with { oneOf: true } — any-of', () => {
    it('returns the first successful branch\'s value and skips the rest', async () => {
        let secondCalls = 0;
        const second: ValidatorFn = (ctx) => {
            secondCalls += 1;

            return ctx.value;
        };

        const out = await run(
            compose([
                isString(),    // succeeds for 'hello'
                second,        // must NOT run — first already won
            ], { oneOf: true }),
            'hello',
        );

        expect(out).toBe('hello');
        expect(secondCalls).toBe(0);
    });

    it('falls through to a later branch when an earlier one throws', async () => {
        const out = await run(
            compose([
                minLength(10),                  // 'hello' (length 5) fails
                matchesPattern(/^[a-z]+$/),     // succeeds
            ], { oneOf: true }),
            'hello',
        );

        expect(out).toBe('hello');
    });

    it('returns the winning branch\'s transformed value (not ctx.value)', async () => {
        // trim() is the second branch and the first (minLength(10)) fails;
        // composeOneOf returns the trimmed string, not the input.
        const out = await run(
            compose([
                minLength(10),
                trim(),
            ], { oneOf: true }),
            '  ab  ',
        );

        expect(out).toBe('ab');
    });

    it('falls back to ctx.value when the winning branch returns undefined', async () => {
        // Pass-through rule: a branch that doesn\'t bother re-emitting
        // ctx.value is still a successful branch — the input flows through.
        const voidCheck: ValidatorFn = () => undefined;
        const out = await run(
            compose([
                minLength(10),  // fails on 'hi'
                voidCheck,      // succeeds, returns undefined
            ], { oneOf: true }),
            'hi',
        );

        expect(out).toBe('hi');
    });

    it('wraps every branch\'s failures in a single ONE_OF_FAILED group when all branches fail', async () => {
        const err = await captureFail(
            compose([
                isString(),                   // fails — not a string
                minLength(10),                // fails — '42' is too short
                matchesPattern(/^[a-z]+$/),   // fails — '42' is digits, not lowercase letters
            ], { oneOf: true }),
            42,
        );

        expect(err.issues).toHaveLength(1);

        const [group] = err.issues;

        expect(isIssueGroup(group)).toBe(true);

        if (!(isIssueGroup(group))) {
            throw new Error('Expected the failure variant.');
        }

        expect(group.code).toBe(IssueCode.ONE_OF_FAILED);
        expect(group.message).toBe('None of the branches succeeded');

        // Every branch contributed; each issue is stamped with its
        // branch index for downstream attribution.
        const inner = flattenIssueItems(group.issues);

        expect(inner).toHaveLength(3);

        const branches = inner.map((i) => i.data?.branch).sort();

        expect(branches).toEqual([0, 1, 2]);
    });

    it('throws ONE_OF_FAILED with an empty inner list when no branches are supplied', async () => {
        // "Zero successes out of zero alternatives" is still zero
        // successes — surfaces the empty list as a configuration mistake
        // the consumer can detect via the empty group.
        const err = await captureFail(compose([], { oneOf: true }), 'whatever');

        expect(err.issues).toHaveLength(1);

        const [group] = err.issues;

        expect(isIssueGroup(group)).toBe(true);

        if (!isIssueGroup(group)) {
            return;
        }

        expect(group.code).toBe(IssueCode.ONE_OF_FAILED);
        expect(group.issues).toHaveLength(0);
    });

    it('synthesizes a VALUE_INVALID IssueItem for non-Error throws from a branch', async () => {
        const branchA: ValidatorFn = () => {
            // eslint-disable-next-line no-throw-literal
            throw 'plain string failure';
        };
        const branchB: ValidatorFn = () => {
            throw new Error('plain error failure');
        };
        const err = await captureFail(
            compose([branchA, branchB], { oneOf: true }),
            'x',
        );
        const [group] = err.issues;

        if (!(isIssueGroup(group))) {
            throw new Error('Expected the failure variant.');
        }

        const inner = flattenIssueItems(group.issues);

        expect(inner).toHaveLength(2);
        expect(inner.every((i) => i.code === IssueCode.VALUE_INVALID)).toBe(true);

        const messages = inner.map((i) => i.message).sort();

        expect(messages).toEqual(['plain error failure', 'plain string failure'].sort());
    });

    it('re-raises an AbortError verbatim instead of folding it into a branch failure', async () => {
        const controller = new AbortController();
        const branchA: ValidatorFn = () => {
            controller.abort(new Error('cancelled mid-branch'));

            throw new Error('cancelled mid-branch');
        };
        const branchB: ValidatorFn = (ctx) => ctx.value;

        await expect(
            compose([branchA, branchB], { oneOf: true }).run({
                key: '',
                path: [],
                value: 'x',
                data: {},
                context: undefined,
                signal: controller.signal,
            }),
        ).rejects.toThrow('cancelled mid-branch');
    });

    it('composeOneOf() is sugar for compose([...], { oneOf: true })', async () => {
        const out = await run(composeOneOf([isString()]), 'hello');

        expect(out).toBe('hello');

        const err = await captureFail(composeOneOf([isString()]), 42);
        const [group] = err.issues;

        expect(isIssueGroup(group)).toBe(true);

        if (isIssueGroup(group)) {
            expect(group.code).toBe(IssueCode.ONE_OF_FAILED);
        }
    });

    it('rejects { oneOf: true, bail: ... } at the type level', () => {
        // Compile-time guard via the discriminated-union ComposeOptions.
        // The @ts-expect-error line is the test — if the union ever
        // collapses into a flat object type, this will start passing
        // typecheck and the test fails to compile.
        // @ts-expect-error — bail is not assignable under the oneOf: true variant.
        compose([isString()], { oneOf: true, bail: false });
    });
});

describe('compose with IContainer elements', () => {
    function addressContainer(): Container<{ street: string, city: string }> {
        const c = new Container<{ street: string, city: string }>();

        c.mount('street', isString());
        c.mount('city', isString());

        return c;
    }

    it('runs a container element in an all-strategy chain and threads its output', async () => {
        // Sanitiser produces a normalised object, the container validates it,
        // and the chain returns the container's parsed result.
        const normalise: ValidatorFn = (ctx) => {
            const v = ctx.value as Record<string, unknown>;

            return { street: String(v.street).trim(), city: String(v.city).trim() };
        };
        const out = await run(
            compose([normalise, addressContainer()]),
            { street: '  10 Downing St  ', city: '  London  ' },
        );

        expect(out).toEqual({ street: '10 Downing St', city: 'London' });
    });

    it('lifts a container failure into the composed validator', async () => {
        const err = await captureFail(
            compose([addressContainer()]),
            { street: 'OK', city: 42 },
        );
        // The container threw a ValidupError; bail: true (default) lets it
        // bubble up unchanged.
        const items = flattenIssueItems(err.issues);

        expect(items.some((i) => i.message === 'must be a string')).toBe(true);
    });

    it('lets a successful container win a oneOf branch', async () => {
        const out = await run(
            composeOneOf([
                isString(),           // fails — input is an object
                addressContainer(),   // succeeds — returns parsed object
            ]),
            { street: '10 Downing St', city: 'London' },
        );

        expect(out).toEqual({ street: '10 Downing St', city: 'London' });
    });

    it('treats a failing container as a oneOf branch failure', async () => {
        const err = await captureFail(
            composeOneOf([
                isString(),           // fails — input is an object
                addressContainer(),   // fails — city is wrong type
            ]),
            { street: '10 Downing St', city: 42 },
        );
        const [group] = err.issues;

        expect(isIssueGroup(group)).toBe(true);

        if (!(isIssueGroup(group))) {
            throw new Error('Expected the failure variant.');
        }

        expect(group.code).toBe(IssueCode.ONE_OF_FAILED);

        // Both branches contributed; container branch carries
        // data.branch=1 on every issue it surfaced.
        const inner = flattenIssueItems(group.issues);

        expect(inner.some((i) => i.data?.branch === 0)).toBe(true);
        expect(inner.some((i) => i.data?.branch === 1)).toBe(true);
    });

    it('forwards the outer run\'s cache into a container element', async () => {
        // Regression test: compose-with-container must thread
        // `ctx.cache` into the child's `run({ cache })` call. Without
        // it, mounts inside the child would silently bypass the cache.
        const inner = new Container<{ name: string }>();
        let calls = 0;

        inner.mount('name', defineValidator({
            run: (ctx) => {
                calls += 1;

                return ctx.value;
            },
        }));

        const outer = new Container<{ user: { name: string } }>();

        outer.mount('user', compose([inner]));

        const cache = new ResultCache();
        const data = { user: { name: 'peter' } };

        await outer.run(data, { cache });
        await outer.run(data, { cache });
        // First run: cache miss → child validator runs once.
        // Second run: cache hit (snapshot unchanged) → child validator skipped.
        // If cache forwarding regresses, this assertion catches it (calls === 2).
        expect(calls).toBe(1);
    });

    it('normalises non-object values to {} before invoking a container element', async () => {
        // A container in a oneOf branch with a string input — Container.run
        // expects Record<string, any>, so compose mirrors the parent's
        // `isObject(value) ? value : {}` defensive cast. The container then
        // sees `{}` and fails its required-field checks; the branch fails
        // gracefully instead of throwing a type-mismatch.
        const err = await captureFail(
            composeOneOf([
                addressContainer(),
            ]),
            'not-an-object',
        );
        const [group] = err.issues;

        expect(isIssueGroup(group)).toBe(true);

        if (!(isIssueGroup(group))) {
            throw new Error('Expected the failure variant.');
        }

        expect(group.code).toBe(IssueCode.ONE_OF_FAILED);

        const inner = flattenIssueItems(group.issues);

        // The container ran against `{}` and produced its own
        // missing-field failures; compose folded them as branch 0.
        expect(inner.every((i) => i.data?.branch === 0)).toBe(true);
    });
});

describe('createValidupError', () => {
    it('builds a single-issue ValidupError with the supplied fields', () => {
        // Ad-hoc string code carries open data; vocabulary codes are
        // gatekept per their documented contract (the typed-signature cases
        // live in @ebec/core's define.spec.ts, and `@validup/validator-js`'s
        // issue-shape.spec.ts covers `createValidupError` across the seam).
        const err = createValidupError(
            42,
            'custom_failure',
            'bad value',
            { foo: 'bar' },
        );

        expect(err).toBeInstanceOf(ValidupError);
        expect(err.issues).toHaveLength(1);

        const items = flattenIssueItems(err.issues);

        expect(items[0]?.code).toBe('custom_failure');
        expect(items[0]?.message).toBe('bad value');
        expect(items[0]?.data).toEqual({ foo: 'bar' });
        expect(items[0]?.received).toBe(42);
    });

    it('omits data when not provided', () => {
        const err = createValidupError(0, IssueCode.REQUIRED, 'required');

        expect(err.issues[0]?.data).toBeUndefined();
    });
});

describe('compose — structural throws are not folded into issues', () => {
    /**
     * A child container whose strict pre-flight fails: `pathsToInclude` names a
     * path no mount satisfies, so `run()` throws `PathsStrictViolationError`
     * before any validator executes.
     *
     * That is a misconfigured graph, not a branch that "didn't match" — folding
     * it into the issue list buries the one diagnostic that identifies it.
     */
    const strictChild = () => {
        const child = new Container<any>({
            pathsStrict: true,
            pathsToInclude: ['does-not-exist'],
        });

        child.mount('foo', (ctx) => ctx.value);

        return child;
    };

    const ctx = () => ({
        key: 'root',
        path: [],
        value: { foo: 'x' },
        data: {},
        context: undefined,
    }) as any;

    it('should propagate a strict-paths violation out of compose({ bail: false })', async () => {
        const validator = compose([strictChild()], { bail: false });

        expect.assertions(2);

        try {
            await validator.run(ctx());
        } catch (e) {
            expect(isPathsStrictViolation(e)).toBe(true);
            // Not reshaped into an aggregate ValidupError of branch issues.
            expect(e).not.toBeInstanceOf(ValidupError);
        }
    });

    it('should propagate a strict-paths violation out of composeOneOf', async () => {
        const validator = composeOneOf([strictChild()]);

        expect.assertions(2);

        try {
            await validator.run(ctx());
        } catch (e) {
            expect(isPathsStrictViolation(e)).toBe(true);
            // Would otherwise arrive wrapped in an ONE_OF_FAILED group.
            expect(e).not.toBeInstanceOf(ValidupError);
        }
    });

    it('should still fold an ordinary branch failure under composeOneOf', async () => {
        // Guards the widening above: a plain Error must NOT start propagating.
        const validator = composeOneOf([() => {
            throw new Error('BRANCH_FAILED');
        }]);

        expect.assertions(2);

        try {
            await validator.run(ctx());
        } catch (e) {
            expect(e).toBeInstanceOf(ValidupError);
            expect((e as ValidupError).issues[0]).toMatchObject({ code: IssueCode.ONE_OF_FAILED });
        }
    });

    it('should still fold an ordinary stage failure under compose({ bail: false })', async () => {
        const validator = compose([() => {
            throw new Error('STAGE_FAILED');
        }], { bail: false });

        expect.assertions(2);

        try {
            await validator.run(ctx());
        } catch (e) {
            expect(e).toBeInstanceOf(ValidupError);
            expect((e as ValidupError).issues[0]).toMatchObject({ message: 'STAGE_FAILED' });
        }
    });
});

describe('compose as a sync-aware, self-describing descriptor', () => {
    const str = defineValidator({
        run: (ctx) => ctx.value,
        describe: () => ({ type: 'string' }),
    });
    const num = defineValidator({
        run: (ctx) => ctx.value,
        describe: () => ({ type: 'number' }),
    });

    it('accepts descriptor elements', async () => {
        const container = new Container<{ a: string }>();

        container.mount('a', compose([defineValidator({ run: (c) => `${c.value}!` })]));

        expect(await container.run({ a: 'x' })).toEqual({ a: 'x!' });
    });

    it('runs under runSync', () => {
        const container = new Container<{ a: string, b: string }>();

        container.mount('a', compose([trim(), isString(), minLength(3)]));
        container.mount('b', composeOneOf([isString(), (ctx) => String(ctx.value)]));

        expect(container.runSync({ a: '  abc  ', b: 42 as any })).toEqual({ a: 'abc', b: '42' });
    });

    it('raises RunSyncViolationError when an element is async under runSync', () => {
        const container = new Container<{ a: string }>();

        container.mount('a', compose([trim(), async (ctx) => ctx.value]));

        expect(() => container.runSync({ a: 'x' })).toThrow(/runSync/);
        expect(() => container.safeRunSync({ a: 'x' })).toThrow(/runSync/);
    });

    it('raises RunSyncViolationError for an async branch of composeOneOf under runSync', () => {
        const container = new Container<{ a: string }>();

        container.mount('a', composeOneOf([async (ctx) => ctx.value]));

        expect(() => container.runSync({ a: 'x' })).toThrow(/runSync/);
    });

    it('returns a descriptor; direct use is .run(ctx)', async () => {
        const descriptor = compose([trim()]);

        expect(typeof descriptor).toBe('object');
        expect(typeof descriptor.run).toBe('function');
        expect(await descriptor.run({
            key: '',
            path: [],
            value: ' a ',
            data: {},
            context: undefined,
        })).toBe('a');
        expect(descriptor.run({
            key: '',
            path: [],
            value: ' a ',
            data: {},
            context: undefined,
            sync: true,
        })).toBe('a');
    });

    it('describes all-strategy as allOf when every element describes', () => {
        expect(compose([str, num]).describe!({})).toEqual({ allOf: [{ type: 'string' }, { type: 'number' }] });
        expect(compose([str]).describe!({})).toEqual({ allOf: [{ type: 'string' }] });
    });

    it('describes a container element through its own describe, without $schema', () => {
        const child = new Container<{ name: string }>();

        child.mount('name', str);

        expect(compose([child]).describe!({})).toEqual({
            allOf: [{
                type: 'object',
                properties: { name: { type: 'string' } },
                required: ['name'],
            }],
        });
    });

    it('describes as {} when any element cannot describe', () => {
        expect(compose([str, isString()]).describe!({})).toEqual({});
        expect(composeOneOf([str, defineValidator({ run: (ctx) => ctx.value })]).describe!({})).toEqual({});
    });

    it('describes an empty chain as {} and an empty any-of as { not: {} }', () => {
        // An empty chain passes anything; an empty any-of always fails.
        expect(compose([]).describe!({})).toEqual({});
        expect(composeOneOf([]).describe!({})).toEqual({ not: {} });
    });

    it('names the absolute mount path in a sync violation', () => {
        const child = new Container<{ b: string }>();

        child.mount('b', compose([async (ctx) => ctx.value]));

        const container = new Container<{ a: { b: string } }>();

        container.mount('a', child);

        expect(() => container.runSync({ a: { b: 'x' } }))
            .toThrow('runSync: element at "a.b" returned a Promise');
    });

    it('does not leak an unhandled rejection from a sync-mode element', async () => {
        const unhandled: unknown[] = [];
        const listener = (reason: unknown) => {
            unhandled.push(reason);
        };

        process.on('unhandledRejection', listener);

        try {
            const container = new Container<{ a: string }>();

            container.mount('a', compose([() => Promise.reject(new Error('boom'))]));

            expect(() => container.runSync({ a: 'x' })).toThrow(/runSync/);

            await new Promise((resolve) => {
                setTimeout(resolve, 10);
            });
        } finally {
            process.off('unhandledRejection', listener);
        }

        expect(unhandled).toEqual([]);
    });

    it('describes composeOneOf as anyOf', () => {
        expect(composeOneOf([str, num]).describe!({})).toEqual({ anyOf: [{ type: 'string' }, { type: 'number' }] });
        expect(compose([str, num], { oneOf: true }).describe!({})).toEqual({ anyOf: [{ type: 'string' }, { type: 'number' }] });
    });

    it('forwards describe options to every element', () => {
        const seen: unknown[] = [];
        const element = defineValidator({
            run: (ctx) => ctx.value,
            describe: (options) => {
                seen.push(options.group);

                return {};
            },
        });

        compose([element, element]).describe!({ group: 'create' });

        expect(seen).toEqual(['create', 'create']);
    });

    it('keeps a composed schema self-contained when elements carry colliding $defs', () => {
        const a = defineValidator({
            run: (ctx) => ctx.value,
            describe: () => ({
                $schema: 'https://json-schema.org/draft/2020-12/schema',
                $ref: '#/$defs/node',
                $defs: { node: { type: 'string' } },
            }),
        });
        const b = defineValidator({
            run: (ctx) => ctx.value,
            describe: () => ({
                type: 'object',
                properties: {
                    child: { $ref: '#' },
                    node: { $ref: '#/$defs/node' },
                },
                $defs: { node: { type: 'number' } },
            }),
        });

        const schema = compose([a, b]).describe!({});

        expect(schema.$schema).toBeUndefined();

        const resolve = (ref: string): unknown => {
            expect(ref.startsWith('#/')).toBe(true);

            return ref
                .slice(2)
                .split('/')
                .reduce<any>((acc, segment) => acc?.[segment.replace(/~1/g, '/').replace(/~0/g, '~')], schema);
        };

        const refs: string[] = [];
        const walk = (input: unknown) => {
            if (Array.isArray(input)) {
                input.forEach(walk);

                return;
            }

            if (typeof input === 'object' && input !== null) {
                for (const [key, value] of Object.entries(input)) {
                    if (key === '$ref' && typeof value === 'string') {
                        refs.push(value);
                    } else {
                        walk(value);
                    }
                }
            }
        };

        walk(schema);

        expect(refs.length).toBeGreaterThanOrEqual(4);

        for (const ref of refs) {
            expect(resolve(ref)).toBeDefined();
        }

        // The two `node` definitions stay distinct.
        const allOf = schema.allOf as Record<string, any>[];

        expect(resolve(allOf[0].$ref)).toEqual({ type: 'string' });

        const root = resolve(allOf[1].$ref) as Record<string, any>;

        expect(resolve(root.properties.node.$ref)).toEqual({ type: 'number' });
        expect(resolve(root.properties.child.$ref)).toBe(root);
    });

    it('omits $defs when no element contributes any', () => {
        expect(compose([str, num]).describe!({})).not.toHaveProperty('$defs');
    });

    it('is sideEffect when any element is a container or side-effecting', () => {
        expect(compose([str, isString()]).sideEffect).toBeUndefined();
        expect(compose([str, defineValidator({ sideEffect: true, run: (ctx) => ctx.value })]).sideEffect).toBe(true);
        expect(composeOneOf([str, new Container()]).sideEffect).toBe(true);
    });
});

describe('compose: element validation', () => {
    it.each([
        ['undefined', undefined],
        ['null', null],
        ['a string', 'isString'],
        ['a plain object', { name: 'x' }],
    ])('throws a TypeError at factory time for %s', (_, element) => {
        expect(() => compose([(ctx) => ctx.value, element as any])).toThrow(TypeError);
        expect(() => composeOneOf([element as any])).toThrow(TypeError);
    });

    it('snapshots the element list at factory time', async () => {
        const elements: any[] = [(ctx: any) => ctx.value];
        const composed = compose(elements);
        let calls = 0;

        elements.push(defineValidator({
            sideEffect: true,
            run: () => {
                calls++;

                throw new Error('late');
            },
        }));
        elements.push('not-an-element');

        expect(composed.sideEffect).toBeUndefined();
        expect(composed.describe!({})).toEqual({});
        await expect(composed.run({ value: 'x' } as any)).resolves.toBe('x');
        expect(calls).toBe(0);
    });

    it('rejects a non-array element list', () => {
        expect(() => compose('nope' as any)).toThrow(TypeError);
    });

    it('accepts functions, descriptors and containers', () => {
        expect(() => compose([
            (ctx) => ctx.value,
            defineValidator({ run: (ctx) => ctx.value }),
            new Container(),
        ])).not.toThrow();
    });
});

describe('compose: a failure that carries no issues', () => {
    const empty: ValidatorFn = () => {
        throw new ValidupError();
    };

    it('{ bail: false } still fails, with one VALUE_INVALID at the mount path', async () => {
        const err = await captureFail(compose([empty], { bail: false }), 'x');
        const items = flattenIssueItems(err.issues);

        expect(items).toHaveLength(1);
        expect(items[0]?.code).toBe(IssueCode.VALUE_INVALID);
        expect(items[0]?.path).toEqual([]);
        expect(items[0]?.message).toBe('Value is invalid');

        const container = new Container();

        container.mount('name', compose([empty], { bail: false }));

        const result = container.safeRunSync({ name: 'x' });

        expect(result.success).toBe(false);

        const mounted = result.success ? [] : flattenIssueItems(result.error.issues);

        expect(mounted.map((item) => item.path)).toEqual([['name']]);
        expect(mounted[0]?.message).toBe('Property name is invalid');
    });

    it('composeOneOf counts a branch that throws an empty ValidupError as failed', async () => {
        const err = await captureFail(composeOneOf([empty]), 'x');

        expect(isIssueGroup(err.issues[0])).toBe(true);
        expect(err.issues[0]?.code).toBe(IssueCode.ONE_OF_FAILED);
    });
});
