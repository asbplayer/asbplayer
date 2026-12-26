import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@project/extension/src/services/ui-frame', () => ({
    __esModule: true,
    default: class UiFrame {},
    uiFrameForSrc: vi.fn(),
}));

import { StatisticsOverlayController } from '@project/extension/src/controllers/statistics-overlay-controller';

describe('StatisticsOverlayController mobile overlay positioning', () => {
    const runtimeListeners = new Set<(message: any, sender: any, sendResponse: (response?: any) => void) => void>();

    beforeEach(() => {
        runtimeListeners.clear();
        (globalThis as any).browser = {
            runtime: {
                getURL: (path: string) => `extension://${path}`,
                onMessage: {
                    addListener: (listener: (message: any, sender: any, sendResponse: () => void) => void) =>
                        runtimeListeners.add(listener),
                    removeListener: (listener: (message: any, sender: any, sendResponse: () => void) => void) =>
                        runtimeListeners.delete(listener),
                },
            },
        };
    });

    afterEach(() => {
        document.body.replaceChildren();
        document.documentElement.style.removeProperty('color-scheme');
        delete (globalThis as any).browser;
    });

    const openStatistics = () => {
        for (const listener of runtimeListeners) {
            listener(
                {
                    sender: 'asbplayer-extension-to-video',
                    message: {
                        command: 'open-statistics-overlay',
                        mediaId: 'media-id',
                        force: false,
                    },
                },
                {},
                () => {}
            );
        }
    };

    const flushMutations = async () => {
        await Promise.resolve();
        await Promise.resolve();
    };

    const addTopMobileOverlay = () => {
        const mobileOverlay = document.createElement('div');
        mobileOverlay.className = 'asbplayer-mobile-video-overlay-container-top';
        mobileOverlay.getBoundingClientRect = () => ({
            left: 0,
            top: 8,
            width: 410,
            height: 108,
            right: 410,
            bottom: 116,
            x: 0,
            y: 8,
            toJSON() {},
        });
        document.body.appendChild(mobileOverlay);
        return mobileOverlay;
    };

    it('moves below a visible top mobile overlay and returns when it is removed', async () => {
        const controller = new StatisticsOverlayController([]);
        controller.bind();
        openStatistics();

        const mobileOverlay = addTopMobileOverlay();
        await flushMutations();

        expect(
            Number.parseFloat(
                document.querySelector<HTMLElement>('.asbplayer-statistics-overlay-container')?.style.top ?? ''
            )
        ).toBeCloseTo(85.33333333333333, 3);

        mobileOverlay.remove();
        await flushMutations();

        expect(document.querySelector<HTMLElement>('.asbplayer-statistics-overlay-container')?.style.top).toBe('8px');
        controller.unbind();
    });

    it('keeps a deliberate stats movement after the mobile overlay is removed', async () => {
        const controller = new StatisticsOverlayController([]);
        controller.bind();
        openStatistics();

        const mobileOverlay = addTopMobileOverlay();
        await flushMutations();

        for (const listener of runtimeListeners) {
            listener(
                {
                    sender: 'asbplayer-statistics-overlay-to-tab',
                    message: { command: 'move-statistics-overlay', deltaX: 0, deltaY: 10 },
                },
                {},
                () => {}
            );
        }
        expect(
            Number.parseFloat(
                document.querySelector<HTMLElement>('.asbplayer-statistics-overlay-container')?.style.top ?? ''
            )
        ).toBeCloseTo(95.33333333333333, 3);

        mobileOverlay.remove();
        await flushMutations();

        expect(
            Number.parseFloat(
                document.querySelector<HTMLElement>('.asbplayer-statistics-overlay-container')?.style.top ?? ''
            )
        ).toBeCloseTo(95.33333333333333, 3);
        controller.unbind();
    });

    it('uses a transparent dark color scheme for the overlay iframe', () => {
        document.documentElement.style.colorScheme = 'dark';
        const controller = new StatisticsOverlayController([]);
        controller.bind();
        openStatistics();

        const iframe = document.querySelector<HTMLIFrameElement>('iframe');
        expect(iframe?.getAttribute('allowtransparency')).toBe('true');
        expect(iframe?.classList.contains('asbplayer-color-scheme-dark')).toBe(true);
        expect(iframe?.style.colorScheme).toBe('dark');
        expect(iframe?.src).toContain('colorScheme=dark');
        controller.unbind();
    });

    it('creates the overlay iframe lazily on open or auto-open statistics and removes it on close', () => {
        const dispatch = (message: any) => {
            for (const listener of runtimeListeners) listener(message, {}, () => {});
        };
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

        // No iframe is created on bind for idle or non-video tabs.
        expect(document.querySelector('iframe')).toBeNull();

        // Unrelated media or disabled auto-generate does not mount an iframe.
        dispatch(snapshotMessage('other-video', true));
        dispatch(snapshotMessage('video-1', false));
        expect(document.querySelector('iframe')).toBeNull();

        // Matching video with auto-generate mounts the iframe lazily so it can request and show stats.
        dispatch(snapshotMessage('video-1', true));
        expect(document.querySelector('iframe')).not.toBeNull();

        // Closing removes the iframe and prevents auto-recreation for the dismissed media.
        dispatch({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'open-statistics-overlay', mediaId: 'video-1', force: false },
        });
        dispatch({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'close-statistics-overlay', mediaId: 'video-1' },
        });
        expect(document.querySelector('iframe')).toBeNull();

        dispatch(snapshotMessage('video-1', true));
        expect(document.querySelector('iframe')).toBeNull();

        // Explicit force open recreates the iframe; a second force open toggles it closed and removes it.
        dispatch({
            sender: 'asbplayer-extension-to-video',
            message: { command: 'open-statistics-overlay', mediaId: 'video-1', force: true },
        });
        expect(document.querySelector('iframe')).not.toBeNull();

        dispatch({
            sender: 'asbplayer-extension-to-video',
            message: { command: 'open-statistics-overlay', mediaId: 'video-1', force: true },
        });
        expect(document.querySelector('iframe')).toBeNull();

        controller.unbind();
    });

    it('keeps the overlay container hidden until the current iframe reports its measured width', () => {
        const dispatch = (message: any) => {
            for (const listener of runtimeListeners) listener(message, {}, () => {});
        };
        const container = () => document.querySelector<HTMLElement>('.asbplayer-statistics-overlay-container');

        const controller = new StatisticsOverlayController([
            { registeredVideoSrc: 'video-1' } as any,
            { registeredVideoSrc: 'video-2' } as any,
        ]);
        controller.bind();

        // Resize messages while no overlay exists are ignored.
        dispatch({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'resize-statistics-overlay', width: 250, height: 64 },
        });
        expect(container()).toBeNull();

        // Manual open creates the overlay hidden until the iframe reports its measured width.
        dispatch({
            sender: 'asbplayer-extension-to-video',
            message: { command: 'open-statistics-overlay', mediaId: 'video-1', force: true },
        });
        expect(container()?.style.visibility).toBe('hidden');
        expect(container()?.style.width).toBe('100%');

        dispatch({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'resize-statistics-overlay', width: 250, height: 64 },
        });
        expect(container()?.style.visibility).toBe('visible');
        expect(container()?.style.width).toBe('300px');

        // Closing resets measurement state so a reopened iframe stays hidden until measured again.
        dispatch({
            sender: 'asbplayer-extension-to-video',
            message: { command: 'open-statistics-overlay', mediaId: 'video-1', force: true },
        });
        expect(container()).toBeNull();

        dispatch({
            sender: 'asbplayer-extension-to-video',
            message: { command: 'open-statistics-overlay', mediaId: 'video-1', force: true },
        });
        expect(container()?.style.visibility).toBe('hidden');

        // Auto-open path: resize arrives while closed, then open-statistics-overlay reveals immediately.
        dispatch({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'close-statistics-overlay', mediaId: 'video-1' },
        });
        dispatch({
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
        dispatch({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'resize-statistics-overlay', width: 280, height: 64 },
        });
        expect(container()?.style.visibility).toBe('hidden');
        dispatch({
            sender: 'asbplayer-statistics-overlay-to-tab',
            message: { command: 'open-statistics-overlay', mediaId: 'video-2', force: false },
        });
        expect(container()?.style.visibility).toBe('visible');
        expect(container()?.style.width).toBe('330px');

        controller.unbind();
    });
});
