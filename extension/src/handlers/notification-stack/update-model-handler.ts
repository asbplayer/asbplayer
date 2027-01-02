import type { Command, Message } from '@project/common';
import { sendToTab } from '@project/extension/src/services/messaging';

export default class UpdateNotificationStackModelHandler {
    get sender() {
        return 'asbplayer-notification-stack-host';
    }

    get command() {
        return 'update-notification-stack-model';
    }

    async handle(command: Command<Message>, sender: Browser.runtime.MessageSender) {
        if (sender.tab?.id === undefined) {
            return;
        }

        // Need to send this back to the tab so the overlay iframe can receive the message (needed on Firefox).
        sendToTab(sender.tab.id, { ...command, sender: 'asbplayer-video-to-notification-stack' });
    }
}
