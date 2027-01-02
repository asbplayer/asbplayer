export interface NotificationStackItem<T> {
    readonly id: number;
    readonly revision: number;
    readonly key?: string;
    readonly value: T;
}

export interface NotificationStackEvictionPolicy<T> {
    readonly maxVisible: number;
    readonly isExempt?: (value: T) => boolean;
    readonly preferEvict?: (value: T) => boolean;
}

export interface NotificationStackOptions<T> {
    readonly keyOf?: (value: T) => string | undefined;
    readonly eviction?: NotificationStackEvictionPolicy<T>;
}

export interface NotificationStackPushResult<T> {
    readonly stack: NotificationStack<T>;
    readonly replaced: readonly T[];
    readonly evicted: readonly T[];
}

export interface NotificationStackRemoveResult<T> {
    readonly stack: NotificationStack<T>;
    readonly removed?: T;
}

/**
 * Keeps unkeyed items and retains only the latest occurrence of each keyed item at its first position.
 */
export function deduplicateByKey<T>(items: readonly T[], keyOf: (item: T) => string | undefined): T[] {
    const deduplicated: T[] = [];
    const indexesByKey = new Map<string, number>();

    for (const item of items) {
        const key = keyOf(item);
        if (key === undefined) {
            deduplicated.push(item);
            continue;
        }

        const existingIndex = indexesByKey.get(key);
        if (existingIndex === undefined) {
            indexesByKey.set(key, deduplicated.length);
            deduplicated.push(item);
        } else {
            deduplicated[existingIndex] = item;
        }
    }

    return deduplicated;
}

const defaultKeyOf = (): undefined => undefined;

/**
 * Immutable newest-first notification stack supporting keyed updates, optional cap eviction,
 * and stable item IDs for UI reconciliation.
 */
export class NotificationStack<T> {
    private constructor(
        readonly items: readonly NotificationStackItem<T>[],
        private readonly nextId: number,
        private readonly options: NotificationStackOptions<T>
    ) {}

    static empty<T>(options: NotificationStackOptions<T> = {}): NotificationStack<T> {
        return new NotificationStack([], 0, options);
    }

    static from<T>(values: readonly T[], options: NotificationStackOptions<T> = {}): NotificationStack<T> {
        return NotificationStack.empty(options).pushAll(values).stack;
    }

    get isEmpty(): boolean {
        return this.items.length === 0;
    }

    values(): T[] {
        return this.items.map((item) => item.value);
    }

    findByKey(key: string): NotificationStackItem<T> | undefined {
        return this.items.find((item) => item.key === key);
    }

    push(value: T): NotificationStackPushResult<T> {
        return this.pushAll([value]);
    }

    /**
     * Prepends incoming notifications while removing older entries with matching keys. A keyed
     * notification that remains at the same index updates in place to preserve its item ID
     * while bumping its revision. When an eviction policy is configured, older non-exempt
     * entries are evicted to stay within `maxVisible`.
     */
    pushAll(values: readonly T[]): NotificationStackPushResult<T> {
        if (values.length === 0) {
            return { stack: this, replaced: [], evicted: [] };
        }

        const keyOf = this.options.keyOf ?? defaultKeyOf;
        const deduplicated = deduplicateByKey(values, keyOf);
        const incomingKeys = new Set(
            deduplicated.map((value) => keyOf(value)).filter((key): key is string => key !== undefined)
        );

        let nextId = this.nextId;
        const updatedIds = new Set<number>();
        const replaced: T[] = [];

        const added: NotificationStackItem<T>[] = deduplicated.map((value, index) => {
            const key = keyOf(value);
            const current = this.items[index];

            if (current !== undefined && key !== undefined && current.key === key) {
                updatedIds.add(current.id);
                replaced.push(current.value);
                return { id: current.id, revision: nextId++, key, value };
            }

            const id = nextId++;
            return { id, revision: id, key, value };
        });

        const retained: NotificationStackItem<T>[] = [];
        for (const item of this.items) {
            if (updatedIds.has(item.id)) continue;
            if (item.key !== undefined && incomingKeys.has(item.key)) {
                replaced.push(item.value);
                continue;
            }
            retained.push(item);
        }

        const merged = [...added, ...retained];
        const evicted: T[] = [];
        const eviction = this.options.eviction;

        if (eviction !== undefined) {
            const protectedItems = new Set(added);
            while (merged.length > eviction.maxVisible) {
                const evictIndex = this.findEvictIndex(merged, protectedItems, eviction);
                if (evictIndex < 0) break;

                const [removed] = merged.splice(evictIndex, 1);
                if (removed) evicted.push(removed.value);
            }
        }

        return {
            stack: new NotificationStack(merged, nextId, this.options),
            replaced,
            evicted,
        };
    }

    updateById(id: number, updater: (value: T) => T): NotificationStack<T> {
        let changed = false;
        const nextItems = this.items.map((item) => {
            if (item.id !== id) return item;
            changed = true;
            return { ...item, value: updater(item.value) };
        });
        return changed ? new NotificationStack(nextItems, this.nextId, this.options) : this;
    }

    removeById(id: number): NotificationStackRemoveResult<T> {
        const index = this.items.findIndex((item) => item.id === id);
        if (index < 0) return { stack: this };

        const removed = this.items[index].value;
        const nextItems = [...this.items.slice(0, index), ...this.items.slice(index + 1)];
        return { stack: new NotificationStack(nextItems, this.nextId, this.options), removed };
    }

    removeByKey(key: string): NotificationStackRemoveResult<T> {
        const index = this.items.findIndex((item) => item.key === key);
        if (index < 0) return { stack: this };

        const removed = this.items[index].value;
        const nextItems = [...this.items.slice(0, index), ...this.items.slice(index + 1)];
        return { stack: new NotificationStack(nextItems, this.nextId, this.options), removed };
    }

    clear(): NotificationStack<T> {
        if (this.items.length === 0) return this;
        return new NotificationStack([], this.nextId, this.options);
    }

    private findEvictIndex(
        items: readonly NotificationStackItem<T>[],
        protectedItems: ReadonlySet<NotificationStackItem<T>>,
        eviction: NotificationStackEvictionPolicy<T>
    ): number {
        let fallbackIndex = -1;

        for (let index = items.length - 1; index >= 0; --index) {
            const candidate = items[index];
            if (protectedItems.has(candidate) || eviction.isExempt?.(candidate.value)) {
                continue;
            }
            if (!eviction.preferEvict || eviction.preferEvict(candidate.value)) {
                return index;
            }
            if (fallbackIndex < 0) {
                fallbackIndex = index;
            }
        }

        return fallbackIndex;
    }
}
