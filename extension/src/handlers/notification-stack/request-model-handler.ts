import type { Command, Message } from '@project/common';
import { errorReply, requestFromTab } from '@project/extension/src/services/messaging';

export default class RequestNotificationStackModelHandler {
    get sender() {
        return 'asbplayer-notification-stack-to-video';
    }

    get command() {
        return 'request-notification-stack-model';
    }

    handle(command: Command<Message>, sender: Browser.runtime.MessageSender, sendResponse: (response?: any) => void) {
        if (sender.tab?.id === undefined) {
            return;
        }

        const tabId = sender.tab.id;
        browser.tabs
            .get(tabId)
            .then((tab) => {
                if (tab.url?.startsWith(browser.runtime.getURL(''))) {
                    // An extension page receives the overlay's runtime message directly and replies to it itself.
                    return;
                }

                return requestFromTab(tabId, command).then(sendResponse);
            })
            .catch((error) => sendResponse(errorReply(error))); // The tab may have been closed.
        return true;
    }
}
