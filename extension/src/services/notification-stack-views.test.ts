import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { NotificationStackEvent } from '@project/common';
import { CachingElementOverlay, OffsetAnchor } from '@project/extension/src/services/element-overlay';
import { OverlayLayoutBinding } from '@project/extension/src/services/overlay-layout-binding';
import { OVERLAY_PRIORITY, OverlayLayoutCoordinator } from '@project/extension/src/services/overlay-layout-coordinator';
import type { OverlayRect } from '@project/extension/src/services/overlay-layout-coordinator';
import {
    BindingNotificationStack,
    BindingNotificationStackView,
    ViewportNotificationStackView,
} from '@project/extension/src/services/notification-stack-views';
import { send } from '@project/extension/src/services/messaging';

vi.mock('@project/extension/src/services/messaging', () => ({
    send: vi.fn(),
}));

const flushPlacementPass = () =>
    new Promise<void>((resolve) => {
        queueMicrotask(resolve);
    });

describe('notification stack iframe views', () => {
    let fullscreenElement: Element | null;

    beforeEach(() => {
        fullscreenElement = null;
        fakeBrowser.reset();
        vi.stubGlobal('browser', fakeBrowser);
        vi.mocked(send).mockClear();
        Object.defineProperty(document, 'fullscreenElement', {
            configurable: true,
            get: () => fullscreenElement,
        });
    });

    afterEach(() => {
        document.body.replaceChildren();
        delete (document as unknown as { fullscreenElement?: Element | null }).fullscreenElement;
        delete (document as unknown as { elementFromPoint?: typeof document.elementFromPoint }).elementFromPoint;
        fakeBrowser.reset();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const sendRuntimeMessage = (request: any) => fakeBrowser.runtime.sendMessage(request);

    const stackIdFrom = (iframe: HTMLIFrameElement | null | undefined): string => {
        const url = new URL(iframe?.src ?? '');
        return url.searchParams.get('stackId') ?? '';
    };

    const videoWithRect = (width = 500, height = 300) => {
        const video = document.createElement('video');
        video.getBoundingClientRect = () => ({ left: 10, top: 20, width, height }) as DOMRect;
        document.body.appendChild(video);
        return video;
    };

    const overlayFor = (video: HTMLVideoElement) =>
        new CachingElementOverlay({
            targetElement: video,
            nonFullscreenContainerClassName: 'non-fullscreen-container asbplayer-notification-container-bottom',
            nonFullscreenContentClassName: 'asbplayer-notification',
            fullscreenContainerClassName: 'fullscreen-container asbplayer-notification-container-bottom',
            fullscreenContentClassName: 'asbplayer-notification',
            offsetAnchor: OffsetAnchor.bottom,
            contentWidth: -1,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

    const addManualObstacle = (coordinator: OverlayLayoutCoordinator, rect: OverlayRect) => {
        const width = rect.right - rect.left;
        const height = rect.bottom - rect.top;
        const centerX = (rect.left + rect.right) / 2;
        const overlay = {
            offsetAnchor: OffsetAnchor.top,
            contentPositionOffset: 0,
            contentHorizontalOffset: 0,
            anchorRect: () => ({ left: centerX - 1, top: 0, right: centerX + 1, bottom: 1 }),
            refresh: () => {},
        };
        const binding = new OverlayLayoutBinding(overlay, {
            priority: OVERLAY_PRIORITY.mobile,
            coordinator,
        });
        binding.reportSize({ width, height });
        binding.setManual({ edge: 'top', offset: rect.top, horizontalOffset: 0 });
        binding.reportVisible(true);
        return binding;
    };

    it('uses runtime messaging for binding stack model, events, resize, and fullscreen rehydration', async () => {
        const video = videoWithRect();
        const overlay = overlayFor(video);
        const onEvent = vi.fn<(event: NotificationStackEvent) => void>();
        const view = new BindingNotificationStackView(overlay, video);
        view.setEventHandler(onEvent);
        const refresh = vi.spyOn(overlay, 'refresh');

        try {
            view.update([{ key: 'one', severity: 'info', text: 'First' }]);

            const iframe = document.querySelector<HTMLIFrameElement>(
                '.non-fullscreen-container .asbplayer-notification-frame'
            );
            expect(iframe).not.toBeNull();
            expect(iframe?.src).toContain('/notification-stack-ui.html');
            const stackId = stackIdFrom(iframe);
            expect(stackId).not.toBe('');
            expect(iframe?.style.opacity).toBe('0');
            expect(vi.mocked(send)).not.toHaveBeenCalled();

            const request = {
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'request-notification-stack-model', stackId },
            };
            const initial = await sendRuntimeMessage(request);
            expect(initial).toEqual({
                stackId,
                notifications: [
                    { key: 'one', severity: 'info', text: 'First', updateAlert: undefined, action: undefined },
                ],
                anchor: 'bottom',
                maxWidth: 500,
            });

            view.update([
                { key: 'two', severity: 'warning', text: 'Second' },
                { key: 'one', severity: 'info', text: 'First' },
            ]);
            expect(vi.mocked(send)).toHaveBeenLastCalledWith({
                sender: 'asbplayer-notification-stack-host',
                message: {
                    command: 'update-notification-stack-model',
                    model: expect.objectContaining({
                        stackId,
                        notifications: expect.arrayContaining([
                            expect.objectContaining({ key: 'two', severity: 'warning', text: 'Second' }),
                        ]),
                        anchor: 'bottom',
                        maxWidth: 500,
                    }),
                },
            });

            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 300, height: 80 },
            });
            expect(iframe?.style.width).toBe('300px');
            expect(iframe?.style.height).toBe('80px');
            expect(iframe?.style.opacity).toBe('1');
            expect(refresh).toHaveBeenCalled();

            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId: 'other', width: 999, height: 999 },
            });
            expect(iframe?.style.width).toBe('300px');

            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: {
                    command: 'notification-stack-event',
                    stackId,
                    event: { type: 'action', key: 'two' },
                },
            });
            expect(onEvent).toHaveBeenCalledWith({ type: 'action', key: 'two' });

            const fullscreenHost = document.createElement('div');
            document.body.appendChild(fullscreenHost);
            fullscreenHost.appendChild(video);
            document.elementFromPoint = () => null;
            fullscreenElement = fullscreenHost;
            document.dispatchEvent(new Event('fullscreenchange'));

            expect(fullscreenHost.querySelector('.fullscreen-container .asbplayer-notification-frame')).toBe(iframe);

            const hydrated = await sendRuntimeMessage(request);
            expect(hydrated).toMatchObject({
                stackId,
                notifications: [expect.objectContaining({ key: 'two' }), expect.objectContaining({ key: 'one' })],
                anchor: 'bottom',
                maxWidth: 500,
            });

            const onReconnect = vi.fn();
            view.setReconnectHandler(onReconnect);

            view.update([]);
            expect(overlay.containerElement).toBeUndefined();
            expect(iframe?.style.opacity).toBe('0');
            expect(vi.mocked(send)).toHaveBeenLastCalledWith({
                sender: 'asbplayer-notification-stack-host',
                message: {
                    command: 'update-notification-stack-model',
                    model: expect.objectContaining({ stackId, notifications: [] }),
                },
            });

            vi.mocked(send).mockClear();
            onEvent.mockClear();
            view.update([{ key: 'three', severity: 'error', text: 'Third' }]);
            expect(document.querySelector('.asbplayer-notification-frame')).toBe(iframe);
            expect(iframe?.style.opacity).toBe('0');
            expect(vi.mocked(send)).not.toHaveBeenCalled();

            // Stale messages from a previous iframe load before rehydration are ignored.
            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 280, height: 60 },
            });
            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-event', stackId, event: { type: 'dismiss', key: 'three' } },
            });
            expect(iframe?.style.opacity).toBe('0');
            expect(onEvent).not.toHaveBeenCalled();

            const rehydrated = await sendRuntimeMessage(request);
            expect(onReconnect).toHaveBeenCalledTimes(1);
            expect(rehydrated).toMatchObject({
                stackId,
                notifications: [expect.objectContaining({ key: 'three', severity: 'error' })],
            });

            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 280, height: 60 },
            });
            expect(iframe?.style.opacity).toBe('1');

            view.setSuppressed(true);
            expect(overlay.containerElement).toBeUndefined();
            expect(iframe?.style.opacity).toBe('0');
            view.update([{ key: 'four', severity: 'warning', text: 'Fourth' }]);
            expect(overlay.containerElement).toBeUndefined();
            view.setSuppressed(false);
            expect(overlay.containerElement).toBeDefined();
            expect(document.querySelector('.asbplayer-notification-frame')).toBe(iframe);
            expect(iframe?.style.opacity).toBe('0');
        } finally {
            view.dispose();
            overlay.dispose();
        }

        expect(fakeBrowser.runtime.onMessage.hasListeners()).toBe(false);
    });

    it('starts the binding notification overlay 8px from the video edge and resets offset when switching anchor', () => {
        const video = videoWithRect();
        const stack = new BindingNotificationStack({ video });
        try {
            stack.notify({ key: 'one', severity: 'info', text: 'First' });
            const topContainer = document.querySelector<HTMLElement>('.asbplayer-notification-container-top');
            expect(topContainer).not.toBeNull();
            expect(topContainer?.style.top).toBe('28px');

            (stack as any).overlay.contentPositionOffset = 90;
            stack.setAnchor('bottom');
            const bottomContainer = document.querySelector<HTMLElement>('.asbplayer-notification-container-bottom');
            expect(bottomContainer).not.toBeNull();
            expect((stack as any).overlay.contentPositionOffset).toBe(8);
            expect((stack as any).view.layoutBinding.placement).toEqual({
                edge: 'bottom',
                offset: 8,
                horizontalOffset: 0,
            });
            expect(bottomContainer?.style.top).toBe('312px');
        } finally {
            stack.dispose();
        }
    });

    it('gates notification obstacles on usable resize measurements and clears readiness when hidden', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const video = videoWithRect();
        const overlay = overlayFor(video);
        const view = new BindingNotificationStackView(overlay, video, coordinator);
        try {
            view.update([{ key: 'one', severity: 'info', text: 'First' }]);
            const iframe = document.querySelector<HTMLIFrameElement>('.asbplayer-notification-frame');
            expect(iframe?.style.height).toBe('1px');
            expect(iframe?.style.opacity).toBe('0');
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(75);

            const stackId = stackIdFrom(iframe);
            const model = await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'request-notification-stack-model', stackId },
            });
            expect(model).toMatchObject({ stackId });
            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 0, height: 0 },
            });
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(75);

            const manualObstacle = addManualObstacle(coordinator, {
                left: 0,
                top: 250,
                right: 1000,
                bottom: 300,
            });
            try {
                await sendRuntimeMessage({
                    sender: 'asbplayer-notification-stack-to-video',
                    message: { command: 'notification-stack-resize', stackId, width: 300, height: 80 },
                });
                await flushPlacementPass();
                expect(overlay.contentPositionOffset).toBe(78);
                expect(overlay.containerElement?.style.top).toBe('242px');
            } finally {
                manualObstacle.dispose();
            }

            view.update([]);
            expect(overlay.containerElement).toBeUndefined();
            view.update([{ key: 'two', severity: 'info', text: 'Second' }]);
            const reshownIframe = document.querySelector<HTMLIFrameElement>('.asbplayer-notification-frame');
            expect(reshownIframe?.style.height).toBe('1px');
            expect(reshownIframe?.style.opacity).toBe('0');

            const otherOverlay = {
                offsetAnchor: OffsetAnchor.bottom,
                contentPositionOffset: 50,
                contentHorizontalOffset: 0,
                anchorRect: () => ({ left: 10, top: 20, right: 510, bottom: 320 }),
                refresh: () => {},
            };
            const otherBinding = new OverlayLayoutBinding(otherOverlay, {
                priority: OVERLAY_PRIORITY.notification,
                coordinator,
                ignoresFixedObstacles: true,
            });
            try {
                otherBinding.reportSize({ width: 300, height: 80 });
                otherBinding.reportVisible(true);
                await flushPlacementPass();
                expect(otherBinding.placement).toEqual({ edge: 'bottom', offset: 8, horizontalOffset: 0 });
                expect(otherOverlay.contentPositionOffset).toBe(8);
            } finally {
                otherBinding.dispose();
            }
        } finally {
            view.dispose();
            overlay.dispose();
            coordinator.dispose();
        }
    });

    it('reports video resizes so pending placement can resolve once the anchor becomes usable', async () => {
        const resizeCallbacks: (() => void)[] = [];
        vi.stubGlobal(
            'ResizeObserver',
            class ResizeObserver {
                constructor(callback: () => void) {
                    resizeCallbacks.push(callback);
                }
                observe() {}
                disconnect() {}
            }
        );
        const coordinator = new OverlayLayoutCoordinator();
        const obstacle = addManualObstacle(coordinator, { left: 0, top: 200, right: 1000, bottom: 300 });
        let rect = { left: 10, top: 20, width: 0, height: 0 };
        const video = document.createElement('video');
        video.getBoundingClientRect = () => rect as DOMRect;
        document.body.appendChild(video);
        const overlay = overlayFor(video);
        const view = new BindingNotificationStackView(overlay, video, coordinator);
        try {
            view.update([{ key: 'one', severity: 'info', text: 'First' }]);
            const iframe = document.querySelector<HTMLIFrameElement>('.asbplayer-notification-frame');
            const stackId = stackIdFrom(iframe);
            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'request-notification-stack-model', stackId },
            });
            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 300, height: 80 },
            });
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(75);

            rect = { left: 10, top: 20, width: 500, height: 300 };
            for (const callback of resizeCallbacks) callback();
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(128);
        } finally {
            view.dispose();
            obstacle.dispose();
            overlay.dispose();
            coordinator.dispose();
        }
    });

    it('ignores fixed obstacles when placing notifications', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 250, right: 1000, bottom: 300 }));
        const video = videoWithRect();
        const overlay = overlayFor(video);
        const view = new BindingNotificationStackView(overlay, video, coordinator);
        try {
            view.update([{ key: 'one', severity: 'info', text: 'First' }]);
            const iframe = document.querySelector<HTMLIFrameElement>('.asbplayer-notification-frame');
            const stackId = stackIdFrom(iframe);
            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'request-notification-stack-model', stackId },
            });
            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 300, height: 80 },
            });
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(8);
        } finally {
            view.dispose();
            overlay.dispose();
            coordinator.dispose();
        }
    });

    it('reports clamped rendered iframe dimensions to the layout binding', async () => {
        const narrowCoordinator = new OverlayLayoutCoordinator();
        const narrowObstacle = addManualObstacle(narrowCoordinator, {
            left: 0,
            top: 200,
            right: 5,
            bottom: 320,
        });
        const narrowVideo = videoWithRect(300, 300);
        const narrowOverlay = overlayFor(narrowVideo);
        const narrowView = new BindingNotificationStackView(narrowOverlay, narrowVideo, narrowCoordinator);
        try {
            narrowView.update([{ key: 'one', severity: 'info', text: 'Narrow' }]);
            const iframe = document.querySelector<HTMLIFrameElement>('.asbplayer-notification-frame');
            const stackId = stackIdFrom(iframe);
            await expect(
                sendRuntimeMessage({
                    sender: 'asbplayer-notification-stack-to-video',
                    message: { command: 'request-notification-stack-model', stackId },
                })
            ).resolves.toMatchObject({ stackId });
            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 400, height: 80 },
            });
            await flushPlacementPass();
            expect(iframe?.style.width).toBe('300px');
            expect(narrowOverlay.contentPositionOffset).toBe(8);
        } finally {
            narrowView.dispose();
            narrowOverlay.dispose();
            narrowObstacle.dispose();
        }

        const fractionalCoordinator = new OverlayLayoutCoordinator();
        const fractionalObstacle = addManualObstacle(fractionalCoordinator, {
            left: 0,
            top: 251,
            right: 1000,
            bottom: 251.2,
        });
        const fractionalVideo = videoWithRect();
        const fractionalOverlay = overlayFor(fractionalVideo);
        const fractionalView = new BindingNotificationStackView(
            fractionalOverlay,
            fractionalVideo,
            fractionalCoordinator
        );
        try {
            fractionalView.update([{ key: 'two', severity: 'info', text: 'Fractional' }]);
            const iframe = document.querySelector<HTMLIFrameElement>('.asbplayer-notification-frame');
            const stackId = stackIdFrom(iframe);
            await expect(
                sendRuntimeMessage({
                    sender: 'asbplayer-notification-stack-to-video',
                    message: { command: 'request-notification-stack-model', stackId },
                })
            ).resolves.toMatchObject({ stackId });
            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 300, height: 60.5 },
            });
            await flushPlacementPass();
            expect(iframe?.style.height).toBe('61px');
            expect(fractionalOverlay.contentPositionOffset).toBe(77);
        } finally {
            fractionalView.dispose();
            fractionalOverlay.dispose();
            fractionalObstacle.dispose();
        }
    });

    it('positions the shared viewport stack iframe and uses runtime messaging with tight sizing', async () => {
        const onEvent = vi.fn<(event: NotificationStackEvent) => void>();
        const view = new ViewportNotificationStackView();
        view.setEventHandler(onEvent);

        try {
            view.update([{ key: 'tab:1', severity: 'info', text: 'Exported' }]);
            const iframe = document.querySelector<HTMLIFrameElement>('.asbplayer-notification-viewport-frame');
            expect(iframe).not.toBeNull();
            expect(iframe?.parentElement).toBe(document.body);
            expect(iframe?.src).toContain('/notification-stack-ui.html');
            const stackId = stackIdFrom(iframe);
            expect(stackId).not.toBe('');
            expect(iframe?.style.opacity).toBe('0');

            const request = {
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'request-notification-stack-model', stackId },
            };
            const initial = await sendRuntimeMessage(request);
            expect(initial).toMatchObject({
                stackId,
                notifications: [{ key: 'tab:1', severity: 'info', text: 'Exported' }],
                anchor: 'bottom',
                maxWidth: 672,
            });

            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 220, height: 48 },
            });
            expect(iframe?.style.width).toBe('220px');
            expect(iframe?.style.height).toBe('48px');
            expect(iframe?.style.opacity).toBe('1');

            view.update([{ key: 'tab:2', severity: 'warning', text: 'Updated' }]);
            expect(vi.mocked(send)).toHaveBeenLastCalledWith({
                sender: 'asbplayer-notification-stack-host',
                message: {
                    command: 'update-notification-stack-model',
                    model: expect.objectContaining({
                        stackId,
                        notifications: [expect.objectContaining({ key: 'tab:2', severity: 'warning' })],
                        anchor: 'bottom',
                    }),
                },
            });

            await sendRuntimeMessage({
                sender: 'asbplayer-notification-stack-to-video',
                message: {
                    command: 'notification-stack-event',
                    stackId,
                    event: { type: 'hover-enter', key: 'tab:2' },
                },
            });
            expect(onEvent).toHaveBeenCalledWith({ type: 'hover-enter', key: 'tab:2' });

            const fullscreenHost = document.createElement('div');
            document.body.appendChild(fullscreenHost);
            fullscreenElement = fullscreenHost;
            document.dispatchEvent(new Event('fullscreenchange'));
            expect(iframe?.parentElement).toBe(fullscreenHost);

            view.update([{ key: 'tab:3', severity: 'info', text: 'Exported' }]);
            expect(iframe?.classList.contains('asbplayer-hide')).toBe(false);

            view.update([]);
            expect(iframe?.classList.contains('asbplayer-hide')).toBe(true);
            expect(vi.mocked(send)).toHaveBeenLastCalledWith({
                sender: 'asbplayer-notification-stack-host',
                message: {
                    command: 'update-notification-stack-model',
                    model: expect.objectContaining({ stackId, notifications: [] }),
                },
            });

            // Fullscreen changes while hidden should not reparent the iframe until a notification appears.
            fullscreenElement = null;
            document.dispatchEvent(new Event('fullscreenchange'));
            expect(iframe?.parentElement).toBe(fullscreenHost);

            view.update([{ key: 'tab:4', severity: 'info', text: 'Exported' }]);
            expect(iframe?.classList.contains('asbplayer-hide')).toBe(false);
            expect(iframe?.parentElement).toBe(document.body);
        } finally {
            view.dispose();
        }

        expect(document.querySelector('.asbplayer-notification-viewport-frame')).toBeNull();
        expect(fakeBrowser.runtime.onMessage.hasListeners()).toBe(false);
    });
});
