import { asbError } from '@project/common/util/log';
import { mockSurroundingSubtitles } from '@project/common/util';
import type ImageCapturer from '@project/extension/src/services/image-capturer';
import type {
    AudioModel,
    Command,
    ExtensionToVideoCommand,
    ImageModel,
    Message,
    ScreenshotTakenMessage,
    StopRecordingMediaMessage,
    SubtitleModel,
    VideoToExtensionCommand,
} from '@project/common';
import { ImageErrorCode, PostMineAction } from '@project/common';
import type { SettingsProvider } from '@project/common/settings';
import type { CardPublisher } from '@project/extension/src/services/card-publisher';
import type AudioRecorderService from '@project/extension/src/services/audio-recorder-service';
import {
    TimedRecordingInProgressError,
    NoRecordingInProgressServiceError,
} from '@project/extension/src/services/audio-recorder-service';
import { recordedAudioEncoding } from '@project/extension/src/services/recorded-audio-encoding';
import { sendToTab } from '@project/extension/src/services/messaging';

export default class StopRecordingMediaHandler {
    private readonly _audioRecorder: AudioRecorderService;
    private readonly _imageCapturer: ImageCapturer;
    private readonly _cardPublisher: CardPublisher;
    private readonly _settingsProvider: SettingsProvider;

    constructor(
        audioRecorder: AudioRecorderService,
        imageCapturer: ImageCapturer,
        cardPublisher: CardPublisher,
        settingsProvider: SettingsProvider
    ) {
        this._audioRecorder = audioRecorder;
        this._imageCapturer = imageCapturer;
        this._cardPublisher = cardPublisher;
        this._settingsProvider = settingsProvider;
    }

    get sender() {
        return 'asbplayer-video';
    }

    get command() {
        return 'stop-recording-media';
    }

    async handle(command: Command<Message>, sender: Browser.runtime.MessageSender) {
        const stopRecordingCommand = command as VideoToExtensionCommand<StopRecordingMediaMessage>;
        const subtitle: SubtitleModel = stopRecordingCommand.message.subtitle ?? {
            text: '',
            start: stopRecordingCommand.message.startTimestamp,
            end: stopRecordingCommand.message.endTimestamp,
            originalStart: stopRecordingCommand.message.startTimestamp,
            originalEnd: stopRecordingCommand.message.startTimestamp,
            track: 0,
        };
        const surroundingSubtitles =
            stopRecordingCommand.message.surroundingSubtitles ??
            mockSurroundingSubtitles(subtitle, stopRecordingCommand.message.videoDuration, 5000);

        let imageModel: ImageModel | undefined = undefined;

        const tabId = sender.tab?.id;
        if (tabId === undefined) throw new Error('Cannot stop recording media without a valid tab ID');

        // The screenshot taken when recording started, if any. Read before stopping, which can take a while.
        const lastImageBase64 = this._imageCapturer.lastImageBase64;

        try {
            const encoding = await recordedAudioEncoding(this._settingsProvider, {
                forAnkiDialog: stopRecordingCommand.message.postMineAction === PostMineAction.showAnkiDialog,
            });

            const { audioBase64, audioError, image } = await this._audioRecorder.stop(encoding, {
                tabId,
                src: stopRecordingCommand.src,
            });

            if (image) {
                // The recording captured an animated WebP, which takes the place of the screenshot
                imageModel = { ...image, error: image.base64 ? undefined : ImageErrorCode.captureFailed };
                this._notifyScreenshotTaken(stopRecordingCommand.src, tabId);
            } else if (stopRecordingCommand.message.screenshot) {
                imageModel = await this._screenshot(stopRecordingCommand, tabId, lastImageBase64);
            }

            const audioModel: AudioModel = {
                base64: audioBase64,
                error: audioError,
                extension: encoding.encodeAsMp3 ? 'mp3' : 'webm',
                paddingStart: 0,
                paddingEnd: 0,
                start: stopRecordingCommand.message.startTimestamp,
                end: stopRecordingCommand.message.endTimestamp,
                playbackRate: stopRecordingCommand.message.playbackRate,
            };

            void this._cardPublisher.publish(
                {
                    subtitle: subtitle,
                    surroundingSubtitles: surroundingSubtitles,
                    image: imageModel,
                    audio: audioModel,
                    url: stopRecordingCommand.message.url,
                    subtitleFileName: stopRecordingCommand.message.subtitleFileName,
                    mediaTimestamp: stopRecordingCommand.message.startTimestamp,
                    id: stopRecordingCommand.message.id,
                },
                stopRecordingCommand.message.postMineAction,
                tabId,
                stopRecordingCommand.src
            );
        } catch (e) {
            // Ignore benign stop conditions where recording is already finished or not in progress
            if (e instanceof TimedRecordingInProgressError) {
                // A recording scheduled from record-media-handler (or rerecord-media-handler) was in-progress
                // and the call to stop() just above force-stopped it.
                // We should do nothing else because execution in record-media-handler will continue
                // and publish the card etc.
                return;
            } else if (e instanceof NoRecordingInProgressServiceError) {
                return;
            }

            throw e;
        }
    }

    private async _screenshot(
        stopRecordingCommand: VideoToExtensionCommand<StopRecordingMediaMessage>,
        tabId: number,
        lastImageBase64: string | undefined
    ): Promise<ImageModel> {
        try {
            if (lastImageBase64 === undefined) {
                const { maxWidth, maxHeight, rect, frameId } = stopRecordingCommand.message;
                lastImageBase64 = await this._imageCapturer.capture(tabId, stopRecordingCommand.src, 0, {
                    maxWidth,
                    maxHeight,
                    rect,
                    frameId,
                    trimBlackBars: stopRecordingCommand.message.trimBlackBars,
                });
            }

            return {
                base64: lastImageBase64,
                extension: 'jpeg',
            };
        } catch (e) {
            asbError('recording/screenshot', e);
            return {
                base64: '',
                extension: 'jpeg',
                error: ImageErrorCode.captureFailed,
            };
        }
    }

    private _notifyScreenshotTaken(src: string, tabId: number) {
        const command: ExtensionToVideoCommand<ScreenshotTakenMessage> = {
            sender: 'asbplayer-extension-to-video',
            message: { command: 'screenshot-taken' },
            src,
        };
        sendToTab(tabId, command);
    }
}
