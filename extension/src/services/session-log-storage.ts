import { ChunkedLogStorage } from '@project/common/log';
import type { LogLine, LogSnapshot, LogStorage } from '@project/common/log';
import type { StorageArea } from '@project/extension/src/services/extension-settings-storage';

export class SessionLogStorage implements LogStorage {
    private readonly chunked: ChunkedLogStorage;

    constructor(storage: Pick<StorageArea, 'get' | 'set'> = browser.storage.session) {
        this.chunked = new ChunkedLogStorage({
            get: (keys) => storage.get([...keys]),
            set: (items) => storage.set(items),
        });
    }

    append(lines: readonly LogLine[]): Promise<void> {
        return this.chunked.append(lines);
    }

    getLogs(): Promise<LogSnapshot> {
        return this.chunked.getLogs();
    }
}
