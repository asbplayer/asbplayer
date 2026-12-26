import { expect, it, vi } from 'vitest';
import { LOG_CHUNK_SIZE } from '@project/common/util/chunked-log-storage';
import { MAX_NON_TRACE_LOG_COUNT, MAX_TRACE_LOG_COUNT } from '@project/common/util/log-utils';
import type { LogLine } from '@project/common/util/log-utils';
import { MockStorageArea } from '@project/extension/src/services/mock-storage-area';
import { SessionLogStorage } from '@project/extension/src/services/session-log-storage';

const line = (level: LogLine['level'], msg: string): LogLine => ({ timestamp: 1, label: 'test', level, msg });

it('keeps concurrent appends in order and reads them from a new store instance', async () => {
    const session = new MockStorageArea();
    const storage = new SessionLogStorage(session);
    const first = line('info', 'first');
    const second = line('warning', 'second');

    const writes = [storage.append([first]), storage.append([second])];
    expect(await storage.getLogs()).toEqual({ lines: [first, second] });
    await Promise.all(writes);

    expect(await new SessionLogStorage(session).getLogs()).toEqual({ lines: [first, second] });
});

it('retains the newest trace and non-trace lines across writes', async () => {
    const session = new MockStorageArea();
    const storage = new SessionLogStorage(session);
    const traces = Array.from({ length: MAX_TRACE_LOG_COUNT + 1 }, (_, i) => line('trace', `trace-${i}`));
    const normals = Array.from({ length: MAX_NON_TRACE_LOG_COUNT + 1 }, (_, i) => line('info', `normal-${i}`));

    await storage.append(traces);
    await storage.append(normals);

    const setSpy = vi.spyOn(session, 'set');
    await storage.append([line('trace', 'trace-next')]);
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(Object.keys(setSpy.mock.calls[0][0])).toEqual(['asbplayer-log-trace-0', 'asbplayer-log-state']);

    const { lines } = await new SessionLogStorage(session).getLogs();
    expect(lines).toHaveLength(MAX_TRACE_LOG_COUNT + MAX_NON_TRACE_LOG_COUNT);
    expect(lines[0].msg).toBe('trace-2');
    expect(lines[MAX_TRACE_LOG_COUNT - 1].msg).toBe('normal-1');
    expect(lines.at(-1)?.msg).toBe('trace-next');
});

it('writes only the active chunk once earlier chunks are full', async () => {
    const session = new MockStorageArea();
    const storage = new SessionLogStorage(session);
    await storage.append(Array.from({ length: LOG_CHUNK_SIZE }, (_, i) => line('trace', `t-${i}`)));

    const setSpy = vi.spyOn(session, 'set');
    await storage.append([line('trace', 't-next')]);

    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(Object.keys(setSpy.mock.calls[0][0])).toEqual(['asbplayer-log-trace-1', 'asbplayer-log-state']);
});

it('continues writing after a failed session storage write', async () => {
    const session = new MockStorageArea();
    vi.spyOn(session, 'set').mockRejectedValueOnce(new Error('unavailable'));
    const storage = new SessionLogStorage(session);

    await expect(storage.append([line('error', 'failed')])).rejects.toThrow('unavailable');
    await storage.append([line('info', 'saved')]);

    expect((await storage.getLogs()).lines.map((entry) => entry.msg)).toEqual(['saved']);
});
