/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { describe, expect, it } from 'vitest';
import { nextTick, reactive } from 'vue';
import { Container, arrayOf } from 'validup';
import type { ValidatorFn } from 'validup';
import { getSeverity, useValidup } from '../../src';

const isNonEmptyString: ValidatorFn = (ctx) => {
    if (typeof ctx.value !== 'string' || ctx.value.length === 0) {
        throw new Error('Value must be a non-empty string');
    }

    return ctx.value;
};

async function flush() {
    await nextTick();
    await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
    });
    await nextTick();
}

describe('nested paths', () => {
    it('reads $model via dotted key', async () => {
        const container = new Container<{ user: { email: string } }>();
        const child = new Container<{ email: string }>();

        child.mount('email', isNonEmptyString);
        container.mount('user', child);

        const state = reactive({ user: { email: 'peter@example.com' } });
        const $v = useValidup(container, state);

        await flush();

        expect($v.fields.at('user.email').$model.value).toBe('peter@example.com');
    });

    it('writes $model via dotted key and creates intermediate objects', async () => {
        const container = new Container<{ address: { city: string } }>();
        const child = new Container<{ city: string }>();

        child.mount('city', isNonEmptyString);
        container.mount('address', child);

        const state = reactive({} as { address?: { city: string } });
        const $v = useValidup(container, state as { address: { city: string } });

        await flush();

        $v.fields.at('address.city').$model.value = 'Berlin';
        await flush();

        expect(state.address?.city).toBe('Berlin');
        expect($v.fields.at('address.city').$dirty.value).toBe(true);
    });

    it('supports bracket notation for array indices', async () => {
        const state = reactive({ tags: ['', ''] });
        const container = new Container<{ tags: string[] }>();
        const $v = useValidup(container, state);

        await flush();

        $v.fields.at('tags[0]').$model.value = 'urgent';
        await flush();

        expect(state.tags[0]).toBe('urgent');
        expect($v.fields.at('tags[0]').$dirty.value).toBe(true);
    });

    it('maps arrayOf() element issues onto per-element fields', async () => {
        const item = new Container<{ name: string }>();

        item.mount('name', isNonEmptyString);

        const container = new Container<{ items: { name: string }[] }>();

        container.mount('items', arrayOf(item));

        const state = reactive({ items: [{ name: 'a' }, { name: '' }] });
        const $v = useValidup(container, state);

        await flush();

        $v.fields.items.$touch();
        await flush();

        expect($v.fields.at('items.1.name').$errors.value.length).toBeGreaterThan(0);
        expect($v.fields.at('items[1].name').$errors.value.length).toBeGreaterThan(0);
        expect($v.fields.at('items.0.name').$errors.value).toHaveLength(0);
    });

    it('surfaces nested errors when an ancestor path is dirty', async () => {
        const container = new Container<{ address: { city: string } }>();
        const child = new Container<{ city: string }>();

        child.mount('city', isNonEmptyString);
        container.mount('address', child);

        const state = reactive({ address: { city: '' } });
        const $v = useValidup(container, state);

        await flush();

        // marking the parent dirty surfaces the descendant error
        $v.fields.address.$touch();
        await flush();

        expect($v.fields.at('address.city').$errors.value.length).toBeGreaterThan(0);
        expect($v.fields.address.$invalid.value).toBe(true);
    });

    it('treats descendant-only dirty paths correctly', async () => {
        const container = new Container<{ address: { city: string } }>();
        const child = new Container<{ city: string }>();

        child.mount('city', isNonEmptyString);
        container.mount('address', child);

        const state = reactive({ address: { city: '' } });
        const $v = useValidup(container, state);

        await flush();

        // touch only the leaf — sibling/parent fields should not auto-surface their own state
        $v.fields.at('address.city').$touch();
        await flush();

        expect($v.fields.at('address.city').$dirty.value).toBe(true);
        // parent reports invalid because it has descendant errors, but $dirty is the leaf-only state
        expect($v.fields.at('address.city').$errors.value.length).toBeGreaterThan(0);
    });

    it('surfaces required-mount issues across the whole form pre-touch', async () => {
        const container = new Container<{ user: { email: string }; tags: string[] }>();
        const userChild = new Container<{ email: string }>();

        userChild.mount('email', isNonEmptyString);
        container.mount('user', userChild);
        container.mount('tags[0]', isNonEmptyString);

        const state = reactive({ user: { email: '' }, tags: [''] });
        const $v = useValidup(container, state);

        await flush();

        // Both required-mount issues surface immediately — no $touch needed.
        // This is what lets the form render a warning hint on initial load
        // without the user having to engage with every field first.
        expect($v.$errors.value.some((i) => String(i.path[0]) === 'user')).toBe(true);
        expect($v.$errors.value.some((i) => String(i.path[0]) === 'tags')).toBe(true);
    });

    it('whole-form $errors honours prefix-dirty matching for optional-mount items', async () => {
        const container = new Container<{ user: { email: string }; tags: string[] }>();
        const userChild = new Container<{ email: string }>();

        // Pin `optionalValue` to UNDEFINED so the empty-string sentinel
        // below still trips the validator — the test needs an
        // optional-tagged issue to exist so it can assert prefix-dirty
        // filtering. Without the pin, `@validup/vue`'s default
        // (`['undefined', 'empty_string']`) would skip `''` outright.
        userChild.mount('email', { optional: true, optionalValue: 'undefined' }, isNonEmptyString);
        container.mount('user', userChild);
        container.mount('tags[0]', { optional: true, optionalValue: 'undefined' }, isNonEmptyString);

        // Empty strings do NOT satisfy `optionalValue: 'undefined'`, so each
        // mount runs and the required-string check fails — but with
        // `meta.optional: true` stamped, so the items only surface in
        // `$errors` once the path becomes dirty.
        const state = reactive({ user: { email: '' }, tags: [''] });
        const $v = useValidup(container, state);

        await flush();

        expect($v.$errors.value).toEqual([]);

        $v.fields.user.$touch();
        await flush();

        // user.* errors surface; tags[0] does not (different prefix)
        expect($v.$errors.value.some((i) => String(i.path[0]) === 'user')).toBe(true);
        expect($v.$errors.value.some((i) => String(i.path[0]) === 'tags')).toBe(false);
    });
    it('keeps a required field inside an optional arrayOf(container) visible pre-touch, like a direct container mount', async () => {
        const address = new Container<{ street: string }>();

        address.mount('street', isNonEmptyString);

        const container = new Container<{ address: { street: string }, addresses: { street: string }[] }>();

        container.mount('address', { optional: true }, address);
        container.mount('addresses', { optional: true }, arrayOf(address));

        const state = reactive({ address: {}, addresses: [{}] });
        const $v = useValidup(container, state as any);

        await flush();

        const direct = $v.fields.at('address.street');
        const element = $v.fields.at('addresses.0.street');

        // Required inside the element container: surfaces before any touch.
        expect(direct.$errors.value.length).toBeGreaterThan(0);
        expect(element.$errors.value.length).toBeGreaterThan(0);
        expect(getSeverity(element)).toBe(getSeverity(direct));

        element.$touch();
        direct.$touch();
        await flush();

        expect(getSeverity(direct)).toBe('error');
        expect(getSeverity(element)).toBe('error');
    });
});
