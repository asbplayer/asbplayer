import project from '@project/common/project';
import { asbError } from '@project/common/log';
import { sourceString } from '@project/common/util';
import type {
    AnkiUiInitialState,
    OpenAsbplayerSettingsMessage,
    ClipboardWriteForegroundMessage,
    TabToExtensionCommand,
    CardModel,
    EncodeMp3Message,
    AnkiDialogSettingsMessage,
    ActiveProfileMessage,
    SettingsUpdatedMessage,
    AnkiUiBridgeExportedMessage,
    EncodeMp3InServiceWorkerMessage,
    CardUpdatedDialogMessage,
    CardExportedDialogMessage,
} from '@project/common';
import type { AnkiSettings, SettingsProvider } from '@project/common/settings';
import { ankiSettingsKeys } from '@project/common/settings';
import type UiFrame from '@project/extension/src/services/ui-frame';
import { uiFrameForHtml } from '@project/extension/src/services/ui-frame';
import { fetchLocalization } from '@project/extension/src/services/localization-fetcher';
import { ExtensionGlobalStateProvider } from '@project/extension/src/services/extension-global-state-provider';
import { isOnTutorialPage } from '@/services/tutorial';
import { frameColorSchemeStyleBlock } from '@/services/frame-color-scheme';
import { send, request } from '@project/extension/src/services/messaging';
import type { ViewportNotificationStack } from '@project/extension/src/services/notification-stack-views';
import { i18nInit } from '@project/extension/src/services/i18n';
import { formatFieldDiagnostics } from '@project/common/custom-field-template';
import i18n from 'i18next';

const globalStateProvider = new ExtensionGlobalStateProvider();

// We need to write the HTML into the iframe manually so that the iframe keeps it's about:blank URL.
// Otherwise, Chrome won't insert content scripts into the iframe (e.g. Yomichan won't work).
async function html(language: string) {
    return `<!DOCTYPE html>
                <html lang="${encodeURIComponent(language)}">
                <head>
                    <meta charset="utf-8" />
                    <meta name="viewport" content="width=device-width, initial-scale=1" />
                    <title>${project.names.short} - Anki</title>
                    <style>
                        @import url(${browser.runtime.getURL('/fonts/fonts.css')});
                        ${frameColorSchemeStyleBlock()}
                    </style>
                </head>
                <body>
                    <div id="root" style="width:100%;height:100dvh;"></div>
                    <script type="application/json" id="loc">${JSON.stringify(
                        await fetchLocalization(language)
                    )}</script>
                    <script type="module" src="${browser.runtime.getURL('/anki-ui.js')}"></script>
                </body>
            </html>`;
}

export class TabAnkiUiController {
    private readonly _frame: UiFrame;
    private readonly _settings: SettingsProvider;
    private readonly _inTutorial = isOnTutorialPage();
    private readonly _viewportNotificationStack: ViewportNotificationStack;
    private _unbound = false;

    constructor(settings: SettingsProvider, viewportNotificationStack: ViewportNotificationStack, frame?: UiFrame) {
        this._frame = frame ?? uiFrameForHtml(html);
        this._settings = settings;
        this._viewportNotificationStack = viewportNotificationStack;
    }

    async show(card: CardModel) {
        const { language, ...ankiDialogSettings } = await this._settings.get([
            'language',
            'themeType',
            'lastSelectedAnkiExportMode',
            ...ankiSettingsKeys,
        ]);
        const profilesPromise = this._settings.profiles();
        const activeProfilePromise = this._settings.activeProfile();
        const globalStatePromise = globalStateProvider.getAll();
        const client = await this._client(language, ankiDialogSettings);
        const state: AnkiUiInitialState = {
            type: 'initial',
            open: true,
            canRerecord: false,
            settings: ankiDialogSettings,
            source: sourceString(card.subtitleFileName, card.mediaTimestamp ?? 0),
            dialogRequestedTimestamp: 0,
            ...card,
            profiles: await profilesPromise,
            activeProfile: (await activeProfilePromise)?.name,
            ftueHasSeenAnkiDialogQuickSelect: (await globalStatePromise).ftueHasSeenAnkiDialogQuickSelectV2,
            inTutorial: this._inTutorial,
        };
        client.updateState(state);
    }

    async updateSettings() {
        const { language, ...ankiDialogSettings } = await this._settings.get([
            'language',
            'themeType',
            'lastSelectedAnkiExportMode',
            ...ankiSettingsKeys,
        ]);

        if (this._frame.bound) {
            await this._initI18n(language);
            void this._frame
                .client()
                .then(async (client) => {
                    const profilesPromise = this._settings.profiles();
                    const activeProfilePromise = this._settings.activeProfile();
                    const message: AnkiDialogSettingsMessage = {
                        command: 'settings',
                        settings: ankiDialogSettings,
                        profiles: await profilesPromise,
                        activeProfile: (await activeProfilePromise)?.name,
                    };
                    client.sendMessage(message);
                })
                .catch((error) => asbError('anki/ui', 'Failed to update Anki dialog settings:', error));
        }
    }

