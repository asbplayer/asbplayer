import { asbError } from '@project/common/util/log';
import type ImageCapturer from '@project/extension/src/services/image-capturer';
import type {
    Command,
    Message,
    VideoToExtensionCommand,
    ExtensionToVideoCommand,
    ScreenshotTakenMessage,
    TakeScreenshotFromExtensionMessage,
    AnkiUiSavedState,
    ImageModel,
} from '@project/common';
import { ImageErrorCode } from '@project/common';
import type { CardPublisher } from '@project/extension/src/services/card-publisher';
import { sendToTab } from '@project/extension/src/services/messaging';

export default class TakeScreenshotHandler {
    private readonly _imageCapturer: ImageCapturer;
    private readonly _cardPublisher: CardPublisher;

    constructor(imageCapturer: ImageCapturer, cardPublisher: CardPublisher) {
        this._imageCapturer = imageCapturer;
        this._cardPublisher = cardPublisher;
    }

    get sender() {
        return 'asbplayer-video';
    }

    get command() {
        return 'take-screenshot';
    }

    async handle(command: Command<Message>, sender: Browser.runtime.MessageSender) {
        const takeScreenshotCommand = command as VideoToExtensionCommand<TakeScreenshotFromExtensionMessage>;
        const { maxWidth, maxHeight, rect, frameId } = takeScreenshotCommand.message;
        let imageModel: ImageModel;

        const tabId = sender.tab?.id;
        if (tabId === undefined) throw new Error('Cannot take screenshot without a valid tab ID');

        try {
            const imageBase64 = await this._imageCapturer.capture(tabId, takeScreenshotCommand.src, 0, {
                maxWidth,
                maxHeight,
                rect,
                frameId,
                trimBlackBars: takeScreenshotCommand.message.trimBlackBars,
            });
            imageModel = {
                base64: imageBase64,
                extension: 'jpeg',
            };
        } catch (e) {
            asbError('recording/screenshot', e);
            imageModel = {
                base64: '',
                extension: 'jpeg',
                error: ImageErrorCode.captureFailed,
            };
        }

        let ankiUiState: AnkiUiSavedState | undefined;

        if (takeScreenshotCommand.message.ankiUiState) {
            ankiUiState = takeScreenshotCommand.message.ankiUiState;
            ankiUiState.image = imageModel;
            void this._cardPublisher.publish(
                {
                    audio: ankiUiState.audio,
                    image: ankiUiState.image,
                    file: ankiUiState.file,
                    url: ankiUiState.url,
                    subtitle: ankiUiState.subtitle,
                    surroundingSubtitles: ankiUiState.surroundingSubtitles,
                    subtitleFileName: takeScreenshotCommand.message.subtitleFileName,
                    mediaTimestamp: takeScreenshotCommand.message.mediaTimestamp,
                },
                undefined,
                tabId,
                takeScreenshotCommand.src
            );
        }

        const screenshotTakenCommand: ExtensionToVideoCommand<ScreenshotTakenMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: {
                command: 'screenshot-taken',
                ankiUiState: ankiUiState,
            },
            src: takeScreenshotCommand.src,
        };

        sendToTab(tabId, screenshotTakenCommand);
    }
}
