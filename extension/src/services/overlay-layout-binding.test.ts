import { afterEach, describe, expect, it, vi } from 'vitest';
import { CachingElementOverlay, OffsetAnchor } from '@project/extension/src/services/element-overlay';
import { OverlayLayoutBinding } from '@project/extension/src/services/overlay-layout-binding';
import { OVERLAY_PRIORITY, OverlayLayoutCoordinator } from '@project/extension/src/services/overlay-layout-coordinator';
import type { OverlayPlacement, OverlayRect } from '@project/extension/src/services/overlay-layout-coordinator';

const flushPlacementPass = () =>
    new Promise<void>((resolve) => {
        queueMicrotask(resolve);
    });

const makeOverlay = () => {
    const anchorRect: OverlayRect = { left: 0, top: 0, right: 1000, bottom: 600 };
    return {
        offsetAnchor: OffsetAnchor.top,
        contentPositionOffset: 50,
        contentHorizontalOffset: 0,
        anchorRect: () => anchorRect,
        refresh: () => {},
    };
};

const createRealOverlay = (anchorMode: 'element' | 'viewport') => {
    const target = document.createElement('video');
    target.getBoundingClientRect = () => ({ left: 10, top: 20, width: 400, height: 200 }) as DOMRect;
    const containerClassName = `binding-${anchorMode}-container`;
    const overlay = new CachingElementOverlay({
        targetElement: anchorMode === 'element' ? target : document.body,
        nonFullscreenContainerClassName: containerClassName,
        nonFullscreenContentClassName: `binding-${anchorMode}-content`,
        fullscreenContainerClassName: containerClassName,
        fullscreenContentClassName: `binding-${anchorMode}-content`,
        anchorMode,
        offsetAnchor: OffsetAnchor.top,
        contentPositionOffset: 8,
        contentWidth: 100,
        contentWidthUnit: '%',
        onMouseOver: () => {},
        onMouseOut: () => {},
    });
    overlay.setHtml([{ key: 'ui', html: () => '<div>overlay</div>' }]);
    return { overlay, target };
};

