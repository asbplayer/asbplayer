import type { Command, Message } from '@project/common';
import { sendToTab } from '@project/extension/src/services/messaging';

export default class NotificationStackForwarderHandler {
    get sender() {
        return 'asbplayer-notification-stack-to-video';
    }

    get command() {
        return null;
    }

    handle(command: Command<Message>, sender: Browser.runtime.MessageSender) {
        if (sender.tab?.id === undefined) {
            return;
        }

        const tabId = sender.tab.id;
        browser.tabs
            .get(tabId)
            .then((tab) => {
                if (tab.url?.startsWith(browser.runtime.getURL(''))) {
                    // runtime.sendMessage already goes directly to extension page content scripts.
                    return;
                }

                sendToTab(tabId, command);
            })
            .catch(() => {
                // Tab may have been closed.
            });
        return false;
    }
}
