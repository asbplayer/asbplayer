import { asbError } from '@project/common/util/log';
import { isFirefoxBuild } from '@/services/build-flags';
import { ensureOffscreenAudioServiceDocument } from '@/services/offscreen-document';
import type {
    Command,
    EncodeMp3InServiceWorkerMessage,
    ExtensionToOffscreenDocumentCommand,
    Message,
    VideoToExtensionCommand,
} from '@project/common';
import Mp3Encoder from '@project/common/audio-clip/mp3-encoder';
import { base64ToBlob, bufferToBase64 } from '@project/common/util/base64';
import { request, errorReply } from '@project/extension/src/services/messaging';

export default class EncodeMp3Handler {
    constructor() {}

    get sender() {
        return ['asbplayer-video', 'asbplayer-video-tab'];
    }

    get command() {
        return 'encode-mp3';
    }

    handle(command: Command<Message>, sender: Browser.runtime.MessageSender, sendResponse: (response?: any) => void) {
        const tabId = sender.tab?.id;

        if (tabId === undefined) {
            sendResponse(errorReply('Cannot encode audio without a tab'));
            return;
        }

        const {
            message: { base64, extension, normalizeAudio },
        } = command as VideoToExtensionCommand<EncodeMp3InServiceWorkerMessage>;

        if (isFirefoxBuild) {
            Mp3Encoder.encode(base64ToBlob(base64, `audio/${extension}`), () => new Worker('mp3-encoder-worker.js'), {
                normalizeAudio,
            })
                .then((blob) => blob.arrayBuffer())
                .then((buffer) => sendResponse(bufferToBase64(buffer)))
                .catch((error) => {
                    asbError('recording/encoding', error);
                    sendResponse(errorReply(error));
                });
        } else {
            ensureOffscreenAudioServiceDocument()
                .then(() => {
                    const audioServiceCommand: ExtensionToOffscreenDocumentCommand<EncodeMp3InServiceWorkerMessage> = {
                        sender: 'asbplayer-extension-to-offscreen-document',
                        message: {
                            command: 'encode-mp3',
                            base64,
                            extension,
                            normalizeAudio,
                        },
                    };
                    return request<string>(audioServiceCommand, { timeoutMs: null }); // Scales with the recording length
                })
                .then(sendResponse)
                .catch((error) => {
                    asbError('recording/encoding', error);
                    sendResponse(errorReply(error));
                });
        }

        return true;
    }
}
