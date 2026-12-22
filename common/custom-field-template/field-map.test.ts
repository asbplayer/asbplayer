import { describe, expect, it } from 'vitest';
import { FieldMap } from '@project/common/custom-field-template/field-map';

describe('FieldMap', () => {
    it('treats undefined and null records as empty', () => {
        expect(FieldMap.fromRecord(undefined).size).toBe(0);
        expect(FieldMap.fromRecord(null).size).toBe(0);
    });

    it('treats prototype-named keys as ordinary entries', () => {
        const map = FieldMap.fromRecord(
            Object.fromEntries([
                ['constructor', 'manual'],
                ['toString', 'rendered'],
                ['__proto__', 'override'],
            ])
        );

        expect(map.size).toBe(3);
        expect(map.get('constructor')).toBe('manual');
        expect(map.get('toString')).toBe('rendered');
        expect(map.get('__proto__')).toBe('override');
        expect(map.has('valueOf')).toBe(false);
        expect(map.get('valueOf')).toBeUndefined();
    });

    it('returns the same instance when nothing changes', () => {
        const map = FieldMap.fromRecord({ Hint: 'one', Note: 'two' });

        expect(map.without('missing')).toBe(map);
        expect(map.filter(() => true)).toBe(map);

        const filtered = map.filter((_, name) => name === 'Hint');
        expect(filtered).not.toBe(map);
        expect(filtered.toRecord()).toEqual({ Hint: 'one' });
    });

    it('creates a new instance for with and without', () => {
        const map = FieldMap.fromRecord({ Hint: 'one' });

        const added = map.with('constructor', 'two');
        expect(added).not.toBe(map);
        expect(map.has('constructor')).toBe(false);
        expect(added.has('constructor')).toBe(true);

        const removed = added.without('constructor');
        expect(removed).not.toBe(added);
        expect(removed.has('constructor')).toBe(false);
        expect(added.has('constructor')).toBe(true);
    });

    it('round-trips an own __proto__ key through a plain record', () => {
        const map = FieldMap.fromRecord(Object.fromEntries([['__proto__', 'value']]));
        const record = map.toRecord();

        expect(record).toEqual(Object.fromEntries([['__proto__', 'value']]));
        expect(Object.hasOwn(record, '__proto__')).toBe(true);
        expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
    });

    it('serializes through toJSON', () => {
        expect(JSON.parse(JSON.stringify(FieldMap.fromRecord({ Hint: 'one' })))).toEqual({ Hint: 'one' });
    });

    it('preserves an own __proto__ key when serialized to JSON', () => {
        const map = FieldMap.fromRecord(Object.fromEntries([['__proto__', 'value']]));

        expect(Object.hasOwn(JSON.parse(JSON.stringify(map)), '__proto__')).toBe(true);
    });
});
