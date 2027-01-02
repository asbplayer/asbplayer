import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationStackEntry, NotificationStackEvent } from '@project/common';
import {
    defaultNotificationAutoHideDurationMs,
    NotificationStackController,
} from '@project/extension/src/services/notification-stack-controller';
import type { NotificationStackView } from '@project/extension/src/services/notification-stack-controller';

class FakeNotificationView implements NotificationStackView {
    handler?: (event: NotificationStackEvent) => void;
    reconnectHandler?: () => void;
    states: NotificationStackEntry[][] = [];
    disposed = false;

    setEventHandler(handler: (event: NotificationStackEvent) => void): void {
        this.handler = handler;
    }

    setReconnectHandler(handler: () => void): void {
        this.reconnectHandler = handler;
    }

    update(notifications: readonly NotificationStackEntry[]): void {
        this.states.push([...notifications]);
    }

    dispose(): void {
        this.disposed = true;
    }

    get notifications(): NotificationStackEntry[] {
        return this.states[this.states.length - 1] ?? [];
    }

    emit(event: NotificationStackEvent): void {
        this.handler?.(event);
    }

    reconnect(): void {
        this.reconnectHandler?.();
    }
}

describe('NotificationStackController', () => {
    let view: FakeNotificationView;
    let controller: NotificationStackController;

    beforeEach(() => {
        vi.useFakeTimers();
        view = new FakeNotificationView();
        controller = new NotificationStackController(view);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('stacks newest-first and silently caps auto-dismissible entries at 3', () => {
        const onDismiss = vi.fn();
        const onTimeout = vi.fn();
        controller.notify({ key: 'one', text: 'One', onDismiss, onTimeout });
        controller.notify({ key: 'two', text: 'Two', severity: 'warning' });
        controller.notify({ key: 'three', text: 'Three', severity: 'error' });
        controller.notify({ key: 'four', text: 'Four' });

        expect(view.notifications.map((entry) => entry.key)).toEqual(['four', 'three', 'two']);
        expect(view.notifications[1]).toMatchObject({ key: 'three', severity: 'error', text: 'Three' });
        expect(onTimeout).not.toHaveBeenCalled();
        expect(onDismiss).not.toHaveBeenCalled();

        vi.advanceTimersByTime(60_000);
        expect(onTimeout).not.toHaveBeenCalled();
        expect(view.notifications.map((entry) => entry.key)).toEqual(['three']);
    });

    it('caps persistent errors unless they are explicitly exempt', () => {
        controller.notify({ key: 'error-1', text: 'Error 1', severity: 'error' });
        controller.notify({ key: 'error-2', text: 'Error 2', severity: 'error' });
        controller.notify({ key: 'error-3', text: 'Error 3', severity: 'error' });
        controller.notify({ key: 'error-4', text: 'Error 4', severity: 'error' });

        expect(view.notifications.map((entry) => entry.key)).toEqual(['error-4', 'error-3', 'error-2']);
    });

    it('prefers evicting transient auto-dismissible entries before persistent errors', () => {
        controller.notify({ key: 'error-1', text: 'Export failed', severity: 'error' });
        controller.notify({ key: 'info-1', text: 'Info 1' });
        controller.notify({ key: 'info-2', text: 'Info 2' });
        controller.notify({ key: 'info-3', text: 'Info 3' });

        expect(view.notifications.map((entry) => entry.key)).toEqual(['info-3', 'info-2', 'error-1']);
    });

    it('keeps action and explicitly exempt entries when evicting', () => {
        controller.notify({ key: 'exempt', text: 'Update', autoHideDuration: null, evictionExempt: true });
        controller.notify({
            key: 'action',
            text: 'Resume',
            autoHideDuration: 6000,
            action: { label: 'Resume now', onAction: vi.fn() },
        });
        controller.notify({ key: 'one', text: 'One' });
        controller.notify({ key: 'two', text: 'Two' });
        controller.notify({ key: 'three', text: 'Three' });

        expect(view.notifications.map((entry) => entry.key)).toEqual(['three', 'action', 'exempt']);
    });

    it('auto-hides info and warning independently and keeps errors persistent', () => {
        controller.notify({ key: 'info', text: 'Info' });
        controller.notify({ key: 'warning', text: 'Warning', severity: 'warning' });
        controller.notify({ key: 'error', text: 'Error', severity: 'error' });

        vi.advanceTimersByTime(3000);
        expect(view.notifications.map((entry) => entry.key)).toEqual(['error', 'warning']);

        vi.advanceTimersByTime(2000);
        expect(view.notifications.map((entry) => entry.key)).toEqual(['error']);

        vi.advanceTimersByTime(60_000);
        expect(view.notifications.map((entry) => entry.key)).toEqual(['error']);
    });

    it('supports explicit persistent and timed overrides', () => {
        controller.notify({ key: 'persistent', text: 'Persistent', autoHideDuration: null });
        controller.notify({ key: 'short', text: 'Short', severity: 'warning', autoHideDuration: 500 });

        vi.advanceTimersByTime(500);
        expect(view.notifications.map((entry) => entry.key)).toEqual(['persistent']);
        vi.advanceTimersByTime(60_000);
        expect(view.notifications.map((entry) => entry.key)).toEqual(['persistent']);
    });

    it('moves updated keyed entries to the top and resets their timer', () => {
        controller.notify({ key: 'one', text: 'One' });
        controller.notify({ key: 'two', text: 'Two' });
        vi.advanceTimersByTime(2000);

        controller.notify({ key: 'one', text: 'One updated', severity: 'warning' });
        expect(view.notifications.map((entry) => entry.key)).toEqual(['one', 'two']);
        expect(view.notifications[0]).toMatchObject({
            key: 'one',
            severity: 'warning',
            text: 'One updated',
        });

        vi.advanceTimersByTime(2000);
        expect(view.notifications.map((entry) => entry.key)).toEqual(['one']);
        vi.advanceTimersByTime(2999);
        expect(view.notifications.map((entry) => entry.key)).toEqual(['one']);
        vi.advanceTimersByTime(1);
        expect(view.notifications).toEqual([]);
    });

    it('runs action, dismiss, and timeout callbacks with matching removal semantics', () => {
        const onDismiss = vi.fn();
        const onTimeout = vi.fn();
        const onAction = vi.fn();

        controller.notify({
            key: 'action',
            text: 'Resume',
            autoHideDuration: null,
            action: { label: 'Resume now', onAction },
            onDismiss,
            onTimeout,
        });
        expect(view.notifications[0].action).toEqual({ label: 'Resume now' });
        view.emit({ type: 'action', key: 'action' });
        expect(onAction).toHaveBeenCalledTimes(1);
        expect(onDismiss).not.toHaveBeenCalled();
        expect(view.notifications).toEqual([]);

        controller.notify({ key: 'dismiss', text: 'Dismiss', severity: 'warning', onDismiss, onTimeout });
        view.emit({ type: 'dismiss', key: 'dismiss' });
        expect(onDismiss).toHaveBeenCalledTimes(1);
        expect(onTimeout).not.toHaveBeenCalled();

        onDismiss.mockClear();
        controller.notify({ key: 'timeout', text: 'Timeout', onDismiss, onTimeout });
        vi.advanceTimersByTime(3000);
        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(onDismiss).not.toHaveBeenCalled();
        expect(view.notifications).toEqual([]);
    });

    it('pauses timers on hover and times out one second after leave', () => {
        const onTimeout = vi.fn();
        controller.notify({
            key: 'resume',
            text: 'Resume?',
            autoHideDuration: 6000,
            pauseOnHover: true,
            onTimeout,
        });

        view.emit({ type: 'hover-enter', key: 'resume' });
        vi.advanceTimersByTime(60_000);
        expect(view.notifications.map((entry) => entry.key)).toEqual(['resume']);
        expect(onTimeout).not.toHaveBeenCalled();

        view.emit({ type: 'hover-leave', key: 'resume' });
        vi.advanceTimersByTime(999);
        expect(view.notifications).toHaveLength(1);
        vi.advanceTimersByTime(1);
        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(view.notifications).toEqual([]);
    });

    it('keeps same-key updates paused while hovered', () => {
        const onTimeout = vi.fn();
        controller.notify({
            key: 'resume',
            text: 'Resume?',
            autoHideDuration: 6000,
            pauseOnHover: true,
            onTimeout,
        });
        view.emit({ type: 'hover-enter', key: 'resume' });

        controller.notify({
            key: 'resume',
            text: 'Resume updated?',
            autoHideDuration: 6000,
            pauseOnHover: true,
            onTimeout,
        });

        vi.advanceTimersByTime(60_000);
        expect(view.notifications).toMatchObject([{ key: 'resume', text: 'Resume updated?' }]);
        expect(onTimeout).not.toHaveBeenCalled();

        view.emit({ type: 'hover-leave', key: 'resume' });
        vi.advanceTimersByTime(999);
        expect(onTimeout).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(view.notifications).toEqual([]);
    });

    it('does not pause entries that did not opt into hover pausing', () => {
        controller.notify({ key: 'info', text: 'Info' });
        view.emit({ type: 'hover-enter', key: 'info' });
        vi.advanceTimersByTime(3000);
        expect(view.notifications).toEqual([]);
    });

    it('passes update alert descriptors without parsing localized text', () => {
        controller.notify({
            key: 'update-alert',
            severity: 'info',
            updateAlert: { version: '1.2.3', href: 'https://example.com/releases/tag/v1.2.3' },
            autoHideDuration: null,
        });

        expect(view.notifications[0]).toEqual({
            key: 'update-alert',
            severity: 'info',
            text: undefined,
            updateAlert: { version: '1.2.3', href: 'https://example.com/releases/tag/v1.2.3' },
            action: undefined,
        });
    });

    it('preserves evictionExempt across same-key updates when omitted', () => {
        controller.notify({ key: 'exempt', text: 'Update 1', autoHideDuration: null, evictionExempt: true });
        controller.notify({ key: 'exempt', text: 'Update 2', autoHideDuration: null });
        controller.notify({ key: 'one', text: 'One' });
        controller.notify({ key: 'two', text: 'Two' });
        controller.notify({ key: 'three', text: 'Three' });

        expect(view.notifications.map((entry) => entry.key)).toEqual(['three', 'two', 'exempt']);
    });

    it('clears hovered state and restarts auto-hide timers when the view reconnects', () => {
        const onTimeout = vi.fn();
        controller.notify({
            key: 'resume',
            text: 'Resume?',
            autoHideDuration: 6000,
            pauseOnHover: true,
            onTimeout,
        });

        view.emit({ type: 'hover-enter', key: 'resume' });
        vi.advanceTimersByTime(60_000);
        expect(onTimeout).not.toHaveBeenCalled();

        view.reconnect();
        vi.advanceTimersByTime(5999);
        expect(onTimeout).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(onTimeout).toHaveBeenCalledTimes(1);
        expect(view.notifications).toEqual([]);
    });

    it('defines persistent error default duration and timed info/warning defaults', () => {
        expect(defaultNotificationAutoHideDurationMs).toEqual({
            info: 3000,
            success: 3000,
            warning: 5000,
            error: null,
        });
    });

    it('clears entries silently and disposes cleanly', () => {
        const onDismiss = vi.fn();
        controller.notify({ key: 'resume', text: 'Resume', autoHideDuration: null, onDismiss });
        controller.clearEntry('resume');
        expect(view.notifications).toEqual([]);
        expect(onDismiss).not.toHaveBeenCalled();

        controller.notify({ key: 'gone', text: 'Gone' });
        controller.dispose();
        expect(view.disposed).toBe(true);
        vi.advanceTimersByTime(60_000);
        expect(view.notifications.map((entry) => entry.key)).toEqual(['gone']);

        const updatesBefore = view.states.length;
        const onTimeout = vi.fn();
        controller.notify({ key: 'late', text: 'Late', onTimeout });
        controller.refreshView();
        controller.clearEntry('late');
        view.emit({ type: 'dismiss', key: 'late' });
        view.reconnect();
        vi.advanceTimersByTime(60_000);

        expect(view.states).toHaveLength(updatesBefore);
        expect(onTimeout).not.toHaveBeenCalled();
    });

    it('prepends notifyAll batches in array order in a single render and schedules timers cleanly', () => {
        controller.notify({ key: 'x', text: 'X' });
        controller.notify({ key: 'y', text: 'Y' });
        const rendersBefore = view.states.length;

        const onTimeoutDuplicate = vi.fn();
        const onTimeoutWinner = vi.fn();
        controller.notifyAll([
            { key: 'a', text: 'A first', autoHideDuration: 1000, onTimeout: onTimeoutDuplicate },
            { key: 'b', text: 'B', autoHideDuration: 2000 },
            { key: 'a', text: 'A second', autoHideDuration: 3000, onTimeout: onTimeoutWinner },
        ]);

        // Single render for the entire batch
        expect(view.states).toHaveLength(rendersBefore + 1);
        // [A, B] prepended ahead of [Y, X], capped at 3 -> [A, B, Y]
        expect(view.notifications.map((entry) => [entry.key, entry.text])).toEqual([
            ['a', 'A second'],
            ['b', 'B'],
            ['y', 'Y'],
        ]);

        // Deduplicated-away duplicate's timer must not fire
        vi.advanceTimersByTime(1000);
        expect(onTimeoutDuplicate).not.toHaveBeenCalled();
        expect(onTimeoutWinner).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1000);
        expect(view.notifications.map((entry) => entry.key)).toEqual(['a', 'y']);

        vi.advanceTimersByTime(1000);
        expect(onTimeoutWinner).toHaveBeenCalledTimes(1);
        expect(view.notifications).toEqual([]);
    });
});
