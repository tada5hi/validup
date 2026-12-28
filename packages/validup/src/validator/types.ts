/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Issue } from '@ebec/core';
import type { IResultCache } from '../cache';
import type { OptionalValue } from '../constants';
import type { DescribeOptions, JSONSchema } from '../describe';

export type ValidatorContext<C = unknown> = {
    /**
     * The mount path in the current container.
     */
    key: string,

    /**
     * The global mount path of the parent container.
     */
    path: PropertyKey[],

    /**
     * The actual value, which should be validated.
     */
    value: unknown,

    /**
     * The input data of the current container.
     */
    data: Record<string, any>,

    /**
     * The group name for which the validator is executed.
     */
    group?: string,

    /**
     * Caller-supplied context, forwarded unchanged through nested containers.
     * Useful for request-scoped data (current user, locale, DB connection,
     * request id) that validators need but isn't part of the validated value.
     */
    env: C,

    /**
     * Cancellation signal forwarded from `ContainerRunOptions.signal`.
     * Async validators (DB lookups, HTTP fetches) should pass it through to
     * cancel I/O when the run is aborted. The container itself checks
     * `signal.aborted` between mounts and rethrows the signal's `reason`.
     */
    signal?: AbortSignal,

    /**
     * Result cache forwarded from `ContainerRunOptions.cache`. Surfaced so
     * orchestrating validators (notably `compose` with an `IContainer`
     * element) can pass the same cache instance into nested
     * `IContainer.run()` calls — without this thread-through, a
     * container-as-branch would silently bypass the cache and force every
     * mount inside it to re-run on every invocation.
     *
     * Bare validators almost never need to consult this — the Container
     * run loop already handles per-mount cache reads/writes around the
     * validator call. The field is on the public context for
     * composability, not for typical validator authoring.
     */
    cache?: IResultCache,

    /**
     * `true` when the validator is invoked by `runSync` / `safeRunSync`
     * (including inside a nested container or a `compose` element reached
     * from one), `false` under `run` / `safeRun` / `runParallel`.
     *
     * A synchronous run rejects any thenable return value with a
     * structural `RunSyncViolationError`. Adapters over libraries with
     * separate sync and async entry points read this flag to pick the
     * matching one (e.g. `@validup/zod` uses `safeParse` when it is `true`
     * and `safeParseAsync` otherwise). Absent on a context built by hand.
     *
     * The flag selects how a result is computed, never what it is: the
     * output must not depend on it. The result cache does not key on it,
     * so a value cached by `run` is replayed by `runSync` and vice versa.
     */
    sync?: boolean,

    /**
     * The run-level `optionalValue`, when the run set one. A container
     * reached through `compose` / `arrayOf` / `recordOf` inherits it, so
     * its `optional: true` mounts treat the same values as empty as the
     * parent does. Forward it when running a nested container by hand.
     */
    optionalValue?: `${OptionalValue}` | readonly `${OptionalValue}`[],

    /**
     * The run-level `optionalAs`. Present as an own property only when the
     * run set it (even to `undefined`), mirroring the run option's
     * presence semantics. Inherited like `optionalValue`.
     */
    optionalAs?: unknown,

    /**
     * `true` when the run was started with `parallel: true`. Inherited by
     * containers reached through `compose` / `arrayOf` / `recordOf`.
     */
    parallel?: boolean,

    /**
     * `true` when the run was started with `valueFreeMessages: true`.
     * Forward it when running a nested container by hand.
     */
    valueFreeMessages?: boolean,
};

/**
 * A `ValidatorFn` either returns the (optionally transformed) value or throws.
 *
 * @typeParam C   - Caller-supplied context type, propagated from the parent
 *                  `Container<T, C>` and surfaced on `ValidatorContext.context`.
 * @typeParam Out - The validator's resolved output type. Defaults to `unknown`,
 *                  so call sites that don't care about typed output compile
 *                  unchanged. The builder API (`defineSchema`) uses this
 *                  second generic to accumulate per-field types.
 */
export type ValidatorFn<C = unknown, Out = unknown> = (ctx: ValidatorContext<C>) => Out | Promise<Out>;

/**
 * Authored descriptor for a validator — wraps the run function with metadata
 * the framework can act on (`sideEffect`, `valueFreeMessages`, `describe`).
 *
 * Use the {@link defineValidator} factory rather than constructing the object
 * literally, so the descriptor shape stays consistent if more fields are
 * added later.
 *
 * Mounted via the same `mount(...)` signatures that accept a bare `ValidatorFn`
 * — the container normalises a bare function into `{ run: fn }` internally.
 * Side-effect-free descriptors participate in the per-mount result cache
 * (see `ContainerRunOptions.cache`); side-effecting ones never do.
 */
