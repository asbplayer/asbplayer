import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { SettingsProvider } from '@project/common/settings';
import { MockStorageArea } from '@project/extension/src/services/mock-storage-area';
import TabRegistry from '@project/extension/src/services/tab-registry';

let runtimeSendMessage: Mock;
let tabsSendMessage: Mock;

beforeEach(async () => {
    const session = new MockStorageArea();
    const listeners = { addListener: () => {} };
    // A side panel reached through runtime.sendMessage, while another extension page never handles the message.
    runtimeSendMessage = vi.fn(() => new Promise(() => {}));
    tabsSendMessage = vi.fn(async () => undefined);
    (globalThis as any).browser = {
        storage: { session },
        runtime: { sendMessage: runtimeSendMessage },
        tabs: { sendMessage: tabsSendMessage, onRemoved: listeners, onUpdated: listeners, onReplaced: listeners },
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

it('reaches app tabs and returns while a side panel delivery is still pending', async () => {
    const registry = new TabRegistry({} as SettingsProvider);
    const command = { sender: 'asbplayer-extension-to-player', message: { command: 'settings-updated' } };

    expect(await settled(registry.publishCommandToAsbplayers({ commandFactory: () => command }))).toBe(true);
    expect(await settled(registry.publishTabsToAsbplayers())).toBe(true);

    expect(runtimeSendMessage).toHaveBeenCalledWith(command);
    expect(tabsSendMessage).toHaveBeenCalledWith(2, command);
    expect(tabsSendMessage).toHaveBeenCalledWith(
        2,
        expect.objectContaining({ message: expect.objectContaining({ command: 'tabs' }) })
    );
});
