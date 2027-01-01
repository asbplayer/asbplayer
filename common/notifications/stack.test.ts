import { describe, expect, it } from 'vitest';
import { deduplicateByKey, NotificationStack } from '@project/common/notifications';

interface Item {
    key?: string;
    label: string;
    exempt?: boolean;
    transient?: boolean;
}

describe('deduplicateByKey', () => {
    it('keeps unkeyed items and retains the latest occurrence of each key at its first position', () => {
        const result = deduplicateByKey<Item>(
            [
                { key: 'a', label: 'a1' },
                { label: 'u1' },
                { key: 'b', label: 'b1' },
                { key: 'a', label: 'a2' },
                { label: 'u2' },
            ],
            (item) => item.key
        );

        expect(result).toEqual([
            { key: 'a', label: 'a2' },
            { label: 'u1' },
            { key: 'b', label: 'b1' },
            { label: 'u2' },
        ]);
    });
});

describe('NotificationStack', () => {
    it('places newer notifications before older notifications and removes by id or key', () => {
        let stack = NotificationStack.empty<Item>({ keyOf: (item) => item.key });
        stack = stack.push({ key: 'older', label: 'older' }).stack;
        stack = stack.push({ key: 'newer', label: 'newer' }).stack;

        expect(stack.values().map((item) => item.label)).toEqual(['newer', 'older']);

        const removedById = stack.removeById(stack.items[0].id);
        expect(removedById.removed?.label).toBe('newer');
        expect(removedById.stack.values().map((item) => item.label)).toEqual(['older']);

        const removedByKey = stack.removeByKey('older');
        expect(removedByKey.removed?.label).toBe('older');
        expect(removedByKey.stack.values().map((item) => item.label)).toEqual(['newer']);
    });

    it('updates a keyed entry in place when it stays at the same position and bumps its revision', () => {
        const initial = NotificationStack.from<Item>(
            [{ key: 'rate', label: '2.0' }, { key: 'offset', label: '+100ms' }, { label: 'Repeat' }],
            { keyOf: (item) => item.key }
        );
        const firstId = initial.items[0].id;
        const firstRev = initial.items[0].revision;
        const secondId = initial.items[1].id;

        const { stack, replaced } = initial.pushAll([
            { key: 'rate', label: '1.0' },
            { key: 'offset', label: '+200ms' },
        ]);

        expect(stack.values().map((item) => item.label)).toEqual(['1.0', '+200ms', 'Repeat']);
        expect(stack.items[0].id).toBe(firstId);
        expect(stack.items[0].revision).toBeGreaterThan(firstRev);
        expect(stack.items[1].id).toBe(secondId);
        expect(replaced.map((item) => item.label)).toEqual(['2.0', '+100ms']);
    });

    it('moves a keyed entry to the top with a new id when it is not already at that position', () => {
        const initial = NotificationStack.from<Item>([{ label: 'Repeat' }, { key: 'rate', label: '2.0' }], {
            keyOf: (item) => item.key,
        });
        const oldRateId = initial.items[1].id;
        const repeatId = initial.items[0].id;

        const { stack, replaced } = initial.push({ key: 'rate', label: '1.0' });

        expect(stack.values().map((item) => item.label)).toEqual(['1.0', 'Repeat']);
        expect(stack.items[0].id).not.toBe(oldRateId);
        expect(stack.items[1].id).toBe(repeatId);
        expect(replaced.map((item) => item.label)).toEqual(['2.0']);
    });

    it('updates values by id without mutating previous stack snapshots', () => {
        const initial = NotificationStack.from<Item>([{ key: 'a', label: 'open' }], { keyOf: (item) => item.key });
        const updated = initial.updateById(initial.items[0].id, (item) => ({ ...item, label: 'closing' }));

        expect(initial.values()[0].label).toBe('open');
        expect(updated.values()[0].label).toBe('closing');
        expect(updated.items[0].id).toBe(initial.items[0].id);
        expect(updated.items[0].revision).toBe(initial.items[0].revision);
    });

    it('evicts oldest preferred non-exempt entries before persistent entries when capped', () => {
        let stack = NotificationStack.empty<Item>({
            keyOf: (item) => item.key,
            eviction: {
                maxVisible: 3,
                isExempt: (item) => item.exempt === true,
                preferEvict: (item) => item.transient === true,
            },
        });

        stack = stack.push({ key: 'exempt', label: 'exempt', exempt: true }).stack;
        stack = stack.push({ key: 'error', label: 'error', transient: false }).stack;
        stack = stack.push({ key: 'info-1', label: 'info-1', transient: true }).stack;

        const fourth = stack.push({ key: 'info-2', label: 'info-2', transient: true });
        expect(fourth.evicted.map((item) => item.key)).toEqual(['info-1']);
        expect(fourth.stack.values().map((item) => item.key)).toEqual(['info-2', 'error', 'exempt']);

        // When no transient non-exempt candidates exist, falls back to oldest non-exempt persistent entry.
        const persistentStack = NotificationStack.from<Item>(
            [
                { key: 'err-3', label: 'err-3', transient: false },
                { key: 'err-2', label: 'err-2', transient: false },
                { key: 'err-1', label: 'err-1', transient: false },
            ],
            {
                keyOf: (item) => item.key,
                eviction: {
                    maxVisible: 3,
                    preferEvict: (item) => item.transient === true,
                },
            }
        );
        const fifth = persistentStack.push({ key: 'err-4', label: 'err-4', transient: false });
        expect(fifth.evicted.map((item) => item.key)).toEqual(['err-1']);
        expect(fifth.stack.values().map((item) => item.key)).toEqual(['err-4', 'err-3', 'err-2']);
    });

    it('preserves monotonic ids across clear()', () => {
        const first = NotificationStack.from<Item>([{ label: 'one' }]);
        const cleared = first.clear();
        expect(cleared.isEmpty).toBe(true);

        const next = cleared.push({ label: 'two' }).stack;
        expect(next.items[0].id).toBeGreaterThan(first.items[0].id);
    });
});
