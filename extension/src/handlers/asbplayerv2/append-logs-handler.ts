import type { AppendLogsMessage, Command, Message } from '@project/common';
import type { LogStorage } from '@project/common/util/log-utils';

export default class AppendLogsHandler {
    readonly sender = 'asbplayerv2';
    readonly command = 'append-logs';

    constructor(private readonly _logStore: LogStorage) {}

    handle(
        command: Command<Message>,
        _sender: Browser.runtime.MessageSender,
        sendResponse: (response: object) => void
    ) {
        const { lines } = command.message as Partial<AppendLogsMessage>;
        // Always respond so the sender's write queue is not stalled; there is nowhere to report a failed write.
        const respond = () => sendResponse({});
        void this._logStore.append(lines ?? []).then(respond, respond);
        return true;
    }
}
