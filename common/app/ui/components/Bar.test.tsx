import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ThemeProvider } from '@mui/material/styles';
import { createTheme } from '@project/common/ui/theme';
import Bar, { isPointInMenuRegion } from '@project/common/app/ui/components/Bar';

const reactActEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('Bar close confirmation', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.useFakeTimers();
        reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => {
            root.unmount();
        });
        container.remove();
        reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
        vi.useRealTimers();
    });

    const renderBar = ({
        onClose,
        canDownloadSubtitles = true,
        hidden = false,
    }: {
        onClose?: () => void;
        canDownloadSubtitles?: boolean;
        hidden?: boolean;
    } = {}) => {
        act(() => {
            root.render(
                <ThemeProvider theme={createTheme('dark')}>
                    <Bar
                        drawerWidth={300}
                        drawerOpen={false}
                        hidden={hidden}
                        title="episode.mkv"
                        canDownloadSubtitles={canDownloadSubtitles}
                        lang="en"
                        onClose={onClose}
                        onDownloadSubtitleFilesAsSrt={() => {}}
                        onDownloadSubtitleTimeline={() => {}}
                        onOpenSettings={() => {}}
                        onOpenCopyHistory={() => {}}
                        onCopyLastError={() => {}}
                    />
                </ThemeProvider>
            );
        });
    };

    const closeButton = () =>
        container.querySelector<HTMLButtonElement>('[data-testid="CloseIcon"]')?.closest('button');
    const confirmTooltip = () => document.body.querySelector<HTMLElement>('[role="tooltip"]');

    it('places the close button to the left of the download button and hides it when onClose is omitted', () => {
        renderBar();
        expect(closeButton()).toBeUndefined();

        renderBar({ onClose: () => {} });
        const closeBtn = closeButton();
        const downloadBtn = container.querySelector('[data-testid="SaveAltIcon"]')?.closest('button');
        expect(closeBtn).not.toBeNull();
        expect(downloadBtn).not.toBeNull();
        expect(closeBtn!.compareDocumentPosition(downloadBtn!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('shows a confirmation tooltip for 3s on first press and closes on second press', () => {
        const onClose = vi.fn();
        renderBar({ onClose });

        // First press enters confirmation state without closing or changing icon
        act(() => {
            closeButton()!.click();
        });
        expect(onClose).not.toHaveBeenCalled();
        expect(closeButton()?.getAttribute('aria-label')).toBe('bar.confirmClose');
        expect(confirmTooltip()?.textContent).toBe('bar.confirmClose');

        // Reverts after 3 seconds without closing
        act(() => {
            vi.advanceTimersByTime(3_000);
        });
        expect(onClose).not.toHaveBeenCalled();
        expect(closeButton()?.getAttribute('aria-label')).toBe('action.close');
        act(() => {
            vi.runAllTimers();
        });
        expect(confirmTooltip()).toBeNull();

        // Second press within 3 seconds confirms and closes
        act(() => {
            closeButton()!.click();
        });
        expect(confirmTooltip()?.textContent).toBe('bar.confirmClose');
        act(() => {
            closeButton()!.click();
        });
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(closeButton()?.getAttribute('aria-label')).toBe('action.close');
        act(() => {
            vi.runAllTimers();
        });
        expect(confirmTooltip()).toBeNull();
    });

    it('resets confirmation when the bar is hidden', () => {
        const onClose = vi.fn();
        renderBar({ onClose });

        act(() => {
            closeButton()!.click();
        });
        expect(closeButton()?.getAttribute('aria-label')).toBe('bar.confirmClose');
        expect(confirmTooltip()?.textContent).toBe('bar.confirmClose');

        renderBar({ onClose, hidden: true });
        expect(closeButton()?.getAttribute('aria-label')).toBe('action.close');
        act(() => {
            vi.runAllTimers();
        });
        expect(confirmTooltip()).toBeNull();
    });

    it('opens the GitHub menu on hover and closes when the pointer moves outside the button/menu region', () => {
        renderBar();
        const menuButton = container.querySelector<HTMLButtonElement>('[data-testid="GitHubIcon"]')?.closest('button');
        expect(menuButton).not.toBeNull();

        const buttonRect = { left: 260, right: 300, top: 8, bottom: 48 };
        const menuRect = { left: 120, right: 300, top: 48, bottom: 180 };
        vi.spyOn(menuButton!, 'getBoundingClientRect').mockReturnValue({
            ...buttonRect,
            width: 40,
            height: 40,
            x: buttonRect.left,
            y: buttonRect.top,
            toJSON: () => {},
        });

        act(() => {
            menuButton!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        });

        const menuList = document.body.querySelector<HTMLElement>('ul');
        const menuPaper = menuList?.parentElement;
        expect(menuPaper).not.toBeNull();
        vi.spyOn(menuPaper!, 'getBoundingClientRect').mockReturnValue({
            ...menuRect,
            width: 180,
            height: 132,
            x: menuRect.left,
            y: menuRect.top,
            toJSON: () => {},
        });

        // Staying inside the diagonal corridor between button and menu keeps it open
        act(() => {
            window.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 38 }));
        });
        expect(document.body.querySelector('ul')).not.toBeNull();

        // Moving 1px right onto the adjacent Settings button closes immediately
        act(() => {
            window.dispatchEvent(new MouseEvent('mousemove', { clientX: 301, clientY: 28 }));
        });
        act(() => {
            vi.runAllTimers();
        });
        expect(document.body.querySelector('ul')).toBeNull();
    });

    it('closes the GitHub menu on Escape and when the pointer leaves the document', () => {
        renderBar();
        const menuButton = container.querySelector<HTMLButtonElement>('[data-testid="GitHubIcon"]')?.closest('button');
        expect(menuButton).not.toBeNull();

        act(() => {
            menuButton!.click();
        });
        expect(document.body.querySelector('ul')).not.toBeNull();

        act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        });
        act(() => {
            vi.runAllTimers();
        });
        expect(document.body.querySelector('ul')).toBeNull();

        act(() => {
            menuButton!.click();
        });
        expect(document.body.querySelector('ul')).not.toBeNull();

        act(() => {
            document.documentElement.dispatchEvent(new MouseEvent('mouseleave'));
        });
        act(() => {
            vi.runAllTimers();
        });
        expect(document.body.querySelector('ul')).toBeNull();
    });
});

describe('isPointInMenuRegion', () => {
    const button = { left: 260, right: 300, top: 8, bottom: 48 };
    const menu = { left: 120, right: 300, top: 52, bottom: 180 };

    it('returns true inside the button, menu, vertical seam, and left diagonal corridor', () => {
        expect(isPointInMenuRegion(280, 28, button, menu)).toBe(true);
        expect(isPointInMenuRegion(150, 100, button, menu)).toBe(true);
        expect(isPointInMenuRegion(280, 50, button, menu)).toBe(true);
        expect(isPointInMenuRegion(200, 42, button, menu)).toBe(true);
    });

    it('returns false outside to the right, above, below, or past the left diagonal', () => {
        expect(isPointInMenuRegion(301, 28, button, menu)).toBe(false);
        expect(isPointInMenuRegion(280, 7, button, menu)).toBe(false);
        expect(isPointInMenuRegion(200, 181, button, menu)).toBe(false);
        expect(isPointInMenuRegion(140, 12, button, menu)).toBe(false);
    });
});
