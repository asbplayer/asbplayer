import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    OVERLAY_NATURAL_OFFSET,
    OVERLAY_PRIORITY,
    OverlayLayoutCoordinator,
} from '@project/extension/src/services/overlay-layout-coordinator';
import type {
    OverlayEdge,
    OverlayPlacement,
    OverlayRect,
    OverlaySize,
} from '@project/extension/src/services/overlay-layout-coordinator';

const flushPlacementPass = () =>
    new Promise<void>((resolve) => {
        queueMicrotask(resolve);
    });

const targetAnchor = (top = 0, bottom = 600): OverlayRect => ({
    left: 0,
    top,
    right: 1000,
    bottom,
});

const addOverlay = (
    coordinator: OverlayLayoutCoordinator,
    options: {
        priority: number;
        edge?: OverlayEdge;
        anchor?: OverlayRect | undefined;
        size?: OverlaySize | undefined;
        transientSize?: OverlaySize | undefined;
        visible?: boolean;
        onDispose?: () => void;
        ignoresFixedObstacles?: boolean;
    }
) => {
    const state: {
        anchor: OverlayRect | undefined;
        size: OverlaySize | undefined;
        transientSize: OverlaySize | undefined;
        visible: boolean;
        edge: OverlayEdge;
    } = {
        anchor: options.anchor ?? targetAnchor(),
        size: options.size ?? { width: 200, height: 40 },
        transientSize: options.transientSize,
        visible: options.visible ?? true,
        edge: options.edge ?? 'top',
    };
    const onPlacement = vi.fn<(placement: OverlayPlacement) => void>();
    const handle = coordinator.register({
        priority: options.priority,
        ignoresFixedObstacles: options.ignoresFixedObstacles,
        getAnchorRect: () => state.anchor,
        getEdge: () => state.edge,
        getSize: () => state.size,
        getTransientSize: () => state.transientSize,
        isVisible: () => state.visible,
        onPlacement,
        onDispose: options.onDispose,
    });
    return { state, handle, onPlacement };
};

