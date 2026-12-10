# Run Modes

`Container` exposes five entry points. They share the same options, mount semantics, and issue-handling, but differ in how they execute the mounts.

| Method                  | Returns                | Concurrency  | On per-mount throw                | When to pick                          |
|-------------------------|------------------------|--------------|-----------------------------------|---------------------------------------|
| `run(data, opts)`       | `Promise<T>`           | sequential   | collects, throws `ValidupError`   | default; most use cases               |
| `runSync(data, opts)`   | `T`                    | sequential   | collects, throws `ValidupError`   | reactive UIs that must not flicker pending |
| `run(.. parallel: true)`| `Promise<T>`           | parallel     | collects, throws `ValidupError`   | many independent async validators     |
| `safeRun(data, opts)`   | `Promise<Result<T>>`   | sequential   | returns `{ success: false, error }` | branch-on-result instead of try/catch |
| `safeRunSync(data, opts)`| `Result<T>`           | sequential   | returns `{ success: false, error }` | sync, branch-on-result                |

`Result<T> = { success: true; data: T } | { success: false; error: ValidupError }`.

## Sequential `run()`

The default. Walks mounts in registration order, awaits each one, and reads `value` from `output[key]` if a previous mount on the same path already wrote to it. This makes **sanitize-then-validate** chains work:

```typescript
container.mount('name', sanitizeName); // returns trimmed string
container.mount('name', isString);     // sees the trimmed value
```

## `runSync()`

Literally the same loop without `await`: `run()`, `runSync()` and `run({ parallel: true })` are drivers over **one** shared mount step, not separate implementations. Every mount option (groups, `optional` / `optionalValue` / `optionalAs`, path filters, `defaults`, `pathsStrict`, `cache`) resolves identically in all three, and `run()` / `runSync()` share the sequential sibling chain-read above, so a sync run cannot silently drift from its async twin.

Validators can tell the two apart through `ctx.sync`, which is `true` under `runSync()` / `safeRunSync()` (nested containers and `compose` elements included) and `false` under `run()`, `safeRun()` and `parallel: true`.

Two things differ, both structural: validator return values must not be thenable, and nested containers must implement `runSync`. Violations throw a `RunSyncViolationError` (use the duck-type guard `isRunSyncViolation`); these are **not** folded into the issue list, because they mean the caller can't use sync mode against this graph at all.

```typescript
const out = container.runSync(input); // throws on async validator
```

Pick this when you're driving a reactive UI and an `await` flicker would cause the form to show "pending" between every keystroke. The Vue composable in `@validup/vue` schedules with `safeRun()` (async) and uses `signal` for cancellation; sync mode is for cases where you control the validator graph end-to-end.

## Parallel `run({ parallel: true })`

Starts every mount at once, waits until all of them settled, then merges their results in mount-registration order: output keys, issue order and `oneOf` branch indices are the same as in a sequential run, regardless of which validator finishes first.

```typescript
await container.run(input, { parallel: true });
```

**Trade-off:** parallel mode reads `value` from the input data only; it does **not** read sibling output. Sanitize-then-validate chains (where one mount transforms a value the next mount reads) only work in sequential mode.

The flag is inherited by nested containers, including containers reached through `compose`, `arrayOf` and `recordOf`, and validators see it as `ctx.parallel`.

Use parallel mode when:

- Most or all validators are independent async I/O (DB lookups, HTTP fan-out).
- You don't have any sanitize-then-validate chains on shared paths.

## Lazy and computed inputs

Reading the input is part of running a mount: the value is read from `data` at the mount path, then the optional gate sees it. If any of that throws (an ORM entity with a deferred relation, a class instance with a computed getter, a reactive proxy), the throw is folded into an issue **on that mount's path**, exactly like a validator failure:

```typescript
const container = new Container<any>();
container.mount('email', isEmail);
container.mount('profile', loadProfile);

await container.safeRun({
    email: 'not-an-email',
    get profile() { throw new Error('relation not loaded'); },
});
// → issues: [{ path: ['email'], … }, { path: ['profile'], message: 'relation not loaded', … }]
```

Both mounts report. The failing read does not cancel the run or discard what the other mounts already found, and this holds identically in `run`, `runSync` and `parallel: true`.

## Safe variants

`safeRun()` and `safeRunSync()` wrap their non-safe siblings:

```typescript
const result = await container.safeRun(input);
if (result.success) {
    handle(result.data);
} else {
    showErrors(result.error.issues);
}
```

Abort errors and `RunSyncViolationError`s are **not** wrapped: they propagate verbatim, since they're not validation outcomes. You'll still see them as a normal throw out of `safeRun`/`safeRunSync`.

## `cache`

Every run variant accepts an optional `cache?: IResultCache`. When provided, non-side-effect validator mounts whose `(value, context, group)` snapshot matches a prior invocation are skipped: their cached outcome is replayed instead of calling the validator again. Useful for forms with slow async validators, especially under `@validup/vue` where per-keystroke runs would otherwise re-invoke every mount.

```typescript
import { ResultCache } from 'validup';

const cache = new ResultCache();
await container.run(data, { cache });
await container.run(data, { cache }); // pure mounts skipped
```

See [Caching](/guide/caching) for the snapshot semantics, the `sideEffect` opt-out, and lifecycle patterns.

## `flat: true`

By default the output is **expanded** from dotted keys back into a nested object. Pass `flat: true` to keep the dotted-key map (used internally for nested-container plumbing, occasionally useful at the boundary):

```typescript
const c = new Container<{ user: { name: string } }>();
c.mount('user.name', isString);

await c.run({ user: { name: 'Peter' } }, { flat: true });
// → { 'user.name': 'Peter' }
```
