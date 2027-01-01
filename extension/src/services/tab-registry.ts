import type {
    AckTabsMessage,
    AsbplayerHeartbeatMessage,
    AsbplayerInstance,
    Command,
    ExtensionToAsbPlayerCommandTabsCommand,
    ExtensionToVideoCommand,
    Message,
    MessageWithId,
    SidePanelLocation,
    VideoHeartbeatMessage,
    VideoTabModel,
    SubtitleTrack,
} from '@project/common';
import type { SettingsProvider } from '@project/common/settings';
import { v4 as uuidv4 } from 'uuid';
import { sendToTab } from '@project/extension/src/services/messaging';
import type { TabRegistryStorage } from '@project/extension/src/services/tab-registry-storage';

interface SlimTab {
    id: number;
    title: string;
    url: string;
    faviconUrl?: string;
}

export interface Asbplayer {
    id: string;
    tab?: SlimTab;
    sidePanel?: boolean;
    sidePanelAppRequestedLocation?: SidePanelLocation;
    timestamp: number;
    receivedTabs?: VideoTabModel[];
    videoPlayer: boolean;
    loadedSubtitles?: boolean;
    subtitleTracks?: SubtitleTrack[];
    syncedVideoElement?: VideoTabModel;
}

export interface VideoElement {
    src: string;
    /** Video element's real src string, different from the registered one. */
    realSrc: string;
    tab: SlimTab;
    timestamp: number;
    subscribed: boolean;
    synced: boolean;
    syncedTimestamp?: number;
    loadedSubtitles?: boolean;
    subtitleTracks?: SubtitleTrack[];
}

export default class TabRegistry {
    private readonly _settings: SettingsProvider;
    private readonly _storage: TabRegistryStorage;
    private readonly _sidePanelsById = new Map<string, { port: Browser.runtime.Port; windowId?: number }>();
    private _onSyncedElementCallbacks: (() => void)[] = [];
    private _onAsbplayerInstanceCallbacks: (() => void)[] = [];

    constructor(settings: SettingsProvider, storage: TabRegistryStorage) {
        this._settings = settings;
        this._storage = storage;

        // Update video element state on tab changes
        // Triggers events for when synced video elements appear/disappear
        browser.tabs.onRemoved.addListener((tabId) => {
            void this._removeVideoElementsInTab(tabId);
            void this._removeAsbplayersInTab(tabId);
        });
        browser.tabs.onUpdated.addListener((tabId, updateInfo) => {
            let shouldGarbageCollect = false;

            if (updateInfo.status === 'loading' && updateInfo.url === undefined) {
                // New tab, or tab was refreshed
                shouldGarbageCollect = true;
            } else if (updateInfo.url !== undefined) {
                // Navigated to different URL
                shouldGarbageCollect = true;
            }

            if (shouldGarbageCollect) {
                void this._removeVideoElementsInTab(tabId);
                void this._removeAsbplayersInTab(tabId);
            }
        });

        // A replaced tab (e.g. Chrome reactivating a discarded tab under a new id) fires
        // onReplaced, not onRemoved, for the old id...without this the old id's bound
        // media would remain in the registry forever.
        browser.tabs.onReplaced.addListener((_addedTabId, removedTabId) => {
            void this._removeVideoElementsInTab(removedTabId);
            void this._removeAsbplayersInTab(removedTabId);
        });
    }

    private async _fetchVideoElementState(): Promise<{ [key: string]: VideoElement }> {
        const result = await this._storage.get('tabRegistryVideoElements');
        return (result && (result.tabRegistryVideoElements as { [key: string]: VideoElement })) ?? {};
    }

    private async _saveVideoElementState(state: { [key: string]: VideoElement }) {
        await this._storage.set({ tabRegistryVideoElements: state });
    }

    private async _removeVideoElementsInTab(tabId: number) {
        await this._videoElements((videoElements) => {
            let changed = false;

            for (const [k, v] of Object.entries(videoElements)) {
                if (v.tab.id === tabId) {
                    delete videoElements[k];
                    changed = true;
                }
            }

            return changed;
        });
    }

