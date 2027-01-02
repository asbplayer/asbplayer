import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

vi.mock('@project/extension/src/services/ui-frame', () => ({
    __esModule: true,
    default: class UiFrame {},
    uiFrameForSrc: vi.fn(),
}));

import { StatisticsOverlayController } from '@project/extension/src/controllers/statistics-overlay-controller';
import { OffsetAnchor } from '@project/extension/src/services/element-overlay';
import { OverlayLayoutBinding } from '@project/extension/src/services/overlay-layout-binding';
import { OVERLAY_PRIORITY, OverlayLayoutCoordinator } from '@project/extension/src/services/overlay-layout-coordinator';
import type { OverlayRect } from '@project/extension/src/services/overlay-layout-coordinator';

const flushPlacementPass = () =>
    new Promise<void>((resolve) => {
        queueMicrotask(resolve);
    });

describe('StatisticsOverlayController layout coordination', () => {
    beforeEach(() => {
        fakeBrowser.reset();
        vi.stubGlobal('browser', fakeBrowser);
    });

    afterEach(() => {
        document.body.replaceChildren();
        document.documentElement.style.removeProperty('color-scheme');
        vi.restoreAllMocks();
        fakeBrowser.reset();
        vi.unstubAllGlobals();
    });

    const sendMessage = (message: any) => fakeBrowser.runtime.sendMessage(message);

    const openStatistics = (mediaId = 'media-id', force = false) =>
        sendMessage({
            sender: 'asbplayer-extension-to-video',
            message: {
                command: 'open-statistics-overlay',
                mediaId,
                force,
            },
        });

    const closeStatistics = (mediaId = 'media-id') =>
        sendMessage({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'close-statistics-overlay', mediaId },
        });

    const resizeStatistics = (width = 250) =>
        sendMessage({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'resize-statistics-overlay', width, height: 64 },
        });

    const moveStatistics = (deltaX: number, deltaY: number) =>
        sendMessage({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'move-statistics-overlay', deltaX, deltaY },
        });

    const container = () => document.querySelector<HTMLElement>('.asbplayer-statistics-overlay-container');

    const bindingFor = (mediaId: string, coordinator?: OverlayLayoutCoordinator) =>
        ({ registeredVideoSrc: mediaId, overlayLayoutCoordinator: coordinator }) as any;

    const addOverlay = (
        coordinator: OverlayLayoutCoordinator,
        options: {
            priority?: number;
            width?: number;
            height?: number;
            manual?: boolean;
            anchorRect?: OverlayRect;
        } = {}
    ) => {
        const anchorRect = options.anchorRect ?? { left: 0, top: 0, right: 1000, bottom: 600 };
        const overlay = {
            offsetAnchor: OffsetAnchor.top,
            contentPositionOffset: 8,
            contentHorizontalOffset: 0,
            anchorRect: () => anchorRect,
            refresh: () => {},
        };
        const binding = new OverlayLayoutBinding(overlay, {
            priority: options.priority ?? OVERLAY_PRIORITY.mobile,
            coordinator,
        });
        binding.reportSize({ width: options.width ?? 200, height: options.height ?? 48 });
        if (options.manual) {
            binding.setManual({ edge: 'top', offset: 8, horizontalOffset: 0 });
            binding.reportVisible(true);
        } else {
            binding.reportVisible(true);
        }
        return { binding, overlay };
    };

    it('places below a visible top mobile overlay and does not reflow when it is removed', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const mobile = addOverlay(coordinator, { height: 108 });
        const controller = new StatisticsOverlayController([bindingFor('media-id', coordinator)]);
        controller.bind();
        try {
            await flushPlacementPass();
            await openStatistics();
            await resizeStatistics(300);
            await flushPlacementPass();
            expect(container()?.style.top).toBe('124px');

            mobile.binding.dispose();
            await flushPlacementPass();
            expect(container()?.style.top).toBe('124px');
        } finally {
            controller.unbind();
            mobile.binding.dispose();
            coordinator.dispose();
        }
        expect(fakeBrowser.runtime.onMessage.hasListeners()).toBe(false);
    });

    it('uses the current 48px mobile baseline geometry when mobile appears after auto statistics', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const controller = new StatisticsOverlayController([bindingFor('media-id', coordinator)]);
        controller.bind();
        try {
            await openStatistics();
            await resizeStatistics(300);
            await flushPlacementPass();
            expect(container()?.style.top).toBe('8px');

            const mobile = addOverlay(coordinator, { height: 48 });
            await flushPlacementPass();
            expect(container()?.style.top).toBe('64px');
            mobile.binding.dispose();
        } finally {
            controller.unbind();
            coordinator.dispose();
        }
    });

    it('avoids a colliding fixed obstacle', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        const controller = new StatisticsOverlayController([bindingFor('media-id', coordinator)]);
        controller.bind();
        try {
            await openStatistics();
            await resizeStatistics(300);
            await flushPlacementPass();
            expect(container()?.style.top).toBe('108px');
        } finally {
            controller.unbind();
            coordinator.dispose();
        }
    });

    it('drags from an auto-displaced offset and persists that manual placement', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const mobile = addOverlay(coordinator, { height: 48 });
        const controller = new StatisticsOverlayController([bindingFor('media-id', coordinator)]);
        controller.bind();
        try {
            await flushPlacementPass();
            await openStatistics();
            await resizeStatistics(300);
            await flushPlacementPass();
            expect(container()?.style.top).toBe('64px');

            await moveStatistics(0, 10);
            expect(container()?.style.top).toBe('74px');

            await closeStatistics();
            await openStatistics('media-id', true);
            await resizeStatistics(300);
            expect(container()?.style.top).toBe('74px');

            mobile.binding.dispose();
            await flushPlacementPass();
            expect(container()?.style.top).toBe('74px');
        } finally {
            controller.unbind();
            mobile.binding.dispose();
            coordinator.dispose();
        }
    });

    it('avoids an existing manual overlay', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const manual = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            width: 200,
            height: 68,
            manual: true,
            anchorRect: { left: 400, top: 0, right: 600, bottom: 600 },
        });
        const controller = new StatisticsOverlayController([bindingFor('media-id', coordinator)]);
        controller.bind();
        try {
            await openStatistics();
            await resizeStatistics(300);
            await flushPlacementPass();
            expect(container()?.style.top).toBe('84px');
        } finally {
            controller.unbind();
            manual.binding.dispose();
            coordinator.dispose();
        }
    });

    it('clamps reported width to the rendered viewport width', async () => {
        const originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 1030, top: 0, right: 1100, bottom: 200 }));
        const controller = new StatisticsOverlayController([bindingFor('media-id', coordinator)]);
        controller.bind();
        try {
            await openStatistics();
            await resizeStatistics(2000);
            await flushPlacementPass();
            expect(container()?.style.width).toBe('1024px');
            expect(container()?.style.top).toBe('8px');
        } finally {
            controller.unbind();
            coordinator.dispose();
            if (originalInnerWidth) Object.defineProperty(window, 'innerWidth', originalInnerWidth);
        }
    });

    it('clamps dragged offset, persists manual placement per binding, and restores it on reopen/switch', async () => {
        const coordinatorA = new OverlayLayoutCoordinator();
        const coordinatorB = new OverlayLayoutCoordinator();
        const controller = new StatisticsOverlayController([
            bindingFor('video-a', coordinatorA),
            bindingFor('video-b', coordinatorB),
        ]);
        controller.bind();
        try {
            await openStatistics('video-a');
            await resizeStatistics(300);
            await flushPlacementPass();
            expect(container()?.style.top).toBe('8px');

            await moveStatistics(12, -20);
            expect(container()?.style.top).toBe('8px');
            expect(container()?.style.left).toBe('calc(50% + 12px)');

            await closeStatistics('video-a');
            await openStatistics('video-a', true);
            await resizeStatistics(300);
            expect(container()?.style.top).toBe('8px');
            expect(container()?.style.left).toBe('calc(50% + 12px)');

            await openStatistics('video-b');
            await flushPlacementPass();
            expect(container()?.style.left).toBe('calc(50% + 0px)');
            expect(container()?.style.top).toBe('8px');

            const detachedCheck = addOverlay(coordinatorA, {
                priority: OVERLAY_PRIORITY.notification,
                width: 200,
                height: 40,
            });
            await flushPlacementPass();
            expect(detachedCheck.binding.placement).toEqual({ edge: 'top', offset: 8, horizontalOffset: 0 });
            detachedCheck.binding.dispose();

            await moveStatistics(5, 10);
            expect(container()?.style.top).toBe('18px');
            expect(container()?.style.left).toBe('calc(50% + 5px)');

            await openStatistics('video-a');
            await flushPlacementPass();
            expect(container()?.style.top).toBe('8px');
            expect(container()?.style.left).toBe('calc(50% + 12px)');
        } finally {
            controller.unbind();
            coordinatorA.dispose();
            coordinatorB.dispose();
        }
    });

    it('resets measurement when switching media while open and places using the new media size', async () => {
        const coordinatorA = new OverlayLayoutCoordinator();
        const coordinatorB = new OverlayLayoutCoordinator();
        coordinatorB.registerObstacle(() => ({ left: 300, top: 0, right: 340, bottom: 100 }));
        const controller = new StatisticsOverlayController([
            bindingFor('video-a', coordinatorA),
            bindingFor('video-b', coordinatorB),
        ]);
        controller.bind();
        try {
            await openStatistics('video-a');
            await resizeStatistics(250);
            await flushPlacementPass();
            expect(container()?.style.visibility).toBe('visible');
            expect(container()?.style.width).toBe('300px');
            expect(container()?.style.top).toBe('8px');

            await openStatistics('video-b');
            await flushPlacementPass();
            expect(container()?.style.visibility).toBe('hidden');
            expect(container()?.style.width).toBe('100%');

            await resizeStatistics(450);
            await flushPlacementPass();
            expect(container()?.style.visibility).toBe('visible');
            expect(container()?.style.width).toBe('500px');
            expect(container()?.style.top).toBe('108px');
        } finally {
            controller.unbind();
            coordinatorA.dispose();
            coordinatorB.dispose();
        }
    });

    it('does not move the open statistics overlay when another binding appears', async () => {
        const coordinatorA = new OverlayLayoutCoordinator();
        const coordinatorNew = new OverlayLayoutCoordinator();
        const bindings = [bindingFor('video-a', coordinatorA)];
        const controller = new StatisticsOverlayController(bindings);
        controller.bind();
        try {
            await openStatistics('video-a');
            await resizeStatistics(300);
            await flushPlacementPass();
            await moveStatistics(3, 10);
            expect(container()?.style.top).toBe('18px');
            expect(container()?.style.left).toBe('calc(50% + 3px)');

            bindings.push(bindingFor('video-new', coordinatorNew));
            await flushPlacementPass();
            expect(container()?.style.top).toBe('18px');
            expect(container()?.style.left).toBe('calc(50% + 3px)');
        } finally {
            controller.unbind();
            coordinatorA.dispose();
            coordinatorNew.dispose();
        }
    });

    it('supports manual dragging with no matching binding without persisting it', async () => {
        const controller = new StatisticsOverlayController([]);
        controller.bind();
        try {
            await openStatistics('unbound-media');
            await resizeStatistics(300);
            await flushPlacementPass();
            await moveStatistics(0, 20);
            expect(container()?.style.top).toBe('28px');

            await closeStatistics('unbound-media');
            await openStatistics('unbound-media', true);
            await resizeStatistics(300);
            await flushPlacementPass();
            expect(container()?.style.top).toBe('8px');
        } finally {
            controller.unbind();
        }
    });

    it('detaches and clears the attached binding when its coordinator is disposed', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const binding = bindingFor('media-id', coordinator);
        const controller = new StatisticsOverlayController([binding]);
        controller.bind();
        try {
            await openStatistics();
            await resizeStatistics(300);
            await flushPlacementPass();
            expect((controller as any)._attachedBinding).toBe(binding);

            coordinator.dispose();
            expect((controller as any)._attachedBinding).toBeUndefined();
            await moveStatistics(0, 10);
            expect(container()?.style.top).toBe('18px');
        } finally {
            controller.unbind();
        }
    });

    it('retains placement and manual state across fullscreen changes', async () => {
        const originalFullscreen = Object.getOwnPropertyDescriptor(document, 'fullscreenElement');
        let fullscreenElement: Element | null = null;
        Object.defineProperty(document, 'fullscreenElement', {
            configurable: true,
            get: () => fullscreenElement,
        });
        const coordinator = new OverlayLayoutCoordinator();
        const controller = new StatisticsOverlayController([bindingFor('media-id', coordinator)]);
        controller.bind();
        try {
            await openStatistics();
            await resizeStatistics(300);
            await flushPlacementPass();
            await moveStatistics(4, 10);
            expect(container()?.style.top).toBe('18px');
            expect(container()?.style.left).toBe('calc(50% + 4px)');

            fullscreenElement = document.documentElement;
            document.dispatchEvent(new Event('fullscreenchange'));
            expect((controller as any)._layoutBinding.placement).toEqual({
                edge: 'top',
                offset: 18,
                horizontalOffset: 4,
            });
            const styled = [...document.querySelectorAll<HTMLElement>('.asbplayer-statistics-overlay-container')].find(
                (element) => element.style.display !== 'none'
            );
            expect(styled).not.toBeUndefined();
            expect(styled?.style.top).toBe('18px');
            expect(styled?.style.left).toBe('calc(50% + 4px)');
        } finally {
            controller.unbind();
            coordinator.dispose();
            if (originalFullscreen) Object.defineProperty(document, 'fullscreenElement', originalFullscreen);
            else delete (document as unknown as { fullscreenElement?: Element | null }).fullscreenElement;
        }
    });

    it('uses a transparent dark color scheme for the overlay iframe', async () => {
        document.documentElement.style.colorScheme = 'dark';
        const controller = new StatisticsOverlayController([]);
        controller.bind();
        await openStatistics();

        const iframe = document.querySelector<HTMLIFrameElement>('iframe');
        expect(iframe?.getAttribute('allowtransparency')).toBe('true');
        expect(iframe?.classList.contains('asbplayer-color-scheme-dark')).toBe(true);
        expect(iframe?.style.colorScheme).toBe('dark');
        expect(iframe?.src).toContain('colorScheme=dark');
        controller.unbind();
    });

    it('creates the overlay iframe lazily on open or auto-open statistics and removes it on close', async () => {
        const snapshotMessage = (mediaId: string, autoGenerate: boolean) => ({
            sender: 'asbplayer-extension-to-video',
            message: {
                command: 'dictionary-statistics',
                mediaId,
                snapshot: {
                    mediaId,
                    snapshots: [
                        {
                            track: 0,
                            sourceStatus: 'complete',
                            progress: { current: 1, total: 1 },
                            statusColors: {},
                            stats: {
                                dictionary: { tokens: {} },
                                sentences: { 0: { text: 'test', start: 0, end: 1000, track: 0, index: 0 } },
                            },
                        },
                    ],
                    settings: {
                        dictionaryTracks: [{ dictionaryAutoGenerateStatistics: autoGenerate }],
                    },
                },
            },
        });

        const controller = new StatisticsOverlayController([{ registeredVideoSrc: 'video-1' } as any]);
        controller.bind();

        expect(document.querySelector('iframe')).toBeNull();
        await sendMessage(snapshotMessage('other-video', true));
        await sendMessage(snapshotMessage('video-1', false));
        expect(document.querySelector('iframe')).toBeNull();

        await sendMessage(snapshotMessage('video-1', true));
        expect(document.querySelector('iframe')).not.toBeNull();

        await sendMessage({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'open-statistics-overlay', mediaId: 'video-1', force: false },
        });
        await sendMessage({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'close-statistics-overlay', mediaId: 'video-1' },
        });
        expect(document.querySelector('iframe')).toBeNull();

        await sendMessage(snapshotMessage('video-1', true));
        expect(document.querySelector('iframe')).toBeNull();

        await sendMessage({
            sender: 'asbplayer-extension-to-video',
            message: { command: 'open-statistics-overlay', mediaId: 'video-1', force: true },
        });
        expect(document.querySelector('iframe')).not.toBeNull();

        await sendMessage({
            sender: 'asbplayer-extension-to-video',
            message: { command: 'open-statistics-overlay', mediaId: 'video-1', force: true },
        });
        expect(document.querySelector('iframe')).toBeNull();

        controller.unbind();
    });

    it('does not dispose a pending auto-open iframe when another video publishes an empty snapshot', async () => {
        const controller = new StatisticsOverlayController([
            { registeredVideoSrc: 'video-1' } as any,
            { registeredVideoSrc: 'video-2' } as any,
        ]);
        controller.bind();
        try {
            await sendMessage({
                sender: 'asbplayer-extension-to-video',
                message: {
                    command: 'dictionary-statistics',
                    mediaId: 'video-2',
                    snapshot: {
                        mediaId: 'video-2',
                        snapshots: [
                            {
                                track: 0,
                                sourceStatus: 'complete',
                                progress: { current: 1, total: 1 },
                                statusColors: {},
                                stats: {
                                    dictionary: { tokens: {} },
                                    sentences: { 0: { text: 'test', start: 0, end: 1000, track: 0, index: 0 } },
                                },
                            },
                        ],
                        settings: {
                            dictionaryTracks: [{ dictionaryAutoGenerateStatistics: true }],
                        },
                    },
                },
            });
            const iframe = document.querySelector('iframe');
            expect(iframe).not.toBeNull();

            // Unrelated empty video element in the same tab must not tear down video-2's pending iframe.
            await sendMessage({
                sender: 'asbplayer-extension-to-video',
                message: { command: 'dictionary-statistics', mediaId: 'video-1', snapshot: undefined },
            });
            expect(document.querySelector('iframe')).toBe(iframe);

            // Clearing video-2's own snapshot does tear down the pending iframe.
            await sendMessage({
                sender: 'asbplayer-extension-to-video',
                message: { command: 'dictionary-statistics', mediaId: 'video-2', snapshot: undefined },
            });
            expect(document.querySelector('iframe')).toBeNull();
        } finally {
            controller.unbind();
        }
    });

    it('keeps the overlay container hidden until the current iframe reports its measured width', async () => {
        const controller = new StatisticsOverlayController([
            { registeredVideoSrc: 'video-1' } as any,
            { registeredVideoSrc: 'video-2' } as any,
        ]);
        controller.bind();

        await resizeStatistics(250);
        expect(container()).toBeNull();

        await openStatistics('video-1', true);
        expect(container()?.style.visibility).toBe('hidden');
        expect(container()?.style.width).toBe('100%');

        await resizeStatistics(250);
        expect(container()?.style.visibility).toBe('visible');
        expect(container()?.style.width).toBe('300px');

        await openStatistics('video-1', true);
        expect(container()).toBeNull();

        await openStatistics('video-1', true);
        expect(container()?.style.visibility).toBe('hidden');

        await closeStatistics('video-1');
        await sendMessage({
            sender: 'asbplayer-extension-to-video',
            message: {
                command: 'dictionary-statistics',
                mediaId: 'video-2',
                snapshot: {
                    mediaId: 'video-2',
                    snapshots: [
                        {
                            track: 0,
                            sourceStatus: 'complete',
                            progress: { current: 1, total: 1 },
                            statusColors: {},
                            stats: {
                                dictionary: { tokens: {} },
                                sentences: { 0: { text: 'test', start: 0, end: 1000, track: 0, index: 0 } },
                            },
                        },
                    ],
                    settings: {
                        dictionaryTracks: [{ dictionaryAutoGenerateStatistics: true }],
                    },
                },
            },
        });
        expect(container()?.style.visibility).toBe('hidden');
        await resizeStatistics(280);
        expect(container()?.style.visibility).toBe('hidden');
        await openStatistics('video-2');
        expect(container()?.style.visibility).toBe('visible');
        expect(container()?.style.width).toBe('330px');

        controller.unbind();
    });
});
