/*
 * Copyright (c) 2024-2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import type { Path } from 'pathtrace';
import {
    getPathValue,
    pathToArray,
    setPathValue,
} from 'pathtrace';
import type {
    IResultCache,
    ResultCacheOutcome,
    ResultCacheSnapshot,
} from '../cache';
import { GroupKey } from '../constants';
import type { DescribeOptions, JSONSchema } from '../describe';
import { describeContainer, describeMounts, useDescribeContext } from '../describe/helpers';
import { ValidupError, isError, isValidupError } from '../error';
import type { PathFilterResolution } from '../helpers';
import {
    buildErrorMessageForAttribute,
    buildOneOfFailedGroup,
    errorToIssues,
    isOptionalValue,
    resolveDefaults,
    resolvePathFilter,
    stringifyPath,
} from '../helpers';
import { hasOwnProperty, isObject } from '../utils';
import type { TwinBody } from 'twinop';
import { runTwinAsync, runTwinSync } from 'twinop';
import type { IBuilder } from '../builder/types';
import type { ValidatorContext } from '../validator';
import type {
    ContainerInput,
    ContainerOptions,
    ContainerRunOptions,
    IContainer,
    MountOptions,
    MountTarget,
    Result,
} from './types';
import type { Mount } from './unit';
import { inheritRunOptions, isMountTarget, toUnit } from './unit';
import type { Issue } from '@ebec/core';
import { defineIssueGroup, defineIssueItem, prefixIssuePath } from '@ebec/core';
import { PathsStrictViolationError } from './paths-strict-violation';
import { isStructuralThrow } from './structural-throw';
// Leaf module: `helpers/invoke.ts` is internal and not in the helpers barrel.
import { isContainerIssue } from '../helpers/invoke';
import {
    canonicalizePath,
    compilePath,
    joinPathKey,
    matchPathKey,
} from '../helpers/path-key';

/**
 * Bundle of state the error path needs from the surrounding run loop.
 * Grouped to keep `collectExecutionFailure`'s signature readable and to make
 * additions (e.g. extra provenance fields for meta stamping) a one-line
 * change at every call site instead of a positional-arg shuffle.
 */
type ExecutionFailureContext<C> = {
    error: unknown,
    item: Mount<C>,
    /**
     * The input value handed to the failing mount — retained so we can
     * re-evaluate predicate-optional declarations at error time without
     * relying on a "predicate already returned false in the run loop"
     * invariant.
     */
    value: unknown,
    /** Mount path segments. Prepended to nested `ValidupError` issues. */
    keyParts: PropertyKey[],
    /** Trailing path segment. Drives the wrapping `IssueGroup` shape. */
    pathRelative: PropertyKey | undefined,
    /** Accumulator the error path writes into. */
    issues: Issue[],
    /** Per-run abort signal. If aborted, the throw is re-raised verbatim. */
    signal: AbortSignal | undefined,
};

/**
 * Everything a single `(mount, key)` pair needs before the mount can
 * be dispatched. Produced once per key by `Container.prepareMountKey` and
 * consumed identically by the twin body and by `runParallel`.
 *
 * Notably absent: the mount's input `value`. Sequential runs chain-read
 * `output` before `data` (so sanitize-then-validate works across sibling
 * mounts) while `runParallel` reads `data` only — that asymmetry is a
 * documented behavioural difference, so it stays in the caller and this stays
 * pure.
 */
type MountKeyPlan = {
    /** Mount key split into segments. Prefixed onto child issue paths. */
    keyParts: PropertyKey[],
    /** Trailing segment. Drives the wrapping `IssueGroup` shape on failure. */
    pathRelative: PropertyKey | undefined,
    /** Global path (parent prefix + `keyParts`) handed to validators/children. */
    pathAbsolute: PropertyKey[],
    /** Include/exclude verdict plus the sub-lists to forward to a child. */
    filter: PathFilterResolution,
};

/**
 * One run's container-level settings, resolved once before any mount.
 */
type RunScope = {
    pathsToInclude: string[] | undefined,
    pathsToExclude: string[] | undefined,
    pathsStrict: boolean,
};

/**
 * What one mount contributed. `filtered` mounts do not count toward
 * `oneOf`'s item count; `ok` carries the output entries to write; `fail`
 * carries the error and the attribution the fold needs.
 */
type MountOutcome = { type: 'filtered' } |
    { type: 'ok', entries: [string, unknown][] } |
    {
        type: 'fail',
        error: unknown,
        value: unknown,
        keyParts: PropertyKey[],
        pathRelative: PropertyKey | undefined,
    };

/**
 * The accumulator both drivers fold outcomes into.
 */
type FoldState = {
    output: Record<string, any>,
    issues: Issue[],
    itemCount: number,
    errorCount: number,
};

function createFoldState(): FoldState {
    return {
        output: {},
        issues: [],
        itemCount: 0,
        errorCount: 0,
    };
}

/**
 * Outcome of the optional gate for one `(mount, value)` pair.
 *
 * - `skip: false` — the mount runs normally.
 * - `skip: true, write: true` — the mount is skipped and `value` is assigned
 *   to `output[key]`.
 * - `skip: true, write: false` — the mount is skipped and the key is omitted.
 *
 * `write` is what carries the presence-not-value semantics of `optionalAs`:
 * `{ skip: true, write: true, value: undefined }` is the deliberate "emit
 * `undefined`" directive, distinct from "omit the key".
 */
type OptionalDirective = {
    skip: boolean,
    write: boolean,
    value?: unknown,
};

export class Container<
    T extends Record<string, any> = Record<string, any>,
    C = unknown,
