import type { Command, Message } from '@project/common';
import { sendToTab, requestFromTab, errorReply } from '@project/extension/src/services/messaging';

export default class StatisticsOverlayForwarderHandler {
    get sender() {
        return 'asbplayer-statistics-overlay-to-tab';
    }

    get command() {
        return null;
    }

    handle(command: Command<Message>, sender: Browser.runtime.MessageSender, sendResponse: (response?: any) => void) {
        if (sender.tab?.id === undefined) {
            return;
        }

        // For now only element-exists requires a response
        if (command.message.command === 'element-exists') {
            requestFromTab<boolean>(sender.tab.id, command).then(sendResponse, (error) =>
                sendResponse(errorReply(error))
            );
            return true;
        }

        sendToTab(sender.tab.id, command);
        return false;
    }
}
