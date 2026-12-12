/**
 * An immutable string-keyed map for custom field values. Uses a native `Map` so
 * field names like `constructor`, `toString`, and `__proto__` never collide
 * with `Object.prototype` members. Convert to a plain record only at
 * serialization boundaries.
 */
export class FieldMap<V = string> {
    private constructor(private readonly data: ReadonlyMap<string, V>) {}

    static empty<V = string>(): FieldMap<V> {
        return new FieldMap(new Map());
    }

    static fromRecord<V = string>(record: Readonly<Record<string, V>> | null | undefined): FieldMap<V> {
        return new FieldMap(new Map(record === undefined || record === null ? [] : Object.entries(record)));
    }

    static fromEntries<V = string>(entries: Iterable<readonly [string, V]>): FieldMap<V> {
        return new FieldMap(new Map(entries));
    }

    get(name: string): V | undefined {
        return this.data.get(name);
    }

    has(name: string): boolean {
        return this.data.has(name);
    }

    get size(): number {
        return this.data.size;
    }

    entries(): IterableIterator<[string, V]> {
        return this.data.entries();
    }

    keys(): IterableIterator<string> {
        return this.data.keys();
    }

    values(): IterableIterator<V> {
        return this.data.values();
    }

    with(name: string, value: V): FieldMap<V> {
        const next = new Map(this.data);
        next.set(name, value);

        return new FieldMap(next);
    }

    without(name: string): FieldMap<V> {
        if (!this.data.has(name)) return this;

        const next = new Map(this.data);
        next.delete(name);

        return new FieldMap(next);
    }

    filter(predicate: (value: V, name: string) => boolean): FieldMap<V> {
        const entries = [...this.data.entries()].filter(([name, value]) => predicate(value, name));

        return entries.length === this.data.size ? this : new FieldMap(new Map(entries));
    }

    toRecord(): Record<string, V> {
        return Object.fromEntries(this.data);
    }

    toJSON(): Record<string, V> {
        return this.toRecord();
    }
}
