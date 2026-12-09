import { expect, it } from 'vitest';
import type { Stack } from '@project/common/app/ui/components/notification-stack';
import { prepend, remove } from '@project/common/app/ui/components/notification-stack';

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
