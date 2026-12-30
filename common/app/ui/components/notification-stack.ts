export interface Stack<T> {
    id: number;
    value: T;
}

export type NotificationSeverity = 'error' | 'warning' | 'info' | 'success';

export const defaultNotificationAutoHideDurationMs: Readonly<Record<NotificationSeverity, number | null>> = {
    info: 3000,
    success: 3000,
    warning: 5000,
    error: null,
};

export const prepend = <T>(items: Stack<T>[], item: Stack<T>): Stack<T>[] => [item, ...items];

export const remove = <T>(items: Stack<T>[], id: number): Stack<T>[] => items.filter((item) => item.id !== id);

export const update = <T>(items: Stack<T>[], id: number, updater: (item: T) => T): Stack<T>[] => {
    return [...items].map((item) => (item.id === id ? { id: item.id, value: updater(item.value) } : item));
};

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
