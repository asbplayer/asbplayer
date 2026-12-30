import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import contentScript from '@/entrypoints/video.content';
import { ViewportNotificationStack } from '@project/extension/src/services/notification-stack-controller';

describe('video content script update alert', () => {
    const triggerMessage = (request: any) =>
        (
            fakeBrowser.runtime.onMessage as unknown as {
                trigger: (message: any, sender: any, sendResponse: (response?: any) => void) => Promise<unknown>;
            }
        ).trigger(request, {}, () => {});

    const video = () => {
        const element = document.createElement('video');
        element.src = 'https://example.com/video.mp4';
        Object.defineProperty(element, 'readyState', {
            configurable: true,
            value: HTMLMediaElement.HAVE_ENOUGH_DATA,
        });
        document.body.appendChild(element);
        return element;
    };

    beforeEach(async () => {
        fakeBrowser.reset();
        Object.assign(fakeBrowser.runtime, { getManifest: () => ({ version: '1.2.3' }) });
        await fakeBrowser.storage.local.set({ shouldShowUpdateAlert: true });
    });

    afterEach(() => {
        window.dispatchEvent(new Event('beforeunload'));
        document.body.replaceChildren();
        vi.restoreAllMocks();
    });

    it('shows the persistent update alert once after subtitles sync', async () => {
        const videoElement = video();
        const notify = vi.spyOn(ViewportNotificationStack.prototype, 'notify');
        const request = {
            sender: 'asbplayer-extension-to-video',
            src: videoElement.src,
            message: {
                command: 'subtitles',
                value: [
                    {
                        text: 'Hello',
                        start: 0,
                        end: 1000,
                        originalStart: 0,
                        originalEnd: 1000,
                        track: 0,
                        index: 0,
                    },
                ],
                name: 'subtitles.srt',
            },
        };

        contentScript.main({} as NonNullable<Parameters<typeof contentScript.main>[0]>);

        await vi.waitFor(
            async () => {
                await triggerMessage(request);
                expect(notify).toHaveBeenCalled();
            },
            { interval: 20, timeout: 2000 }
        );

        expect(notify).toHaveBeenCalledTimes(1);
        expect(notify).toHaveBeenCalledWith({
            key: 'update-alert',
            severity: 'info',
            updateAlert: {
                version: '1.2.3',
                href: expect.stringContaining('/releases/tag/'),
            },
            autoHideDuration: null,
            evictionExempt: true,
        });
        expect(document.querySelector('.asbplayer-notification-viewport-frame')).not.toBeNull();

        await triggerMessage(request);
        expect(notify).toHaveBeenCalledTimes(1);
    });
});