    private async _videoElements(mutator?: (videoElements: { [key: string]: VideoElement }) => boolean) {
        const videoElements = await this._fetchVideoElementState();
        const oldVideoElements = { ...videoElements };

        let changed = false;

        if (mutator !== undefined) {
            changed = mutator(videoElements) || changed;
        }

        if (changed) {
            await this._saveVideoElementState(videoElements);
        }

        const oldSyncedElementExists = Object.values(oldVideoElements).find((v) => v.synced) !== undefined;
        const syncedElementExists = Object.values(videoElements).find((v) => v.synced) !== undefined;

        if (this._onSyncedElementCallbacks.length > 0 && !oldSyncedElementExists && syncedElementExists) {
            for (const c of this._onSyncedElementCallbacks) {
                c();
            }
        }

        return videoElements;
    }

    private async _fetchAsbplayerState(): Promise<{ [key: string]: Asbplayer }> {
        const result = await this._storage.get('tabRegistryAsbplayers');
        return (result && (result.tabRegistryAsbplayers as { [key: string]: Asbplayer })) ?? {};
    }

    private async _saveAsbplayerState(state: { [key: string]: Asbplayer }) {
        await this._storage.set({ tabRegistryAsbplayers: state });
    }

    private async _removeAsbplayersInTab(tabId: number) {
        await this._asbplayers((asbplayers) => {
            let changed = false;

            for (const [k, v] of Object.entries(asbplayers)) {
                if (v.tab?.id === tabId) {
                    delete asbplayers[k];
                    changed = true;
                }
            }

            return changed;
        });
    }

    private async _asbplayers(mutator?: (asbplayers: { [key: string]: Asbplayer }) => boolean) {
        const asbplayers = await this._fetchAsbplayerState();
        const oldAsbplayers = { ...asbplayers };
        let changed = false;
        const now = Date.now();

        for (const id in asbplayers) {
            const asbplayer = asbplayers[id];
            const disappeared = asbplayer.sidePanel && now - asbplayer.timestamp >= 5000;

            if (disappeared) {
                changed = true;
                delete asbplayers[id];
            }
        }

        if (mutator !== undefined) {
            changed = mutator(asbplayers) || changed;
        }

        let newAsplayerAppeared = false;

        if (changed) {
            await this._saveAsbplayerState(asbplayers);
            newAsplayerAppeared = Object.keys(asbplayers).some((asbplayerId) => !(asbplayerId in oldAsbplayers));
        }

        if (newAsplayerAppeared) {
            for (const c of this._onAsbplayerInstanceCallbacks) {
                c();
            }
        }

        return asbplayers;
    }

    async onAsbplayerHeartbeat(
        tab: Browser.tabs.Tab | undefined,
        {
            id: asbplayerId,
            videoPlayer,
            sidePanel,
            sidePanelAppRequestedLocation,
            receivedTabs,
            loadedSubtitles,
            subtitleTracks,
            syncedVideoElement,
        }: AsbplayerHeartbeatMessage
    ) {
        void this._updateAsbplayers(
            tab,
            asbplayerId,
            videoPlayer,
            sidePanel ?? false,
            sidePanelAppRequestedLocation,
            loadedSubtitles ?? false,
            subtitleTracks,
            receivedTabs,
            syncedVideoElement
        );

        try {
            const command: ExtensionToAsbPlayerCommandTabsCommand = {
                sender: 'asbplayer-extension-to-player',
                message: {
                    command: 'tabs',
                    tabs: await this.activeVideoTabModels(),
                    asbplayers: await this.asbplayerInstances(),
                    ackRequested: false,
                },
            };

            this._sendCommand(asbplayerId, tab?.id, command);
        } catch {
            // Swallow
        }
    }

    async onAsbplayerAckTabs(
        tab: Browser.tabs.Tab | undefined,
        {
            id: asbplayerId,
            videoPlayer,
            sidePanel,
            sidePanelAppRequestedLocation,
            loadedSubtitles,
            subtitleTracks,
            receivedTabs,
            syncedVideoElement,
        }: AckTabsMessage
    ) {
        void this._updateAsbplayers(
            tab,
            asbplayerId,
            videoPlayer,
            sidePanel ?? false,
            sidePanelAppRequestedLocation,
            loadedSubtitles ?? false,
            subtitleTracks,
            receivedTabs,
            syncedVideoElement
        );
    }

