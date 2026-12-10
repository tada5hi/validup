/*
 * Copyright (c) 2026.
 * Author Peter Placzek (tada5hi)
 * For the full copyright and license information,
 * view the LICENSE file that was distributed with this source code.
 */

import { Container } from '../container';
import type {
    ContainerOptions,
    MountOptions,
    MountTarget,
} from '../container/types';
import type { IBuilder } from './types';

type Step<C> = {
    key: string,
    options: MountOptions,
    target: MountTarget<C>,
};

export class Builder<T extends Record<string, any>, C> implements IBuilder<T, C> {
    private readonly options: ContainerOptions<any>;

    private readonly steps: ReadonlyArray<Step<C>>;

    constructor(options: ContainerOptions<any>, steps: ReadonlyArray<Step<C>>) {
        this.options = options;
        this.steps = steps;
    }

    mount(key: string, ...rest: unknown[]): IBuilder<any, C> {
        let options: MountOptions = {};
        let target: MountTarget<C>;

        if (rest.length === 1) {
            target = rest[0] as MountTarget<C>;
        } else {
            options = rest[0] as MountOptions;
            target = rest[1] as MountTarget<C>;
        }

        return new Builder<any, C>(this.options, [...this.steps, {
            key, 
            options, 
            target, 
        }]);
    }

    oneOf(): IBuilder<T, C> {
        return new Builder<T, C>(
            { ...this.options, oneOf: true },
            this.steps,
        );
    }

    pathsToInclude(...paths: (keyof T & string)[]): IBuilder<T, C> {
        return new Builder<T, C>(
            {
                ...this.options,
                pathsToInclude: [
                    ...((this.options.pathsToInclude as string[]) ?? []),
                    ...paths,
                ] as ContainerOptions<any>['pathsToInclude'],
            },
            this.steps,
        );
    }

    pathsToExclude(...paths: (keyof T & string)[]): IBuilder<T, C> {
        return new Builder<T, C>(
            {
                ...this.options,
                pathsToExclude: [
                    ...((this.options.pathsToExclude as string[]) ?? []),
                    ...paths,
                ] as ContainerOptions<any>['pathsToExclude'],
            },
            this.steps,
        );
    }

    pathsStrict(strict = true): IBuilder<T, C> {
        return new Builder<T, C>(
            { ...this.options, pathsStrict: strict },
            this.steps,
        );
    }

    build(): Container<T, C> {
        const container = new Container<T, C>(this.options as ContainerOptions<T>);

        for (const step of this.steps) {
            container.mount(step.key, step.options, step.target as any);
        }

        return container;
    }
}

/**
 * Entry point for the compile-time-typed schema builder. The accumulator
 * starts at `{}` and grows as `.mount(...)` calls are chained;
 * `.build()` returns a `Container<T, C>` whose `run()` reflects the
 * accumulated shape.
 *
 * Pass the context type as the generic parameter to flow it through nested
 * builders and validator factories: `defineSchema<MyContext>()`.
 */
export function defineSchema<C = unknown>(): IBuilder<{}, C> {
    return new Builder<{}, C>({}, []);
}
