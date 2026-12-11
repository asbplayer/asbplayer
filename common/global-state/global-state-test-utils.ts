import type { GlobalState, GlobalStateProvider } from '@project/common/global-state';
import { initialGlobalState } from '@project/common/global-state';

export class InMemoryGlobalStateProvider implements GlobalStateProvider {
    state: GlobalState;
    private readonly listeners = new Set<(state: Partial<GlobalState>) => void>();
    private deferredGet?: Promise<void>;

    constructor(initial?: Partial<GlobalState>) {
        this.state = {
            ...initialGlobalState,
            ...initial,
        };
    }

    delayGetsUntil(promise: Promise<void>) {
        this.deferredGet = promise;
    }

    async getAll() {
        await this.deferredGet;
        return this.state;
    }

    async get<K extends keyof GlobalState>(keys: K[]) {
        await this.deferredGet;
        const result = {} as Pick<GlobalState, K>;
        for (const key of keys) {
            result[key] = this.state[key];
        }
        return result;
    }

    async set(partial: Partial<GlobalState>) {
        this.state = { ...this.state, ...partial };
        for (const listener of this.listeners) {
            listener(partial);
        }
    }

    onUpdated(callback: (state: Partial<GlobalState>) => void) {
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }

    async updateWithLocking<K extends keyof GlobalState>(key: K, mutate: (state: GlobalState[K]) => boolean) {
        const copy = JSON.parse(JSON.stringify(this.state[key])) as GlobalState[K];
        if (mutate(copy)) {
            await this.set({ [key]: copy });
        }
    }
}