    private async _initI18n(language: string) {
        try {
            await i18nInit(language);
        } catch (error) {
            asbError('anki/ui', 'Failed to initialize localization:', error);
        }
    }

    private async _client(language: string, ankiSettings: AnkiSettings) {
        await this._initI18n(language);
        this._frame.fetchOptions = {
            allowedFetchUrl: ankiSettings.ankiConnectUrl,
        };
        this._frame.language = language;
        const isNewClient = await this._frame.bind();
        const client = await this._frame.client();

        if (isNewClient) {
            client.onMessage((message) => {
                void (async () => {
                    switch (message.command) {
                        case 'openSettings': {
                            const openSettingsCommand: TabToExtensionCommand<OpenAsbplayerSettingsMessage> = {
                                sender: 'asbplayer-video-tab',
                                message: {
                                    command: 'open-asbplayer-settings',
                                },
                            };
                            send(openSettingsCommand);
                            return;
                        }
                        case 'clipboard-write-foreground': {
                            const clipboardWriteMessage = message as ClipboardWriteForegroundMessage;
                            const clipboardWriteCommand: TabToExtensionCommand<ClipboardWriteForegroundMessage> = {
                                sender: 'asbplayer-video-tab',
                                message: {
                                    command: 'clipboard-write-foreground',
                                    data: clipboardWriteMessage.data,
                                },
                            };
                            send(clipboardWriteCommand);
                            return;
                        }
                        case 'encode-mp3': {
                            const { base64, messageId, extension } = message as EncodeMp3Message;
                            const encodeMp3Command: TabToExtensionCommand<EncodeMp3InServiceWorkerMessage> = {
                                sender: 'asbplayer-video-tab',
                                message: {
                                    command: 'encode-mp3',
                                    base64,
                                    extension,
                                },
                            };
                            const encodedBase64 = await request<string>(encodeMp3Command);
                            client.sendMessage({
                                messageId,
                                base64: encodedBase64,
                            });
                            return;
                        }
                        case 'resume':
                            this._frame.hide();
                            return;
                        case 'activeProfile': {
                            const activeProfileMessage = message as ActiveProfileMessage;
                            void this._settings
                                .setActiveProfile(activeProfileMessage.profile)
                                .then(() => {
                                    const settingsUpdatedCommand: TabToExtensionCommand<SettingsUpdatedMessage> = {
                                        sender: 'asbplayer-video-tab',
                                        message: {
                                            command: 'settings-updated',
                                        },
                                    };
                                    send(settingsUpdatedCommand);
                                })
                                .catch((error) => asbError('anki/ui', 'Failed to set the active profile:', error));
                            return;
                        }
                        case 'dismissedQuickSelectFtue':
                            globalStateProvider
                                .set({ ftueHasSeenAnkiDialogQuickSelectV2: true })
                                .catch((error) => asbError('anki/ui', error));
                            return;
                        case 'exported': {
                            const exportedMessage = message as AnkiUiBridgeExportedMessage;
                            this._notifyExported(exportedMessage);
                            void this._settings
                                .set({ lastSelectedAnkiExportMode: exportedMessage.mode })
                                .then(() => {
                                    const settingsUpdatedCommand: TabToExtensionCommand<SettingsUpdatedMessage> = {
                                        sender: 'asbplayer-video-tab',
                                        message: {
                                            command: 'settings-updated',
                                        },
                                    };
                                    send(settingsUpdatedCommand);
                                })
                                .catch((error) => asbError('anki/ui', 'Failed to save Anki export settings:', error));
                            return;
                        }
                        case 'card-updated-dialog': {
                            const cardUpdatedDialogCommand: TabToExtensionCommand<CardUpdatedDialogMessage> = {
                                sender: 'asbplayer-video-tab',
                                message: message as CardUpdatedDialogMessage,
                            };
                            send(cardUpdatedDialogCommand);
                            return;
                        }
                        case 'card-exported-dialog': {
                            const cardExportedDialogCommand: TabToExtensionCommand<CardExportedDialogMessage> = {
                                sender: 'asbplayer-video-tab',
                                message: message as CardExportedDialogMessage,
                            };
                            send(cardExportedDialogCommand);
                            return;
                        }
                    }
                })().catch((error) => asbError('anki/ui', error));
            });
        }

        this._frame.show();
        return client;
    }

    private _notifyExported(exportedMessage: AnkiUiBridgeExportedMessage) {
        if (this._unbound || exportedMessage.mode === 'gui') return;
        const warnings = exportedMessage.diagnostics?.filter((diagnostic) => diagnostic.severity === 'warning') ?? [];

        if (exportedMessage.result) {
            const locKey =
                exportedMessage.mode === 'updateLast' || exportedMessage.mode === 'updateSpecific'
                    ? 'info.updatedCard'
                    : 'info.exportedCard';
            this._viewportNotificationStack.notify({
                severity: 'success',
                locKey,
                replacements: { result: exportedMessage.result },
            });
        }

        if (warnings.length > 0) {
            this._viewportNotificationStack.notify({
                severity: 'warning',
                text: formatFieldDiagnostics(warnings, i18n.t),
            });
        }
    }

    unbind() {
        this._unbound = true;
        this._frame.unbind();
    }
}
