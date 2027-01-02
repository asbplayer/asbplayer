import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { MobileOverlayToVideoCommand, ResizeMobileOverlayMessage } from '@project/common';
import ResizeMobileOverlayHandler from '@project/extension/src/handlers/mobile-overlay/resize-mobile-overlay-handler';
import { requestFromTab } from '@project/extension/src/services/messaging';

vi.mock('@project/extension/src/services/messaging', () => ({
    requestFromTab: vi.fn(),
    errorReply: (error: unknown) => ({ asbplayerError: error instanceof Error ? error.message : String(error) }),
}));

describe('resize mobile overlay background handler', () => {
    beforeEach(() => {
        fakeBrowser.reset();
        vi.stubGlobal('browser', fakeBrowser);
        vi.mocked(requestFromTab).mockReset();
    });

    afterEach(() => {
        fakeBrowser.reset();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('forwards resize requests to the tab and replies after the content script handles them', async () => {
        const tab = await fakeBrowser.tabs.create({ url: 'https://example.com/video' });
        const handler = new ResizeMobileOverlayHandler();
        vi.mocked(requestFromTab).mockResolvedValue(undefined);
        const sendResponse = vi.fn();
        const request: MobileOverlayToVideoCommand<ResizeMobileOverlayMessage> = {
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video',
            message: {
                command: 'resize-mobile-overlay',
                overlayInstanceId: 'overlay',
                width: 500,
                height: 120,
                transient: true,
            },
        };
        const sender = { tab: { id: tab.id } } as unknown as Browser.runtime.MessageSender;

        expect(handler.handle(request, sender, sendResponse)).toBe(true);
        await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith(undefined));
        expect(requestFromTab).toHaveBeenCalledWith(tab.id, request);
    });

    it('does not forward when an extension page receives the overlay reply directly', async () => {
        const tab = await fakeBrowser.tabs.create({ url: fakeBrowser.runtime.getURL('/app.html') });
        const handler = new ResizeMobileOverlayHandler();
        const sendResponse = vi.fn();
        const sender = { tab: { id: tab.id } } as unknown as Browser.runtime.MessageSender;
        const request: MobileOverlayToVideoCommand<ResizeMobileOverlayMessage> = {
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video',
            message: {
                command: 'resize-mobile-overlay',
                overlayInstanceId: 'overlay',
                width: 500,
                height: 120,
            },
        };

        expect(handler.handle(request, sender, sendResponse)).toBe(true);
        await Promise.resolve();
        await Promise.resolve();
        expect(requestFromTab).not.toHaveBeenCalled();
        expect(sendResponse).not.toHaveBeenCalled();
    });

    it('rejects requests without a sender tab and forwards error replies when tab forwarding fails', async () => {
        const handler = new ResizeMobileOverlayHandler();
        const sendResponse = vi.fn();
        const request: MobileOverlayToVideoCommand<ResizeMobileOverlayMessage> = {
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video',
            message: {
                command: 'resize-mobile-overlay',
                overlayInstanceId: 'overlay',
                width: 500,
                height: 120,
            },
        };

        expect(handler.handle(request, {}, sendResponse)).toBe(true);
        expect(sendResponse).toHaveBeenCalledWith({ asbplayerError: 'Cannot resize mobile overlay without a tab' });
        expect(requestFromTab).not.toHaveBeenCalled();

        const tab = await fakeBrowser.tabs.create({ url: 'https://example.com/video' });
        vi.mocked(requestFromTab).mockRejectedValue(new Error('tab unavailable'));
        expect(
            handler.handle(request, { tab: { id: tab.id } } as unknown as Browser.runtime.MessageSender, sendResponse)
        ).toBe(true);
        await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith({ asbplayerError: 'tab unavailable' }));
    });
});
