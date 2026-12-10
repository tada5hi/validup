/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import { Container, resolveDefaults } from '../../src';

/**
 * `resolveDefaults` slices a parent `defaults` map for one nested container
 * mount. Consulted by the run loops through
 * `Container.buildChildRunOptions`; asserted here at its own edge.
 */
describe('resolveDefaults', () => {
    it('should return undefined when no defaults are supplied', () => {
        expect(resolveDefaults(undefined, 'address')).toBeUndefined();
    });

    it('should forward the whole map for a keyless mount', () => {
        const defaults = { 'a.b': 1, c: 2 };

        expect(resolveDefaults(defaults, '')).toEqual(defaults);
    });

    it('should strip the mount prefix from matching entries', () => {
        expect(resolveDefaults({ 'address.zip': '10115', name: 'Peter' }, 'address'))
            .toEqual({ zip: '10115' });
    });

    it('should keep deeper paths intact below the stripped prefix', () => {
        expect(resolveDefaults({ 'address.geo.lat': 52 }, 'address'))
            .toEqual({ 'geo.lat': 52 });
    });

    it('should skip an exact-key match — the parent fills that in post-loop', () => {
        expect(resolveDefaults({ address: {} }, 'address')).toBeUndefined();
    });

    it('should return undefined when nothing targets the mount', () => {
        expect(resolveDefaults({ name: 'Peter' }, 'address')).toBeUndefined();
    });

    it('should not treat a shared name prefix as a match', () => {
        expect(resolveDefaults({ 'addressLine.zip': 1 }, 'address')).toBeUndefined();
    });

    it('should preserve an undefined default value while reporting a match', () => {
        expect(resolveDefaults({ 'address.zip': undefined }, 'address'))
            .toEqual({ zip: undefined });
    });
});

describe('defaults and mount path identity', () => {
    const passthrough = (ctx: { value: unknown }) => ctx.value;

    it('does not let a dotted-index default overwrite a populated canonical key', async () => {
        for (const [mountPath, defaultKey] of [['foo.1', 'foo.1'], ['foo.1', 'foo[1]'], ['foo[1]', 'foo.1']]) {
            const container = new Container();

            container.mount(mountPath, passthrough);

            const options = { defaults: { [defaultKey]: 'fallback' } };

            await expect(container.run({ foo: ['a', 'b'] }, { ...options, flat: true })).resolves.toEqual({ 'foo[1]': 'b' });
            expect(container.runSync({ foo: ['a', 'b'] }, { ...options, flat: true })).toEqual({ 'foo[1]': 'b' });

            const nested = await container.run({ foo: ['a', 'b'] }, options);

            expect(JSON.parse(JSON.stringify(nested))).toEqual({ foo: [null, 'b'] });
            expect(JSON.parse(JSON.stringify(container.runSync({ foo: ['a', 'b'] }, options)))).toEqual({ foo: [null, 'b'] });
        }
    });

    it('still backfills a genuinely missing value under the canonical key', async () => {
        const container = new Container();

        container.mount('foo.1', { optional: true }, passthrough);

        await expect(container.run({ foo: ['a'] }, { flat: true, defaults: { 'foo.1': 'fallback' } }))
            .resolves.toEqual({ 'foo[1]': 'fallback' });
    });

    it('keeps the leading-zero record key distinct', async () => {
        const container = new Container();

        container.mount('codes.01', passthrough);

        await expect(container.run({ codes: { '01': 'x' } }, { flat: true, defaults: { 'codes.01': 'fallback' } }))
            .resolves.toEqual({ 'codes.01': 'x' });
    });

    it('keeps an escaped segment next to a leading-zero key', async () => {
        const container = new Container();
        const output = await container.run({}, { defaults: { [String.raw`obj.\[0].01`]: 'x' } });

        expect(JSON.parse(JSON.stringify(output))).toEqual({ obj: { '[0]': { '01': 'x' } } });
    });

    it('forwards a child default of either spelling into a child container', async () => {
        const child = new Container();

        child.mount('bar', { optional: true }, passthrough);

        for (const mountPath of ['foo.0', 'foo[0]']) {
            for (const defaultKey of ['foo.0.bar', 'foo[0].bar']) {
                const container = new Container();

                container.mount(mountPath, child);

                const options = { defaults: { [defaultKey]: 'fallback' } };

                await expect(container.run({ foo: [{ bar: 'set' }] }, { ...options, flat: true }))
                    .resolves.toEqual({ 'foo[0].bar': 'set' });
                await expect(container.run({ foo: [{}] }, { ...options, flat: true }))
                    .resolves.toEqual({ 'foo[0].bar': 'fallback' });
                expect(container.runSync({ foo: [{}] }, { ...options, flat: true }))
                    .toEqual({ 'foo[0].bar': 'fallback' });
            }
        }
    });

    it('resolveDefaults matches either spelling of the mount key', () => {
        expect(resolveDefaults({ 'foo.0.bar': 1 }, 'foo[0]')).toEqual({ bar: 1 });
        expect(resolveDefaults({ 'foo[0].bar': 1 }, 'foo[0]')).toEqual({ bar: 1 });
    });
});
