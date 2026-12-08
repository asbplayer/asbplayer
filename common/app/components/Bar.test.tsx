import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ThemeProvider } from '@mui/material/styles';
import { createTheme } from '@project/common/theme';
import Bar from '@project/common/app/components/Bar';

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
        confirmClose = true,
        canDownloadSubtitles = true,
        hidden = false,
    }: {
        onClose?: () => void;
        confirmClose?: boolean;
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
                        confirmClose={confirmClose}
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

    it('shows a tap-again tooltip for 3s on first click and closes on second click', () => {
        const onClose = vi.fn();
        renderBar({ onClose });

        // First click enters confirmation state without closing or changing icon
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

        // Second click within 3 seconds confirms and closes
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

    it('closes immediately on first click when confirmClose is false', () => {
        const onClose = vi.fn();
        renderBar({ onClose, confirmClose: false });

        act(() => {
            closeButton()!.click();
        });
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(closeButton()?.getAttribute('aria-label')).toBe('action.close');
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
});
