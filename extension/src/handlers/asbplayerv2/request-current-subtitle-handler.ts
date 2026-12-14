import { asbError } from '@project/common/util/log';
import type {
    AsbPlayerToVideoCommandV2,
    Command,
    ExtensionToVideoCommand,
    Message,
    RequestCurrentSubtitleMessage,
} from '@project/common';
import { requestFromTab, errorReply } from '@project/extension/src/services/messaging';

export default class RequestCurrentSubtitleHandler {
    get sender() {
        return 'asbplayerv2';
    }

    get command() {
        return 'request-current-subtitle';
    }

    handle(command: Command<Message>, sender: Browser.runtime.MessageSender, sendResponse: (response?: any) => void) {
        const { tabId, src } = command as AsbPlayerToVideoCommandV2<RequestCurrentSubtitleMessage>;
        const requestCurrentSubtitleFromTabCommand: ExtensionToVideoCommand<RequestCurrentSubtitleMessage> = {
            sender: 'asbplayer-extension-to-video',
            src,
            message: {
                command: 'request-current-subtitle',
            },
        };
        requestFromTab(tabId, requestCurrentSubtitleFromTabCommand).then(sendResponse, (error) => {
            asbError('video/request', 'Failed to request the current subtitle from the video tab:', error);
            sendResponse(errorReply(error));
        });
        return true;
    }
}
