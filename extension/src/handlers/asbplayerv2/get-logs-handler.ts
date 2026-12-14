import type { Command, GetLogsResponse, Message } from '@project/common';
import type { LogProvider } from '@project/common/util/log';
import type { LogStorage } from '@project/common/util/log-utils';

export default class GetLogsHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'get-logs';

    constructor(
        private readonly _logStore: LogStorage,
        private readonly _logProvider: LogProvider
    ) {}

    handle(
        _command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: GetLogsResponse) => void
    ) {
        void this._logProvider
            .flush()
            .then(() => this._logStore.getLogs())
            .then(sendResponse, (error) =>
                sendResponse({ error: error instanceof Error ? error.message : String(error) })
            );
        return true;
    }
}
