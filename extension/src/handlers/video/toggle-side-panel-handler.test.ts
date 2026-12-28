import { afterEach, expect, it, vi } from 'vitest';
import type { SettingsProvider } from '@project/common/settings';
import { MockStorageArea } from '@/services/mock-storage-area';
import { connectSidePanel, getAppRequestedLocation } from '@/services/side-panel';
import TabRegistry from '@/services/tab-registry';
import ToggleSidePanelHandler from '@project/extension/src/handlers/video/toggle-side-panel-handler';

vi.mock('@/services/build-flags', () => ({ isFirefoxBuild: false }));

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('toggles only the sender window synchronously and keeps the panel open for app navigation', async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    const listeners = { addListener: () => {} };
    vi.stubGlobal('browser', {
        sidePanel: { open },
        storage: { local: new MockStorageArea() },
        tabs: { onRemoved: listeners, onUpdated: listeners, onReplaced: listeners },
    });
    const registry = new TabRegistry({} as SettingsProvider, new MockStorageArea());
    const handler = new ToggleSidePanelHandler(registry);
    const sender = { tab: { windowId: 1 } } as Browser.runtime.MessageSender;
    const toggle = () =>
        handler.handle({ sender: 'asbplayer-video-tab', message: { command: 'toggle-side-panel' } }, sender);

    function register(id: string, windowId: number) {
        const postMessage = vi.fn();
        let disconnect: () => void;
        registry.onSidePanelConnected(id, {
            postMessage,
            onMessage: { addListener: (listen: (message: { windowId: number }) => void) => listen({ windowId }) },
            onDisconnect: { addListener: (listen: () => void) => (disconnect = listen) },
        } as unknown as Browser.runtime.Port);
        return { postMessage, disconnect: () => disconnect() };
    }

    const other = register('other', 2);
    toggle();
    expect(open).toHaveBeenCalledWith({ windowId: 1 });
    const panel = register('panel', 1);
    const navigate = { sender: 'asbplayerv2', message: { command: 'toggle-side-panel', location: 'statistics' } };
    handler.handle(navigate, sender);
    expect(await getAppRequestedLocation()).toBe('statistics');
    expect(panel.postMessage).not.toHaveBeenCalled();

    toggle();
    expect(open).toHaveBeenCalledTimes(1);
    expect(panel.postMessage).toHaveBeenCalledWith({
        sender: 'asbplayer-extension-to-player',
        message: { command: 'close-side-panel' },
    });
    expect(other.postMessage).not.toHaveBeenCalled();
    panel.disconnect();
    toggle();
    expect(open).toHaveBeenCalledTimes(2);
});

it('registers the window again after a worker disconnect and stops reconnecting on cleanup', async () => {
    vi.useFakeTimers();
    const disconnect = vi.fn();
    const postMessage = vi.fn();
    let disconnected!: () => void;
    const connect = vi.fn(() => ({
        postMessage,
        disconnect,
        onMessage: { addListener: () => {} },
        onDisconnect: { addListener: (listener: () => void) => (disconnected = listener) },
    }));
    vi.stubGlobal('browser', {
        runtime: { id: 'test', connect },
        windows: { getCurrent: async () => ({ id: 7 }) },
    });

    const close = connectSidePanel('panel');
    await vi.runAllTimersAsync();
    expect(postMessage).toHaveBeenCalledWith({ windowId: 7 });
    disconnected();
    await vi.runAllTimersAsync();
    expect(connect).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenCalledTimes(2);
    disconnected();
    close();
    await vi.runAllTimersAsync();
    expect(connect).toHaveBeenCalledTimes(2);
});
