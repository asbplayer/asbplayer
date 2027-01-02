import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationStackEntry } from '@project/common';
import NotificationStackUi from '@project/extension/src/ui/components/NotificationStackUi';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
    Trans: ({ i18nKey, values, components }: any) =>
        React.createElement(
            'span',
            { 'data-i18n-key': i18nKey },
            `updated ${values?.version}: `,
            components?.[0] ? React.cloneElement(components[0], { key: 'link' }, 'Release notes') : null
        ),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('NotificationStackUi', () => {
    let container: HTMLDivElement;
    let root: Root;
    let resizeCallbacks: (() => void)[];

    beforeEach(() => {
        vi.useFakeTimers();
        resizeCallbacks = [];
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
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        vi.unstubAllGlobals();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    const render = (
        notifications: readonly NotificationStackEntry[],
        overrides: Partial<React.ComponentProps<typeof NotificationStackUi>> = {}
    ) => {
        const props: React.ComponentProps<typeof NotificationStackUi> = {
            themeType: 'dark',
            notifications,
            anchor: 'bottom',
            maxWidth: 600,
            onDismiss: vi.fn(),
            onAction: vi.fn(),
            onHoverStart: vi.fn(),
            onHoverEnd: vi.fn(),
            onResize: vi.fn(),
            ...overrides,
        };
        act(() => root.render(<NotificationStackUi {...props} />));
        return props;
    };

    it('renders stacked notifications through the common MUI Alert component with severities, logo, and actions', () => {
        const props = render([
            { key: 'error', severity: 'error', text: 'Something failed' },
            { key: 'resume', severity: 'info', text: 'Resume?', action: { label: 'Resume now' } },
            { key: 'warning', severity: 'warning', text: 'Careful' },
        ]);

        const alerts = Array.from(container.querySelectorAll<HTMLElement>('[role="alert"]'));
        expect(alerts).toHaveLength(3);
        expect(alerts.map((alert) => alert.textContent)).toEqual(['Something failed', 'Resume?Resume now', 'Careful']);
        expect(alerts[0].classList.contains('MuiAlert-standardError')).toBe(true);
        expect(alerts[1].classList.contains('MuiAlert-standardInfo')).toBe(true);
        expect(alerts[2].classList.contains('MuiAlert-standardWarning')).toBe(true);
        expect(alerts[0].querySelector('.MuiAlert-icon svg')).not.toBeNull();

        const resumeAlert = alerts[1];
        const actionButton = Array.from(resumeAlert.querySelectorAll('button')).find(
            (button) => button.textContent === 'Resume now'
        );
        act(() => actionButton?.click());
        expect(props.onAction).toHaveBeenCalledWith('resume');

        const closeButton = Array.from(resumeAlert.querySelectorAll('button')).at(-1)!;
        act(() => closeButton.click());
        expect(props.onDismiss).toHaveBeenCalledWith('resume');
    });

    it('calls hover callbacks with the notification key', () => {
        const props = render([{ key: 'hover', severity: 'info', text: 'Hover' }]);
        const alert = container.querySelector<HTMLElement>('[role="alert"]')!;

        act(() => void alert.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
        expect(props.onHoverStart).toHaveBeenCalledWith('hover');
        act(() => void alert.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
        expect(props.onHoverEnd).toHaveBeenCalledWith('hover');
    });

    it('renders update alert content with Trans and a MUI link', () => {
        render([
            {
                key: 'update-alert',
                severity: 'info',
                updateAlert: { version: '1.2.3', href: 'https://example.com/releases/tag/v1.2.3' },
            },
        ]);

        const alert = container.querySelector<HTMLElement>('[role="alert"]');
        expect(alert?.querySelector('[data-i18n-key="update.alert"]')?.textContent).toContain('updated 1.2.3');
        const link = alert?.querySelector<HTMLAnchorElement>('a');
        expect(link?.textContent).toBe('Release notes');
        expect(link?.href).toBe('https://example.com/releases/tag/v1.2.3');
        expect(link?.target).toBe('_blank');
        expect(link?.rel).toBe('noreferrer');
    });

    it('reports measured content size and applies anchor ordering', () => {
        const props = render([{ key: 'one', severity: 'info', text: 'One' }], { anchor: 'top' });
        const stack = container.querySelector<HTMLElement>('.asbplayer-notification-stack-root')!;
        expect(stack.style.flexDirection).toBe('column');
        expect(stack.style.maxWidth).toBe('600px');
        expect(stack.style.flexShrink).toBe('0');
        expect(stack.parentElement?.style.justifyContent).toBe('center');
        expect(stack.parentElement?.style.alignItems).toBe('flex-start');

        stack.getBoundingClientRect = () => ({ width: 321.2, height: 77.8 }) as DOMRect;
        for (const callback of resizeCallbacks) callback();
        expect(vi.mocked(props.onResize)).toHaveBeenLastCalledWith(322, 78);

        render([{ key: 'one', severity: 'info', text: 'One' }], { anchor: 'bottom' });
        const bottomStack = container.querySelector<HTMLElement>('.asbplayer-notification-stack-root')!;
        expect(bottomStack.style.flexDirection).toBe('column');
        expect(bottomStack.parentElement?.style.alignItems).toBe('flex-end');
    });

    it('reports focus changes as hover events for keyboard users', () => {
        const props = render([{ key: 'focus', severity: 'info', text: 'Focus me', action: { label: 'Act' } }]);
        const alert = container.querySelector<HTMLElement>('[role="alert"]')!;
        const buttons = Array.from(alert.querySelectorAll('button'));

        act(() => void buttons[0].dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: null })));
        expect(props.onHoverStart).toHaveBeenCalledWith('focus');
        act(
            () =>
                void buttons[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: buttons[1] }))
        );
        expect(props.onHoverEnd).not.toHaveBeenCalled();
        act(() => void buttons[1].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null })));
        expect(props.onHoverEnd).toHaveBeenCalledWith('focus');
    });

    it('keeps interaction active until both hover and focus have left', () => {
        const props = render([{ key: 'both', severity: 'info', text: 'Both', action: { label: 'Act' } }]);
        const alert = container.querySelector<HTMLElement>('[role="alert"]')!;
        const button = alert.querySelector('button')!;

        act(() => void alert.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
        expect(props.onHoverStart).toHaveBeenCalledTimes(1);

        act(() => void button.dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: null })));
        expect(props.onHoverStart).toHaveBeenCalledTimes(1);

        act(() => void alert.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
        expect(props.onHoverEnd).not.toHaveBeenCalled();

        act(() => void button.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null })));
        expect(props.onHoverEnd).toHaveBeenCalledTimes(1);
        expect(props.onHoverEnd).toHaveBeenCalledWith('both');
    });

    it('renders localized notification entries through the common Alert component', () => {
        render([
            {
                key: 'exported',
                severity: 'info',
                locKey: 'info.exportedCard',
                replacements: { result: 'Note 1' },
            },
        ]);
        expect(container.querySelector('[role="alert"]')?.textContent).toBe('info.exportedCard');
    });

    it('renders success notifications with MUI success styling', () => {
        render([{ key: 'exported', severity: 'success', text: 'Exported' }]);
        const alert = container.querySelector<HTMLElement>('[role="alert"]');
        expect(alert?.classList.contains('MuiAlert-standardSuccess')).toBe(true);
    });

    it('keeps removed notifications in place during exit and replaces them if re-added before exit finishes', () => {
        render([
            { key: 'first', severity: 'info', text: 'First' },
            { key: 'second', severity: 'info', text: 'Second' },
            { key: 'third', severity: 'info', text: 'Third' },
        ]);
        const previousAlerts = Array.from(container.querySelectorAll('[role="alert"]'));

        render([
            { key: 'first', severity: 'info', text: 'First' },
            { key: 'third', severity: 'info', text: 'Third' },
        ]);

        let alerts = Array.from(container.querySelectorAll('[role="alert"]'));
        expect(alerts.map((alert) => alert.textContent)).toEqual(['First', 'Second', 'Third']);
        expect(alerts[0]).toBe(previousAlerts[0]);
        expect(alerts[1]).toBe(previousAlerts[1]);
        expect(alerts[2]).toBe(previousAlerts[2]);

        act(() => void vi.advanceTimersByTime(1000));
        alerts = Array.from(container.querySelectorAll('[role="alert"]'));
        expect(alerts.map((alert) => alert.textContent)).toEqual(['First', 'Third']);

        render([]);
        expect(container.querySelectorAll('[role="alert"]')).toHaveLength(2);
        render([{ key: 'first', severity: 'info', text: 'First again' }]);
        act(() => void vi.advanceTimersByTime(1000));
        alerts = Array.from(container.querySelectorAll('[role="alert"]'));
        expect(alerts.map((alert) => alert.textContent)).toEqual(['First again']);
    });

    it('ignores hover, focus, action, and dismiss interactions on exiting notifications', () => {
        const callbacks = {
            onHoverStart: vi.fn(),
            onHoverEnd: vi.fn(),
            onAction: vi.fn(),
            onDismiss: vi.fn(),
        };
        render([{ key: 'exiting', severity: 'info', text: 'Exiting', action: { label: 'Act' } }], callbacks);
        render([], callbacks);

        const alert = container.querySelector<HTMLElement>('[role="alert"]')!;
        const buttons = Array.from(alert.querySelectorAll('button'));

        act(() => void alert.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
        act(() => void buttons[0].dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: null })));
        act(() => buttons[0].click());
        act(() => buttons.at(-1)!.click());

        expect(callbacks.onHoverStart).not.toHaveBeenCalled();
        expect(callbacks.onAction).not.toHaveBeenCalled();
        expect(callbacks.onDismiss).not.toHaveBeenCalled();

        // Re-adding the same key starts fresh without stale hover/focus state.
        render([{ key: 'exiting', severity: 'info', text: 'Back', action: { label: 'Act' } }], callbacks);
        const revived = container.querySelector<HTMLElement>('[role="alert"]')!;
        act(() => void revived.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
        expect(callbacks.onHoverStart).toHaveBeenCalledTimes(1);
    });
});