describe('OverlayLayoutCoordinator', () => {
    const originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    const originalInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');

    beforeEach(() => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: 600 });
    });

    afterEach(() => {
        if (originalInnerWidth) Object.defineProperty(window, 'innerWidth', originalInnerWidth);
        else delete (window as unknown as { innerWidth?: number }).innerWidth;
        if (originalInnerHeight) Object.defineProperty(window, 'innerHeight', originalInnerHeight);
        else delete (window as unknown as { innerHeight?: number }).innerHeight;
        vi.restoreAllMocks();
    });

    it('places top and bottom notifications at the natural edge inset', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const top = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        const bottom = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.notification,
            edge: 'bottom',
        });

        top.handle.requestPlacement();
        bottom.handle.requestPlacement();
        await flushPlacementPass();

        expect(top.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
        expect(bottom.onPlacement).toHaveBeenCalledWith({ edge: 'bottom', offset: 8, crossAxisOffset: 0 });
    });

    it('pushes a newly appearing notification past a visible top or bottom mobile overlay', async () => {
        const topCoordinator = new OverlayLayoutCoordinator();
        const topMobile = addOverlay(topCoordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 410, height: 108 },
        });
        const topNotification = addOverlay(topCoordinator, { priority: OVERLAY_PRIORITY.notification });
        topMobile.handle.requestPlacement();
        await flushPlacementPass();
        topNotification.handle.requestPlacement();
        await flushPlacementPass();
        expect(topNotification.onPlacement).toHaveBeenLastCalledWith({
            edge: 'top',
            offset: 124,
            crossAxisOffset: 0,
        });

        const bottomCoordinator = new OverlayLayoutCoordinator();
        const bottomMobile = addOverlay(bottomCoordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            edge: 'bottom',
            size: { width: 410, height: 108 },
        });
        const bottomNotification = addOverlay(bottomCoordinator, {
            priority: OVERLAY_PRIORITY.notification,
            edge: 'bottom',
        });
        bottomMobile.handle.requestPlacement();
        await flushPlacementPass();
        bottomNotification.handle.requestPlacement();
        await flushPlacementPass();
        expect(bottomNotification.onPlacement).toHaveBeenLastCalledWith({
            edge: 'bottom',
            offset: 124,
            crossAxisOffset: 0,
        });
    });

    it('moves a newly appearing lower-priority overlay but does not reflow it when the obstacle disappears', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 410, height: 108 },
        });
        const statistics = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.statistics,
            size: { width: 400, height: 68 },
        });

        mobile.handle.requestPlacement();
        await flushPlacementPass();
        statistics.handle.requestPlacement();
        await flushPlacementPass();
        expect(statistics.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 124, crossAxisOffset: 0 });

        const calls = statistics.onPlacement.mock.calls.length;
        mobile.state.visible = false;
        await flushPlacementPass();
        expect(statistics.onPlacement).toHaveBeenCalledTimes(calls);
    });

    it('displaces a colliding lower-priority auto overlay when a higher-priority overlay appears', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const statistics = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.statistics,
            anchor: targetAnchor(),
            size: { width: 400, height: 68 },
        });
        const notification = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.notification,
            edge: 'bottom',
            size: { width: 200, height: 40 },
        });
        statistics.handle.requestPlacement();
        notification.handle.requestPlacement();
        await flushPlacementPass();
        expect(statistics.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
        expect(notification.onPlacement).toHaveBeenLastCalledWith({ edge: 'bottom', offset: 8, crossAxisOffset: 0 });
        const notificationCalls = notification.onPlacement.mock.calls.length;

        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 410, height: 108 },
        });
        mobile.handle.requestPlacement();
        await flushPlacementPass();

        expect(mobile.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
        expect(statistics.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 124, crossAxisOffset: 0 });
        expect(notification.onPlacement).toHaveBeenCalledTimes(notificationCalls);
    });

    it('excludes pending registrations as obstacles until they are resolved in the same pass', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 410, height: 108 },
        });
        const notification = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });

        mobile.handle.requestPlacement();
        notification.handle.requestPlacement();
        await flushPlacementPass();

        expect(mobile.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
        expect(notification.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 124, crossAxisOffset: 0 });
    });

    it('does not move auto overlays when a manual obstacle moves over them and makes new overlays avoid it', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const notification = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        notification.handle.requestPlacement();
        await flushPlacementPass();
        const notificationCalls = notification.onPlacement.mock.calls.length;

        const manual = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 400, height: 68 },
        });
        manual.handle.setManual({ edge: 'top', offset: 8, crossAxisOffset: 0 });
        await flushPlacementPass();
        expect(notification.onPlacement).toHaveBeenCalledTimes(notificationCalls);

        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 410, height: 108 },
        });
        mobile.handle.requestPlacement();
        await flushPlacementPass();
        expect(mobile.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 84, crossAxisOffset: 0 });

        manual.state.visible = false;
        const hiddenObstacleOverlay = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.statistics,
            size: { width: 200, height: 40 },
        });
        hiddenObstacleOverlay.handle.requestPlacement();
        await flushPlacementPass();
        expect(hiddenObstacleOverlay.onPlacement).toHaveBeenLastCalledWith({
            edge: 'top',
            offset: 8,
            crossAxisOffset: 0,
        });
    });

    it('does not schedule a pass for manual updates or disposal and schedules one on clearManual', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const overlay = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        overlay.handle.setManual({ edge: 'top', offset: 200, crossAxisOffset: 50 });
        await flushPlacementPass();
        expect(overlay.onPlacement).not.toHaveBeenCalled();

        overlay.handle.clearManual();
        expect(overlay.onPlacement).not.toHaveBeenCalled();
        await flushPlacementPass();
        expect(overlay.onPlacement).toHaveBeenLastCalledWith({
            edge: 'top',
            offset: OVERLAY_NATURAL_OFFSET,
            crossAxisOffset: 0,
        });

        overlay.handle.setManual({ edge: 'top', offset: 200, crossAxisOffset: 0 });
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        overlay.handle.clearManual();
        await flushPlacementPass();
        expect(overlay.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 108, crossAxisOffset: 0 });

        overlay.handle.dispose();
        await flushPlacementPass();
        expect(overlay.onPlacement).toHaveBeenCalledTimes(2);
    });

    it('reads fixed obstacles lazily and stops blocking after disposal', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const getRect = vi.fn<() => OverlayRect | undefined>(() => ({
            left: 0,
            top: 0,
            right: 1000,
            bottom: 100,
        }));
        const obstacle = coordinator.registerObstacle(getRect);
        await flushPlacementPass();
        expect(getRect).not.toHaveBeenCalled();

        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 410, height: 108 },
        });
        mobile.handle.requestPlacement();
        await flushPlacementPass();
        expect(getRect).toHaveBeenCalledTimes(1);
        expect(mobile.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 108, crossAxisOffset: 0 });

        obstacle.dispose();
        const notification = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        notification.handle.requestPlacement();
        await flushPlacementPass();
        expect(notification.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
    });

    it('ignores fixed obstacles for registrations with ignoresFixedObstacles', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const getRect = vi.fn<() => OverlayRect | undefined>(() => ({
            left: 0,
            top: 0,
            right: 1000,
            bottom: 100,
        }));
        coordinator.registerObstacle(getRect);
        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 410, height: 108 },
            ignoresFixedObstacles: true,
        });

        mobile.handle.requestPlacement();
        await flushPlacementPass();

        expect(getRect).not.toHaveBeenCalled();
        expect(mobile.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
    });

    it('keeps ignoring overlays below managed overlays while overlapping fixed obstacles', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 410, height: 108 },
            ignoresFixedObstacles: true,
        });
        const notification = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.notification,
            ignoresFixedObstacles: true,
        });
        mobile.handle.requestPlacement();
        notification.handle.requestPlacement();
        await flushPlacementPass();

        expect(mobile.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
        expect(notification.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 124, crossAxisOffset: 0 });
    });

    it('still respects manual overlays when ignoring fixed obstacles', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        const manual = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 200, height: 40 },
        });
        manual.handle.setManual({ edge: 'top', offset: 8, crossAxisOffset: 0 });
        const ignoring = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.notification,
            size: { width: 200, height: 40 },
            ignoresFixedObstacles: true,
        });

        ignoring.handle.requestPlacement();
        await flushPlacementPass();

        expect(ignoring.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 56, crossAxisOffset: 0 });
    });

    it('ignores fixed obstacles that return undefined or invalid rects', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => undefined);
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 0, bottom: 100 }));
        const overlay = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.mobile });

        overlay.handle.requestPlacement();
        await flushPlacementPass();

        expect(overlay.onPlacement).toHaveBeenCalledWith({
            edge: 'top',
            offset: OVERLAY_NATURAL_OFFSET,
            crossAxisOffset: 0,
        });
    });

    it('places statistics below a top mobile overlay regardless of which appears first', async () => {
        const mobileFirst = new OverlayLayoutCoordinator();
        const mobile = addOverlay(mobileFirst, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 410, height: 108 },
        });
        const stats = addOverlay(mobileFirst, {
            priority: OVERLAY_PRIORITY.statistics,
            size: { width: 400, height: 68 },
        });
        mobile.handle.requestPlacement();
        await flushPlacementPass();
        stats.handle.requestPlacement();
        await flushPlacementPass();
        expect(stats.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 124, crossAxisOffset: 0 });

        const statsFirst = new OverlayLayoutCoordinator();
        const statsBeforeMobile = addOverlay(statsFirst, {
            priority: OVERLAY_PRIORITY.statistics,
            size: { width: 400, height: 68 },
        });
        statsBeforeMobile.handle.requestPlacement();
        await flushPlacementPass();
        const laterMobile = addOverlay(statsFirst, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 410, height: 108 },
        });
        laterMobile.handle.requestPlacement();
        await flushPlacementPass();
        expect(statsBeforeMobile.onPlacement).toHaveBeenLastCalledWith({
            edge: 'top',
            offset: 124,
            crossAxisOffset: 0,
        });
    });

    it('ignores horizontally non-overlapping obstacles and advances past overlapping obstacle edges', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 100, bottom: 100 }));
        const overlay = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.mobile });
        overlay.handle.requestPlacement();
        await flushPlacementPass();
        expect(overlay.onPlacement).toHaveBeenLastCalledWith({
            edge: 'top',
            offset: OVERLAY_NATURAL_OFFSET,
            crossAxisOffset: 0,
        });

        const overlapping = new OverlayLayoutCoordinator();
        overlapping.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        overlapping.registerObstacle(() => ({ left: 0, top: 20, right: 1000, bottom: 105 }));
        const topOverlay = addOverlay(overlapping, { priority: OVERLAY_PRIORITY.mobile });
        topOverlay.handle.requestPlacement();
        await flushPlacementPass();
        expect(topOverlay.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 113, crossAxisOffset: 0 });

        const bottomCoordinator = new OverlayLayoutCoordinator();
        bottomCoordinator.registerObstacle(() => ({ left: 0, top: 560, right: 1000, bottom: 600 }));
        const bottomOverlay = addOverlay(bottomCoordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            edge: 'bottom',
            size: { width: 200, height: 40 },
        });
        bottomOverlay.handle.requestPlacement();
        await flushPlacementPass();
        expect(bottomOverlay.onPlacement).toHaveBeenLastCalledWith({
            edge: 'bottom',
            offset: 48,
            crossAxisOffset: 0,
        });
    });

    it('does not pin off-screen videos into the viewport', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 700, right: 1000, bottom: 760 }));
        const overlay = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            anchor: targetAnchor(700, 900),
        });

        overlay.handle.requestPlacement();
        await flushPlacementPass();

        expect(overlay.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 68, crossAxisOffset: 0 });
    });

    it('clamps colliding placement to the viewport edge while keeping at least the natural inset', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 600 }));
        const overlay = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 200, height: 200 },
        });
        overlay.handle.requestPlacement();
        await flushPlacementPass();
        expect(overlay.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 400, crossAxisOffset: 0 });

        const tightCoordinator = new OverlayLayoutCoordinator();
        tightCoordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 600 }));
        const tightOverlay = addOverlay(tightCoordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 200, height: 595 },
        });
        tightOverlay.handle.requestPlacement();
        await flushPlacementPass();
        expect(tightOverlay.onPlacement).toHaveBeenCalledWith({
            edge: 'top',
            offset: OVERLAY_NATURAL_OFFSET,
            crossAxisOffset: 0,
        });
    });

    it('resolves equal-priority overlays in registration order', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const first = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.mobile });
        const second = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.mobile });
        first.handle.requestPlacement();
        second.handle.requestPlacement();
        await flushPlacementPass();

        expect(first.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
        expect(second.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 56, crossAxisOffset: 0 });
    });

    it('keeps separate coordinators independent', async () => {
        const first = new OverlayLayoutCoordinator();
        const second = new OverlayLayoutCoordinator();
        const firstOverlay = addOverlay(first, { priority: OVERLAY_PRIORITY.mobile });
        const secondOverlay = addOverlay(second, { priority: OVERLAY_PRIORITY.notification });
        firstOverlay.handle.requestPlacement();
        secondOverlay.handle.requestPlacement();
        await flushPlacementPass();

        expect(firstOverlay.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
        expect(secondOverlay.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
    });

    it('updates derived bounds from live anchor geometry without invoking a placement event', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const moving = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            anchor: targetAnchor(0, 600),
        });
        moving.handle.requestPlacement();
        await flushPlacementPass();
        const movingCalls = moving.onPlacement.mock.calls.length;

        moving.state.anchor = targetAnchor(200, 800);
        await flushPlacementPass();
        expect(moving.onPlacement).toHaveBeenCalledTimes(movingCalls);

        const other = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        other.handle.requestPlacement();
        await flushPlacementPass();
        expect(other.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
    });

    it('removes disposed registrations as obstacles without reflowing existing overlays', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 410, height: 108 },
        });
        const notification = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        mobile.handle.requestPlacement();
        await flushPlacementPass();
        notification.handle.requestPlacement();
        await flushPlacementPass();
        const notificationCalls = notification.onPlacement.mock.calls.length;

        mobile.handle.dispose();
        await flushPlacementPass();
        expect(notification.onPlacement).toHaveBeenCalledTimes(notificationCalls);

        const laterNotification = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        laterNotification.handle.requestPlacement();
        await flushPlacementPass();
        expect(laterNotification.onPlacement).toHaveBeenCalledWith({
            edge: 'top',
            offset: 8,
            crossAxisOffset: 0,
        });
    });

    it('notifies active registrations on coordinator dispose and turns later calls into no-ops', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const onDispose = vi.fn();
        const overlay = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.mobile, onDispose });
        overlay.handle.requestPlacement();
        coordinator.dispose();

        expect(onDispose).toHaveBeenCalledTimes(1);
        const queueSpy = vi.spyOn(globalThis, 'queueMicrotask');
        overlay.handle.requestPlacement();
        overlay.handle.setManual({ edge: 'top', offset: 100, crossAxisOffset: 0 });
        overlay.handle.clearManual();
        overlay.handle.dispose();
        const noOp = coordinator.register({
            priority: 0,
            getAnchorRect: () => targetAnchor(),
            getEdge: () => 'top',
            getSize: () => ({ width: 10, height: 10 }),
            isVisible: () => true,
            onPlacement: vi.fn(),
        });
        noOp.requestPlacement();
        noOp.setManual({ edge: 'top', offset: 20, crossAxisOffset: 0 });
        noOp.clearManual();
        noOp.dispose();
        coordinator.registerObstacle(() => targetAnchor()).dispose();

        expect(queueSpy).not.toHaveBeenCalled();
        queueSpy.mockRestore();
        await flushPlacementPass();
        expect(overlay.onPlacement).not.toHaveBeenCalled();
    });

    it('expands obstacle coverage with transient bounds without re-placing the owner', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 200, height: 40 },
        });
        const notification = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        mobile.handle.requestPlacement();
        await flushPlacementPass();
        notification.handle.requestPlacement();
        await flushPlacementPass();
        expect(mobile.onPlacement).toHaveBeenCalledWith({ edge: 'top', offset: 8, crossAxisOffset: 0 });
        expect(notification.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 56, crossAxisOffset: 0 });

        mobile.state.transientSize = { width: 200, height: 100 };
        mobile.handle.notifyTransientBoundsChanged();
        await flushPlacementPass();

        expect(mobile.onPlacement).toHaveBeenCalledTimes(1);
        expect(notification.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 116, crossAxisOffset: 0 });

        const laterNotification = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        laterNotification.handle.requestPlacement();
        await flushPlacementPass();
        expect(laterNotification.onPlacement).toHaveBeenLastCalledWith({
            edge: 'top',
            offset: 164,
            crossAxisOffset: 0,
        });
    });

    it('does not reflow lower overlays when transient bounds shrink or clear', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 200, height: 40 },
        });
        const notification = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        mobile.handle.requestPlacement();
        await flushPlacementPass();
        notification.handle.requestPlacement();
        await flushPlacementPass();
        mobile.state.transientSize = { width: 200, height: 100 };
        mobile.handle.notifyTransientBoundsChanged();
        await flushPlacementPass();
        expect(notification.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 116, crossAxisOffset: 0 });
        const calls = notification.onPlacement.mock.calls.length;

        mobile.state.transientSize = { width: 200, height: 40 };
        mobile.handle.notifyTransientBoundsChanged();
        await flushPlacementPass();
        expect(notification.onPlacement).toHaveBeenCalledTimes(calls);

        mobile.state.transientSize = undefined;
        mobile.handle.notifyTransientBoundsChanged();
        await flushPlacementPass();
        expect(notification.onPlacement).toHaveBeenCalledTimes(calls);
    });

    it('treats transient bounds changes for unplaced overlays as no-ops', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            transientSize: { width: 200, height: 100 },
        });
        mobile.handle.notifyTransientBoundsChanged();
        await flushPlacementPass();
        expect(mobile.onPlacement).not.toHaveBeenCalled();
    });

    it('promotes bounds-changed to self-placement when requestPlacement is called', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const mobile = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 200, height: 40 },
        });
        mobile.handle.requestPlacement();
        await flushPlacementPass();
        mobile.state.transientSize = { width: 200, height: 100 };
        mobile.handle.notifyTransientBoundsChanged();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        mobile.handle.requestPlacement();
        await flushPlacementPass();
        expect(mobile.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 108, crossAxisOffset: 0 });
    });

    it('uses transient bounds for manual overlay occupied bounds', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const manual = addOverlay(coordinator, {
            priority: OVERLAY_PRIORITY.mobile,
            size: { width: 200, height: 40 },
            transientSize: { width: 200, height: 100 },
        });
        manual.handle.setManual({ edge: 'top', offset: 8, crossAxisOffset: 0 });
        const notification = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        notification.handle.requestPlacement();
        await flushPlacementPass();
        expect(notification.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 116, crossAxisOffset: 0 });
    });

    it('keeps pending placement while ineligible and resolves it on a later pass', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        const overlay = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        overlay.state.anchor = undefined;
        overlay.handle.requestPlacement();
        await flushPlacementPass();
        expect(overlay.onPlacement).not.toHaveBeenCalled();

        overlay.state.anchor = targetAnchor();
        const trigger = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification, visible: false });
        trigger.handle.requestPlacement();
        await flushPlacementPass();
        expect(overlay.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 108, crossAxisOffset: 0 });
    });

    it('keeps pending re-placement while ineligible and resolves it on a later pass', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const overlay = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification });
        overlay.handle.requestPlacement();
        await flushPlacementPass();
        expect(overlay.onPlacement).toHaveBeenCalledTimes(1);

        coordinator.registerObstacle(() => ({ left: 0, top: 0, right: 1000, bottom: 100 }));
        overlay.state.anchor = undefined;
        overlay.handle.requestPlacement();
        await flushPlacementPass();
        expect(overlay.onPlacement).toHaveBeenCalledTimes(1);

        overlay.state.anchor = targetAnchor();
        const trigger = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.notification, visible: false });
        trigger.handle.requestPlacement();
        await flushPlacementPass();
        expect(overlay.onPlacement).toHaveBeenLastCalledWith({ edge: 'top', offset: 108, crossAxisOffset: 0 });
    });

    it('does not emit duplicate placement callbacks when resolved placement is unchanged', async () => {
        const coordinator = new OverlayLayoutCoordinator();
        const overlay = addOverlay(coordinator, { priority: OVERLAY_PRIORITY.mobile });
        overlay.handle.requestPlacement();
        await flushPlacementPass();
        expect(overlay.onPlacement).toHaveBeenCalledTimes(1);

        overlay.handle.requestPlacement();
        await flushPlacementPass();
        expect(overlay.onPlacement).toHaveBeenCalledTimes(1);
    });
});