describe('OverlayLayoutBinding', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        document.body.replaceChildren();
    });

    it('uses its priority when coordinating placement with another binding', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const lowOverlay = makeOverlay();
        const highOverlay = makeOverlay();
        const low = new OverlayLayoutBinding(lowOverlay, {
            priority: OVERLAY_PRIORITY.notification,
            coordinator,
        });
        const high = new OverlayLayoutBinding(highOverlay, {
            priority: OVERLAY_PRIORITY.mobile,
            coordinator,
        });
        try {
            low.reportSize({ width: 200, height: 40 });
            high.reportSize({ width: 200, height: 40 });
            low.reportVisible(true);
            high.reportVisible(true);
            await flushPlacementPass();

            expect(high.placement).toEqual({ edge: 'top', offset: 8, horizontalOffset: 0 });
            expect(low.placement).toEqual({ edge: 'top', offset: 56, horizontalOffset: 0 });
            expect(highOverlay.contentPositionOffset).toBe(8);
            expect(lowOverlay.contentPositionOffset).toBe(56);
        } finally {
            low.dispose();
            high.dispose();
            coordinator.dispose();
        }
    });

    it('forwards ignoresFixedObstacles to the coordinator', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        const ignoringOverlay = makeOverlay();
        const ignoring = new OverlayLayoutBinding(ignoringOverlay, {
            priority: OVERLAY_PRIORITY.mobile,
            coordinator,
            ignoresFixedObstacles: true,
        });
        const dockedOverlay = makeOverlay();
        const docked = new OverlayLayoutBinding(dockedOverlay, {
            priority: OVERLAY_PRIORITY.statistics,
            coordinator,
        });
        try {
            ignoring.reportSize({ width: 200, height: 40 });
            docked.reportSize({ width: 200, height: 40 });
            ignoring.reportVisible(true);
            docked.reportVisible(true);
            await flushPlacementPass();

            expect(ignoring.placement).toEqual({ edge: 'top', offset: 8, horizontalOffset: 0 });
            expect(ignoringOverlay.contentPositionOffset).toBe(8);
            expect(docked.placement).toEqual({ edge: 'top', offset: 108, horizontalOffset: 0 });
            expect(dockedOverlay.contentPositionOffset).toBe(108);
        } finally {
            ignoring.dispose();
            docked.dispose();
            coordinator.dispose();
        }
    });

    it('reports transient bounds without moving the owner or changing its overlay placement', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const mobileOverlay = makeOverlay();
        const notificationOverlay = makeOverlay();
        const mobile = new OverlayLayoutBinding(mobileOverlay, {
            priority: OVERLAY_PRIORITY.mobile,
            coordinator,
        });
        const notification = new OverlayLayoutBinding(notificationOverlay, {
            priority: OVERLAY_PRIORITY.notification,
            coordinator,
        });
        try {
            mobile.reportSize({ width: 200, height: 40 });
            notification.reportSize({ width: 200, height: 40 });
            mobile.reportVisible(true);
            notification.reportVisible(true);
            await flushPlacementPass();
            expect(notification.placement).toEqual({ edge: 'top', offset: 56, horizontalOffset: 0 });

            mobile.reportTransientSize({ width: 200, height: 100 });
            await flushPlacementPass();
            expect(mobile.placement).toEqual({ edge: 'top', offset: 8, horizontalOffset: 0 });
            expect(mobileOverlay.contentPositionOffset).toBe(8);
            expect(mobileOverlay.contentHorizontalOffset).toBe(0);
            expect(notification.placement).toEqual({ edge: 'top', offset: 116, horizontalOffset: 0 });

            mobile.reportTransientSize(undefined);
            await flushPlacementPass();
            expect(notification.placement).toEqual({ edge: 'top', offset: 116, horizontalOffset: 0 });
        } finally {
            mobile.dispose();
            notification.dispose();
            coordinator.dispose();
        }
    });

    it('renders manual placement through a real target-anchored overlay', () => {
        const { overlay, target } = createRealOverlay('element');
        const binding = new OverlayLayoutBinding(overlay, { priority: OVERLAY_PRIORITY.mobile });
        try {
            const container = overlay.containerElement!;
            expect(container.style.top).toBe('28px');
            expect(container.style.left).toBe('210px');
            expect(container.style.width).toBe('400px');

            binding.setManual({ edge: 'top', offset: 20, horizontalOffset: 6 });
            expect(overlay.contentPositionOffset).toBe(20);
            expect(overlay.contentHorizontalOffset).toBe(6);
            expect(container.style.top).toBe('40px');
            expect(container.style.left).toBe('216px');
            expect(binding.placement).toEqual({ edge: 'top', offset: 20, horizontalOffset: 6 });

            binding.clearManual();
            expect(overlay.contentPositionOffset).toBe(8);
            expect(overlay.contentHorizontalOffset).toBe(0);
            expect(container.style.top).toBe('28px');
            expect(container.style.left).toBe('210px');
            expect(binding.placement).toEqual({ edge: 'top', offset: 8, horizontalOffset: 0 });
        } finally {
            binding.dispose();
            overlay.dispose();
            target.remove();
        }
    });

    it('renders manual placement through a real viewport-anchored overlay', () => {
        const { overlay, target } = createRealOverlay('viewport');
        const binding = new OverlayLayoutBinding(overlay, { priority: OVERLAY_PRIORITY.mobile });
        try {
            const container = overlay.containerElement!;
            expect(container.style.top).toBe('8px');
            expect(container.style.left).toBe('calc(50% + 0px)');
            expect(container.style.width).toBe('100%');

            binding.setManual({ edge: 'top', offset: 20, horizontalOffset: 6 });
            expect(overlay.contentPositionOffset).toBe(20);
            expect(overlay.contentHorizontalOffset).toBe(6);
            expect(container.style.top).toBe('20px');
            expect(container.style.left).toBe('calc(50% + 6px)');
            expect(container.style.width).toBe('100%');
            expect(binding.placement).toEqual({ edge: 'top', offset: 20, horizontalOffset: 6 });

            binding.clearManual();
            expect(overlay.contentPositionOffset).toBe(8);
            expect(overlay.contentHorizontalOffset).toBe(0);
            expect(container.style.top).toBe('8px');
            expect(container.style.left).toBe('calc(50% + 0px)');
            expect(binding.placement).toEqual({ edge: 'top', offset: 8, horizontalOffset: 0 });
        } finally {
            binding.dispose();
            overlay.dispose();
            target.remove();
        }
    });

    it('resets auto placement to the natural offset when switching anchor edges', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        const overlay = makeOverlay();
        const binding = new OverlayLayoutBinding(overlay, { priority: OVERLAY_PRIORITY.mobile, coordinator });
        try {
            binding.reportSize({ width: 100, height: 40 });
            binding.reportVisible(true);
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(108);

            binding.reportVisible(false);
            overlay.offsetAnchor = OffsetAnchor.bottom;
            binding.reportAnchorChanged();

            expect(binding.placement).toEqual({ edge: 'bottom', offset: 8, horizontalOffset: 0 });
            expect(overlay.contentPositionOffset).toBe(8);
            expect(overlay.contentHorizontalOffset).toBe(0);
        } finally {
            binding.dispose();
            coordinator.dispose();
        }
    });

    it('renders coordinator-resolved placement through a real overlay', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        const { overlay, target } = createRealOverlay('element');
        const binding = new OverlayLayoutBinding(overlay, {
            priority: OVERLAY_PRIORITY.mobile,
            coordinator,
        });
        try {
            binding.reportSize({ width: 200, height: 40 });
            binding.reportVisible(true);
            await flushPlacementPass();

            expect(overlay.containerElement?.style.top).toBe('108px');
            expect(binding.placement).toEqual({ edge: 'top', offset: 88, horizontalOffset: 0 });
        } finally {
            binding.dispose();
            overlay.dispose();
            target.remove();
            coordinator.dispose();
        }
    });

    it('gates placement on visibility and usable sizes', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        let obstacle: OverlayRect | undefined = { left: 0, top: 0, right: 1000, bottom: 100 };
        coordinator.registerObstacle(() => obstacle);
        const overlay = makeOverlay();
        const binding = new OverlayLayoutBinding(overlay, {
            priority: OVERLAY_PRIORITY.notification,
            coordinator,
        });
        try {
            binding.reportSize({ width: 0, height: 40 });
            binding.reportSize({ width: 100, height: 0 });
            binding.reportVisible(true);
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(50);
            expect(binding.placement.offset).toBe(50);

            binding.reportSize({ width: 100, height: 40 });
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(108);
            expect(binding.placement).toEqual({ edge: 'top', offset: 108, horizontalOffset: 0 });

            binding.reportVisible(false);
            obstacle = undefined;
            binding.reportSize({ width: 120, height: 40 });
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(108);
            binding.reportVisible(true);
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(8);

            binding.reportSize(undefined);
            obstacle = { left: 0, top: 0, right: 1000, bottom: 100 };
            binding.reportVisible(false);
            binding.reportVisible(true);
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(8);
            binding.reportSize({ width: 100, height: 40 });
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(108);
        } finally {
            binding.dispose();
            coordinator.dispose();
        }
    });

    it('triggers placement on anchor changes only while visible and updates the placement edge', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        let obstacle: OverlayRect | undefined;
        coordinator.registerObstacle(() => obstacle);
        const overlay = makeOverlay();
        const binding = new OverlayLayoutBinding(overlay, {
            priority: OVERLAY_PRIORITY.mobile,
            coordinator,
        });
        try {
            binding.reportSize({ width: 100, height: 40 });
            binding.reportVisible(true);
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(8);
            expect(binding.placement).toEqual({ edge: 'top', offset: 8, horizontalOffset: 0 });

            obstacle = { left: 0, top: 0, right: 1000, bottom: 100 };
            binding.reportAnchorChanged();
            await flushPlacementPass();
            expect(binding.placement).toEqual({ edge: 'top', offset: 108, horizontalOffset: 0 });
            expect(overlay.contentPositionOffset).toBe(108);

            overlay.offsetAnchor = OffsetAnchor.bottom;
            binding.reportAnchorChanged();
            await flushPlacementPass();
            expect(binding.placement).toEqual({ edge: 'bottom', offset: 8, horizontalOffset: 0 });
            expect(overlay.contentPositionOffset).toBe(8);

            binding.reportVisible(false);
            overlay.offsetAnchor = OffsetAnchor.top;
            obstacle = { left: 0, top: 0, right: 1000, bottom: 100 };
            binding.reportAnchorChanged();
            await flushPlacementPass();
            expect(binding.placement).toEqual({ edge: 'top', offset: 8, horizontalOffset: 0 });
            expect(overlay.contentPositionOffset).toBe(8);
        } finally {
            binding.dispose();
            coordinator.dispose();
        }
    });

    it('supports manual placement and clearManual with a coordinator without scheduling auto placement', async () => {
        const overlay = makeOverlay();
        const coordinator = new OverlayLayoutCoordinator();
        const binding = new OverlayLayoutBinding(overlay, {
            priority: OVERLAY_PRIORITY.statistics,
            coordinator,
        });
        try {
            const manual: OverlayPlacement = { edge: 'top', offset: 40, horizontalOffset: 12 };
            binding.setManual(manual);
            expect(overlay.contentPositionOffset).toBe(40);
            expect(overlay.contentHorizontalOffset).toBe(12);
            expect(binding.placement).toEqual(manual);

            binding.reportSize({ width: 100, height: 40 });
            binding.reportVisible(true);
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(40);
            expect(overlay.contentHorizontalOffset).toBe(12);
            expect(binding.placement).toEqual(manual);

            overlay.offsetAnchor = OffsetAnchor.bottom;
            binding.reportAnchorChanged();
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(40);
            expect(overlay.contentHorizontalOffset).toBe(12);
            expect(binding.placement).toEqual({
                edge: 'bottom',
                offset: 40,
                horizontalOffset: 12,
            });

            binding.clearManual();
            expect(overlay.contentPositionOffset).toBe(40);
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(8);
            expect(overlay.contentHorizontalOffset).toBe(0);
            expect(binding.placement).toEqual({ edge: 'bottom', offset: 8, horizontalOffset: 0 });
        } finally {
            binding.dispose();
            coordinator.dispose();
        }
    });

    it('switches coordinators, propagates manual state, and detaches cleanly when a coordinator is disposed', async () => {
        const overlay = makeOverlay();
        const first = new OverlayLayoutCoordinator();
        const second = new OverlayLayoutCoordinator();
        second.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        const third = new OverlayLayoutCoordinator();
        const onCoordinatorDisposed = vi.fn();
        const binding = new OverlayLayoutBinding(overlay, {
            priority: OVERLAY_PRIORITY.statistics,
            coordinator: first,
            onCoordinatorDisposed,
        });
        try {
            binding.reportSize({ width: 100, height: 40 });
            binding.reportVisible(true);
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(8);

            binding.setCoordinator(second);
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(108);
            expect(binding.placement).toEqual({ edge: 'top', offset: 108, horizontalOffset: 0 });

            first.dispose();
            expect(onCoordinatorDisposed).not.toHaveBeenCalled();

            second.dispose();
            expect(onCoordinatorDisposed).toHaveBeenCalledTimes(1);

            binding.reportVisible(false);
            binding.reportVisible(true);
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(108);

            const manual: OverlayPlacement = { edge: 'top', offset: 30, horizontalOffset: -4 };
            binding.setManual(manual);
            expect(overlay.contentPositionOffset).toBe(30);
            expect(overlay.contentHorizontalOffset).toBe(-4);
            binding.setCoordinator(third);
            await flushPlacementPass();
            expect(overlay.contentPositionOffset).toBe(30);
            expect(overlay.contentHorizontalOffset).toBe(-4);
            expect(binding.placement).toEqual(manual);

            binding.setCoordinator(undefined);
            third.dispose();
            expect(onCoordinatorDisposed).toHaveBeenCalledTimes(1);
        } finally {
            binding.dispose();
            first.dispose();
            second.dispose();
            third.dispose();
        }
    });

    it('handles lifecycle and manual placement cleanly when no coordinator is attached', async () => {
        const overlay = makeOverlay();
        const onCoordinatorDisposed = vi.fn();
        const binding = new OverlayLayoutBinding(overlay, {
            priority: OVERLAY_PRIORITY.statistics,
            onCoordinatorDisposed,
        });

        binding.reportSize({ width: 100, height: 40 });
        binding.reportVisible(true);
        binding.reportAnchorChanged();
        binding.setManual({ edge: 'top', offset: 20, horizontalOffset: 5 });
        binding.clearManual();
        binding.dispose();
        await flushPlacementPass();

        expect(onCoordinatorDisposed).not.toHaveBeenCalled();
        expect(overlay.contentPositionOffset).toBe(8);
        expect(overlay.contentHorizontalOffset).toBe(0);
    });

    it('stops driving the overlay after disposal', () => {
        const overlay = makeOverlay();
        const coordinator = new OverlayLayoutCoordinator();
        const onCoordinatorDisposed = vi.fn();
        const binding = new OverlayLayoutBinding(overlay, {
            priority: OVERLAY_PRIORITY.mobile,
            coordinator,
            onCoordinatorDisposed,
        });

        binding.dispose();
        binding.reportVisible(true);
        binding.reportSize({ width: 100, height: 40 });
        binding.setManual({ edge: 'top', offset: 50, horizontalOffset: 0 });
        binding.clearManual();
        coordinator.dispose();

        expect(overlay.contentPositionOffset).toBe(50);
        expect(overlay.contentHorizontalOffset).toBe(0);
        expect(binding.placement).toEqual({ edge: 'top', offset: 50, horizontalOffset: 0 });
        expect(onCoordinatorDisposed).not.toHaveBeenCalled();
    });

    it('observes targetElement resizes only for element-anchored overlays and disconnects on dispose', async () => {
        const observed: Element[] = [];
        let disconnected = 0;
        const callbacks: (() => void)[] = [];
        vi.stubGlobal(
            'ResizeObserver',
            class ResizeObserver {
                constructor(callback: () => void) {
                    callbacks.push(callback);
                }
                observe(element: Element) {
                    observed.push(element);
                }
                disconnect() {
                    disconnected++;
                }
            }
        );

        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        const { overlay: viewportOverlay, target: viewportTarget } = createRealOverlay('viewport');
        const viewportBinding = new OverlayLayoutBinding(viewportOverlay, {
            priority: OVERLAY_PRIORITY.statistics,
            coordinator,
        });
        const { overlay: elementOverlay, target } = createRealOverlay('element');
        let rect = { left: 10, top: 20, width: 0, height: 0 };
        target.getBoundingClientRect = () => rect as DOMRect;
        const elementBinding = new OverlayLayoutBinding(elementOverlay, {
            priority: OVERLAY_PRIORITY.mobile,
            coordinator,
        });

        try {
            expect(observed).toEqual([target]);

            elementBinding.reportSize({ width: 100, height: 40 });
            elementBinding.reportVisible(true);
            await flushPlacementPass();
            expect(elementOverlay.contentPositionOffset).toBe(8);

            rect = { left: 10, top: 20, width: 400, height: 200 };
            for (const callback of callbacks) callback();
            await flushPlacementPass();
            expect(elementOverlay.contentPositionOffset).toBe(88);

            elementBinding.dispose();
            expect(disconnected).toBe(1);
        } finally {
            viewportBinding.dispose();
            elementBinding.dispose();
            viewportOverlay.dispose();
            elementOverlay.dispose();
            viewportTarget.remove();
            target.remove();
            coordinator.dispose();
            vi.unstubAllGlobals();
        }
    });
});
