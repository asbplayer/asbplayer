import type { LogLine, LogSnapshot, LogStorage } from '@project/common/util/log-utils';
import { MAX_NON_TRACE_LOG_COUNT, MAX_TRACE_LOG_COUNT } from '@project/common/util/log-utils';

export const LOG_CHUNK_SIZE = 50;

const logStateKey = 'asbplayer-log-state';

export interface ChunkedLogStoreBackend {
    get(keys: readonly string[]): Promise<Record<string, unknown>>;
    set(items: Record<string, unknown>): Promise<void>;
}

interface ChunkedLogState {
    traceCount: number;
    nonTraceCount: number;
    nextSeq: number;
}

interface StoredLogLine extends LogLine {
    readonly seq: number;
}

const chunkKey = (isTrace: boolean, index: number) => `asbplayer-log-${isTrace ? 'trace' : 'normal'}-${index}`;

/**
 * Stores trace and non-trace logs in separate fixed-size circular chunk buffers so appending a batch
 * only reads and writes the touched chunks instead of the full retained log history.
 */
export class ChunkedLogStorage implements LogStorage {
    private state?: ChunkedLogState;
    private readonly chunksByKey = new Map<string, StoredLogLine[]>();
    private writeQueue: Promise<void> = Promise.resolve();

    constructor(private readonly backend: ChunkedLogStoreBackend) {}

    append(lines: readonly LogLine[]): Promise<void> {
        if (!lines.length) return Promise.resolve();

        const write = this.writeQueue.then(() => this.appendBatch(lines));
        this.writeQueue = write.catch(() => undefined);
        return write;
    }

    async getLogs(): Promise<LogSnapshot> {
        await this.writeQueue;
        const state = await this.loadState();
        const keys: string[] = [];
        const traceChunks = Math.ceil(Math.min(state.traceCount, MAX_TRACE_LOG_COUNT) / LOG_CHUNK_SIZE);
        const normalChunks = Math.ceil(Math.min(state.nonTraceCount, MAX_NON_TRACE_LOG_COUNT) / LOG_CHUNK_SIZE);
        for (let i = 0; i < traceChunks; ++i) keys.push(chunkKey(true, i));
        for (let i = 0; i < normalChunks; ++i) keys.push(chunkKey(false, i));

        const missingKeys = keys.filter((key) => !this.chunksByKey.has(key));
        if (missingKeys.length) {
            const loaded = await this.backend.get(missingKeys);
            for (const key of missingKeys) {
                this.chunksByKey.set(key, (loaded[key] as StoredLogLine[] | undefined) ?? []);
            }
        }

        const entries: StoredLogLine[] = [];
        for (const key of keys) {
            const chunk = this.chunksByKey.get(key);
            if (chunk) entries.push(...chunk);
        }
        entries.sort((a, b) => a.seq - b.seq);
        return {
            lines: entries.map(({ timestamp, label, level, msg }) => ({ timestamp, label, level, msg })),
        };
    }

    private async loadState(): Promise<ChunkedLogState> {
        if (this.state) return this.state;
        const result = await this.backend.get([logStateKey]);
        this.state = (result[logStateKey] as ChunkedLogState | undefined) ?? {
            traceCount: 0,
            nonTraceCount: 0,
            nextSeq: 0,
        };
        return this.state;
    }

    private async appendBatch(lines: readonly LogLine[]): Promise<void> {
        const currentState = await this.loadState();
        const nextState: ChunkedLogState = { ...currentState };
        const writes: { key: string; offset: number; entry: StoredLogLine }[] = [];
        const keysToLoad = new Set<string>();

        for (const line of lines) {
            const isTrace = line.level === 'trace';
            const maxCount = isTrace ? MAX_TRACE_LOG_COUNT : MAX_NON_TRACE_LOG_COUNT;
            const prevCount = isTrace ? currentState.traceCount : currentState.nonTraceCount;
            const count = isTrace ? nextState.traceCount++ : nextState.nonTraceCount++;
            const slot = count % maxCount;
            const chunkIndex = Math.floor(slot / LOG_CHUNK_SIZE);
            const key = chunkKey(isTrace, chunkIndex);
            if (!this.chunksByKey.has(key) && chunkIndex * LOG_CHUNK_SIZE < prevCount) {
                keysToLoad.add(key);
            }
            writes.push({ key, offset: slot % LOG_CHUNK_SIZE, entry: { ...line, seq: nextState.nextSeq++ } });
        }

        const loaded = keysToLoad.size ? await this.backend.get([...keysToLoad]) : {};
        const dirtyChunksByKey = new Map<string, StoredLogLine[]>();
        for (const { key, offset, entry } of writes) {
            let chunk = dirtyChunksByKey.get(key);
            if (!chunk) {
                chunk = (this.chunksByKey.get(key) ?? (loaded[key] as StoredLogLine[] | undefined) ?? []).slice();
                dirtyChunksByKey.set(key, chunk);
            }
            chunk[offset] = entry;
        }

        // Write chunks before state so sequential backends never advance state past unwritten chunks.
        const updates: Record<string, unknown> = {};
        for (const [key, chunk] of dirtyChunksByKey) updates[key] = chunk;
        updates[logStateKey] = nextState;

        try {
            await this.backend.set(updates);
        } catch (error) {
            this.state = undefined;
            this.chunksByKey.clear();
            throw error;
        }

        this.state = nextState;
        for (const [key, chunk] of dirtyChunksByKey) this.chunksByKey.set(key, chunk);
    }
}
