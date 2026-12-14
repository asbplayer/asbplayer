import type {
    Command,
    ExtensionToAsbPlayerCommand,
    ExtensionToVideoCommand,
    Message,
    SettingsUpdatedMessage,
} from '@project/common';
import { asbError } from '@project/common/util/log';
import type TabRegistry from '@project/extension/src/services/tab-registry';
import type { SettingsProvider } from '@project/common/settings';
import { primeLocalization } from '@project/extension/src/services/localization-fetcher';
import { bindWebSocketClient, unbindWebSocketClient } from '@project/extension/src/services/web-socket-client-binding';
import type { CopyHistoryRepository } from '@project/common/copy-history';
import { sendToTab } from '@project/extension/src/services/messaging';

export default class RefreshSettingsHandler {
    private readonly _tabRegistry: TabRegistry;
    private readonly _settingsProvider: SettingsProvider;
    private readonly _copyHistoryRepository: CopyHistoryRepository;

    constructor(
        tabRegistry: TabRegistry,
        settingsProvider: SettingsProvider,
        copyHistoryRepository: CopyHistoryRepository
    ) {
        this._tabRegistry = tabRegistry;
        this._settingsProvider = settingsProvider;
        this._copyHistoryRepository = copyHistoryRepository;
    }

    get sender() {
        return [
            'asbplayer-popup',
            'asbplayer-settings',
            'asbplayer-mobile-overlay',
            'asbplayer-video',
            'asbplayer-video-tab',
        ];
    }

    get command() {
        return 'settings-updated';
    }

    handle(command: Command<Message>, sender: Browser.runtime.MessageSender) {
        void this._settingsProvider
            .get(['language', 'webSocketClientEnabled'])
            .then(({ language, webSocketClientEnabled }) => {
                void primeLocalization(language).catch((error) =>
                    asbError('localization', 'Failed to refresh localization:', error)
                );

                if (webSocketClientEnabled) {
                    void bindWebSocketClient(
                        this._settingsProvider,
                        this._tabRegistry,
                        this._copyHistoryRepository
                    ).catch((error) => asbError('web-socket', 'Failed to update the WebSocket client:', error));
                } else {
                    unbindWebSocketClient();
                }
            })
            .catch((error) => asbError('settings', 'Failed to refresh settings-dependent services:', error));
        void this._tabRegistry.publishCommandToVideoElements((videoElement) => {
            const settingsUpdatedCommand: ExtensionToVideoCommand<SettingsUpdatedMessage> = {
                sender: 'asbplayer-extension-to-video',
                message: {
                    command: 'settings-updated',
                },
                src: videoElement.src,
            };
            return settingsUpdatedCommand;
        });
        void this._tabRegistry.publishCommandToAsbplayers({
            commandFactory: () => {
                const settingsUpdatedCommand: ExtensionToAsbPlayerCommand<SettingsUpdatedMessage> = {
                    sender: 'asbplayer-extension-to-player',
                    message: {
                        command: 'settings-updated',
                    },
                };
                return settingsUpdatedCommand;
            },
        });
        void browser.tabs
            .query({ url: `${browser.runtime.getURL('/options.html')}` })
            .then((tabs) => {
                for (const t of tabs) {
                    // Skip the settings page that made the change, since it already has the new values
                    if (t.id !== undefined && t.id !== sender.tab?.id) {
                        sendToTab(t.id, {
                            sender: 'asbplayer-extension-to-settings',
                            message: {
                                command: 'settings-updated',
                            },
                        });
                    }
                }
            })
            .catch((error) => asbError('settings', 'Failed to find the settings page:', error));
        return false;
    }
}