> implements IContainer<T, C> {
    protected options : ContainerOptions<T>;

    private items : Mount<C>[];

    // ----------------------------------------------

    constructor(options: ContainerOptions<T> = {}) {
        this.options = options;
        this.items = [];

        this.initialize();
    }

    // ----------------------------------------------

    mount(container: IContainer<any, any> | IBuilder<any, any>) : void;

    mount(
        options: MountOptions,
        container: IContainer<any, any> | IBuilder<any, any>
    ): void;

    mount(
        key: Path<T> | (string & {}),
        target: MountTarget<C>
    ) : void;

    mount(
        key: Path<T> | (string & {}),
        options: MountOptions,
        target: MountTarget<C>
    ) : void;

    mount(...args: any[]) : void {
        if (args.length < 1) {
            throw new SyntaxError('The mount method requires at least one argument');
        }

        if (args.length > 3) {
            throw new SyntaxError(`mount() accepts at most 3 arguments, got ${args.length}`);
        }

        let path : string | undefined;
        let pathSeen = false;

        let target: unknown;
        let targetSeen = false;

        let options: MountOptions = {};
        let optionsSeen = false;

        for (const arg of args) {
            if (typeof arg === 'string') {
                if (pathSeen) {
                    throw new SyntaxError('mount() received multiple string arguments — only one path is supported.');
                }

                pathSeen = true;
                path = arg;

                continue;
            }

            // Checked before the generic options branch: every mount target
            // except a bare function is an object too.
            if (isMountTarget(arg)) {
                if (targetSeen) {
                    throw new SyntaxError('mount() received multiple validator/container arguments.');
                }

                targetSeen = true;
                target = arg;

                continue;
            }

            if (isObject(arg)) {
                if (optionsSeen) {
                    throw new SyntaxError('mount() received multiple options objects.');
                }

                optionsSeen = true;
                options = arg;
            }
        }

        if (!targetSeen) {
            throw new SyntaxError('No container/validator could be extracted from the fn arguments.');
        }

        const unit = toUnit<C>(target, 'mount() target');

        if (
            unit.kind !== 'container' &&
            (typeof path === 'undefined' || path.length === 0)
        ) {
            throw new SyntaxError('Only a container can be mounted without a key.');
        }

        // Parsed and validated once, here: one canonical spelling per
        // location (`foo.1` and `foo[1]` both become `foo[1]`), so output
        // reads/writes, cache keys, issue paths and describe() agree on its
        // identity, and a path that could never resolve fails at mount time.
        const compiled = typeof path === 'string' && path.length > 0 ?
            compilePath(path) :
            { key: '', segments: [] };

        this.items.push({
            unit,
            options,
            path: compiled.key,
            segments: compiled.segments,
        });
    }

    // ----------------------------------------------

    /**
     * Run the container against `data`. Default execution mode — async,
     * sequential, throws `ValidupError` on validation failure.
     *
     * Variants for the other execution modes:
     * - `run(data, { parallel: true })` — async, sequential→concurrent. Each
     *   mount captures `value` from `data` before any sibling runs, so chained
     *   sanitize-then-validate patterns are not supported.
     * - {@link Container.safeRun} — same as `run` but returns a discriminated
     *   `Result<T>` instead of throwing on validation failure (still rethrows
     *   on abort).
     * - {@link Container.runSync} / {@link Container.safeRunSync} — synchronous
     *   variants for graphs where every validator (and every nested container's
     *   `runSync`) is synchronous.
     *
     * Aborts surface verbatim — the abort is detected via `signal.throwIfAborted()`
     * between mounts (which throws `signal.reason`), and any error raised by a
     * mid-flight validator during an aborted run is re-thrown as-is rather than
     * folded into the issue tree. Callers can therefore distinguish "validation
     * failed" from "operation cancelled," but should not assume the thrown value
     * is always `signal.reason` — a validator that throws its own error before
     * the next abort check produces that error instead.
     *
     * @throws ValidupError on validation failure.
     * @throws signal.reason when the abort check fires between mounts.
     * @throws (mid-flight validator error) when a validator throws during an
     *         already-aborted run — re-raised as-is rather than wrapped.
     */
    async run(
        data: ContainerInput<T> = {},
        options: ContainerRunOptions<T, C> = {},
    ): Promise<T> {
        if (options.parallel) {
            return this.runParallel(data, options);
        }

        return runTwinAsync(this.runBody(data, options, false));
    }

    /**
     * The sequential driver behind {@link Container.run} and
     * {@link Container.runSync}: one {@link Container.mountStep} per mount,
     * folded in registration order.
     *
     * Written as a **twin body** (the `twinop` package): the impure edges are
     * yielded as `op(asyncThunk, syncThunk)` pairs inside each step, and the
     * driver chosen by the public method (`runTwinAsync` / `runTwinSync`)
     * executes the matching side. `sync` names the driver so validators can
     * see it on `ValidatorContext.sync`; a nested container inherits it
     * because the sync side calls `child.runSync`.
     */
    private * runBody(
        data: ContainerInput<T>,
        options: ContainerRunOptions<T, C>,
        sync: boolean,
    ): TwinBody<T> {
        const scope = this.resolveRunScope(options);
        const state = createFoldState();

        for (let i = 0; i < this.items.length; i++) {
            // Pre-mount abort check: short-circuits cleanly without entering
            // the step (so aborts don't get rewritten into validation issues).
            options.signal?.throwIfAborted();

            const item = this.items[i];

            if (!this.isItemGroupIncluded(item, options.group)) {
                continue;
            }

            const outcome = yield* this.mountStep(item, data, state.output, options, scope, sync);

            this.foldOutcome(state, outcome, item, i, options);
        }

        return this.finalizeOutput(state.output, options, state.issues, state.errorCount, state.itemCount);
    }

    /**
     * The parallel driver: starts every mount's step at once, then folds the
     * outcomes in registration order, exactly as {@link Container.runBody}
     * does. Each step reads `data` only: a sibling's output may not exist yet,
     * so the sequential chain-read is not available here.
     */
    private async runParallel(
        data: ContainerInput<T>,
        options: ContainerRunOptions<T, C>,
    ): Promise<T> {
        const scope = this.resolveRunScope(options);
        const state = createFoldState();

        const scheduled: {
            item: Mount<C>, 
            index: number, 
            outcome: Promise<MountOutcome> 
        }[] = [];

        for (let i = 0; i < this.items.length; i++) {
            options.signal?.throwIfAborted();

            const item = this.items[i];

            if (!this.isItemGroupIncluded(item, options.group)) {
                continue;
            }

            scheduled.push({
                item,
                index: i,
                outcome: this.ownRejection(runTwinAsync(this.mountStep(item, data, undefined, options, scope, false))),
            });
        }

        const outcomes = await Promise.all(scheduled.map((entry) => entry.outcome));

        // Sequential runs probe between every mount; the parallel variant can
        // only check once everything settled. Without this, validators that
        // ignore `ctx.signal` would let an aborted run resolve successfully.
        options.signal?.throwIfAborted();

        for (const [i, entry] of scheduled.entries()) {
            this.foldOutcome(state, outcomes[i], entry.item, entry.index, options);
        }

        options.signal?.throwIfAborted();

        return this.finalizeOutput(state.output, options, state.issues, state.errorCount, state.itemCount);
    }

    /**
     * Resolve one run's container-level settings once, before any mount.
     * The strict pre-flight throws here, before anything runs.
     */
    private resolveRunScope(options: ContainerRunOptions<T, C>): RunScope {
        const { pathsToInclude, pathsToExclude } = this.resolveContainerFilters(options);
        const pathsStrict = this.resolvePathsStrict(options);

        this.assertPathsStrict(pathsStrict, pathsToInclude, pathsToExclude, options.path);

        return {
            pathsToInclude, 
            pathsToExclude, 
            pathsStrict, 
        };
    }

    /**
     * Apply one mount's outcome. Both drivers call this in registration
     * order, so output keys, issue order and oneOf branch indices agree.
     */
    private foldOutcome(
        state: FoldState,
        outcome: MountOutcome,
        item: Mount<C>,
        index: number,
        options: ContainerRunOptions<T, C>,
    ): void {
        if (outcome.type === 'filtered') {
            return;
        }

        state.itemCount++;

        if (outcome.type === 'ok') {
            for (const [key, value] of outcome.entries) {
                state.output[key] = value;
            }

            return;
        }

        const branchStart = state.issues.length;

        this.collectExecutionFailure({
            error: outcome.error,
            item,
            value: outcome.value,
            keyParts: outcome.keyParts,
            pathRelative: outcome.pathRelative,
            issues: state.issues,
            signal: options.signal,
        });

        state.errorCount++;
        this.wrapBranchForOneOf(state.issues, branchStart, item, index);
    }

    /**
     * Resolve and run one mount, as a twin body. Never throws: every failure,
     * including one raised before dispatch (the value read, the optional
     * predicate), becomes a `fail` outcome attributed to the mount, so a
     * sibling's collected issues are never discarded. Structural throws are
     * re-raised by {@link Container.collectExecutionFailure} when folded.
     *
     * `output` is the sequential driver's accumulated output, consulted first
     * so a mount sees a previous mount's result for the same key; the
     * parallel driver passes `undefined` and reads `data` only.
     */
    private * mountStep(
        item: Mount<C>,
        data: ContainerInput<T>,
        output: Record<string, any> | undefined,
        options: ContainerRunOptions<T, C>,
        scope: RunScope,
        sync: boolean,
    ): TwinBody<MountOutcome> {
        const key = item.path;
        const plan = this.prepareMountKey(item, options, scope.pathsToInclude, scope.pathsToExclude);

        if (plan.filter.skip) {
            return { type: 'filtered' };
        }

        let value: unknown;

        try {
            if (key.length > 0) {
                value = output && hasOwnProperty(output, key) ?
                    output[key] :
                    getPathValue(data, key);
            } else {
                value = data;
            }

            const optional = this.resolveOptionalDirective(item, value, options);

            if (optional.skip) {
                return { type: 'ok', entries: optional.write ? [[key, optional.value]] : [] };
            }

            const ctx = this.buildValidatorContext(key, plan, value, data, options, sync);

            if (item.unit.kind === 'container') {
                const tmp = (yield* item.unit.invoke(
                    ctx,
                    this.buildChildRunOptions(options, key, plan, scope.pathsStrict),
                    `nested container at "${key || '<root>'}"`,
                )) as Record<string, any>;

                return {
                    type: 'ok',
                    entries: Object.entries(tmp).map(([tmpKey, tmpValue]) => [joinPathKey(key, tmpKey), tmpValue]),
                };
            }

            const snapshot: ResultCacheSnapshot = {
                value,
                context: options.context,
                group: options.group,
            };
            const cached = this.resolveCachedOutcome(item, key, snapshot, options.cache);

            if (cached) {
                if (cached.ok) {
                    return { type: 'ok', entries: [[key, cached.value]] };
                }

                // Replayed through the same fold so issue construction (path
                // prefixing, optional stamping) runs with the *current*
                // `keyParts`: the same container may be mounted under
                // different parents across runs.
                throw cached.error;
            }

            try {
                const result = yield* item.unit.invoke(ctx, {}, `validator at "${key || '<root>'}"`);

                this.writeCachedOutcome(item, key, snapshot, { ok: true, value: result }, options.cache, options.signal);

                return { type: 'ok', entries: [[key, result]] };
            } catch (e) {
                // Structural violations are not validation outcomes (the
                // validator graph is wrong, not the input), so they are never
                // remembered and replayed on a later hit.
                if (!isStructuralThrow(e, options.signal)) {
                    this.writeCachedOutcome(item, key, snapshot, { ok: false, error: e }, options.cache, options.signal);
                }

                throw e;
            }
        } catch (e) {
            return {
                type: 'fail',
                error: e,
                value,
                keyParts: plan.keyParts,
                pathRelative: plan.pathRelative,
            };
        }
    }

    /**
     * Claim ownership of a scheduled step's rejection. A step never rejects
     * by design, but `runParallel` only awaits after the whole scheduling
     * loop: an unexpected rejection in that window would otherwise be
     * unowned, and Node's default `--unhandled-rejections=throw` terminates
     * the process. The original promise is returned unchanged.
     */
    private ownRejection<P extends Promise<unknown>>(promise: P): P {
        promise.catch(() => { /* ownership only */ });

        return promise;
    }

    async safeRun(input: ContainerInput<T> = {}, options: ContainerRunOptions<T, C> = {}): Promise<Result<T>> {
        try {
            const data = await this.run(input, options);

            return { success: true, data };
        } catch (e) {
            return this.wrapSafeRunError(e, options);
        }
    }

    /**
     * Synchronous variant of {@link Container.run}. Use it for purely
     * synchronous validator graphs where the microtask overhead of `await`
     * per mount matters (e.g. driving a reactive UI without a `pending`
     * flicker on every keystroke).
     *
     * Each mounted validator's return value MUST NOT be a thenable, and every
     * nested container MUST implement `runSync`. Either violation throws
     * `RunSyncViolationError` (structural — distinct from validation
     * failures), so the diagnostic is surfaced verbatim rather than wrapped
     * into a `ValidupError`. The companion {@link Container.safeRunSync}
     * still rethrows these for the same reason.
     *
     * No `parallel` variant — synchronous graphs don't benefit from
     * concurrency, and `Promise.allSettled` is async by definition.
     *
     * Aborts surface the same way as {@link Container.run}: the
     * `signal.throwIfAborted()` check between mounts throws `signal.reason`,
     * and a mid-flight validator throw during an already-aborted run is
     * re-raised verbatim. Don't assume the thrown value is always
     * `signal.reason`.
     *
     * @throws ValidupError on validation failure.
     * @throws RunSyncViolationError when a validator returns a Promise or a
     *         nested container does not implement `runSync`.
     * @throws signal.reason when the abort check fires between mounts.
     * @throws (mid-flight validator error) when a validator throws during an
     *         already-aborted run.
     */
    runSync(
        data: ContainerInput<T> = {},
        options: ContainerRunOptions<T, C> = {},
    ): T {
        return runTwinSync(this.runBody(data, options, true));
    }

    safeRunSync(input: ContainerInput<T> = {}, options: ContainerRunOptions<T, C> = {}): Result<T> {
        try {
            const data = this.runSync(input, options);

            return { success: true, data };
        } catch (e) {
            return this.wrapSafeRunError(e, options);
        }
    }

    // ----------------------------------------------

    /**
     * Describe the container's **intended input** as a JSON Schema (draft
     * 2020-12): what a well-formed client should send. It describes what
     * each describable part declares and never invents a rule: anything that
     * cannot describe itself is `{}`. It can be stricter than the runtime (a
     * non-optional mount is `required` even if its validator accepts a
     * missing key; `optionalValue` skips do not widen the type) and looser
     * where a rule has no JSON Schema form.
     *
     * Mount selection mirrors `run()` without run options: the group filter
     * and the container-level `pathsToInclude` / `pathsToExclude` decide
     * which of this container's own top-level mounts appear. Keys
     * contributed by keyless child containers and nested remainders are not
     * narrowed (`run()` forwards the filter to them), so the schema can be
     * stricter there. Synchronous; never touches input data.
     *
     * A recursive container graph (`c.mount('children', arrayOf(c))`, or
     * containers mounting each other) is described through `$defs`: a
     * container re-entered while it is being described becomes a `$ref`, and
     * its schema moves into `$defs` under a generated name.
     */
    describe(options: DescribeOptions = {}): JSONSchema {
        const { pathsToInclude, pathsToExclude } = this.resolveContainerFilters({});
        const mounts = this.items.filter((item) => this.isItemGroupIncluded(item, options.group) &&
            !resolvePathFilter(pathsToInclude, pathsToExclude, item.path, item.unit.kind === 'container').skip);

        const { context, options: nested } = useDescribeContext(options);

        return describeContainer(context, this, options.group, () => describeMounts(mounts, nested, !!this.options.oneOf));
    }

    /**
     * Resolve everything a single `(mount, key)` pair needs before
     * dispatch: the split path parts, the absolute path handed to validators
     * and child containers, and the include/exclude verdict.
     *
     * Called by `mountStep` for both drivers. The mount's input
     * `value` is deliberately NOT read here — see {@link MountKeyPlan}.
     */
    private prepareMountKey(
        item: Mount<C>,
        options: ContainerRunOptions<T, C>,
        pathsToInclude: string[] | undefined,
        pathsToExclude: string[] | undefined,
    ): MountKeyPlan {
        const keyParts = item.segments;

        return {
            keyParts,
            pathRelative: keyParts.at(-1),
            pathAbsolute: [
                ...(options.path ? options.path : []),
                ...keyParts,
            ],
            filter: resolvePathFilter(
                pathsToInclude,
                pathsToExclude,
                item.path,
                item.unit.kind === 'container',
            ),
        };
    }

    /**
     * Resolve the optional gate and — when it fires — what (if anything) the
     * skipped key contributes to the output.
     *
     * `optional` is the gate ("may this mount be skipped?"); `optionalValue` is
     * the definition of absent, resolved mount → run → container. A predicate
     * `optional` wins over the atom vocabulary entirely.
     *
     * The write directive follows the same three layers, but keys off
     * `optionalAs` **presence** rather than its value — `{ optionalAs:
     * undefined }` at any layer is a deliberate "emit `undefined`". Only when
     * no layer declares `optionalAs` does the mount-level `optionalInclude`
     * fallback (copy the input through) apply.
     */
    private resolveOptionalDirective(
        item: Mount<C>,
        value: unknown,
        options: ContainerRunOptions<T, C>,
    ): OptionalDirective {
        const resolvedOptionalValue = item.options.optionalValue ??
            options.optionalValue ??
            this.options.optionalValue;
        const isOptional = typeof item.options.optional === 'function' ?
            item.options.optional(value) :
            item.options.optional &&
                isOptionalValue(value, resolvedOptionalValue);

        if (!isOptional) {
            return { skip: false, write: false };
        }

        let write = true;
        let writeValue: unknown;

        if (hasOwnProperty(item.options, 'optionalAs')) {
            writeValue = item.options.optionalAs;
        } else if (hasOwnProperty(options, 'optionalAs')) {
            writeValue = options.optionalAs;
        } else if (hasOwnProperty(this.options, 'optionalAs')) {
            writeValue = this.options.optionalAs;
        } else if (item.options.optionalInclude) {
            writeValue = value;
        } else {
            write = false;
        }

        return {
            skip: true,
            write,
            value: writeValue,
        };
    }

    /**
     * Re-resolve a mount's `optional` declaration for the `meta.optional`
     * stamp applied by {@link Container.collectExecutionFailure}.
     *
     * Split out from `resolveOptionalDirective` because the two calls answer
     * different questions at different times: the directive decides whether to
     * *run* the mount, this decides whether to *tag* the mount's issues. The
     * split is what lets this one contain a throw the gate cannot.
     *
     * A predicate that throws degrades to `false` (don't tag) rather than
     * propagating. This is load-bearing, not defensive: the caller is a
     * `catch` handler with no `try` above it inside the run loop, and the very
     * throw it is folding may be the predicate's own. Re-raising here escapes
     * the error path entirely, discarding **every issue collected so far** and
     * replacing them with one path-less item — so a mainstream idiom like
     * `optional: (v) => v.trim().length === 0` would, on the first absent
     * field, wipe out every other field's validation error.
     *
     * `false` is the conservative fallback: the mount's issues surface at full
     * severity instead of being downgraded to a warning by consumers such as
     * `@validup/vue`'s `getSeverity`. The predicate's failure is not swallowed
     * — it is already being folded into an issue by the caller.
     */
    private resolveOptionalStamp(item: Mount<C>, value: unknown): boolean {
        if (typeof item.options.optional === 'function') {
            try {
                return Boolean(item.options.optional(value));
            } catch {
                return false;
            }
        }

        return item.options.optional === true;
    }


    /**
     * Build the option bag forwarded into a nested container's `run` /
     * `runSync`. Single source of truth for what a child inherits, so a new
     * run option is threaded downward in one place instead of three.
     */
    private buildChildRunOptions(
        options: ContainerRunOptions<T, C>,
        key: string,
        plan: MountKeyPlan,
        pathsStrict: boolean,
    ): ContainerRunOptions<any, C> {
        return {
            ...inheritRunOptions(options, plan.pathAbsolute),
            // Narrowing only a direct mount gets: an element of `compose` /
            // `arrayOf` / `recordOf` has no mount key to narrow by.
            flat: true,
            pathsToInclude: plan.filter.pathsToInclude,
            pathsToExclude: plan.filter.pathsToExclude,
            // Not forwarded into keyless (`key === ''`) children: they share
            // the parent namespace and receive the filter list verbatim, so
            // strict there would throw for paths owned by the parent's own
            // sibling mounts. Keyless subtrees are a deliberate strict blind
            // spot.
            ...(pathsStrict && key.length > 0 ? { pathsStrict: true } : {}),
            defaults: resolveDefaults(options.defaults, key),
        };
    }

    /**
     * Build the context object handed to a mounted validator.
     */
    private buildValidatorContext(
        key: string,
        plan: MountKeyPlan,
        value: unknown,
        data: ContainerInput<T>,
        options: ContainerRunOptions<T, C>,
        sync: boolean,
    ): ValidatorContext<C> {
        return {
            key,
            path: plan.pathAbsolute,

            value,
            data: data as Record<string, any>,
            group: options.group,
            context: options.context as C,
            signal: options.signal,
            cache: options.cache,
            sync,
            ...(options.parallel ? { parallel: true } : {}),
            ...(typeof options.optionalValue !== 'undefined' ? { optionalValue: options.optionalValue } : {}),
            ...(hasOwnProperty(options, 'optionalAs') ? { optionalAs: options.optionalAs } : {}),
        };
    }

    /**
     * Lookup helper for the per-mount result cache.
     *
     * Returns `undefined` (forcing a real run) for any of:
     * - No `cache` supplied — caller didn't opt in.
     * - Mount isn't a validator — container mounts run their own
     *   inner loop, which consults the cache for their own mounts.
     * - Validator declared `sideEffect: true` — its result depends on
     *   inputs the snapshot doesn't capture (sibling fields, network,
     *   global state), so caching would be unsound.
     * - No prior entry stored for this `(mount, key)` pair.
     * - Stored snapshot's `value` / `context` / `group` don't all match
     *   the current invocation by `Object.is`.
     */
    private resolveCachedOutcome(
        item: Mount<C>,
        key: string,
        snapshot: ResultCacheSnapshot,
        cache: IResultCache | undefined,
    ): ResultCacheOutcome | undefined {
        if (
            !cache ||
            item.unit.kind !== 'validator' ||
            item.unit.sideEffect === true
        ) {
            return undefined;
        }

        const entry = cache.get(item, key);

        if (!entry) {
            return undefined;
        }

        if (
            Object.is(entry.snapshot.value, snapshot.value) &&
            Object.is(entry.snapshot.context, snapshot.context) &&
            Object.is(entry.snapshot.group, snapshot.group)
        ) {
            return entry.outcome;
        }

        return undefined;
    }

    /**
     * Store the outcome of a fresh validator invocation. No-ops in the
     * same cases `resolveCachedOutcome` returns `undefined` for, plus:
     *
     * - `signal.aborted` — the throw was caused by cancellation, not by
     *   a validation outcome we want to remember. Caching the abort
     *   would mean future replays surface "AbortError" as a fake
     *   validation issue every time the same snapshot is seen, even
     *   in fully-completed runs.
     *
     * `RunSyncViolationError`s are filtered out at the call site
     * (`runSync` only) because they're structural — the validator
     * graph is wrong, not the input.
     */
    private writeCachedOutcome(
        item: Mount<C>,
        key: string,
        snapshot: ResultCacheSnapshot,
        outcome: ResultCacheOutcome,
        cache: IResultCache | undefined,
        signal: AbortSignal | undefined,
    ): void {
        if (
            !cache ||
            item.unit.kind !== 'validator' ||
            item.unit.sideEffect === true ||
            signal?.aborted
        ) {
            return;
        }

        cache.set(item, key, { snapshot, outcome });
    }

    private resolveContainerFilters(options: ContainerRunOptions<T, C>): {
        pathsToInclude: string[] | undefined,
        pathsToExclude: string[] | undefined,
    } {
        let pathsToInclude: string[] | undefined;

        if (options.pathsToInclude) {
            pathsToInclude = options.pathsToInclude as string[];
        } else if (this.options.pathsToInclude) {
            pathsToInclude = this.options.pathsToInclude as string[];
        }

        let pathsToExclude: string[] | undefined;

        if (options.pathsToExclude) {
            pathsToExclude = options.pathsToExclude as string[];
        } else if (this.options.pathsToExclude) {
            pathsToExclude = this.options.pathsToExclude as string[];
        }

        return { pathsToInclude, pathsToExclude };
    }

    /**
     * Resolve the effective `pathsStrict` flag. Run-level wins over
     * container-level; unset anywhere is `false` (the silent, back-compatible
     * default).
     */
    private resolvePathsStrict(options: ContainerRunOptions<T, C>): boolean {
        return options.pathsStrict ?? this.options.pathsStrict ?? false;
    }

    /**
     * Structural pre-flight for `pathsStrict`. Verifies every resolved
     * `pathsToInclude` / `pathsToExclude` entry is satisfied by *this*
     * container — either an exact match against a mount key, or a
     * prefix descent into a container mount (whose child re-checks the
     * forwarded remainder, since `pathsStrict` threads downward). Anything
     * unmatched throws {@link PathsStrictViolationError} with absolute paths.
     *
     * No-ops unless strict is on AND at least one filter list is present, so
     * the overhead on the common (non-strict) path is a single `??` chain.
     *
     * Notes on the match rules (kept in lockstep with `resolvePathFilter`):
     * - Keyless container mounts share the parent namespace and receive the
     *   filter list verbatim, so a path could be owned by the keyless child
     *   OR by a keyed sibling here — the parent can't tell without recursing.
     *   To avoid false positives it treats every entry as satisfied when any
     *   keyless container is present, and `pathsStrict` is NOT forwarded into
     *   keyless children (that would throw for parent-sibling paths). Net:
     *   keyless subtrees are a strict blind spot ("out of scope" per the issue).
     * - Group filtering is intentionally ignored: a mount excluded from the
     *   active group still exists, so a path targeting it is not "stale".
     * - Each mount contributes its static key (`item.path`), the same one
     *   the run loop uses.
     */
    private assertPathsStrict(
        strict: boolean,
        pathsToInclude: string[] | undefined,
        pathsToExclude: string[] | undefined,
        parentPath: PropertyKey[] | undefined,
    ): void {
        if (!strict) {
            return;
        }

        const hasInclude = typeof pathsToInclude !== 'undefined' && pathsToInclude.length > 0;
        const hasExclude = typeof pathsToExclude !== 'undefined' && pathsToExclude.length > 0;

        if (!hasInclude && !hasExclude) {
            return;
        }

        const mountKeys: { key: string, isContainer: boolean }[] = [];
        let hasKeylessContainer = false;

        for (const item of this.items) {
            const key = item.path;
            const itemIsContainer = item.unit.kind === 'container';

            if (itemIsContainer && key.length === 0) {
                hasKeylessContainer = true;
            }

            mountKeys.push({ key, isContainer: itemIsContainer });
        }

        const isSatisfied = (path: string): boolean => {
            // A keyless container forwards the whole filter list verbatim, so
            // the remainder is strict-checked inside that child — treat every
            // entry as locally satisfied to avoid a false positive here.
            if (hasKeylessContainer) {
                return true;
            }

            for (const { key, isContainer } of mountKeys) {
                if (key.length === 0) {
                    continue;
                }

                const remainder = matchPathKey(path, key);

                if (remainder === '' || (isContainer && typeof remainder !== 'undefined')) {
                    return true;
                }
            }

            return false;
        };

        const toAbsolute = (path: string): string => {
            if (!parentPath || parentPath.length === 0) {
                return path;
            }

            return stringifyPath([...parentPath, ...pathToArray(path)]);
        };

        const unmatchedInclude = hasInclude ?
            pathsToInclude!.filter((path) => !isSatisfied(path)).map(toAbsolute) :
            [];
        const unmatchedExclude = hasExclude ?
            pathsToExclude!.filter((path) => !isSatisfied(path)).map(toAbsolute) :
            [];

        if (unmatchedInclude.length > 0 || unmatchedExclude.length > 0) {
            throw new PathsStrictViolationError({
                pathsToInclude: unmatchedInclude,
                pathsToExclude: unmatchedExclude,
            });
        }
    }

    /**
     * Translate a throw raised by one execution step (one validator or
     * nested-container invocation, from the surrounding `run` loop) into
     * accumulated issues and push them onto `context.issues`. Re-throws when
     * the run was aborted (signal-aware validators) so abort errors are not
     * mangled into validation issues.
     *
     * "Mount" is the *setup-time* verb (`container.mount(...)`); what failed
     * here is the *execution* of an already-mounted unit — hence the name.
     *
     * The context object captures everything the error path needs to know
     * about the failing step: the thrown value (`error`), the mount
     * descriptor (`item`), the current input (`value` — kept around so we
     * can re-evaluate predicate-optional declarations at error time), the
     * mount path (`keyParts` — used to prepend to nested `ValidupError`
     * issues) and the trailing segment (`pathRelative` — used when wrapping
     * multi-issue or container emissions into an `IssueGroup`). The
     * destination accumulator (`issues`) and the abort `signal` round out
     * what's needed to handle the failure.
     *
     * @modifies context.issues — appends one or more entries per call.
     */
    private collectExecutionFailure(context: ExecutionFailureContext<C>): void {
        const {
            error,
            item,
            value,
            keyParts,
            pathRelative,
            issues,
            signal,
        } = context;

        // Cancellation and structural graph violations are not validation
        // outcomes — surface them verbatim rather than burying them under a
        // generic "Property X is invalid". See {@link isStructuralThrow} for
        // why each of the three legs is carved out.
        if (isStructuralThrow(error, signal)) {
            throw error;
        }

        // Mounts whose `optional` declaration resolves truthy for the current
        // `value` stamp their own emissions with `meta.optional: true`, so
        // consumers (e.g. `@validup/vue`'s severity helper) can downgrade UX
        // gating for fields the schema permits to be blank.
        //
        // Resolution mirrors the run-loop check (e.g. lines 254-256):
        //
        // - `optional: true`  → tag
        // - `optional: false` → don't tag (matches runtime's truthy filter)
        // - `optional: (v) => boolean` → invoke the predicate with the
        //    current value and tag iff it returns truthy. The run loop
        //    normally only enters this error path when the predicate
        //    returned false (otherwise the validator would have been
        //    skipped), so this branch is usually "don't tag" — but the
        //    explicit re-evaluation keeps the code's intent self-evident
        //    and decouples it from that invariant. The one case where the
        //    predicate did NOT return false is when it *threw*, which is
        //    why the re-invocation is contained — see
        //    {@link Container.resolveOptionalStamp}.
        // - `optional: undefined` → don't tag
        //
        // Per the "no inheritance" decision: issues bubbled up unchanged from
        // a child Container's own `ValidupError` are NOT stamped here — the
        // child's own per-mount tagging is authoritative, and a leaf inside a
        // required-on-its-own-mount field stays unmarked even if its parent
        // mount was optional. This matches the "if you DO provide a role, the
        // role's required fields are still required" semantics.
        const isOptionalMount = this.resolveOptionalStamp(item, value);
        // Shallow stamp — only the top-level `issue.meta`. Used for the
        // wrapping `IssueGroup` we emit for container mounts (Option B: do
        // not propagate the parent's optional flag onto the bubbled-up child
        // leaves, which retain their own per-mount tagging) and for leaves
        // we construct directly via `defineIssueItem`.
        //
        // We reassign `issue.meta` to a FRESH object rather than mutating
        // the existing one. The top-level `issue` is always safe to mutate
        // here (it's a fresh object from `prefixIssuePath`'s shallow spread
        // or one of the `defineIssue*` factories), but the inner `meta`
        // object can be shared with the validator's original
        // `ValidupError.issues[i].meta` — mutating in place would leak
        // `optional: true` back into the validator's own (possibly cached
        // or replayed) error.
        const markOptional = <I extends Issue>(issue: I): I => {
            if (!isOptionalMount) {
                return issue;
            }

            issue.meta = { ...(issue.meta ?? {}), optional: true };

            return issue;
        };

        // Deep stamp — recurse into `IssueGroup.issues`. Used ONLY for
        // validator mounts (e.g. an integration adapter that threw
        // `ValidupError([defineIssueGroup({ issues: [...] })])`). Without
        // this, `flattenIssueItems` would pull out the inner leaves and miss
        // `meta.optional` on them. Not used for container mounts — see
        // Option B above. `source` is the un-prefixed twin of `issue`
        // (`prefixIssuePath` keeps the tree shape): a subtree a container
        // element of `arrayOf` / `recordOf` / `compose` raised keeps the container rule and
        // is left untouched.
        const markOptionalDeep = <I extends Issue>(issue: I, source: Issue): I => {
            if (!isOptionalMount || isContainerIssue(source)) {
                return issue;
            }

            markOptional(issue);

            if (issue.type === 'group' && source.type === 'group') {
                issue.issues = issue.issues.map((nested, index) => markOptionalDeep(nested, source.issues[index]));
            }

            return issue;
        };

        const childIssues: Issue[] = [];

        if (isValidupError(error)) {
            for (let i = 0; i < error.issues.length; i++) {
                const prefixed = prefixIssuePath(error.issues[i], keyParts);

                // Stamp only when a *validator* threw `ValidupError` directly
                // (e.g. an integration adapter like `@validup/zod` reshaping
                // a foreign error into validup issues). Deep so that a
                // validator returning a nested `IssueGroup` tags leaves too.
                // For child Container runs, leave the bubbled tree alone —
                // see comment above.
                childIssues.push(item.unit.kind === 'validator' ? markOptionalDeep(prefixed, error.issues[i]) : prefixed);
            }
        } else if (isError(error)) {
            childIssues.push(markOptional(defineIssueItem({
                path: keyParts,
                message: error.message,
            })));
        } else {
            // Non-`Error` throw (string, plain object, null, …). Without a
            // synthetic issue here, the run would still flag the mount as
            // failed but the resulting `ValidupError.issues` would not
            // mention the throw at all — caller sees "validation failed"
            // with no diagnostic. Surface the stringified value so the
            // failure is at least traceable.
            childIssues.push(markOptional(defineIssueItem({
                path: keyParts,
                message: typeof error === 'string' && error.length > 0 ? error : `Non-Error throw: ${String(error)}`,
            })));
        }

        if (pathRelative) {
            if (item.unit.kind === 'container' || childIssues.length > 1) {
                // The wrapping group is itself an emission of *this* mount —
                // stamp it (shallow) so a tree-walking consumer can read the
                // optional signal at the group level. The leaves inside
                // follow the "no inheritance" rule and stay untouched for
                // container mounts; for multi-leaf validator mounts, the
                // leaves were already stamped above.
                issues.push(markOptional(defineIssueGroup({
                    message: buildErrorMessageForAttribute(String(pathRelative)),
                    data: { name: String(pathRelative) },
                    path: keyParts,
                    issues: childIssues,
                })));
            } else {
                issues.push(...childIssues);
            }
        } else {
            issues.push(...childIssues);
        }
    }

    /**
     * For `oneOf` containers, wrap the issues produced by a single branch
     * (slice from `branchStart` to the end of `issues`) into one sub-group
     * so per-branch identity is preserved in the final aggregate. Non-oneOf
     * containers leave the issue list untouched — they don't need branch
     * partitioning.
     *
     * The wrapping group's `path` is `[]` (the branch wraps everything
     * inside it; per-leaf paths are unchanged); `data.branch` is the
     * mount index; and `data.name` (when set) is the mount path so
     * consumers can label "branch X failed" without recomputing the
     * registration order.
     */
    private wrapBranchForOneOf(
        issues: Issue[],
        branchStart: number,
        item: Mount<C>,
        branchIndex: number,
    ): void {
        if (!this.options.oneOf) {
            return;
        }

        const branchIssues = issues.splice(branchStart);
        const data: Record<string, unknown> = { branch: branchIndex };

        if (item.path) {
            data.name = item.path;
        }

        issues.push(defineIssueGroup({
            message: item.path ?
                `Branch "${item.path}" failed` :
                `Branch ${branchIndex} failed`,
            data,
            path: [],
            issues: branchIssues,
        }));
    }

    /**
     * Apply post-loop semantics: oneOf aggregation, error throw, defaults
     * fill, and flat-vs-nested output expansion.
     */
    private finalizeOutput(
        output: Record<string, any>,
        options: ContainerRunOptions<T, C>,
        issues: Issue[],
        errorCount: number,
        itemCount: number,
    ): T {
        if (this.options.oneOf) {
            // Guard against the "all branches filtered out" case (group /
            // pathsToInclude / pathsToExclude can leave itemCount === 0).
            // Without it, a oneOf container with nothing to run would throw
            // ONE_OF_FAILED with an empty issues list. Shared
            // `buildOneOfFailedGroup` keeps the ONE_OF_FAILED shape in
            // lockstep with compose's any-of path so consumers / i18n
            // catalogs only format one variant.
            if (itemCount > 0 && errorCount === itemCount) {
                throw new ValidupError([buildOneOfFailedGroup(issues, { path: options.path ? options.path : [] })]);
            }
        } else if (errorCount > 0) {
            throw new ValidupError(issues);
        }

        if (options.defaults) {
            const defaultKeys = Object.keys(options.defaults);

            for (const defaultKey of defaultKeys) {
                // Same identity as mount keys: `foo.1` fills `foo[1]`.
                const key = canonicalizePath(defaultKey);

                if (
                    !hasOwnProperty(output, key) ||
                    typeof output[key] === 'undefined'
                ) {
                    output[key] = (options.defaults as Record<string, any>)[defaultKey];
                }
            }
        }

        if (options.flat) {
            return output as T;
        }

        const temp: Record<string, any> = {};
        const keys = Object.keys(output);

        for (const key of keys) {
            setPathValue(temp, key, output[key]);
        }

        return temp as T;
    }

    private wrapSafeRunError(e: unknown, options: ContainerRunOptions<T, C>): Result<T> {
        // Cancellation and structural graph violations propagate instead of
        // being reshaped into a path-less `Result.failure` — the exact same
        // decision `collectExecutionFailure` makes. See
        // {@link isStructuralThrow} for the per-leg rationale.
        if (isStructuralThrow(e, options.signal)) {
            throw e;
        }

        // Identity passthrough — deliberately NOT routed through
        // `errorToIssues`. That helper spreads `issues` into a plain array,
        // and rebuilding a `ValidupError` around it would drop the subclass,
        // `cause`, and any custom property the thrower attached. `safeRun`
        // hands back the exact object `run` would have thrown.
        if (isValidupError(e)) {
            return { success: false, error: e };
        }

        // Everything else — an `Error`, or a raw `throw` of a string / plain
        // object / `null` — folds through the shared cascade at its defaults
        // (`code: VALUE_INVALID`, `path: []`), which reproduces every issue
        // *value* this site built by hand before, including the verbatim
        // non-empty-string case. One thing did change: `errorToIssues` passes
        // `code` inside the `defineIssueItem` payload rather than letting the
        // factory append it, so the key insertion order is now
        // `type, path, code, message` where this site emitted
        // `type, path, message, code`. Deep-equality is unaffected;
        // `JSON.stringify` bytes are not. That aligns this site with compose's
        // fold sites and leaves `collectExecutionFailure` — which still builds
        // its items by hand — as the odd one out.
        //
        // `path` is empty because the throw escaped the run loop before any
        // mount key was resolved; a *mounted* unit's failure never arrives
        // here (`collectExecutionFailure` folds that one, with the mount path
        // attached — though see its own note: a keyless mount also yields
        // `path: []`).
        //
        // The fold is not defensive-only: reaching it needs no `Container`
        // subclass. The per-mount value read sits outside the per-mount
        // `try`, so a throwing accessor or Proxy trap on the input lands
        // here — see `test/unit/safe-run-error.spec.ts`, which pins every
        // branch including the "non-empty string throw stays verbatim" case
        // and the never-empty `issues` guarantee.
        return { success: false, error: new ValidupError(errorToIssues(e)) };
    }

    private isItemGroupIncluded(
        item: Mount<C>,
        group?: string,
    ) : boolean {
        if (group === GroupKey.WILDCARD) {
            return true;
        }

        if (item.options.group) {
            if (Array.isArray(item.options.group)) {
                if (item.options.group.includes(GroupKey.WILDCARD)) {
                    return true;
                }

                if (group && item.options.group.includes(group)) {
                    return true;
                }
            } else if ((item.options.group === GroupKey.WILDCARD) || (item.options.group === group)) {
                return true;
            }

            return false;
        }

        return true;
    }


    protected initialize() : void {

    }
}
