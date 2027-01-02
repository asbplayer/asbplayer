import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import RequestNotificationStackModelHandler from '@project/extension/src/handlers/notification-stack/request-model-handler';
import UpdateNotificationStackModelHandler from '@project/extension/src/handlers/notification-stack/update-model-handler';
import NotificationStackForwarderHandler from '@project/extension/src/handlers/notification-stack/notification-stack-forwarder-handler';
import { requestFromTab, sendToTab } from '@project/extension/src/services/messaging';

vi.mock('@project/extension/src/services/messaging', () => ({
    requestFromTab: vi.fn(),
    sendToTab: vi.fn(),
    errorReply: (error: unknown) => ({ asbplayerError: error instanceof Error ? error.message : String(error) }),
}));

describe('notification stack background handlers', () => {
    beforeEach(() => {
        fakeBrowser.reset();
        vi.stubGlobal('browser', fakeBrowser);
        vi.mocked(requestFromTab).mockReset();
        vi.mocked(sendToTab).mockReset();
    });

    afterEach(() => {
        fakeBrowser.reset();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const command = (sender: string, message: any) => ({ sender, message });

    it('forwards model requests to the tab and replies with the model', async () => {
        const tab = await fakeBrowser.tabs.create({ url: 'https://example.com/video' });
        const sender = { tab: { id: tab.id } } as unknown as Browser.runtime.MessageSender;
        const handler = new RequestNotificationStackModelHandler();
        const model = { stackId: 's', notifications: [], anchor: 'bottom' };
        vi.mocked(requestFromTab).mockResolvedValue(model);
        const sendResponse = vi.fn();
        const request = command('asbplayer-notification-stack-to-video', {
            command: 'request-notification-stack-model',
            stackId: 's',
        });

        expect(handler.handle(request, sender, sendResponse)).toBe(true);
        await vi.waitFor(() => expect(sendResponse).toHaveBeenCalledWith(model));
        expect(requestFromTab).toHaveBeenCalledWith(tab.id, request);
    });

    it('does not forward requests when an extension page answers itself', async () => {
        const tab = await fakeBrowser.tabs.create({ url: fakeBrowser.runtime.getURL('/app.html') });
        const sender = { tab: { id: tab.id } } as unknown as Browser.runtime.MessageSender;
        const handler = new RequestNotificationStackModelHandler();
        const sendResponse = vi.fn();

        expect(
            handler.handle(
                command('asbplayer-notification-stack-to-video', {
                    command: 'request-notification-stack-model',
                    stackId: 's',
                }),
                sender,
                sendResponse
            )
        ).toBe(true);
        await Promise.resolve();
        await Promise.resolve();
        expect(requestFromTab).not.toHaveBeenCalled();
        expect(sendResponse).not.toHaveBeenCalled();
    });

    it('forwards other iframe commands to the sender tab', async () => {
        const tab = await fakeBrowser.tabs.create({ url: 'https://example.com/video' });
        const sender = { tab: { id: tab.id } } as unknown as Browser.runtime.MessageSender;
        const handler = new NotificationStackForwarderHandler();
        const request = command('asbplayer-notification-stack-to-video', {
            command: 'notification-stack-event',
            stackId: 's',
            event: { type: 'dismiss', key: 'k' },
        });

        expect(handler.handle(request, sender)).toBe(false);
        await vi.waitFor(() => expect(sendToTab).toHaveBeenCalledWith(tab.id, request));
    });

    it('rewrites the sender when forwarding model updates to the tab', async () => {
        const tab = await fakeBrowser.tabs.create({ url: 'https://example.com/video' });
        const sender = { tab: { id: tab.id } } as unknown as Browser.runtime.MessageSender;
        const handler = new UpdateNotificationStackModelHandler();
        const model = { stackId: 's', notifications: [], anchor: 'bottom' };
        const request = command('asbplayer-notification-stack-host', {
            command: 'update-notification-stack-model',
            model,
        });

        await handler.handle(request, sender);
        expect(sendToTab).toHaveBeenCalledWith(tab.id, {
            ...request,
            sender: 'asbplayer-video-to-notification-stack',
        });
    });
});
