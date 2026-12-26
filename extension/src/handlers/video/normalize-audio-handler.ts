import type { Command, Message, NormalizeAudioMessage } from '@project/common';
import { normalizeOpusLoudness } from '@project/common/audio-clip/opus-loudness';
import { base64ToBlob, blobToBase64 } from '@project/common/util/base64';
import { errorReply } from '@project/extension/src/services/messaging';

/** Only used in Firefox, where audio is recorded by the content script, which can't read decoded audio. */
export default class NormalizeAudioHandler {
    get sender() {
        return 'asbplayer-video';
    }

    get command() {
        return 'normalize-audio';
    }

    handle(command: Command<Message>, sender: Browser.runtime.MessageSender, sendResponse: (response?: any) => void) {
        const { base64 } = command.message as NormalizeAudioMessage;
        normalizeOpusLoudness(base64ToBlob(base64, 'audio/webm'))
            .then(blobToBase64)
            .then(sendResponse)
            .catch((error) => sendResponse(errorReply(error)));
        return true;
    }
}
