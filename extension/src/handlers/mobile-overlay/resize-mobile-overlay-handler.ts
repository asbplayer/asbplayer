import type { Command, Message } from '@project/common';
import { errorReply, requestFromTab } from '@project/extension/src/services/messaging';

export default class ResizeMobileOverlayHandler {
    get sender() {
        return 'asbplayer-mobile-overlay-to-video';
    }

    get command() {
        return 'resize-mobile-overlay';
    }

    handle(command: Command<Message>, sender: Browser.runtime.MessageSender, sendResponse: (response?: any) => void) {
        if (sender.tab?.id === undefined) {
            sendResponse(errorReply('Cannot resize mobile overlay without a tab'));
            return true;
        }

        const tabId = sender.tab.id;
        browser.tabs
            .get(tabId)
            .then((tab) => {
                if (tab.url?.startsWith(browser.runtime.getURL(''))) {
                    // The extension page receives the overlay's runtime message directly and replies itself
                    return;
                }

                return requestFromTab(tabId, command).then(sendResponse);
            })
            .catch((error) => sendResponse(errorReply(error)));
        return true;
    }
}