    private async _updateAsbplayers(
        tab: Browser.tabs.Tab | undefined,
        asbplayerId: string,
        videoPlayer: boolean,
        sidePanel: boolean,
        sidePanelAppRequestedLocation: SidePanelLocation | undefined,
        loadedSubtitles: boolean,
        subtitleTracks: SubtitleTrack[] | undefined,
        receivedTabs: VideoTabModel[] | undefined,
        syncedVideoElement: VideoTabModel | undefined
    ) {
        const slimTab =
            tab === undefined || tab.id === undefined
                ? undefined
                : {
                      id: tab.id,
                      title: tab.title ?? '',
                      url: tab.url ?? '',
                      faviconUrl: tab.favIconUrl,
                  };
        await this._asbplayers((asbplayers) => {
            asbplayers[asbplayerId] = {
                tab: slimTab,
                id: asbplayerId,
                timestamp: Date.now(),
                receivedTabs,
                sidePanel,
                sidePanelAppRequestedLocation,
                loadedSubtitles,
                subtitleTracks,
                videoPlayer,
                syncedVideoElement,
            };
            return true;
        });
    }

    onSidePanelConnected(id: string, port: Browser.runtime.Port) {
        const panel = { port, windowId: port.sender?.tab?.windowId };
        this._sidePanelsById.set(id, panel);
        port.onMessage.addListener(({ windowId }: { windowId: number }) => {
            panel.windowId = windowId;
        });
        port.onDisconnect.addListener(() => {
            if (this._sidePanelsById.get(id) !== panel) return;
            this._sidePanelsById.delete(id);
            void this._removeAsbplayer(id);
        });
    }

    sidePanelIdInWindow(windowId: number) {
        for (const [id, panel] of this._sidePanelsById) {
            if (panel.windowId === windowId) return id;
        }
    }

    sendToSidePanel(id: string, command: Command<Message>) {
        try {
            this._sidePanelsById.get(id)?.port.postMessage(command);
        } catch {
            // The panel may have closed before onDisconnect ran.
        }
    }

    private async _removeAsbplayer(id: string) {
        await this._asbplayers((asbplayers) => {
            if (id in asbplayers) {
                delete asbplayers[id];
                return true;
            }
            return false;
        });
    }

    async videoElements() {
        return Object.values(await this._videoElements());
    }

    async activeVideoTabModels() {
        const videoElements = await this._videoElements();
        const activeVideoElements: VideoTabModel[] = [];

        for (const id in videoElements) {
            const videoElement = videoElements[id];

            if (videoElement.tab.id) {
                const element: VideoTabModel = {
                    id: videoElement.tab.id,
                    title: videoElement.tab.title,
                    faviconUrl: videoElement.tab.faviconUrl,
                    src: videoElement.src,
                    subscribed: videoElement.subscribed,
                    synced: videoElement.synced,
                    loadedSubtitles: videoElement.loadedSubtitles ?? false,
                    subtitleTracks: videoElement.subtitleTracks,
                    syncedTimestamp: videoElement.syncedTimestamp,
                };
                activeVideoElements.push(element);
            }
        }

        return activeVideoElements;
    }

    async asbplayerInstances() {
        const asbplayers = await this._asbplayers();
        const asbplayerInstances: AsbplayerInstance[] = [];

        for (const asbplayer of Object.values(asbplayers)) {
            asbplayerInstances.push({
                id: asbplayer.id,
                tabId: asbplayer.tab?.id,
                sidePanel: asbplayer.sidePanel ?? false,
                timestamp: asbplayer.timestamp,
                videoPlayer: asbplayer.videoPlayer,
                loadedSubtitles: asbplayer.loadedSubtitles ?? false,
                subtitleTracks: asbplayer.subtitleTracks,
                syncedVideoElement: asbplayer.syncedVideoElement,
            });
        }

        return asbplayerInstances;
    }

    async onVideoElementHeartbeat(
        tab: Browser.tabs.Tab,
        src: string,
        { subscribed, synced, syncedTimestamp, loadedSubtitles, subtitleTracks, realSrc }: VideoHeartbeatMessage
    ) {
        if (tab.id === undefined) {
            return;
        }

        const tabId = tab.id;

        await this._videoElements((videoElements) => {
            videoElements[`${tab.id}:${src}`] = {
                tab: {
                    id: tabId,
                    title: tab.title ?? '',
                    url: tab.url ?? '',
                    faviconUrl: tab.favIconUrl,
                },
                src,
                realSrc,
                subscribed,
                timestamp: Date.now(),
                synced,
                syncedTimestamp,
                loadedSubtitles,
                subtitleTracks,
            };
            return true;
        });
    }

