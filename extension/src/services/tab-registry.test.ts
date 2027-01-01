import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { SettingsProvider } from '@project/common/settings';
import { MockStorageArea } from '@project/extension/src/services/mock-storage-area';
import TabRegistry from '@project/extension/src/services/tab-registry';
import { CachingStorageArea, ReadOnlyStorageArea } from '@project/extension/src/services/tab-registry-storage';

let runtimeSendMessage: Mock;
let tabsSendMessage: Mock;
let session: MockStorageArea;
let onRemovedListeners: ((tabId: number) => void)[];

// Like the real storage.session, hands out copies, so in-place changes never reach the stored value.
class CloningStorageArea extends MockStorageArea {
    override async get(keys?: string | string[] | { [key: string]: any } | null) {
        return structuredClone(await super.get(keys));
    }

    override async set(items: { [key: string]: any }) {
        await super.set(structuredClone(items));
    }
}

beforeEach(async () => {
    session = new CloningStorageArea();
    onRemovedListeners = [];
    const listeners = { addListener: () => {} };
    runtimeSendMessage = vi.fn(() => new Promise(() => {}));
    tabsSendMessage = vi.fn(async () => undefined);
    (globalThis as any).browser = {
        storage: { session },
        runtime: { sendMessage: runtimeSendMessage },
        tabs: {
            sendMessage: tabsSendMessage,
            onRemoved: { addListener: (l: (tabId: number) => void) => onRemovedListeners.push(l) },
            onUpdated: listeners,
            onReplaced: listeners,
        },
    };
    // The side panel is listed before the app tab, so a sequential fan-out reaches it first.
    await session.set({
        tabRegistryAsbplayers: {
            sidePanel: { id: 'sidePanel', sidePanel: true, timestamp: Date.now(), videoPlayer: false },
            app: { id: 'app', tab: { id: 2, title: '', url: '' }, timestamp: Date.now(), videoPlayer: false },
        },
    });
});

afterEach(() => {
    delete (globalThis as any).browser;
});

const settled = (promise: Promise<unknown>) =>
    Promise.race([promise.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 50))]);

it('delivers commands and heartbeats directly to the side panel without broadcasting', async () => {
    const registry = new TabRegistry({} as SettingsProvider, session);
    const postMessage = vi.fn();
    const listeners = { addListener: () => {} };
    registry.onSidePanelConnected('sidePanel', {
        postMessage,
        onMessage: listeners,
        onDisconnect: listeners,
    } as unknown as Browser.runtime.Port);
    const command = { sender: 'asbplayer-extension-to-player', message: { command: 'settings-updated' } };

    expect(await settled(registry.publishCommandToAsbplayers({ commandFactory: () => command }))).toBe(true);
    expect(await settled(registry.publishTabsToAsbplayers())).toBe(true);

    await registry.onAsbplayerHeartbeat(undefined, {
        command: 'heartbeat',
        id: 'sidePanel',
        videoPlayer: false,
        sidePanel: true,
    });

    expect(runtimeSendMessage).not.toHaveBeenCalled();
    expect(postMessage.mock.calls.map(([command]) => command.message.command)).toEqual([
        'settings-updated',
        'tabs',
        'tabs',
    ]);
    expect(tabsSendMessage).toHaveBeenCalledWith(2, command);
    expect(tabsSendMessage).toHaveBeenCalledWith(
        2,
        expect.objectContaining({ message: expect.objectContaining({ command: 'tabs' }) })
    );
});

it('skips a stale side panel without broadcasting or blocking app tabs', async () => {
    const registry = new TabRegistry(settings, session);
    await registry.publishTabsToAsbplayers();
    expect(runtimeSendMessage).not.toHaveBeenCalled();
    expect(tabsSendMessage).toHaveBeenCalledTimes(1);
});

const settings = {} as SettingsProvider;
const slowTab = { id: 7, title: 't', url: 'https://example.com' } as Browser.tabs.Tab;
const videoHeartbeat = { subscribed: true, synced: false, realSrc: 'real' } as any;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

