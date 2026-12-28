# Concepts Overview

validup's model has three nouns (**Container**, **Validator**, **Issue**) and one verb: `Container.run(data)`. Everything else (groups, optional values, path filtering, oneOf aggregation, run modes) is a knob on top of those three.

## Container

The `Container<T, C>` class is a registry of **mounts**. A mount pairs:

- An optional `path` (a string; supports dotted and bracketed syntax).
- An optional `MountOptions` (`group`, `optional`, `optionalValue`, `optionalInclude`).
- A target (`MountTarget`): a `ValidatorFn`, a `Validator` (from `defineValidator`, `compose`, an adapter, ...), a nested `IContainer` or a `defineSchema()` builder.

```typescript
const c = new Container<{ name: string; tags: string[] }>();
c.mount('name', isString());
c.mount('tags', isTags);
c.mount(other);            // mount nested container at root
```

`new Container<T, C>(options?)` accepts `{ oneOf, pathsToInclude, pathsToExclude }`.

## Validator

```typescript
type ValidatorContext<C = unknown> = {
    key: string;            // mount key inside the current container
    path: PropertyKey[];    // global mount path including parent containers
    value: unknown;         // the value to validate
    data: Record<string, any>; // input of the current container
    group?: string;
    env: C;             // caller-supplied context; flows into nested containers unchanged
    signal?: AbortSignal;   // run-level cancellation signal
    sync?: boolean;         // true under runSync / safeRunSync, false otherwise
    optionalValue?: OptionalValue | OptionalValue[]; // run-level optionalValue, when set
    optionalAs?: unknown;   // run-level optionalAs, own property only when set
    parallel?: boolean;     // true under run({ parallel: true })
    valueFreeMessages?: boolean; // true under run({ valueFreeMessages: true })
};

type ValidatorFn<C = unknown, Out = unknown> =
    (ctx: ValidatorContext<C>) => Out | Promise<Out>;
```

A `ValidatorFn` either returns the (optionally transformed) value or throws. Any thrown `Error` becomes an `IssueItem`; a thrown `ValidupError` contributes its `.issues` re-pathed under the parent. Both generics default to `unknown`, so call sites that don't care about typed context or typed output compile unchanged. The optional second generic `Out` lets the [Builder API](/guide/builder) accumulate per-field types from validators that declare their return type.

## Issue

```typescript
type Issue = IssueItem | IssueGroup;

interface IssueItem {
    type: 'item';
    code: IssueCode | (string & {}); // VALUE_INVALID by default
    path: PropertyKey[];
    message: string;
    received?: unknown;
    expected?: unknown;
    data?: Record<string, unknown>;
    meta?: Record<string, unknown>;
}

interface IssueGroup {
    type: 'group';
    code?: IssueCode | (string & {}); // e.g. ONE_OF_FAILED
    path: PropertyKey[];
    message: string;
    issues: Issue[]; // recursive
    data?: Record<string, unknown>;
    meta?: Record<string, unknown>;
}
```

Always construct issues via the factories `defineIssueItem` / `defineIssueGroup`; they set `type` correctly and provide sensible defaults.

## The verb

| Method            | Returns           | Purpose                                                   |
|-------------------|-------------------|-----------------------------------------------------------|
| `run(data, opts)` | `Promise<T>`      | Sequential. Throws `ValidupError` on failure.             |
| `runSync(data, opts)` | `T`           | Synchronous. Throws if any validator returns a Promise.   |
| `run(data, { parallel: true })` | `Promise<T>` | Starts every mount at once, then merges the results in registration order. |
| `safeRun(data, opts)` | `Promise<Result<T>>` | Discriminated success/failure result.                |
| `safeRunSync(data, opts)` | `Result<T>` | Sync version of `safeRun`.                            |

See [Run Modes](/guide/run-modes) for the trade-offs.

## Where to next

- [Container](/guide/container): mount semantics, registration order, nested containers.
- [Collections](/guide/collections): `arrayOf()` / `recordOf()` for array elements and record values.
- [Builder API](/guide/builder): `defineSchema()`, the opt-in compile-time-typed wrapper around `Container`.
- [Validator](/guide/validator): context fields, transforms, lazy schemas.
- [Issues & Errors](/guide/issues): structured failures, `formatIssue`, `flattenIssueItems`.
- [Groups](/guide/groups): `create` / `update` / custom groups from one container, and `withGroup()` to pin a nested target's group.
- [Optional Values](/guide/optional): `undefined`, `null`, falsy, and predicate-based skip rules.
- [Path Filtering](/guide/path-filtering): `pathsToInclude` / `pathsToExclude`.
- [One-Of](/guide/one-of): branch validation, i.e. succeed if any mount passes.
- [Describe](/guide/describe): a JSON Schema of the container's intended input.
- [Run Modes](/guide/run-modes): sequential, parallel, sync.
- [Cancellation](/guide/cancellation): `AbortSignal` propagation.
- [Migrating to 3.0](/guide/migration-3): every breaking change since 2.x, with before/after snippets.
