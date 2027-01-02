import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { MobileOverlayModel } from '@project/common';
import { ControlType, PlayMode, PostMineAction } from '@project/common/model';
import { defaultSettings } from '@project/common/settings';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@project/extension/src/ui/hooks/use-i18n', () => ({
    useI18n: () => ({ initialized: true }),
}));

vi.mock('@project/extension/src/ui/hooks/use-settings', () => ({
    useSettings: () => ({
        settings: defaultSettings,
        onSettingsChanged: vi.fn(),
    }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const createModel = (overlayInstanceId: string): MobileOverlayModel => ({
    offset: 0,
    playbackRate: 1,
    emptySubtitleTrack: false,
    recordingEnabled: false,
    recording: false,
    currentTimestamp: 1000,
    postMineAction: PostMineAction.none,
    subtitleDisplaying: true,
    subtitlesAreVisible: true,
    themeType: 'dark',
    playModes: [PlayMode.normal],
    overlayInstanceId,
});

describe('MobileVideoOverlayUi', () => {
    let container: HTMLDivElement;
    let root: Root | undefined;

    beforeEach(() => {
        fakeBrowser.reset();
        vi.stubGlobal('browser', fakeBrowser);
        container = document.createElement('div');
        document.body.appendChild(container);
    });

    afterEach(() => {
        if (root) {
            act(() => root!.unmount());
            root = undefined;
        }
        container.remove();
        window.history.replaceState({}, '', '/');
        fakeBrowser.reset();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const mountUi = async ({
        anchor = 'top',
        tooltips = true,
        overlayId = 'overlay-1',
        src = 'video-src',
        onResize,
    }: {
        anchor?: 'top' | 'bottom';
        tooltips?: boolean;
        overlayId?: string;
        src?: string;
        onResize?: (message: any, sendResponse: (response?: any) => void) => boolean | void;
    } = {}) => {
        await fakeBrowser.storage.local.set({ lastScrollableControlType: ControlType.timeDisplay });
        window.history.replaceState(
            {},
            '',
            `/?src=${encodeURIComponent(src)}&anchor=${anchor}&tooltips=${tooltips}&overlayId=${overlayId}`
        );

        const received: any[] = [];
        fakeBrowser.runtime.onMessage.addListener((request: any, _sender, sendResponse) => {
            received.push(request);
            if (request.sender === 'asbplayer-mobile-overlay' && request.message?.command === 'current-tab') {
                sendResponse(1);
                return true;
            }
            if (
                request.sender === 'asbplayer-mobile-overlay-to-video' &&
                request.message?.command === 'request-mobile-overlay-model'
            ) {
                sendResponse(createModel(overlayId));
                return true;
            }
            if (
                request.sender === 'asbplayer-mobile-overlay-to-video' &&
                request.message?.command === 'resize-mobile-overlay'
            ) {
                if (onResize) {
                    return onResize(request.message, sendResponse);
                }
                sendResponse();
                return true;
            }
        });

        vi.resetModules();
        const { default: MobileVideoOverlayUi } = await import(
            '@project/extension/src/ui/components/MobileVideoOverlayUi'
        );
        root = createRoot(container);
        await act(async () => {
            root!.render(<MobileVideoOverlayUi />);
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(container.querySelector('button[aria-haspopup="dialog"]')).not.toBeNull();

        return {
            received,
            overlayPill: () => container.firstElementChild as HTMLElement,
            playModeButton: () => container.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!,
        };
    };

    const flushReact = async (delayMs = 0) => {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        });
    };

    it('waits for transient resize confirmation with measured popover dimensions before opening the playback mode selector and sends close message', async () => {
        const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (
                this.parentElement?.getAttribute('aria-hidden') === 'true' &&
                this.parentElement.style.position === 'fixed'
            ) {
                return { width: 520.4, height: 44.1 } as DOMRect;
            }
            return originalGetBoundingClientRect.call(this);
        });

        let resolveResize: (() => void) | undefined;
        const { received, overlayPill, playModeButton } = await mountUi({
            onResize: (message, sendResponse) => {
                if (message.transient) {
                    resolveResize = () => sendResponse();
                    return true;
                }
                sendResponse();
                return true;
            },
        });

        await act(async () => {
            playModeButton().click();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(received).toContainEqual({
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video-src',
            message: {
                command: 'resize-mobile-overlay',
                overlayInstanceId: 'overlay-1',
                width: 553,
                height: 109,
                transient: true,
            },
        });

        // Selector stays closed until resize-mobile-overlay replies, and mouseleave does not collapse it.
        expect(playModeButton().getAttribute('aria-expanded')).toBe('false');
        expect(received.some((r) => r.message?.command === 'playback-mode-selector-opened')).toBe(false);
        expect(received.some((r) => r.message?.command === 'playback-mode-selector-closed')).toBe(false);

        await act(async () => {
            overlayPill().dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }));
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(
            received.filter((r) => r.message?.command === 'resize-mobile-overlay' && r.message.transient === false)
        ).toHaveLength(0);

        await act(async () => {
            resolveResize?.();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(playModeButton().getAttribute('aria-expanded')).toBe('true');
        expect(received).toContainEqual({
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video-src',
            message: { command: 'playback-mode-selector-opened', overlayInstanceId: 'overlay-1' },
        });

        const backdrop = document.querySelector<HTMLElement>('.MuiBackdrop-root');
        expect(backdrop).not.toBeNull();
        await act(async () => {
            backdrop!.click();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(playModeButton().getAttribute('aria-expanded')).toBe('false');
        expect(received).toContainEqual({
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video-src',
            message: { command: 'playback-mode-selector-closed', overlayInstanceId: 'overlay-1' },
        });
    });

    it('aborts the selector open and resets expansion when the transient resize request fails', async () => {
        const { received, overlayPill, playModeButton } = await mountUi({
            onResize: (_message, sendResponse) => {
                sendResponse({ asbplayerError: 'resize failed' });
                return true;
            },
        });

        await act(async () => {
            playModeButton().click();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(playModeButton().getAttribute('aria-expanded')).toBe('false');
        expect(received.some((r) => r.message?.command === 'playback-mode-selector-opened')).toBe(false);
        expect(received.some((r) => r.message?.command === 'playback-mode-selector-closed')).toBe(false);

        act(() => void overlayPill().dispatchEvent(new MouseEvent('mouseenter', { bubbles: false })));
        await flushReact();
        expect(received).toContainEqual({
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video-src',
            message: {
                command: 'resize-mobile-overlay',
                overlayInstanceId: 'overlay-1',
                width: Math.min(window.innerWidth, 410),
                height: 108,
                transient: false,
            },
        });
    });

    it('collapses the overlay if the selector unmounts while its transient resize is in flight', async () => {
        let resolveResize: (() => void) | undefined;
        const { received, overlayPill, playModeButton } = await mountUi({
            onResize: (message, sendResponse) => {
                if (message.transient) {
                    resolveResize = () => sendResponse();
                    return true;
                }
                sendResponse();
                return true;
            },
        });

        await act(async () => {
            playModeButton().click();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        await act(async () => {
            await fakeBrowser.runtime.sendMessage({
                sender: 'asbplayer-video-to-mobile-overlay',
                src: 'video-src',
                message: {
                    command: 'update-mobile-overlay-model',
                    model: { ...createModel('overlay-1'), emptySubtitleTrack: true },
                },
            });
        });

        await act(async () => {
            resolveResize?.();
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(received.some((r) => r.message?.command === 'playback-mode-selector-opened')).toBe(false);
        expect(received).toContainEqual({
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video-src',
            message: { command: 'playback-mode-selector-closed', overlayInstanceId: 'overlay-1' },
        });

        act(() => void overlayPill().dispatchEvent(new MouseEvent('mouseenter', { bubbles: false })));
        await flushReact();
        expect(received).toContainEqual({
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video-src',
            message: {
                command: 'resize-mobile-overlay',
                overlayInstanceId: 'overlay-1',
                width: Math.min(window.innerWidth, 410),
                height: 108,
                transient: false,
            },
        });
    });

    it('keeps tooltip expansion when an unrelated dependency changes', async () => {
        const { received, overlayPill } = await mountUi({ anchor: 'top', tooltips: true });

        act(() => void overlayPill().dispatchEvent(new MouseEvent('mouseenter', { bubbles: false })));
        await flushReact();
        await act(async () => {
            await fakeBrowser.runtime.sendMessage({
                sender: 'asbplayer-video-to-mobile-overlay',
                src: 'video-src',
                message: {
                    command: 'update-mobile-overlay-model',
                    model: { ...createModel('overlay-1'), themeType: 'light' },
                },
            });
            await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(
            received.filter(
                (r) =>
                    r.message?.command === 'resize-mobile-overlay' &&
                    r.message.overlayInstanceId === 'overlay-1' &&
                    r.message.transient === false &&
                    r.message.height === 48
            )
        ).toHaveLength(0);
    });

    it('sends visual-only tooltip hover resizes and suppresses scrollend dismissal while expanded', async () => {
        const { received, overlayPill } = await mountUi({ anchor: 'top', tooltips: true });

        act(() => void overlayPill().dispatchEvent(new MouseEvent('mouseenter', { bubbles: false })));
        await flushReact();
        expect(received).toContainEqual({
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video-src',
            message: {
                command: 'resize-mobile-overlay',
                overlayInstanceId: 'overlay-1',
                width: Math.min(window.innerWidth, 410),
                height: 108,
                transient: false,
            },
        });

        // scrollend dismissal is suppressed while expanded.
        document.body.scrollTop = 48;
        act(() => void document.body.dispatchEvent(new Event('scrollend')));
        await flushReact();
        expect(received.some((r) => r.message?.command === 'hidden')).toBe(false);

        act(() => void overlayPill().dispatchEvent(new MouseEvent('mouseleave', { bubbles: false })));
        await flushReact();
        expect(received).toContainEqual({
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video-src',
            message: {
                command: 'resize-mobile-overlay',
                overlayInstanceId: 'overlay-1',
                width: Math.min(window.innerWidth, 410),
                height: 48,
                transient: false,
            },
        });

        // Once collapsed, scrollend sends hidden.
        document.body.scrollTop = 48;
        act(() => void document.body.dispatchEvent(new Event('scrollend')));
        await flushReact();
        expect(received).toContainEqual({
            sender: 'asbplayer-mobile-overlay-to-video',
            src: 'video-src',
            message: { command: 'hidden' },
        });
    });

    it('restores bottom scroll position after bottom-anchored tooltip and popover resizes', async () => {
        Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 240 });
        Object.defineProperty(document.body, 'scrollHeight', { configurable: true, value: 240 });
        try {
            const { overlayPill, playModeButton } = await mountUi({ anchor: 'bottom', tooltips: true });
            expect(document.documentElement.scrollTop).toBe(240);
            expect(document.body.scrollTop).toBe(240);

            document.documentElement.scrollTop = 40;
            document.body.scrollTop = 40;
            act(() => void overlayPill().dispatchEvent(new MouseEvent('mouseenter', { bubbles: false })));
            await flushReact();
            expect(document.documentElement.scrollTop).toBe(240);
            expect(document.body.scrollTop).toBe(240);

            document.documentElement.scrollTop = 50;
            document.body.scrollTop = 50;
            await act(async () => {
                playModeButton().click();
                await new Promise((resolve) => setTimeout(resolve, 0));
            });
            expect(playModeButton().getAttribute('aria-expanded')).toBe('true');
            expect(document.documentElement.scrollTop).toBe(240);
            expect(document.body.scrollTop).toBe(240);

            document.documentElement.scrollTop = 60;
            document.body.scrollTop = 60;
            await act(async () => {
                document.querySelector<HTMLElement>('.MuiBackdrop-root')!.click();
                await new Promise((resolve) => setTimeout(resolve, 0));
            });
            expect(playModeButton().getAttribute('aria-expanded')).toBe('false');
            expect(document.documentElement.scrollTop).toBe(240);
            expect(document.body.scrollTop).toBe(240);
        } finally {
            delete (document.documentElement as { scrollHeight?: number }).scrollHeight;
            delete (document.body as { scrollHeight?: number }).scrollHeight;
        }
    });
});
