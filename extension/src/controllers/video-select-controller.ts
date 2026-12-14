import project from '@project/common/project';
import { asbError } from '@project/common/util/log';
import type {
    CaptureVisibleTabMessage,
    ForegroundToExtensionCommand,
    OpenAsbplayerSettingsMessage,
    SubtitleFile,
    TabToExtensionCommand,
    VideoSelectModeConfirmMessage,
} from '@project/common';
import { SettingsProvider } from '@project/common/settings';
import type { VideoElement } from '@project/extension/src/ui/components/VideoSelectUi';
import type Binding from '@project/extension/src/services/binding';
import type UiFrame from '@project/extension/src/services/ui-frame';
import { uiFrameForHtml } from '@project/extension/src/services/ui-frame';
import { fetchLocalization } from '@project/extension/src/services/localization-fetcher';
import { ExtensionSettingsStorage } from '@project/extension/src/services/extension-settings-storage';
import { frameColorSchemeStyleBlock } from '@/services/frame-color-scheme';
import { send, request } from '@project/extension/src/services/messaging';

interface VideoSelectControllerOptions {
    readonly isBindingsSorted: boolean;
}

export default class VideoSelectController {
    private readonly _bindings: Binding[];
    private readonly _frame: UiFrame;
    private readonly _settings: SettingsProvider = new SettingsProvider(new ExtensionSettingsStorage());
    private readonly _isBindingsSorted: boolean;
    private _subtitleFiles?: SubtitleFile[];

    private messageListener?: (
        request: any,
        sender: Browser.runtime.MessageSender,
        sendResponse: (response?: any) => void
    ) => void;

    constructor(bindings: Binding[], options: VideoSelectControllerOptions) {
        this._bindings = bindings;
        this._isBindingsSorted = options.isBindingsSorted;
        this._frame = uiFrameForHtml(
            async (lang) => `<!DOCTYPE html>
                <html lang="${encodeURIComponent(lang)}">
                <head>
                    <meta charset="utf-8" />
                    <meta name="viewport" content="width=device-width, initial-scale=1" />
                    <title>${project.names.short} - Video Select</title>
                    <style>
                        @import url(${browser.runtime.getURL('/fonts/fonts.css')});
                        ${frameColorSchemeStyleBlock()}
                    </style>
                </head>
                <body>
                    <div id="root" style="width:100%;height:100dvh;"></div>
                    <script type="application/json" id="loc">${JSON.stringify(await fetchLocalization(lang))}</script>
                    <script type="module" src="${browser.runtime.getURL('/video-select-ui.js')}"></script>
                </body>
            </html>`
        );
    }

    bind() {
        this.messageListener = (request: any) => {
            if (request.sender !== 'asbplayer-extension-to-video') {
                return;
            }

            switch (request.message.command) {
                case 'toggle-video-select':
                    void this._trigger(
                        false,
                        request.message.fromAsbplayerId,
                        request.src,
                        request.message.subtitleFiles
                    );
                    break;
                case 'copy-subtitle':
                case 'toggle-recording':
                case 'take-screenshot':
                    if (this._bindings.find((b) => b.synced) === undefined) {
                        void this._trigger(true);
                    }
                    break;
                case 'subtitles':
                    void this._hideUi();
                    break;
                default:
                // ignore
            }
        };

        browser.runtime.onMessage.addListener(this.messageListener);
    }

    unbind() {
        this._frame.unbind();

        if (this.messageListener) {
            browser.runtime.onMessage.removeListener(this.messageListener);
            this.messageListener = undefined;
        }
    }

