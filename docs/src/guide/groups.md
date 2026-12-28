# Groups

`group` lets you run **different validations on the same container** depending on what the call is doing. The classic case: `create` requires a password, `update` doesn't.

## Mount-time `group`

```typescript
const user = new Container<{ name: string; email: string; password: string }>();

user.mount('name',     isString());
user.mount('email',    isEmail);
user.mount('password', { group: ['create'] }, isStrongPassword);
```

A mount with `group` only runs when:

- `options.group` matches one of the mount's groups, **or**
- the mount's group includes `'*'` (wildcard), **or**
- the run was started with `group: '*'` (wildcard at the run level forces every mount to run).

Mounts with **no `group` declared** run for every group, including the default (no group) call.

## Run-time `group`

```typescript
await user.run(input, { group: 'create' });
// → name, email, password all run

await user.run(input, { group: 'update' });
// → name, email run; password is skipped

await user.run(input);
// → name, email run; password is skipped (no group ⇢ no match)

await user.run(input, { group: '*' });
// → every mount runs regardless of declared group
```

## Multiple groups per mount

```typescript
user.mount('twoFactorCode', { group: ['create', 'verify'] }, isCode);
```

The mount runs when the active `group` is `'create'` **or** `'verify'`.

## Combining with paths

Groups and paths are independent: both filters must let the mount through. A common pattern is an `update` group that explicitly **omits** required fields by not registering them under that group:

```typescript
class UserContainer extends Container<{ name: string; email: string; password: string }> {
    protected initialize() {
        // Required for both create and update
        this.mount('name',  isString());
        this.mount('email', isEmail);

        // Required only for create
        this.mount('password', { group: ['create'] }, isStrongPassword);

        // Optional patch fields, only on update
        this.mount('avatarUrl', { group: ['update'], optional: true }, isUrl);
    }
}
```

## Wildcard semantics

| Combination                          | Behavior                                                      |
|--------------------------------------|---------------------------------------------------------------|
| Mount has no `group`                 | Runs for every group (including no group)                     |
| Mount group `['create']`             | Runs only when run group is `'create'` (or `'*'`)             |
| Mount group `['*']`                  | Runs for every group                                          |
| Run group `'*'`                      | Forces every mount to run, ignoring its declared group        |
| Run group `undefined`                | Only mounts without a group declaration run                   |

## Running a target under a fixed group: `withGroup`

A nested target (a child container, the elements of [`arrayOf`](/guide/collections), a [`compose`](/guide/validator#composing-validators-compose) element) runs under the group of the parent's run. When a target must always run under one group, wrap it in `withGroup(target, group)`:

```typescript
import { Container, arrayOf, withGroup } from 'validup';

class RootContainer extends Container<{ roles: Role[]; settings: Settings }> {
    protected initialize() {
        this.mount('roles', { optional: true }, arrayOf(withGroup(roleContainer, 'provisioning')));
        this.mount('settings', withGroup(settingsContainer, 'provisioning'));
    }
}

await new RootContainer().run(input);                      // both targets run as 'provisioning'
await new RootContainer().run(input, { group: 'create' }); // still 'provisioning'
```

The two `group` settings answer different questions:

| Setting                        | Question it answers                                      |
|--------------------------------|----------------------------------------------------------|
| `mount(key, { group }, target)` | Is this mount active for the group of the run?           |
| `withGroup(target, group)`     | Under which group does the target run, once it is active? |

They combine: `mount('role', { group: 'create' }, withGroup(role, 'provisioning'))` is skipped unless the run group is `'create'` (or `'*'`), and then runs `role` as `'provisioning'`.

`withGroup` accepts anything a mount accepts and returns the same kind:

- A container or a [builder](/guide/builder) becomes a container. It is a [Standard Schema](/integrations/standard-schema#a-container-as-a-standard-schema) that runs under the fixed group, and it is still mounted as a container, so a keyless mount spreads its output and [path filters](/guide/path-filtering) reach its mounts. Every run option except `group` passes through unchanged.
- A `Validator` or a bare function becomes a `Validator` whose `ctx.group` is the fixed group. `sideEffect` and `describe` are kept.

[`describe()`](/guide/describe) uses the fixed group as well, so the schema lists the mounts that actually run. When wrappers are nested, the innermost group reaches the target. The group is a single non-empty string (anything else throws a `TypeError`); pass `'*'` to run every mount of the target. Pinning a target to "no group" is not supported.

A [result cache](/guide/caching) stays correct for a wrapped target, but can miss more often: see [Caching](/guide/caching#fixed-groups-withgroup).