export type Validator<C = unknown, Out = unknown> = {
    /**
     * `true` declares that the validator's output is NOT a pure function of
     * `(ctx.value, ctx.env, ctx.group)` — it may read sibling fields
     * from `ctx.data`, hit the network, observe global state, etc. The
     * framework will never cache its result; the validator runs on every
     * invocation, including per-keystroke runs.
     *
     * `false` (or omitted — the default) declares that the validator's
     * output is fully determined by `(value, env, group)`. When the
     * caller supplies a `ContainerRunOptions.cache`, the framework will
     * reuse the prior result whenever those three inputs match by identity
     * (Object.is for primitives, reference equality for objects).
     *
     * Default = cached. Mark cross-field / async / stateful validators
     * explicitly with `sideEffect: true`.
     */
    sideEffect?: boolean,

    /**
     * `true` promises that no message this validator fails with contains an
     * input value. The framework then sets `meta.valueFree: true` on every
     * issue the validator raises, nested ones included, and on the issue
     * built from a thrown `Error` or string, so a consumer that must not
     * show input values can repeat the message.
     *
     * An issue that sets `meta.valueFree` itself keeps its own value. The
     * promise covers `message` only, not `received`, `data` or `path`.
     * A `{{value}}` placeholder keeps it: the run hides the value under
     * `ContainerRunOptions.valueFreeMessages`. An entry of `data` the message names,
     * such as `{{max}}`, must not hold input either.
     */
    valueFreeMessages?: boolean,

    /**
     * The validator function. Same shape as a bare-function mount.
     */
    run: ValidatorFn<C, Out>,

    /**
     * Describe the input this validator accepts as a JSON Schema, in the
     * draft `options.target` names (default 2020-12). Consulted by `Container.describe()`; a validator without
     * it is described as `{}` (any value).
     *
     * Return the intended input: the schema may be stricter than what
     * `run` accepts, but must never claim a rule `run` does not enforce.
     * A `$schema` keyword is allowed and stripped when the schema is nested;
     * `$defs` are hoisted into the root document.
     */
    describe?: (options: DescribeOptions) => JSONSchema,
};

/**
 * Options for {@link defineValidatorAdapter}: the seam between validup and
 * an external validation library.
 *
 * @typeParam C   - Caller-supplied context type.
 * @typeParam In  - The adapter input (typically the foreign schema).
 * @typeParam R   - The raw result `parse` produces.
 * @typeParam Out - The validator's output type.
 */
type ValidatorAdapterSchemaOption<C, In> = [undefined] extends [In] ? {
    /**
     * Omitted when the adapter needs no schema (e.g. a bare predicate).
     */
    schema?: In | ((ctx: ValidatorContext<C>) => In),
} : {
    /**
     * The schema, or a factory `(ctx) => schema` evaluated on every run.
     * Required: `parse` receives it.
     */
    schema: In | ((ctx: ValidatorContext<C>) => In),
};

export type ValidatorAdapterOptions<C = unknown, In = undefined, R = unknown, Out = unknown> = ValidatorAdapterBaseOptions<C, In, R, Out> &
    ValidatorAdapterSchemaOption<C, In>;

type ValidatorAdapterBaseOptions<C, In, R, Out> = {
    /**
     * Parse / validate `value`. May return the result synchronously or as
     * a promise. A synchronous result keeps the validator usable under
     * `runSync`; a promise there raises `RunSyncViolationError`.
     */
    parse: (value: unknown, ctx: ValidatorContext<C>, schema: In) => R | Promise<R>,

    /**
     * The issues for a failed result, or `undefined` / `[]` on success.
     */
    toIssues: (result: R, value: unknown) => Issue[] | undefined,

    /**
     * The validator's output for a successful result.
     */
    output: (result: R, value: unknown) => Out,

    /**
     * JSON Schema for a static `input`, in the draft `options.target` names
     * (draft 2020-12 without one). Ignored when `input` is a function,
     * since a per-run schema cannot be described statically. A throw
     * describes the validator as `{}`.
     */
    describe?: (schema: In, options: DescribeOptions) => JSONSchema,

    /**
     * Forwarded to {@link Validator.sideEffect}. The key is omitted from
     * the validator when this is `undefined`.
     */
    sideEffect?: boolean,
};