    async onVideoElementDisappeared(tab: Browser.tabs.Tab, src: string) {
        await this._videoElements((videoElements) => {
            const key = `${tab.id}:${src}`;

            if (key in videoElements) {
                delete videoElements[key];
                return true;
            }

            return false;
        });
    }

    onSyncedElement(callback: () => void) {
        this._onSyncedElementCallbacks.push(callback);
    }

    onAsbplayerInstance(callback: () => void) {
        this._onAsbplayerInstanceCallbacks.push(callback);
    }

    async publishTabsToAsbplayers() {
        const tabsCommand: ExtensionToAsbPlayerCommandTabsCommand = {
            sender: 'asbplayer-extension-to-player',
            message: {
                command: 'tabs',
                tabs: await this.activeVideoTabModels(),
                asbplayers: await this.asbplayerInstances(),
                ackRequested: true,
            },
        };

        await this.publishCommandToAsbplayers({
            commandFactory: (asbplayer) => (asbplayer.videoPlayer ? undefined : tabsCommand),
        });
    }

    async publishCommandToAsbplayers<T extends Message>({
        asbplayerId,
        commandFactory,
    }: {
        commandFactory: (asbplayer: Asbplayer) => Command<T> | undefined;
        asbplayerId?: string;
    }) {
        const asbplayers = await this._asbplayers();

        if (asbplayerId !== undefined) {
            if (asbplayerId in asbplayers) {
                const asbplayer = asbplayers[asbplayerId];
                const command = commandFactory(asbplayer);

                if (command !== undefined) {
                    this._sendCommand(asbplayer.id, asbplayer.tab?.id, command);
                }
            }
        } else {
            for (const id in asbplayers) {
                const asbplayer = asbplayers[id];
                const command = commandFactory(asbplayer);

                if (command !== undefined) {
                    this._sendCommand(asbplayer.id, asbplayer.tab?.id, command);
                }
            }
        }
    }

    // Publishes a command carrying a messageId to asbplayer instance(s) and awaits a response
    async publishCommandToAsbplayersAndAwaitResponse<T extends MessageWithId, R extends MessageWithId>({
        asbplayerId,
        commandFactory,
        responseCommand,
        timeoutMs = 5000,
    }: {
        commandFactory: (asbplayer: Asbplayer, messageId: string) => Command<T> | undefined;
        responseCommand: string;
        asbplayerId?: string;
        timeoutMs?: number;
    }): Promise<R | undefined> {
        const messageId = uuidv4();

        return new Promise<R | undefined>((resolve) => {
            let timeout: ReturnType<typeof setTimeout>; // eslint-disable-line prefer-const

            const listener = (request: any) => {
                if (
                    request?.sender === 'asbplayerv2' &&
                    request.message?.command === responseCommand &&
                    request.message.messageId === messageId
                ) {
                    clearTimeout(timeout);
                    browser.runtime.onMessage.removeListener(listener);
                    resolve(request.message as R);
                }
            };

            timeout = setTimeout(() => {
                browser.runtime.onMessage.removeListener(listener);
                resolve(undefined);
            }, timeoutMs);

            browser.runtime.onMessage.addListener(listener);
            void this.publishCommandToAsbplayers({
                asbplayerId,
                commandFactory: (asbplayer) => commandFactory(asbplayer, messageId),
            });
        });
    }

    private _sendCommand(id: string, tabId: number | undefined, command: Command<Message>) {
        if (this._sidePanelsById.has(id)) {
            this.sendToSidePanel(id, command);
        } else if (tabId !== undefined) {
            sendToTab(tabId, command);
        }
    }

    async publishCommandToVideoElements<T extends Message>(
        commandFactory: (videoElement: VideoElement) => ExtensionToVideoCommand<T> | undefined
    ) {
        const videoElements = await this._videoElements();

        for (const id in videoElements) {
            const videoElement = videoElements[id];
            const tabId = videoElement.tab.id;

            if (typeof tabId !== 'undefined') {
                const command = commandFactory(videoElement);

                if (command !== undefined) {
                    sendToTab(tabId, command);
                }
            }
        }
    }

