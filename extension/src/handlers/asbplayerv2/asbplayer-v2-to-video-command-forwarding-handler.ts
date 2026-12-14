import type { AsbPlayerToVideoCommandV2, Command, ExtensionToVideoCommand, Message } from '@project/common';
import { sendToTab } from '@project/extension/src/services/messaging';

export default class AsbplayerToVideoCommandForwardingHandler {
    constructor() {}

    get sender() {
        return 'asbplayerv2';
    }

    get command() {
        return null;
    }

    handle(command: Command<Message>) {
        const asbplayerToVideoCommand = command as AsbPlayerToVideoCommandV2<Message>;

        if (asbplayerToVideoCommand.tabId) {
            const extensionToVideoCommand: ExtensionToVideoCommand<Message> = {
                sender: 'asbplayer-extension-to-video',
                message: asbplayerToVideoCommand.message,
                src: asbplayerToVideoCommand.src,
            };
            sendToTab(asbplayerToVideoCommand.tabId, extensionToVideoCommand);
        }

        return false;
    }
}