    private async _trigger(
        openedFromMiningCommand: boolean,
        fromAsbplayerId?: string,
        targetSrc?: string,
        subtitleFiles?: SubtitleFile[]
    ) {
        if (targetSrc !== undefined) {
            const binding = this._bindings.find((b) => b.registeredVideoSrc === targetSrc);

            if (binding !== undefined && binding.subscribed) {
                if (subtitleFiles !== undefined) {
                    await binding.loadSubtitles(await this._tracksForSubtitleFiles(subtitleFiles), {
                        syncWithAsbplayerId: fromAsbplayerId,
                    });
                } else {
                    binding.showVideoDataDialog(openedFromMiningCommand, fromAsbplayerId);
                }
            }
        } else if (this._bindings.length === 1) {
            // Special case - skip video select dialog since there is only one element
            const binding = this._bindings[0];

            if (binding.subscribed) {
                if (subtitleFiles !== undefined) {
                    await binding.loadSubtitles(await this._tracksForSubtitleFiles(subtitleFiles));
                } else {
                    binding.showVideoDataDialog(openedFromMiningCommand);
                }
            }
        } else if (this._bindings.length > 1) {
            // Toggle on
            void this._showUi(openedFromMiningCommand);
            this._subtitleFiles = subtitleFiles;
        }
    }

    private async _showUi(openedFromMiningCommand: boolean) {
        const captureVisibleTabCommand: ForegroundToExtensionCommand<CaptureVisibleTabMessage> = {
            sender: 'asbplayer-foreground',
            message: { command: 'capture-visible-tab' },
        };

        const tabImageDataUrl = await request<string>(captureVisibleTabCommand);
        const videoElementPromises: Promise<VideoElement>[] = this._bindings.map(async (b, index) => {
            return {
                src: b.registeredVideoSrc,
                imageDataUrl: tabImageDataUrl ? await b.cropAndResize(tabImageDataUrl) : '',
                preferred: this._isBindingsSorted && index === 0,
            };
        });

        const videoElements: VideoElement[] = [];

        for (const p of videoElementPromises) {
            videoElements.push(await p);
        }

        const client = await this._prepareAndShowFrame();
        const themeType = await this._settings.getSingle('themeType');
        client.updateState({ open: true, themeType, videoElements, openedFromMiningCommand });
    }

    private async _prepareAndShowFrame() {
        this._frame.language = await this._settings.getSingle('language');
        const isNewClient = await this._frame.bind();
        const client = await this._frame.client();

        if (isNewClient) {
            client.onMessage((message) => {
                void (async () => {
                    if (message.command === 'confirm') {
                        client.updateState({ open: false });
                        this._frame.hide();
                        const binding = this._bindings.find(
                            (b) =>
                                b.registeredVideoSrc ===
                                (message as VideoSelectModeConfirmMessage).selectedVideoElementSrc
                        );
                        if (binding !== undefined) {
                            if (this._subtitleFiles === undefined) {
                                binding.showVideoDataDialog(false);
                            } else {
                                await binding.loadSubtitles(await this._tracksForSubtitleFiles(this._subtitleFiles));
                                this._subtitleFiles = undefined;
                            }
                        }
                    } else if (message.command === 'openSettings') {
                        const openSettingsCommand: TabToExtensionCommand<OpenAsbplayerSettingsMessage> = {
                            sender: 'asbplayer-video-tab',
                            message: {
                                command: 'open-asbplayer-settings',
                            },
                        };
                        send(openSettingsCommand);
                    } else if (message.command === 'cancel') {
                        client.updateState({ open: false });
                        this._frame.hide();
                        this._subtitleFiles = undefined;
                    }
                })().catch((error) => asbError('video/select', error));
            });
        }

        this._frame.show();
        return client;
    }

    private async _hideUi() {
        if (this._frame.hidden) {
            return;
        }

        const client = await this._frame.client();
        client.updateState({ open: false });
        this._frame.hide();
    }

    private async _tracksForSubtitleFiles(subtitleFiles: SubtitleFile[]) {
        const subtitleFilePromises = subtitleFiles.map(
            async (serializedSubtitleFile) =>
                new File(
                    [await (await fetch('data:text/plain;base64,' + serializedSubtitleFile.base64)).blob()],
                    serializedSubtitleFile.name
                )
        );
        return (await Promise.all(subtitleFilePromises)).map((subtitleFile) => ({ fileParts: [subtitleFile] }));
    }
}
