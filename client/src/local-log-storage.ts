import { ChunkedLogStorage } from '@project/common/util/chunked-log-storage';
import type { LogLine, LogSnapshot, LogStorage } from '@project/common/util/log-utils';

export class LocalLogStorage implements LogStorage {
    private readonly chunked: ChunkedLogStorage;

    constructor(storage: Storage = window.sessionStorage) {
        this.chunked = new ChunkedLogStorage({
            get: async (keys) => {
                const result: Record<string, unknown> = {};
                for (const key of keys) {
                    const raw = storage.getItem(key);
                    if (raw !== null) result[key] = JSON.parse(raw);
                }
                return result;
            },
            set: async (items) => {
                for (const [key, value] of Object.entries(items)) {
                    storage.setItem(key, JSON.stringify(value));
                }
            },
        });
    }

    append(lines: readonly LogLine[]): Promise<void> {
        return this.chunked.append(lines);
    }

    getLogs(): Promise<LogSnapshot> {
        return this.chunked.getLogs();
    }
}
