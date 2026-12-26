import { expect, it, vi } from 'vitest';
import { ChunkedLogStorage, LOG_CHUNK_SIZE } from '@project/common/util/chunked-log-storage';
import type { ChunkedLogStoreBackend } from '@project/common/util/chunked-log-storage';
import { MAX_NON_TRACE_LOG_COUNT, MAX_TRACE_LOG_COUNT } from '@project/common/util/log-utils';
import type { LogLine } from '@project/common/util/log-utils';

const line = (level: LogLine['level'], msg: string, timestamp = 1): LogLine => ({
    timestamp,
    label: 'test',
    level,
    msg,
});

const createMemoryBackend = () => {
    const data = new Map<string, unknown>();
    const setCalls: Record<string, unknown>[] = [];
    const getCalls: string[][] = [];
    const backend: ChunkedLogStoreBackend = {
        get: vi.fn(async (keys: readonly string[]) => {
            getCalls.push([...keys]);
            const result: Record<string, unknown> = {};
            for (const key of keys) {
                if (data.has(key)) result[key] = structuredClone(data.get(key));
            }
            return result;
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
            setCalls.push(structuredClone(items));
            for (const [key, value] of Object.entries(items)) data.set(key, structuredClone(value));
        }),
    };
    return { backend, data, getCalls, setCalls };
};

it('writes only touched chunks and metadata on each append', async () => {
    const { backend, setCalls, getCalls } = createMemoryBackend();
    const storage = new ChunkedLogStorage(backend);

    await storage.append(Array.from({ length: LOG_CHUNK_SIZE }, (_, i) => line('trace', `t${i}`)));
    await storage.append([line('trace', `t${LOG_CHUNK_SIZE}`)]);
    await storage.append([line('info', 'n0')]);

    // Warm appends reuse cached state/chunks without re-reading prior chunks.
    expect(getCalls).toEqual([['asbplayer-log-state']]);
    expect(setCalls.map((call) => Object.keys(call))).toEqual([
        ['asbplayer-log-trace-0', 'asbplayer-log-state'],
        ['asbplayer-log-trace-1', 'asbplayer-log-state'],
        ['asbplayer-log-normal-0', 'asbplayer-log-state'],
    ]);
    const msgs = (await storage.getLogs()).lines.map((entry) => entry.msg);
    expect(msgs).toHaveLength(LOG_CHUNK_SIZE + 2);
    expect(msgs[0]).toBe('t0');
    expect(msgs.slice(-2)).toEqual([`t${LOG_CHUNK_SIZE}`, 'n0']);
});

it('retains the newest trace and non-trace entries independently in insertion order after wrap-around', async () => {
    const { backend } = createMemoryBackend();
    const storage = new ChunkedLogStorage(backend);

    await storage.append([
        ...Array.from({ length: MAX_TRACE_LOG_COUNT }, (_, i) => line('trace', `t${i}`)),
        ...Array.from({ length: MAX_NON_TRACE_LOG_COUNT }, (_, i) => line('info', `n${i}`)),
        line('trace', 't-wrap-0'),
        line('warning', 'n-wrap-0'),
        line('trace', 't-wrap-1'),
    ]);

    const fresh = new ChunkedLogStorage(backend);
    const msgs = (await fresh.getLogs()).lines.map((entry) => entry.msg);
    expect(msgs).toHaveLength(MAX_TRACE_LOG_COUNT + MAX_NON_TRACE_LOG_COUNT);
    expect(msgs[0]).toBe('t2');
    expect(msgs[MAX_TRACE_LOG_COUNT - 2]).toBe('n1');
    expect(msgs.slice(-3)).toEqual(['t-wrap-0', 'n-wrap-0', 't-wrap-1']);
});

it('loads only the touched partial chunk after a cold restart before appending', async () => {
    const { backend, getCalls } = createMemoryBackend();
    const initial = new ChunkedLogStorage(backend);
    await initial.append(Array.from({ length: LOG_CHUNK_SIZE + 1 }, (_, i) => line('trace', `t${i}`)));

    getCalls.length = 0;

    const restarted = new ChunkedLogStorage(backend);
    await restarted.append([line('trace', `t${LOG_CHUNK_SIZE + 1}`)]);

    expect(getCalls).toEqual([['asbplayer-log-state'], ['asbplayer-log-trace-1']]);
    const msgs = (await restarted.getLogs()).lines.map((entry) => entry.msg);
    expect(msgs).toHaveLength(LOG_CHUNK_SIZE + 2);
    expect(msgs.slice(-2)).toEqual([`t${LOG_CHUNK_SIZE}`, `t${LOG_CHUNK_SIZE + 1}`]);
});

it('resets its cache on write failure so subsequent appends recover cleanly', async () => {
    const { backend } = createMemoryBackend();
    const storage = new ChunkedLogStorage(backend);
    await storage.append([line('info', 'first')]);

    vi.spyOn(backend, 'set').mockRejectedValueOnce(new Error('quota'));
    await expect(storage.append([line('error', 'dropped')])).rejects.toThrow('quota');

    await storage.append([line('info', 'second')]);
    const fresh = new ChunkedLogStorage(backend);
    expect((await fresh.getLogs()).lines.map((entry) => entry.msg)).toEqual(['first', 'second']);
});
