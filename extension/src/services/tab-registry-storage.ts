import type { StorageArea } from '@project/extension/src/services/extension-settings-storage';

export type TabRegistryStorage = Pick<StorageArea, 'get' | 'set'>;

/**
 * Keeps each key in memory after the first load and writes through on set.
 * Only correct when this instance is the only writer of the keys it caches, which is why
 * only the background page should use it.
 *
 * Values are cloned in and out, like the real storage areas do, so callers changing an object
 * they read or wrote never alter the cache without calling set.
 */
export class CachingStorageArea implements TabRegistryStorage {
    private readonly _storage: TabRegistryStorage;
    private readonly _values = new Map<string, Promise<unknown>>();

    constructor(storage: TabRegistryStorage) {
        this._storage = storage;
    }

    async get(keys?: string | string[] | { [key: string]: any } | null): Promise<{ [key: string]: any }> {
        if (typeof keys !== 'string' && !Array.isArray(keys)) {
            // Not cached. TabRegistry only reads single keys.
            return this._storage.get(keys);
        }

        const keyList = typeof keys === 'string' ? [keys] : keys;
        const loaded = await Promise.all(keyList.map((key) => this._load(key)));
        const result: { [key: string]: any } = {};
        keyList.forEach((key, i) => {
            if (loaded[i] !== undefined) {
                result[key] = structuredClone(loaded[i]);
            }
        });
        return result;
    }

    async set(items: { [key: string]: any }): Promise<void> {
        // Publish before awaiting so that a load still in flight cannot replace a newer value.
        const pending = Object.entries(items).map(([key, value]) => {
            const entry = Promise.resolve(structuredClone(value));
            this._values.set(key, entry);
            return [key, entry] as const;
        });

        try {
            await this._storage.set(items);
        } catch (e) {
            this._forget(pending);
            throw e;
        }
    }

    private _load(key: string): Promise<unknown> {
        const cached = this._values.get(key);

        if (cached !== undefined) {
            return cached;
        }

        const entry = this._storage.get(key).then((result) => structuredClone(result[key]));
        this._values.set(key, entry);
        entry.catch(() => this._forget([[key, entry]]));
        return entry;
    }

    // Drops entries unless a newer load or write has replaced them, so the next read goes back to storage.
    private _forget(entries: readonly (readonly [string, Promise<unknown>])[]) {
        for (const [key, entry] of entries) {
            if (this._values.get(key) === entry) {
                this._values.delete(key);
            }
        }
    }
}

/**
 * Reads pass through. Writes are ignored without error: only the background page writes tab registry state.
 * Other pages still run TabRegistry's own cleanup (tab removal listeners, stale side panel pruning), which
 * the background does too, so ignoring those writes loses nothing, while throwing would break reads
 * such as asbplayerInstances() that prune as a side effect.
 */
export class ReadOnlyStorageArea implements TabRegistryStorage {
    private readonly _storage: TabRegistryStorage;

    constructor(storage: TabRegistryStorage) {
        this._storage = storage;
    }

    get(keys?: string | string[] | { [key: string]: any } | null): Promise<{ [key: string]: any }> {
        return this._storage.get(keys);
    }

    readonly set: TabRegistryStorage['set'] = async () => {};
}