    async publishCommandToVideoElementTabs<T extends Message>(
        commandFactory: (tab: SlimTab) => ExtensionToVideoCommand<T> | undefined
    ) {
        const videoElements = await this._videoElements();
        const tabs: SlimTab[] = [];

        for (const v of Object.values(videoElements)) {
            if (tabs.find((t) => t.id === v.tab.id) === undefined) {
                tabs.push(v.tab);
            }
        }

        if (tabs.length > 0) {
            for (const tab of tabs) {
                const command = commandFactory(tab);

                if (command !== undefined) {
                    sendToTab(tab.id, command);
                }
            }
        }
    }

    async findAsbplayer({
        filter,
        allowTabCreation,
    }: {
        filter?: (asbplayer: Asbplayer) => boolean;
        allowTabCreation: boolean;
    }): Promise<string | undefined> {
        let chosenAsbplayerId = null;
        const now = Date.now();
        let min = null;

        const asbplayers = await this._asbplayers();
        let asbplayerTabCount = 0;

        for (const id in asbplayers) {
            const asbplayer = asbplayers[id];

            if (!asbplayer.sidePanel) {
                ++asbplayerTabCount;
            }

            if (filter === undefined || filter(asbplayer)) {
                const elapsed = now - asbplayer.timestamp;

                if (min === null || elapsed < min) {
                    min = elapsed;
                    chosenAsbplayerId = asbplayer.id;
                }
            }
        }

        if (chosenAsbplayerId) {
            return chosenAsbplayerId;
        }

        if (allowTabCreation) {
            if (asbplayerTabCount === 0) {
                await this._createNewTab();
            }

            return new Promise((resolve, reject) => {
                void this._anyAsbplayerTab(resolve, reject, 0, 10, filter);
            });
        }

        return undefined;
    }

    async findAsbplayerTab({ filter }: { filter?: (asbplayer: Asbplayer) => boolean }): Promise<SlimTab | undefined> {
        let chosenTab: SlimTab | undefined;
        let min: number | null = null;
        const now = Date.now();
        const asbplayers = await this._asbplayers();

        for (const asbplayer of Object.values(asbplayers)) {
            if (!asbplayer.tab) continue;
            if (filter !== undefined && !filter(asbplayer)) continue;
            const elapsed = now - asbplayer.timestamp;
            if (min === null || elapsed < min) {
                min = elapsed;
                chosenTab = asbplayer.tab;
            }
        }

        return chosenTab;
    }

    async _createNewTab() {
        const activeTabs = await browser.tabs.query({ active: true });
        const activeTabIndex = !activeTabs || activeTabs.length === 0 ? undefined : activeTabs[0].index + 1;
        return browser.tabs.create({
            active: false,
            url: await this._settings.getSingle('streamingAppUrl'),
            index: activeTabIndex,
        });
    }

    async _anyAsbplayerTab(
        resolve: (value: string | PromiseLike<string>) => void,
        reject: (reason?: any) => void,
        attempt: number,
        maxAttempts: number,
        filter?: (asbplayer: Asbplayer) => boolean
    ) {
        if (attempt >= maxAttempts) {
            reject(new Error('Could not find or create an asbplayer tab'));
            return;
        }

        const asbplayers = await this._asbplayers();

        for (const id in asbplayers) {
            if (filter === undefined || filter(asbplayers[id])) {
                resolve(id);
                return;
            }
        }

        setTimeout(() => {
            void this._anyAsbplayerTab(resolve, reject, attempt + 1, maxAttempts, filter);
        }, 1000);
    }

    async focusTabForMediaId(mediaId: string) {
        if (!mediaId) {
            return;
        }
        try {
            const videoElements = await this.activeVideoTabModels();
            let tabId = videoElements.find((videoElement) => videoElement.src === mediaId)?.id;
            if (tabId === undefined) {
                tabId = (await this.findAsbplayerTab({ filter: (asbplayer) => asbplayer.id === mediaId }))?.id;
            }
            if (tabId === undefined) return;

            const targetTab = await browser.tabs.get(tabId);
            if (targetTab.windowId !== undefined) {
                const targetWindow = await browser.windows.get(targetTab.windowId);
                if (!targetWindow.focused) {
                    await browser.windows.update(targetTab.windowId, { focused: true });
                }
            }
            if (!targetTab.active) {
                await browser.tabs.update(tabId, { active: true });
            }
        } catch {
            // Best effort only
        }
    }
}
