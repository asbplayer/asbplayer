import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Alert, { AlertStack } from '@project/common/app/ui/components/Alert';
import type { AlertNotification } from '@project/common/app/ui/components/Alert';
import MuiAlert from '@mui/material/Alert';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (locKey: string, replacements?: { rate?: string }) => `${locKey}:${replacements?.rate ?? ''}`,
    }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Alert', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.useFakeTimers();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        vi.useRealTimers();
    });

    const renderAlert = (message: string, open = true, key?: string) => {
        act(() => {
            root.render(
                <Alert
                    useAppLogo={true}
                    open={open}
                    onClose={() => {}}
                    notifications={[{ key, message, severity: 'info' }]}
                />
            );
        });
    };

    const renderNotifications = (
        notifications: readonly AlertNotification[],
        onClose = () => {},
        props: Partial<React.ComponentProps<typeof Alert>> = {}
    ) => {
        act(() => {
            root.render(
                <Alert useAppLogo={true} open={true} onClose={onClose} notifications={notifications} {...props} />
            );
        });
    };

    it('keeps successive notifications visible as separate alerts in newest-first order', () => {
        renderAlert('Fast-forward enabled');
        renderAlert('Playback rate: 2.0');
        renderAlert('Fast-forward disabled');
        renderAlert('Playback rate: 1.0');

        const alerts = Array.from(container.querySelectorAll('[role="alert"]'));

        expect(alerts).toHaveLength(4);
        expect(alerts.map((alert) => alert.textContent)).toEqual([
            'Playback rate: 1.0',
            'Fast-forward disabled',
            'Playback rate: 2.0',
            'Fast-forward enabled',
        ]);
    });

    it('renders notifications from one request in the supplied order', () => {
        renderNotifications([
            { message: 'Offset | playback rate', severity: 'info' },
            { message: 'Repeat enabled', severity: 'warning' },
        ]);

        const alerts = Array.from(container.querySelectorAll('[role="alert"]'));

        expect(alerts.map((alert) => alert.textContent)).toEqual(['Offset | playback rate', 'Repeat enabled']);
        expect(alerts[0].classList.contains('MuiAlert-standardInfo')).toBe(true);
        expect(alerts[1].classList.contains('MuiAlert-standardWarning')).toBe(true);
    });

    it('shares one stack with persistent notices while timed notifications expire independently', () => {
        act(() =>
            root.render(
                <AlertStack anchor="top">
                    <Alert inline open={true} useAppLogo={false} onClose={() => {}}>
                        Subtitle copied
                    </Alert>
                    <Alert inline open={true} disableAutoHide useAppLogo={false} onClose={() => {}}>
                        Resume playback
                    </Alert>
                    <MuiAlert severity="info">Converting audio</MuiAlert>
                </AlertStack>
            )
        );
        const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
        const stack = alerts[2].parentElement;
        expect(alerts[0].parentElement!.parentElement).toBe(stack);
        expect(alerts[1].parentElement!.parentElement).toBe(stack);
        act(() => void vi.advanceTimersByTime(3000));
        act(() => void vi.advanceTimersByTime(1000));
        expect(container.textContent).not.toContain('Subtitle copied');
        expect(container.textContent).toContain('Resume playback');
        expect(container.textContent).toContain('Converting audio');
    });

    it('updates the top keyed notification without removing unrelated notifications', () => {
        renderNotifications([
            { key: 'playback-rate', message: 'Playback rate: 2.0', severity: 'info' },
            { message: 'Repeat enabled', severity: 'info' },
        ]);
        renderNotifications([{ key: 'playback-rate', message: 'Playback rate: 1.0', severity: 'info' }]);

        const alerts = Array.from(container.querySelectorAll('[role="alert"]'));

        expect(alerts).toHaveLength(2);
        expect(alerts.map((alert) => alert.textContent)).toEqual(['Playback rate: 1.0', 'Repeat enabled']);
    });

    it('updates every keyed notification that remains in the same position', () => {
        renderNotifications([
            { key: 'playback-rate', message: 'Playback rate: 2.0', severity: 'info' },
            { key: 'subtitle-offset', message: 'Offset: +100ms', severity: 'info' },
            { message: 'Repeat enabled', severity: 'info' },
        ]);
        const previousAlerts = Array.from(container.querySelectorAll('[role="alert"]'));

        renderNotifications([
            { key: 'playback-rate', message: 'Playback rate: 1.0', severity: 'info' },
            { key: 'subtitle-offset', message: 'Offset: +200ms', severity: 'info' },
        ]);

        const alerts = Array.from(container.querySelectorAll('[role="alert"]'));

        expect(alerts.map((alert) => alert.textContent)).toEqual([
            'Playback rate: 1.0',
            'Offset: +200ms',
            'Repeat enabled',
        ]);
        expect(alerts[0]).toBe(previousAlerts[0]);
        expect(alerts[1]).toBe(previousAlerts[1]);
        expect(alerts[2]).toBe(previousAlerts[2]);
    });

    it('keeps prior keyed notifications when later notification props omit them', () => {
        renderNotifications([{ key: 'playback-rate', message: 'Playback rate: 1.1', severity: 'info' }]);
        renderNotifications([{ key: 'playback-modes-summary', message: 'Playback modes: Normal', severity: 'info' }]);

        const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
        expect(alerts.map((alert) => alert.textContent)).toEqual(['Playback modes: Normal', 'Playback rate: 1.1']);
    });

    it('preserves existing keyed alerts when a newer alert is prepended', () => {
        renderNotifications([{ key: 'existing', message: 'Existing', severity: 'info' }]);
        const previous = container.querySelector('[role="alert"]');

        renderNotifications([
            { key: 'new', message: 'New', severity: 'info' },
            { key: 'existing', message: 'Existing', severity: 'info' },
        ]);

        const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
        expect(alerts.map((alert) => alert.textContent)).toEqual(['New', 'Existing']);
        expect(alerts[1]).toBe(previous);
    });

    it('moves a keyed notification to the top while preserving its alert instance', () => {
        renderNotifications([
            { message: 'Repeat enabled', severity: 'info' },
            { key: 'playback-rate', message: 'Playback rate: 2.0', severity: 'info' },
        ]);
        const previousAlerts = Array.from(container.querySelectorAll('[role="alert"]'));

        renderNotifications([{ key: 'playback-rate', message: 'Playback rate: 1.0', severity: 'info' }]);

        const alerts = Array.from(container.querySelectorAll('[role="alert"]'));

        expect(alerts.map((alert) => alert.textContent)).toEqual(['Playback rate: 1.0', 'Repeat enabled']);
        expect(alerts[0]).toBe(previousAlerts[1]);
        expect(alerts[1]).toBe(previousAlerts[0]);
    });

    it('resets the auto-hide timer when the top keyed notification is updated', () => {
        const onClose = vi.fn();
        const notification = (message: string) => ({
            key: 'playback-rate',
            message,
            severity: 'info' as const,
            autoHideDuration: 3000,
        });

        renderNotifications([notification('Playback rate: 2.0')], onClose);
        act(() => void vi.advanceTimersByTime(2000));
        renderNotifications([notification('Playback rate: 1.0')], onClose);

        act(() => void vi.advanceTimersByTime(1000));
        expect(onClose).not.toHaveBeenCalled();

        act(() => void vi.advanceTimersByTime(2001));
        act(() => void vi.advanceTimersByTime(1000));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('does not add a duplicate notification when the same keyed request is rendered again', () => {
        const notification = { key: 'playback-rate', message: 'Playback rate: 2.0', severity: 'info' as const };

        renderNotifications([notification]);
        renderNotifications([{ ...notification }]);

        expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
    });

    it('renders only the latest notification when a request contains duplicate keys', () => {
        renderNotifications([
            { key: 'playback-rate', message: 'Playback rate: 2.0', severity: 'info' },
            { key: 'playback-rate', message: 'Playback rate: 1.0', severity: 'info' },
        ]);

        const alerts = Array.from(container.querySelectorAll('[role="alert"]'));

        expect(alerts).toHaveLength(1);
        expect(alerts[0].textContent).toBe('Playback rate: 1.0');
    });

    it('localizes notification messages when given a loc key', () => {
        act(() => {
            root.render(
                <Alert
                    useAppLogo={true}
                    open={true}
                    onClose={() => {}}
                    notifications={[
                        {
                            message: { locKey: 'info.playbackRate', replacements: { rate: '1.4' } },
                            severity: 'info',
                        },
                    ]}
                />
            );
        });

        expect(container.querySelector('[role="alert"]')?.textContent).toBe('info.playbackRate:1.4');
    });

    it('uses a notification-specific auto-hide duration', () => {
        const onClose = vi.fn();

        act(() => {
            root.render(
                <Alert
                    useAppLogo={true}
                    open={true}
                    onClose={onClose}
                    notifications={[
                        {
                            message: 'Initial settings',
                            severity: 'info',
                            autoHideDuration: 6000,
                        },
                    ]}
                />
            );
        });

        act(() => void vi.advanceTimersByTime(3000));
        expect(onClose).not.toHaveBeenCalled();

        act(() => void vi.advanceTimersByTime(3001));
        act(() => void vi.advanceTimersByTime(1000));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('uses the default auto-hide duration when a notification does not specify one', () => {
        const onClose = vi.fn();

        act(() => {
            root.render(
                <Alert
                    useAppLogo={true}
                    open={true}
                    onClose={onClose}
                    notifications={[{ message: 'Default duration', severity: 'info' }]}
                />
            );
        });

        act(() => void vi.advanceTimersByTime(3000));
        expect(onClose).not.toHaveBeenCalled();

        act(() => void vi.advanceTimersByTime(1001));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('does not update indefinitely when closed', () => {
        renderAlert('Hidden', false);

        expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);
    });

    it('renders a notification action and reports per-notification close callbacks', () => {
        const onNotificationClose = vi.fn();
        const onClick = vi.fn();
        act(() => {
            root.render(
                <Alert
                    useAppLogo={true}
                    open={true}
                    dismissible={true}
                    disableAutoHide={true}
                    onClose={() => {}}
                    onNotificationClose={onNotificationClose}
                    notifications={[
                        {
                            key: 'resume',
                            message: 'Resume?',
                            severity: 'info',
                            action: <button onClick={onClick}>Resume now</button>,
                        },
                    ]}
                />
            );
        });

        const buttons = Array.from(container.querySelectorAll('button'));
        expect(buttons.map((button) => button.textContent)).toContain('Resume now');
        buttons.find((button) => button.textContent === 'Resume now')!.click();
        expect(onClick).toHaveBeenCalledTimes(1);

        const closeButton = buttons.find((button) => button.textContent !== 'Resume now')!;
        expect(closeButton).toBeDefined();
        expect(closeButton.getAttribute('aria-label')).toBe('action.close:');
        act(() => closeButton.click());
        expect(onNotificationClose).toHaveBeenCalledWith('resume', 'dismiss');
    });

    it('reports timeout closures with the notification close callback', () => {
        const onNotificationClose = vi.fn();
        act(() => {
            root.render(
                <Alert
                    useAppLogo={true}
                    open={true}
                    onClose={() => {}}
                    onNotificationClose={onNotificationClose}
                    notifications={[
                        {
                            key: 'timed',
                            message: 'Timed',
                            severity: 'info',
                            autoHideDuration: 100,
                        },
                    ]}
                />
            );
        });

        act(() => void vi.advanceTimersByTime(101));
        expect(onNotificationClose).toHaveBeenCalledWith('timed', 'timeout');
    });

    it('does not reset an unchanged keyed sibling timer when another notification updates', () => {
        const notifications = (firstMessage: string) => [
            { key: 'first', message: firstMessage, severity: 'info' as const, autoHideDuration: 3000 },
            { key: 'second', message: 'Second', severity: 'info' as const, autoHideDuration: 3000 },
        ];

        renderNotifications(notifications('First'));
        act(() => void vi.advanceTimersByTime(2000));
        renderNotifications(notifications('First updated'));

        act(() => void vi.advanceTimersByTime(1000));
        act(() => void vi.advanceTimersByTime(1000));
        expect(container.querySelectorAll('[role="alert"]').length).toBe(1);
        expect(container.querySelector('[role="alert"]')?.textContent).toBe('First updated');
    });

    it('replaces a closing keyed alert when the same key is re-added before exit finishes', () => {
        renderNotifications([{ key: 'notice', message: 'First', severity: 'info' }], undefined, {
            closeOmittedKeyedNotifications: true,
        });
        renderNotifications([], undefined, { closeOmittedKeyedNotifications: true });

        expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);

        renderNotifications([{ key: 'notice', message: 'Second', severity: 'info' }], undefined, {
            closeOmittedKeyedNotifications: true,
        });

        expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
        expect(container.querySelector('[role="alert"]')?.textContent).toBe('Second');

        act(() => void vi.advanceTimersByTime(1000));
        expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
        expect(container.querySelector('[role="alert"]')?.textContent).toBe('Second');
    });

    it('keeps closing keyed alerts in place during their exit animation', () => {
        renderNotifications(
            [
                { key: 'first', message: 'First', severity: 'info' },
                { key: 'second', message: 'Second', severity: 'info' },
                { key: 'third', message: 'Third', severity: 'info' },
            ],
            undefined,
            { closeOmittedKeyedNotifications: true }
        );
        const previousAlerts = Array.from(container.querySelectorAll('[role="alert"]'));

        renderNotifications(
            [
                { key: 'first', message: 'First', severity: 'info' },
                { key: 'third', message: 'Third', severity: 'info' },
            ],
            undefined,
            { closeOmittedKeyedNotifications: true }
        );

        let alerts = Array.from(container.querySelectorAll('[role="alert"]'));
        expect(alerts.map((alert) => alert.textContent)).toEqual(['First', 'Second', 'Third']);
        expect(alerts[0]).toBe(previousAlerts[0]);
        expect(alerts[1]).toBe(previousAlerts[1]);
        expect(alerts[2]).toBe(previousAlerts[2]);

        act(() => void vi.advanceTimersByTime(1000));
        alerts = Array.from(container.querySelectorAll('[role="alert"]'));
        expect(alerts.map((alert) => alert.textContent)).toEqual(['First', 'Third']);
    });

    it('removes keyed notifications omitted from the notifications prop while keeping unkeyed entries', () => {
        renderNotifications(
            [
                { key: 'controlled', message: 'Controlled', severity: 'info' },
                { message: 'Unkeyed', severity: 'info' },
            ],
            undefined,
            { closeOmittedKeyedNotifications: true }
        );
        expect(container.querySelectorAll('[role="alert"]')).toHaveLength(2);

        renderNotifications([], undefined, { closeOmittedKeyedNotifications: true });
        act(() => void vi.advanceTimersByTime(1000));
        const alerts = Array.from(container.querySelectorAll('[role="alert"]'));
        expect(alerts).toHaveLength(1);
        expect(alerts[0].textContent).toBe('Unkeyed');
    });

    it('calls per-notification hover callbacks with the notification key', () => {
        const onMouseEnter = vi.fn();
        const onMouseLeave = vi.fn();
        renderNotifications([{ key: 'hover', message: 'Hover', severity: 'info' }], undefined, {
            onMouseEnter,
            onMouseLeave,
        });
        const alert = container.querySelector('[role="alert"]')!;
        act(() => void alert.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
        expect(onMouseEnter).toHaveBeenCalledWith('hover');
        act(() => void alert.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
        expect(onMouseLeave).toHaveBeenCalledWith('hover');
    });

    it('calls per-notification focus callbacks only when focus enters or leaves the alert', () => {
        const onFocus = vi.fn();
        const onBlur = vi.fn();
        renderNotifications(
            [
                {
                    key: 'focus',
                    message: <button>Focus me</button>,
                    severity: 'info',
                    action: <button>Act</button>,
                },
            ],
            undefined,
            { onFocus, onBlur }
        );
        const button = container.querySelector('button')!;

        act(() => void button.dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: null })));
        expect(onFocus).toHaveBeenCalledWith('focus');

        const otherButton = container.querySelectorAll('button')[1];
        if (otherButton) {
            act(
                () =>
                    void button.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: otherButton }))
            );
            expect(onBlur).not.toHaveBeenCalled();
        }

        act(() => void button.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null })));
        expect(onBlur).toHaveBeenCalledWith('focus');
    });

    it('replaces singleton children notifications on re-render without resetting the timer', () => {
        const onClose = vi.fn();
        const renderSingleton = () => {
            act(() => {
                root.render(
                    <Alert useAppLogo={false} open={true} onClose={onClose}>
                        <span>Singleton message</span>
                    </Alert>
                );
            });
        };

        renderSingleton();
        expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
        act(() => void vi.advanceTimersByTime(2000));
        renderSingleton();
        expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);

        act(() => void vi.advanceTimersByTime(1001));
        act(() => void vi.advanceTimersByTime(1000));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('reports a closed notification only once', () => {
        const onNotificationClose = vi.fn();
        renderNotifications(
            [
                {
                    key: 'once',
                    message: 'Once',
                    severity: 'info',
                    autoHideDuration: 100,
                    action: <button>Act</button>,
                },
            ],
            undefined,
            { dismissible: true, onNotificationClose }
        );

        act(() => void vi.advanceTimersByTime(101));
        const closeButton = container.querySelector<HTMLButtonElement>('button[aria-label]');
        expect(closeButton).not.toBeNull();
        act(() => closeButton!.click());
        expect(onNotificationClose).toHaveBeenCalledTimes(1);
        expect(onNotificationClose).toHaveBeenCalledWith('once', 'timeout');
    });

    it('does not reset the auto-hide timer when callbacks change identity', () => {
        const onNotificationClose = vi.fn();
        const notification = {
            key: 'stable',
            message: 'Stable',
            severity: 'info' as const,
            autoHideDuration: 100,
        };

        const replacement = vi.fn();
        renderNotifications([notification], undefined, { onNotificationClose });
        act(() => void vi.advanceTimersByTime(60));
        renderNotifications([notification], undefined, { onNotificationClose: replacement });
        act(() => void vi.advanceTimersByTime(41));
        expect(replacement).toHaveBeenCalledWith('stable', 'timeout');
    });
});
