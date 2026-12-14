import type { AsbPlayerToVideoCommand, Command, ExtensionToVideoCommand, Message } from '@project/common';
import { sendToTab } from '@project/extension/src/services/messaging';

export default class AsbplayerToVideoCommandForwardingHandler {
    get sender() {
        return 'asbplayer';
    }

    get command() {
        return null;
    }

    handle(command: Command<Message>) {
        const asbplayerToVideoCommand = command as AsbPlayerToVideoCommand<Message>;
        const extensionToVideoCommand: ExtensionToVideoCommand<Message> = {
            sender: 'asbplayer-extension-to-video',
            message: asbplayerToVideoCommand.message,
            src: asbplayerToVideoCommand.src,
        };

        sendToTab(asbplayerToVideoCommand.tabId, extensionToVideoCommand);
        return false;
    }
}
