import { beforeEach, expect, it } from 'vitest';
import { LocalLogStorage } from '@project/client/src/local-log-storage';
import { LOG_CHUNK_SIZE } from '@project/common/util/chunked-log-storage';
import type { LogLine } from '@project/common/util/log-utils';

beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
});

it('keeps standalone app logs in chunked session storage across provider instances', async () => {
    const first = { timestamp: 2, label: 'app', level: 'info' as const, msg: 'first' };
    const second = { timestamp: 1, label: 'app', level: 'warning' as const, msg: 'second' };
    const storage = new LocalLogStorage();

    await storage.append([first]);
    await storage.append([second]);

    expect(await new LocalLogStorage().getLogs()).toEqual({ lines: [first, second] });
    expect(sessionStorage.length).toBe(2);
    expect(localStorage.length).toBe(0);
});

it('stores multiple chunks in session storage without rewriting untouched chunks', async () => {
    const storage = new LocalLogStorage();
    const firstChunk: LogLine[] = Array.from({ length: LOG_CHUNK_SIZE }, (_, i) => ({
        timestamp: i,
        label: 'app',
        level: 'trace',
        msg: `trace-${i}`,
    }));
    await storage.append(firstChunk);

    const writtenKeys: string[] = [];
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
        writtenKeys.push(key);
        return originalSetItem.call(this, key, value);
    };
    try {
        await storage.append([{ timestamp: LOG_CHUNK_SIZE, label: 'app', level: 'trace', msg: 'trace-next' }]);
    } finally {
        Storage.prototype.setItem = originalSetItem;
    }

    expect(writtenKeys).toEqual(['asbplayer-log-trace-1', 'asbplayer-log-state']);
    const lines = (await new LocalLogStorage().getLogs()).lines;
    expect(lines).toHaveLength(LOG_CHUNK_SIZE + 1);
    expect(lines[0].msg).toBe('trace-0');
    expect(lines.at(-1)?.msg).toBe('trace-next');
});
