import { expect, it } from 'vitest';
import type { Stack } from '@project/common/app/ui/components/notification-stack';
import {
    deduplicateByKey,
    defaultNotificationAutoHideDurationMs,
    prepend,
    remove,
} from '@project/common/app/ui/components/notification-stack';

const item = (id: number, value: string): Stack<string> => ({ id, value });

it('places newer notifications before older notifications', () => {
    const older = item(1, 'older');
    const newer = item(2, 'newer');

    expect(prepend([], older)).toEqual([older]);
    expect(prepend([older], newer)).toEqual([newer, older]);
});

it('removes only the notification that closes', () => {
    const older = item(1, 'older');
    const newer = item(2, 'newer');

    expect(remove([newer, older], newer.id)).toEqual([older]);
});

it('deduplicates keyed entries in place while preserving unkeyed entries', () => {
    const value = (key: string | undefined, id: string) => ({ key, id });
    const result = deduplicateByKey(
        [value('a', 'first-a'), value(undefined, 'unkeyed'), value('b', 'first-b'), value('a', 'latest-a')],
        (entry) => entry.key
    );

    expect(result).toEqual([value('a', 'latest-a'), value(undefined, 'unkeyed'), value('b', 'first-b')]);
});

it('defines persistent error default duration and timed info/warning defaults', () => {
    expect(defaultNotificationAutoHideDurationMs).toEqual({
        info: 3000,
        success: 3000,
        warning: 5000,
        error: null,
    });
});
