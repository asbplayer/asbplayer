import { asbError, asbTrace, asbWarn } from '@project/common/log';
import type {
    CloseSidePanelMessage,
    Command,
    ExtensionToAsbPlayerCommand,
    Message,
    ToggleSidePanelMessage,
} from '@project/common';
import type TabRegistry from '@project/extension/src/services/tab-registry';
import { setAppRequestedLocation } from '@/services/side-panel';
import { isFirefoxBuild } from '@/services/build-flags';

export default class ToggleSidePanelHandler {
    private readonly _tabRegistry: TabRegistry;
    constructor(tabRegistry: TabRegistry) {
        this._tabRegistry = tabRegistry;
    }

    get sender() {
        return ['asbplayer-video-tab', 'asbplayerv2'];
    }

    get command() {
        return 'toggle-side-panel';
    }

    /**
     * If a location is not specified, toggles the side panel open or closed.
     * Otherwise, sets the app-requested location state, which will update the side panel's location.
     */
    handle(command: Command<Message>, sender: Browser.runtime.MessageSender) {
        const toggleSidePanelMessage = command.message as ToggleSidePanelMessage;

        // Currently we do not support the extension specifying a location inside the side panel.
        // Only the app can specify a location.
        const appRequestedLocation =
            command.sender === 'asbplayer-video-tab' ? undefined : toggleSidePanelMessage.location;

        const windowId = sender.tab?.windowId;
        if (windowId === undefined) {
            asbWarn('side-panel', 'Message sender window is undefined, unable to toggle side panel');
            return false;
        }

        if (appRequestedLocation !== undefined) {
            void setAppRequestedLocation(appRequestedLocation).catch((error) =>
                asbError('side-panel', 'Failed to save the requested panel location:', error)
            );
        }

        // Chrome requires the open call to stay in the user gesture. Looking up heartbeats would yield.
        const panelId = this._tabRegistry.sidePanelIdInWindow(windowId);
        if (panelId) {
            if (appRequestedLocation === undefined) {
                const close: ExtensionToAsbPlayerCommand<CloseSidePanelMessage> = {
                    sender: 'asbplayer-extension-to-player',
                    message: { command: 'close-side-panel' },
                };
                this._tabRegistry.sendToSidePanel(panelId, close);
            }
        } else if (!isFirefoxBuild) {
            asbTrace('side-panel', 'About to open side panel in window', { windowId });
            void browser.sidePanel
                .open({ windowId })
                .catch((error) => asbError('side-panel', 'Failed to open the side panel:', error));
        }

        return false;
    }
}
