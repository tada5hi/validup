/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import {
    describe,
    expect,
    it,
    vi,
} from 'vitest';
import type { ValidatorContext } from '../../src';
import {
    Container,
    ResultCache,
    arrayOf,
    compose,
    defineSchema,
    defineValidator,
    isContainer,
    isValidator,
    recordOf,
    withGroup,
} from '../../src';
import { stringValidatorSync } from '../data';
import { expectRunFailureParity, expectRunParity } from '../helpers/parity';

type Role = { name?: string, secret?: string };

/**
 * `name` runs in every group, `secret` only as 'provisioning'.
 */
function createRoleContainer() {
    const role = new Container<Role>();

    role.mount('name', stringValidatorSync);
    role.mount('secret', { group: 'provisioning' }, stringValidatorSync);

    return role;
}

const groupOf = (ctx: ValidatorContext) => ctx.group ?? null;

describe('withGroup', () => {
    describe('validator target', () => {
        it('runs a bare function under the fixed group, whatever the run group is', async () => {
            const container = new Container<{ a: unknown }>();

            container.mount('a', withGroup(groupOf, 'fixed'));

            expect(await container.run({ a: 1 })).toEqual({ a: 'fixed' });
            expect(await container.run({ a: 1 }, { group: 'create' })).toEqual({ a: 'fixed' });
            expect(container.runSync({ a: 1 }, { group: '*' })).toEqual({ a: 'fixed' });
        });

        it('returns a Validator without sideEffect or describe for a bare function', () => {
            const wrapped = withGroup(groupOf, 'fixed');

            expect(isValidator(wrapped)).toBe(true);
            expect(isContainer(wrapped)).toBe(false);
            expect('sideEffect' in wrapped).toBe(false);
            expect('describe' in wrapped).toBe(false);
        });

        it('keeps sideEffect and describe of a Validator, describing under the fixed group', () => {
            const describeFn = vi.fn((options: { group?: string }) => ({ type: 'string', title: options.group }));
            const wrapped = withGroup(defineValidator({
                sideEffect: true,
                run: groupOf,
                describe: describeFn,
            }), 'fixed');

            expect(wrapped.sideEffect).toBe(true);
            expect(wrapped.describe?.({ group: 'other' })).toEqual({ type: 'string', title: 'fixed' });
            expect(wrapped.describe?.({})).toEqual({ type: 'string', title: 'fixed' });
        });

        it('keeps an explicit sideEffect: false', () => {
            expect(withGroup(defineValidator({ sideEffect: false, run: groupOf }), 'fixed').sideEffect).toBe(false);
        });

        it('calls run and describe on the wrapped validator object', async () => {
            class Stateful {
                suffix = '!';

                run(ctx: ValidatorContext) {
                    return `${ctx.group}${this.suffix}`;
                }

                describe() {
                    return { title: this.suffix };
                }
            }

            const wrapped = withGroup(new Stateful(), 'fixed');

            expect(await wrapped.run({ value: 1 } as ValidatorContext)).toEqual('fixed!');
            expect(wrapped.describe?.({})).toEqual({ title: '!' });
        });

        it('passes the rest of the context through unchanged', async () => {
            const seen: ValidatorContext<{ id: number }>[] = [];
            const container = new Container<{ a: string }, { id: number }>();

            container.mount('a', withGroup((ctx: ValidatorContext<{ id: number }>) => {
                seen.push(ctx);

                return ctx.value;
            }, 'fixed'));

            await container.run({ a: 'x' }, { group: 'create', env: { id: 7 } });

            expect(seen[0]).toMatchObject({
                key: 'a',
                path: ['a'],
                value: 'x',
                group: 'fixed',
                env: { id: 7 },
            });
        });

        it('lets the innermost wrapper win', async () => {
            const container = new Container<{ a: unknown }>();

            container.mount('a', withGroup(withGroup(groupOf, 'inner'), 'outer'));

            expect(await container.run({ a: 1 }, { group: 'create' })).toEqual({ a: 'inner' });
        });
    });

    describe('container target', () => {
        it('returns a container, so it is mounted as one', () => {
            const wrapped = withGroup(createRoleContainer(), 'provisioning');

            expect(isContainer(wrapped)).toBe(true);

            const parent = new Container<{ role: Role }>();

            parent.mount('role', wrapped);

            expect((parent as any).items[0].unit.type).toBe('container');
        });

        it('selects the mounts of the fixed group, whatever the run group is', async () => {
            const parent = new Container<{ role: Role }>();

            parent.mount('role', withGroup(createRoleContainer(), 'provisioning'));

            const input = { role: { name: 'admin', secret: 's3cret' } };

            expect(await expectRunParity(parent, input)).toEqual(input);
            expect(await expectRunParity(parent, input, { group: 'create' })).toEqual(input);
        });

        it('without the wrapper the run group decides (control)', async () => {
            const parent = new Container<{ role: Role }>();

            parent.mount('role', createRoleContainer());

            expect(await parent.run({ role: { name: 'admin', secret: 's3cret' } }, { group: 'create' }))
                .toEqual({ role: { name: 'admin' } });
        });

        it('reports failures of the fixed group with absolute paths in every run mode', async () => {
            const parent = new Container<{ role: Role }>();

            parent.mount('role', withGroup(createRoleContainer(), 'provisioning'));

            const issues = await expectRunFailureParity(parent, { role: { name: 'admin', secret: 5 as any } }, { group: 'create' });

            expect(JSON.stringify(issues)).toContain('["role","secret"]');
        });

        it('combines with the mount group filter: the filter reads the run group', async () => {
            const parent = new Container<{ role: Role }>();

            parent.mount('role', { group: 'create' }, withGroup(createRoleContainer(), 'provisioning'));

            const input = { role: { name: 'admin', secret: 's3cret' } };

            expect(await expectRunParity(parent, input, { group: 'create' })).toEqual(input);
            expect(await expectRunParity(parent, input, { group: 'provisioning' })).toEqual({});
            expect(await expectRunParity(parent, input)).toEqual({});
        });

        it('spreads the output of a keyless mount', async () => {
            const parent = new Container<Role>();

            parent.mount(withGroup(createRoleContainer(), 'provisioning'));

            expect(await expectRunParity(parent, { name: 'admin', secret: 's3cret' }, { group: 'create' }))
                .toEqual({ name: 'admin', secret: 's3cret' });
        });

        it('still receives the path filter the parent forwards', async () => {
            const parent = new Container<{ role: Role }>();

            parent.mount('role', withGroup(createRoleContainer(), 'provisioning'));

            const output = await expectRunParity(
                parent,
                { role: { name: 'admin', secret: 's3cret' } },
                { pathsToInclude: ['role.secret'], pathsStrict: true },
            );

            expect(output).toEqual({ role: { secret: 's3cret' } });
        });

        it('accepts a builder', async () => {
            const builder = defineSchema()
                .mount('name', stringValidatorSync)
                .mount('secret', { group: 'provisioning' }, stringValidatorSync);

            const parent = new Container<{ role: Role }>();

            parent.mount('role', withGroup(builder, 'provisioning'));

            expect(await parent.run({ role: { name: 'admin', secret: 's3cret' } }, { group: 'create' }))
                .toEqual({ role: { name: 'admin', secret: 's3cret' } });
        });

        it('works standalone through run, safeRun, runSync and safeRunSync', async () => {
            const wrapped = withGroup(createRoleContainer(), 'provisioning');
            const input = { name: 'admin', secret: 's3cret' };

            expect(await wrapped.run(input, { group: 'create' })).toEqual(input);
            expect(await wrapped.safeRun(input)).toEqual({ success: true, data: input });
            expect(wrapped.runSync?.(input, { group: 'create' })).toEqual(input);
            expect(wrapped.safeRunSync?.(input)).toEqual({ success: true, data: input });
        });

        it('passes every other run option through, in all four entry points', async () => {
            const seen: unknown[] = [];
            const inner = new Container<{ a: string, b?: string }, { id: number }>();

            inner.mount('a', (ctx) => {
                seen.push([ctx.group, ctx.env, ctx.path]);

                return ctx.value;
            });

            const wrapped = withGroup(inner, 'fixed');
            const options = {
                group: 'create',
                env: { id: 7 },
                path: ['outer'],
                defaults: { b: 'fallback' },
            };
            const expected = { a: 'x', b: 'fallback' };

            expect(await wrapped.run({ a: 'x' }, options)).toEqual(expected);
            expect(await wrapped.safeRun({ a: 'x' }, options)).toEqual({ success: true, data: expected });
            expect(wrapped.runSync?.({ a: 'x' }, options)).toEqual(expected);
            expect(wrapped.safeRunSync?.({ a: 'x' }, options)).toEqual({ success: true, data: expected });

            expect(seen).toEqual(Array.from({ length: 4 }, () => ['fixed', { id: 7 }, ['outer', 'a']]));
        });

        it('lets the innermost wrapper win', async () => {
            const wrapped = withGroup(withGroup(createRoleContainer(), 'provisioning'), 'create');

            expect(await wrapped.run({ name: 'admin', secret: 's3cret' }))
                .toEqual({ name: 'admin', secret: 's3cret' });
        });

        it('exposes runSync, safeRunSync and describe only when the target has them', () => {
            const minimal = {
                run: async () => ({}),
                safeRun: async () => ({ success: true as const, data: {} }),
            };
            const wrapped = withGroup(minimal, 'fixed');

            expect('runSync' in wrapped).toBe(false);
            expect('safeRunSync' in wrapped).toBe(false);
            expect('describe' in wrapped).toBe(false);

            const parent = new Container<{ child: Record<string, any> }>();

            parent.mount('child', wrapped);

            expect(() => parent.runSync({ child: {} })).toThrow(/does not implement runSync/);
        });
    });

    describe('inside helpers', () => {
        it('arrayOf runs every element under the fixed group', async () => {
            const parent = new Container<{ roles: Role[] }>();

            parent.mount('roles', { optional: true }, arrayOf(withGroup(createRoleContainer(), 'provisioning')));

            const input = { roles: [{ name: 'a', secret: 'x' }, { name: 'b', secret: 'y' }] };

            expect(await expectRunParity(parent, input)).toEqual(input);
            expect(await expectRunParity(parent, input, { group: 'create' })).toEqual(input);
        });

        it('arrayOf re-paths element failures of the fixed group', async () => {
            const parent = new Container<{ roles: Role[] }>();

            parent.mount('roles', arrayOf(withGroup(createRoleContainer(), 'provisioning')));

            const issues = await expectRunFailureParity(
                parent,
                { roles: [{ name: 'a', secret: 'x' }, { name: 'b', secret: 5 as any }] },
                { group: 'create' },
            );

            expect(JSON.stringify(issues)).toContain('["roles",1,"secret"]');
        });

        it('recordOf runs every value under the fixed group', async () => {
            const parent = new Container<{ roles: Record<string, Role> }>();

            parent.mount('roles', recordOf(withGroup(createRoleContainer(), 'provisioning')));

            const input = { roles: { admin: { name: 'a', secret: 'x' } } };

            expect(await expectRunParity(parent, input, { group: 'create' })).toEqual(input);
        });

        it('compose pins the group of one element only', async () => {
            const seen: (string | null)[] = [];
            const record = (ctx: ValidatorContext) => {
                seen.push(groupOf(ctx));

                return ctx.value;
            };

            const parent = new Container<{ a: string }>();

            parent.mount('a', compose([record, withGroup(record, 'fixed')]));

            await parent.run({ a: 'x' }, { group: 'create' });

            expect(seen).toEqual(['create', 'fixed']);
        });
    });

    describe('describe', () => {
        it('describes the mounts of the fixed group', () => {
            const parent = new Container<{ role: Role }>();

            parent.mount('role', withGroup(createRoleContainer(), 'provisioning'));

            const schema = parent.describe({ group: 'create' }) as any;

            expect(Object.keys(schema.properties.role.properties)).toEqual(['name', 'secret']);
        });

        it.each([undefined, 'create', 'fixed'])(
            'stays in the document of the outer describe call for a recursive graph (outer group %s)',
            (group) => {
                const node = new Container<{ name: string, children: unknown[] }>();

                node.mount('name', stringValidatorSync);
                node.mount('children', { optional: true }, arrayOf(withGroup(node, 'fixed')));

                const schema = node.describe({ group }) as any;
                const refs = Array.from(
                    JSON.stringify(schema).matchAll(/"\$ref":"#\/\$defs\/([^"]+)"/g),
                    (match) => match[1],
                );

                expect(refs.length).toBeGreaterThan(0);

                // Every reference resolves inside this one document.
                for (const ref of refs) {
                    expect(Object.keys(schema.$defs)).toContain(ref);
                }
            },
        );
    });

    describe('result cache', () => {
        it('replays a wrapped validator while the run group is unchanged', async () => {
            const run = vi.fn(groupOf);
            const container = new Container<{ a: unknown }>();

            container.mount('a', withGroup(run, 'fixed'));

            const cache = new ResultCache();

            expect(await container.run({ a: 1 }, { cache, group: 'x' })).toEqual({ a: 'fixed' });
            expect(await container.run({ a: 1 }, { cache, group: 'x' })).toEqual({ a: 'fixed' });
            expect(run).toHaveBeenCalledTimes(1);
        });

        it('never replays the verdict of one group for another when one container is reached under two', async () => {
            const child = new Container<{ a?: unknown }>();

            child.mount('a', { group: 'strict' }, stringValidatorSync);

            const parent = new Container<{ a?: unknown }>();

            parent.mount(child);
            parent.mount(withGroup(child, 'strict'));

            const cache = new ResultCache();

            for (let i = 0; i < 2; i++) {
                const result = await parent.safeRun({ a: 5 }, { cache });

                expect(result.success).toBe(false);
            }

            expect(await parent.run({ a: 'ok' }, { cache })).toEqual({ a: 'ok' });
        });
    });

    describe('arguments', () => {
        it('rejects a target that cannot be mounted', () => {
            expect(() => withGroup({} as any, 'fixed')).toThrow(TypeError);
            expect(() => withGroup({} as any, 'fixed')).toThrow(/withGroup: target/);
        });

        it('rejects a group that is not a non-empty string', () => {
            expect(() => withGroup(groupOf, undefined as any)).toThrow('withGroup: group must be a non-empty string.');
            expect(() => withGroup(groupOf, ['a'] as any)).toThrow(TypeError);
            expect(() => withGroup(groupOf, '')).toThrow(TypeError);
        });
    });
});
