import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import BrowserFeaturesHandler from '@project/extension/src/handlers/asbplayerv2/browser-features-handler';

vi.mock('@project/extension/src/services/build-flags', () => ({ isFirefoxBuild: false }));

beforeEach(() => {
    vi.stubGlobal('browser', {
        sidePanel: {},
        runtime: {
            getURL: (path: string) => `chrome-extension://ext-id${path}`,
            lastError: undefined,
        },
        windows: {
            get: vi.fn((windowId: number, cb: (window: { type: string }) => void) =>
                cb({ type: windowId === 2 ? 'app' : 'normal' })
            ),
        },
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

const command = { sender: 'asbplayerv2', message: { command: 'browser-features' } };

it('recognizes the side panel by its extension URL even without sender.tab', () => {
    const handler = new BrowserFeaturesHandler();
    const sendResponse = vi.fn();

    const keepsChannelOpen = handler.handle(command, { url: 'chrome-extension://ext-id/sidepanel.html' }, sendResponse);

    expect(keepsChannelOpen).toBe(false);
    expect(sendResponse).toHaveBeenCalledWith({ sidePanel: true });
    expect(browser.windows.get).not.toHaveBeenCalled();
});

it('reports sidePanel false for PWA app windows and true for normal browser windows', () => {
    const handler = new BrowserFeaturesHandler();
    const normalReply = vi.fn();
    const pwaReply = vi.fn();

    expect(handler.handle(command, { tab: { windowId: 1 } } as Browser.runtime.MessageSender, normalReply)).toBe(true);
    expect(handler.handle(command, { tab: { windowId: 2 } } as Browser.runtime.MessageSender, pwaReply)).toBe(true);

    expect(normalReply).toHaveBeenCalledWith({ sidePanel: true });
    expect(pwaReply).toHaveBeenCalledWith({ sidePanel: false });
});
