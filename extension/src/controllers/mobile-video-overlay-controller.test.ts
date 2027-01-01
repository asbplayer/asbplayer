import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileVideoOverlayController } from '@project/extension/src/controllers/mobile-video-overlay-controller';
import type { CachingElementOverlay } from '@project/extension/src/services/element-overlay';
import { OffsetAnchor } from '@project/extension/src/services/element-overlay';

describe('MobileVideoOverlayController overlay reuse', () => {
    beforeEach(() => {
        vi.stubGlobal('browser', {
            runtime: {
                getURL: (path: string) => `moz-extension://test${path}`,
                onMessage: {
                    addListener: () => {},
                    removeListener: () => {},
                },
            },
        });
    });

    afterEach(() => {
        document.body.replaceChildren();
        vi.unstubAllGlobals();
    });

    const createController = () => {
        const video = document.createElement('video');
        Object.defineProperty(video, 'paused', { configurable: true, value: true });
        video.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360 }) as DOMRect;
        const context = {
            video,
            registeredVideoSrc: 'video-src',
            synced: true,
            recordingMedia: false,
        };
        const controller = new MobileVideoOverlayController(context as any, OffsetAnchor.top);
        controller.enabled = true;
        return controller;
    };

    it('updates anchor container classes through the same overlay without recreating it', () => {
        const controller = createController();
        const overlay = (controller as any)._overlay as CachingElementOverlay;
        expect(document.querySelector('.asbplayer-mobile-video-overlay-container-top')).not.toBeNull();

        controller.offsetAnchor = OffsetAnchor.bottom;

        expect((controller as any)._overlay).toBe(overlay);
        expect(overlay.offsetAnchor).toBe(OffsetAnchor.bottom);
        expect(document.querySelector('.asbplayer-mobile-video-overlay-container-top')).toBeNull();
        expect(document.querySelector('.asbplayer-mobile-video-overlay-container-bottom')).not.toBeNull();
        controller.unbind();
    });

    it('keeps and reuses the overlay across disposeOverlay and unbind', () => {
        const controller = createController();
        const overlay = (controller as any)._overlay as CachingElementOverlay;

        controller.disposeOverlay();
        expect((controller as any)._showing).toBe(false);
        expect(document.querySelector('.asbplayer-mobile-video-overlay-container-top')).toBeNull();

        controller.show();
        expect((controller as any)._overlay).toBe(overlay);
        expect(document.querySelector('.asbplayer-mobile-video-overlay-container-top')).not.toBeNull();

        controller.unbind();
        expect((controller as any)._overlay).toBe(overlay);
        expect((controller as any)._bound).toBe(false);
        expect(document.querySelector('.asbplayer-mobile-video-overlay-container-top')).toBeNull();
    });

    it('invalidates cached iframe HTML when anchor toggles while hidden', () => {
        const controller = createController();
        const firstIframe = document.querySelector<HTMLIFrameElement>('iframe');
        const firstOverlayId = new URL(firstIframe!.src).searchParams.get('overlayId');

        controller.hide();
        controller.offsetAnchor = OffsetAnchor.bottom;
        controller.offsetAnchor = OffsetAnchor.top;
        controller.show();

        const nextIframe = document.querySelector<HTMLIFrameElement>('iframe');
        const nextOverlayId = new URL(nextIframe!.src).searchParams.get('overlayId');
        expect(nextOverlayId).not.toBe(firstOverlayId);
        expect(nextOverlayId).toBe((controller as any)._overlayInstanceId);
        controller.unbind();
    });
});
