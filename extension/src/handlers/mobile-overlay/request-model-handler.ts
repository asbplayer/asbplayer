import type { Command, Message } from '@project/common';
import { requestFromTab, errorReply } from '@project/extension/src/services/messaging';

export default class RequestModelHandler {
    get sender() {
        return 'asbplayer-mobile-overlay-to-video';
    }

    get command() {
        return 'request-mobile-overlay-model';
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
                    // An extension page receives the overlay's runtime message directly and replies to it itself
                    return;
                }

                return requestFromTab(tabId, command).then(sendResponse);
            })
            .catch((error) => sendResponse(errorReply(error))); // The tab may have been closed
        return true;
    }
}