it('background registry reads each key from storage once across many heartbeats', async () => {
    const get = vi.spyOn(session, 'get');
    const registry = new TabRegistry(settings, new CachingStorageArea(session));

    for (let i = 0; i < 10; i++) {
        await registry.onVideoElementHeartbeat(slowTab, 'video', videoHeartbeat);
        await registry.onAsbplayerHeartbeat(slowTab, { id: 'app', videoPlayer: false } as any);
        await flush();
    }

    expect(get.mock.calls.filter(([key]) => key === 'tabRegistryVideoElements')).toHaveLength(1);
    expect(get.mock.calls.filter(([key]) => key === 'tabRegistryAsbplayers')).toHaveLength(1);
    expect((await registry.activeVideoTabModels()).map((v) => v.id)).toEqual([7]);
    expect((await registry.asbplayerInstances()).map((a) => a.id)).toContain('app');
    expect(Object.keys((await session.get('tabRegistryVideoElements')).tabRegistryVideoElements)).toEqual(['7:video']);
});

it('background registry removes entries of a removed tab from the cache and from storage', async () => {
    const registry = new TabRegistry(settings, new CachingStorageArea(session));
    await registry.onVideoElementHeartbeat(slowTab, 'video', videoHeartbeat);
    await registry.onAsbplayerHeartbeat(slowTab, { id: 'app', videoPlayer: false } as any);
    await flush();

    onRemovedListeners.forEach((l) => l(7));
    await flush();

    expect(await registry.activeVideoTabModels()).toEqual([]);
    expect((await registry.asbplayerInstances()).map((a) => a.id)).not.toContain('app');
    expect((await session.get('tabRegistryVideoElements')).tabRegistryVideoElements).toEqual({});
    expect(Object.keys((await session.get('tabRegistryAsbplayers')).tabRegistryAsbplayers)).not.toContain('app');
});

it('background registry prunes stale side panels from the cache and from storage', async () => {
    const registry = new TabRegistry(settings, new CachingStorageArea(session));
    const stale = { id: 'stale', sidePanel: true, timestamp: Date.now() - 6000, videoPlayer: false };
    await session.set({ tabRegistryAsbplayers: { stale } });

    expect(await registry.asbplayerInstances()).toEqual([]);
    expect((await session.get('tabRegistryAsbplayers')).tabRegistryAsbplayers).toEqual({});

    // The cache holds the pruned list too: a second read neither reloads nor prunes and writes again.
    const get = vi.spyOn(session, 'get');
    const set = vi.spyOn(session, 'set');
    expect(await registry.asbplayerInstances()).toEqual([]);
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
});

it('read-only registry sees what the background registry writes, including later writes', async () => {
    const background = new TabRegistry(settings, new CachingStorageArea(session));
    const ui = new TabRegistry(settings, new ReadOnlyStorageArea(session));
    expect(await ui.activeVideoTabModels()).toEqual([]);

    await background.onVideoElementHeartbeat(slowTab, 'video', videoHeartbeat);
    await background.onAsbplayerHeartbeat(slowTab, { id: 'app', videoPlayer: false } as any);
    await flush();

    expect((await ui.activeVideoTabModels()).map((v) => v.id)).toEqual([7]);
    expect((await ui.asbplayerInstances()).map((a) => a.id)).toContain('app');
});

it('read-only registry returns a pruned side panel list without writing', async () => {
    const stale = { id: 'stale', sidePanel: true, timestamp: Date.now() - 6000, videoPlayer: false };
    const fresh = { id: 'fresh', sidePanel: true, timestamp: Date.now(), videoPlayer: false };
    await session.set({ tabRegistryAsbplayers: { stale, fresh } });
    const set = vi.spyOn(session, 'set');
    const ui = new TabRegistry(settings, new ReadOnlyStorageArea(session));

    expect((await ui.asbplayerInstances()).map((a) => a.id)).toEqual(['fresh']);

    expect(set).not.toHaveBeenCalled();
    expect(Object.keys((await session.get('tabRegistryAsbplayers')).tabRegistryAsbplayers)).toEqual(['stale', 'fresh']);
});

it('read-only registry ignores tab removal without writing or failing', async () => {
    const background = new TabRegistry(settings, new CachingStorageArea(session));
    await background.onVideoElementHeartbeat(slowTab, 'video', videoHeartbeat);
    await flush();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const set = vi.spyOn(session, 'set');
    const uiListenersStart = onRemovedListeners.length;
    const ui = new TabRegistry(settings, new ReadOnlyStorageArea(session));
    expect(onRemovedListeners.length).toBe(uiListenersStart + 1);

    // Only the UI registry's own listener, the background one would legitimately write.
    onRemovedListeners.slice(uiListenersStart).forEach((l) => l(7));
    await flush();
    await flush();
    process.off('unhandledRejection', unhandled);

    expect(unhandled).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect((await ui.activeVideoTabModels()).map((v) => v.id)).toEqual([7]);
});
