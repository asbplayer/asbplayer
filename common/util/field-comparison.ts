/** Requires a comparator for every field, including optional fields. */
export type FieldComparators<T> = {
    [K in keyof T]-?: (a: T[K], b: T[K]) => boolean;
};

export function compareField<T, K extends keyof T>(key: K, a: T, b: T, comparators: FieldComparators<T>): boolean {
    return comparators[key](a[key], b[key]);
}

/**
 * Compares fields using the supplied table, independent of object key order.
 * Alternative comparators can accept differences such as presentation-only changes.
 */
export function fieldsEqual<T extends object>(
    a: T | undefined,
    b: T | undefined,
    comparators: FieldComparators<T>,
    alternativeComparators?: FieldComparators<T>
): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    for (const key in comparators) {
        const field = key as keyof T;
        if (
            !compareField(field, a, b, comparators) &&
            (!alternativeComparators || !compareField(field, a, b, alternativeComparators))
        ) {
            return false;
        }
    }
    return true;
}
