import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NotificationStackUi from '@project/extension/src/ui/components/NotificationStackUi';
import type { NotificationViewEntry } from '@project/extension/src/services/notification-stack-controller';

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
        notifications: readonly NotificationViewEntry[],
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
});
