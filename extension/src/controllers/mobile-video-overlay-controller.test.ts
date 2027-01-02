import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { MobileVideoOverlayController } from '@project/extension/src/controllers/mobile-video-overlay-controller';
import type { CachingElementOverlay } from '@project/extension/src/services/element-overlay';
import { OffsetAnchor } from '@project/extension/src/services/element-overlay';
import { OverlayLayoutBinding } from '@project/extension/src/services/overlay-layout-binding';
import { OVERLAY_PRIORITY, OverlayLayoutCoordinator } from '@project/extension/src/services/overlay-layout-coordinator';
import type { OverlayRect } from '@project/extension/src/services/overlay-layout-coordinator';

const flushPlacementPass = () =>
    new Promise<void>((resolve) => {
        queueMicrotask(resolve);
    });

describe('MobileVideoOverlayController overlay reuse', () => {
    beforeEach(() => {
        fakeBrowser.reset();
        vi.stubGlobal('browser', fakeBrowser);
    });

    afterEach(() => {
        document.body.replaceChildren();
        fakeBrowser.reset();
        vi.unstubAllGlobals();
    });

    const createController = (overlayLayoutCoordinator?: OverlayLayoutCoordinator) => {
        const video = document.createElement('video');
        Object.defineProperty(video, 'paused', { configurable: true, value: true });
        video.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360 }) as DOMRect;
        const context = {
            video,
            registeredVideoSrc: 'video-src',
            synced: true,
            recordingMedia: false,
            recordMedia: false,
            currentTimeMs: 0,
            subtitleController: {
                subtitles: [],
                currentSubtitle: () => [null],
            },
            settings: {
                get: async () => ({
                    language: 'en',
                    clickToMineDefaultAction: 0,
                    themeType: 'dark',
                    streamingDisplaySubtitles: true,
                    seekableTracks: [],
                }),
            },
            overlayLayoutCoordinator,
        };
        const controller = new MobileVideoOverlayController(context as any, OffsetAnchor.top);
        controller.enabled = true;
        return controller;
    };

    const addNotificationOverlay = (
        coordinator: OverlayLayoutCoordinator,
        { ignoresFixedObstacles = false }: { ignoresFixedObstacles?: boolean } = {}
    ) => {
        const anchorRect: OverlayRect = { left: 0, top: 0, right: 640, bottom: 360 };
        const overlay = {
            offsetAnchor: OffsetAnchor.top,
            contentPositionOffset: 50,
            contentHorizontalOffset: 0,
            anchorRect: () => anchorRect,
            refresh: () => {},
        };
        const binding = new OverlayLayoutBinding(overlay, {
            priority: OVERLAY_PRIORITY.notification,
            coordinator,
            ignoresFixedObstacles,
        });
        binding.reportSize({ width: 200, height: 40 });
        binding.reportVisible(true);
        return { binding, overlay };
    };

    const overlayIdFrom = () =>
        new URL(document.querySelector<HTMLIFrameElement>('iframe')!.src).searchParams.get('overlayId')!;

    const sendOverlayMessage = (message: any) =>
        fakeBrowser.runtime.sendMessage({
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video-src',
            message,
        });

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
        expect(fakeBrowser.runtime.onMessage.hasListeners()).toBe(false);
        expect(document.querySelector('.asbplayer-mobile-video-overlay-container-top')).toBeNull();
    });

    it('coordinates visibility and anchor changes with the binding coordinator', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const controller = createController(coordinator);
        const topMobileContainer = () =>
            document.querySelector<HTMLElement>('.asbplayer-mobile-video-overlay-container-top');
        const notification = addNotificationOverlay(coordinator);
        try {
            await flushPlacementPass();
            expect(topMobileContainer()?.style.top).toBe('8px');
            expect(notification.binding.placement).toEqual({ edge: 'top', offset: 64, horizontalOffset: 0 });

            controller.hide();
            expect(topMobileContainer()).toBeNull();
            expect(notification.binding.placement).toEqual({ edge: 'top', offset: 64, horizontalOffset: 0 });
            const hiddenMobileNotification = addNotificationOverlay(coordinator);
            await flushPlacementPass();
            expect(hiddenMobileNotification.binding.placement).toEqual({
                edge: 'top',
                offset: 8,
                horizontalOffset: 0,
            });
            hiddenMobileNotification.binding.dispose();

            controller.show();
            await flushPlacementPass();
            expect(topMobileContainer()?.style.top).toBe('8px');
            controller.offsetAnchor = OffsetAnchor.bottom;
            await flushPlacementPass();
            const bottomContainer = document.querySelector<HTMLElement>(
                '.asbplayer-mobile-video-overlay-container-bottom'
            );
            expect(bottomContainer).not.toBeNull();
            expect(bottomContainer?.style.top).toBe('352px');
        } finally {
            notification.binding.dispose();
            controller.unbind();
            coordinator.dispose();
        }
    });

    it('moves below colliding fixed obstacles', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        const controller = createController(coordinator);
        try {
            await flushPlacementPass();
            const container = document.querySelector<HTMLElement>('.asbplayer-mobile-video-overlay-container-top');
            expect(container?.style.top).toBe('108px');
        } finally {
            controller.unbind();
            coordinator.dispose();
        }
    });

    it('reports transient popover bounds while ignoring tooltip collapses during opening', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const controller = createController(coordinator);
        const notification = addNotificationOverlay(coordinator);
        try {
            await flushPlacementPass();
            const container = () =>
                document.querySelector<HTMLElement>('.asbplayer-mobile-video-overlay-container-top')!;
            expect(container().style.top).toBe('8px');
            expect(notification.binding.placement).toEqual({ edge: 'top', offset: 64, horizontalOffset: 0 });
            const overlayId = overlayIdFrom();
            await expect(
                sendOverlayMessage({
                    command: 'resize-mobile-overlay',
                    overlayInstanceId: overlayId,
                    width: 500,
                    height: 120,
                    transient: true,
                })
            ).resolves.toBeUndefined();
            await flushPlacementPass();

            const iframe = () => document.querySelector<HTMLIFrameElement>('iframe')!;
            expect(iframe().style.width).toBe('500px');
            expect(iframe().style.height).toBe('120px');
            expect(container().style.top).toBe('8px');
            expect(container().style.getPropertyValue('z-index')).toBe('2147483647');
            expect(container().style.getPropertyPriority('z-index')).toBe('important');
            expect(notification.binding.placement).toEqual({ edge: 'top', offset: 136, horizontalOffset: 0 });

            await expect(
                sendOverlayMessage({
                    command: 'resize-mobile-overlay',
                    overlayInstanceId: overlayId,
                    width: 410,
                    height: 48,
                    transient: false,
                })
            ).resolves.toEqual({ asbplayerError: 'Mobile overlay is expanded for the playback mode selector' });
            expect(iframe().style.width).toBe('500px');
            expect(iframe().style.height).toBe('120px');
            expect(container().style.getPropertyValue('z-index')).toBe('2147483647');

            await sendOverlayMessage({ command: 'playback-mode-selector-closed', overlayInstanceId: 'stale-id' });
            expect(iframe().style.width).toBe('500px');
            expect(iframe().style.height).toBe('120px');

            await sendOverlayMessage({ command: 'playback-mode-selector-closed', overlayInstanceId: overlayId });
            await flushPlacementPass();
            expect(iframe().style.width).toBe('410px');
            expect(iframe().style.height).toBe('48px');
            expect(container().style.getPropertyValue('z-index')).toBe('');
            expect(notification.binding.placement).toEqual({ edge: 'top', offset: 136, horizontalOffset: 0 });
        } finally {
            notification.binding.dispose();
            controller.unbind();
            coordinator.dispose();
        }
    });

    it('keeps mobile placement when a transient popover expands over a subtitle obstacle while displacing notifications', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 80, right: 640, bottom: 140 }));
        const controller = createController(coordinator);
        const notification = addNotificationOverlay(coordinator, { ignoresFixedObstacles: true });
        try {
            await flushPlacementPass();
            const container = () =>
                document.querySelector<HTMLElement>('.asbplayer-mobile-video-overlay-container-top')!;
            expect(container().style.top).toBe('8px');
            expect(notification.binding.placement).toEqual({ edge: 'top', offset: 64, horizontalOffset: 0 });

            const overlayId = overlayIdFrom();
            await expect(
                sendOverlayMessage({
                    command: 'resize-mobile-overlay',
                    overlayInstanceId: overlayId,
                    width: 500,
                    height: 120,
                    transient: true,
                })
            ).resolves.toBeUndefined();
            await flushPlacementPass();

            expect(container().style.top).toBe('8px');
            expect(notification.binding.placement).toEqual({ edge: 'top', offset: 136, horizontalOffset: 0 });

            await sendOverlayMessage({ command: 'playback-mode-selector-closed', overlayInstanceId: overlayId });
            await flushPlacementPass();
            expect(container().style.top).toBe('8px');
            expect(notification.binding.placement).toEqual({ edge: 'top', offset: 136, horizontalOffset: 0 });
        } finally {
            notification.binding.dispose();
            controller.unbind();
            coordinator.dispose();
        }
    });

    it('rejects resize requests without changing state while the overlay is hidden', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const controller = createController(coordinator);
        try {
            const overlayId = overlayIdFrom();
            controller.hide();
            expect((controller as any)._showing).toBe(false);
            await expect(
                sendOverlayMessage({
                    command: 'resize-mobile-overlay',
                    overlayInstanceId: overlayId,
                    width: 500,
                    height: 120,
                    transient: true,
                })
            ).resolves.toEqual({ asbplayerError: 'Mobile overlay is not showing' });
            expect((controller as any)._expanded).toBe(false);
            expect((controller as any)._playModeSelectorOpen).toBe(false);

            controller.show();
            await sendOverlayMessage({
                command: 'resize-mobile-overlay',
                overlayInstanceId: overlayId,
                width: 410,
                height: 108,
                transient: false,
            });
            expect(document.querySelector<HTMLIFrameElement>('iframe')?.style.height).toBe('108px');
        } finally {
            controller.unbind();
            coordinator.dispose();
        }
    });

    it('does not report coordinator transient bounds for visual-only tooltip resizes and clears expanded state', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const controller = createController(coordinator);
        const notification = addNotificationOverlay(coordinator);
        try {
            await flushPlacementPass();
            expect(notification.binding.placement).toEqual({ edge: 'top', offset: 64, horizontalOffset: 0 });
            const overlayId = overlayIdFrom();
            const container = () =>
                document.querySelector<HTMLElement>('.asbplayer-mobile-video-overlay-container-top')!;
            const iframe = () => document.querySelector<HTMLIFrameElement>('iframe')!;

            await sendOverlayMessage({
                command: 'resize-mobile-overlay',
                overlayInstanceId: overlayId,
                width: 410,
                height: 108,
                transient: false,
            });
            expect(iframe().style.height).toBe('108px');
            expect(container().style.getPropertyValue('z-index')).toBe('2147483647');
            await flushPlacementPass();
            expect(notification.binding.placement).toEqual({ edge: 'top', offset: 64, horizontalOffset: 0 });

            await sendOverlayMessage({
                command: 'resize-mobile-overlay',
                overlayInstanceId: overlayId,
                width: 410,
                height: 48,
                transient: false,
            });
            expect(iframe().style.height).toBe('48px');
            expect(container().style.getPropertyValue('z-index')).toBe('');

            await sendOverlayMessage({
                command: 'resize-mobile-overlay',
                overlayInstanceId: overlayId,
                width: 410,
                height: 108,
                transient: false,
            });
            controller.disposeOverlay();
            expect(container() === null || !document.body.contains(container())).toBe(true);
            controller.show();
            expect(iframe().style.height).toBe('48px');
            expect(container().style.getPropertyValue('z-index')).toBe('');

            const newOverlayId = overlayIdFrom();
            await sendOverlayMessage({
                command: 'resize-mobile-overlay',
                overlayInstanceId: newOverlayId,
                width: 410,
                height: 108,
                transient: false,
            });
            expect(container().style.getPropertyValue('z-index')).toBe('2147483647');
            controller.unbind();
            controller.enabled = true;
            await flushPlacementPass();
            expect(container().style.getPropertyValue('z-index')).toBe('');
        } finally {
            notification.binding.dispose();
            controller.unbind();
            coordinator.dispose();
        }
    });

    it('removes and recreates its layout registration across unbind and rebind', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const controller = createController(coordinator);
        const notification = addNotificationOverlay(coordinator);
        try {
            await flushPlacementPass();
            expect(notification.binding.placement).toEqual({ edge: 'top', offset: 64, horizontalOffset: 0 });

            controller.unbind();
            const unregisteredNotification = addNotificationOverlay(coordinator);
            await flushPlacementPass();
            expect(unregisteredNotification.binding.placement).toEqual({
                edge: 'top',
                offset: 8,
                horizontalOffset: 0,
            });
            notification.binding.dispose();

            controller.enabled = true;
            await flushPlacementPass();
            expect(unregisteredNotification.binding.placement).toEqual({
                edge: 'top',
                offset: 64,
                horizontalOffset: 0,
            });
            unregisteredNotification.binding.dispose();
        } finally {
            notification.binding.dispose();
            controller.unbind();
            coordinator.dispose();
        }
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

    it('collapses expanded state when the iframe reloads and ignores stale or hidden selector messages', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const controller = createController(coordinator);
        try {
            await flushPlacementPass();
            const overlayId = overlayIdFrom();
            const iframe = () => document.querySelector<HTMLIFrameElement>('iframe')!;
            const container = () =>
                document.querySelector<HTMLElement>('.asbplayer-mobile-video-overlay-container-top')!;

            await expect(
                sendOverlayMessage({
                    command: 'resize-mobile-overlay',
                    overlayInstanceId: 'stale-overlay-id',
                    width: 500,
                    height: 120,
                    transient: true,
                })
            ).resolves.toEqual({ asbplayerError: 'Mobile overlay instance is stale' });
            expect(iframe().style.height).toBe('48px');

            await sendOverlayMessage({
                command: 'resize-mobile-overlay',
                overlayInstanceId: overlayId,
                width: 500,
                height: 120,
                transient: true,
            });
            await sendOverlayMessage({ command: 'playback-mode-selector-opened', overlayInstanceId: overlayId });
            expect(iframe().style.height).toBe('120px');
            expect(container().style.getPropertyValue('z-index')).toBe('2147483647');

            // Simulate iframe reload (e.g. fullscreen reparenting) requesting its model again.
            const model = await sendOverlayMessage({
                command: 'request-mobile-overlay-model',
                overlayInstanceId: overlayId,
            });
            expect(model).toMatchObject({ overlayInstanceId: overlayId });
            expect(iframe().style.width).toBe('410px');
            expect(iframe().style.height).toBe('48px');
            expect(container().style.getPropertyValue('z-index')).toBe('');

            // Tooltip hover resizes work again after reload reset.
            await sendOverlayMessage({
                command: 'resize-mobile-overlay',
                overlayInstanceId: overlayId,
                width: 410,
                height: 108,
                transient: false,
            });
            expect(iframe().style.height).toBe('108px');

            // A late playback-mode-selector-opened while hidden must not block tooltip resizes after re-showing.
            controller.hide();
            await sendOverlayMessage({ command: 'playback-mode-selector-opened', overlayInstanceId: overlayId });
            controller.show();
            await sendOverlayMessage({
                command: 'resize-mobile-overlay',
                overlayInstanceId: overlayId,
                width: 410,
                height: 108,
                transient: false,
            });
            expect(iframe().style.height).toBe('108px');
        } finally {
            controller.unbind();
            coordinator.dispose();
        }
    });
});
