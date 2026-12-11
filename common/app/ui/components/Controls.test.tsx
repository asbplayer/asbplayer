import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ThemeProvider } from '@mui/material/styles';
import { createTheme } from '@project/common/ui/theme';
import Clock from '@project/common/playback/media/clock';
import type PlaybackPreferenceController from '@project/common/playback/controllers/playback-preference-controller';

const deviceDetect = vi.hoisted(() => ({ isMobile: false }));
vi.mock('react-device-detect', () => deviceDetect);

import Controls from '@project/common/app/ui/components/Controls';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

const dispatchPointer = (
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    { pointerId = 1, pointerType = 'touch', clientX = 0, clientY = 0, button = 0 } = {}
) => {
    const event = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
    Object.defineProperties(event, {
        pointerId: { value: pointerId },
        pointerType: { value: pointerType },
        clientX: { value: clientX },
        clientY: { value: clientY },
        button: { value: button },
    });
    target.dispatchEvent(event);
    return event;
};

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    deviceDetect.isMobile = false;
    await act(async () => root.unmount());
    container.remove();
});

describe('Controls ProgressBar scrubbing', () => {
    it('shows live timestamp preview while dragging with touch, seeks on release, and stops touchstart propagation', async () => {
        const theme = createTheme('dark');
        const clock = new Clock(() => 0);
        const onSeek = vi.fn();
        const onDocumentTouchStart = vi.fn();
        document.addEventListener('touchstart', onDocumentTouchStart);

        const playbackPreferences = {
            volume: 100,
            setVolume: vi.fn(),
        } as unknown as PlaybackPreferenceController;

        try {
            await act(async () => {
                root.render(
                    <ThemeProvider theme={theme}>
                        <Controls
                            clock={clock}
                            length={100_000}
                            offset={0}
                            playbackRate={1}
                            onAudioTrackSelected={vi.fn()}
                            onSeek={onSeek}
                            mousePositionRef={{ current: undefined }}
                            onPause={vi.fn()}
                            onPlay={vi.fn()}
                            onOffsetChange={vi.fn()}
                            onPlaybackRateChange={vi.fn()}
                            playbackPreferences={playbackPreferences}
                            previewEnabled={true}
                            onSeekPreview={() => undefined}
                            showOnMouseMovement={false}
                            timestampPreviewEnabled={true}
                        />
                    </ThemeProvider>
                );
            });

            // Locate the interactive hit layer covering the progress bar (cursor: pointer overlay div).
            const hitLayer = Array.from(container.querySelectorAll('div')).find((el) =>
                el.className.includes('mouseEventListener')
            );
            expect(hitLayer).toBeDefined();
            vi.spyOn(hitLayer!, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 220, 20));

            await act(async () => {
                hitLayer!.dispatchEvent(new Event('touchstart', { bubbles: true, cancelable: true }));
                // Track inner bounds are [left + 10, right - 10] = [110, 310] (width 200).
                dispatchPointer(hitLayer!, 'pointerdown', { pointerId: 3, clientX: 160 });
            });
            expect(onDocumentTouchStart).not.toHaveBeenCalled();
            expect(onSeek).not.toHaveBeenCalled();
            expect(container.textContent).toContain('00:25');
            // No empty grey thumbnail preview box renders when onSeekPreview returns undefined.
            expect(container.querySelector('img')).toBeNull();

            await act(async () => {
                dispatchPointer(hitLayer!, 'pointermove', { pointerId: 3, clientX: 260 });
            });
            expect(onSeek).not.toHaveBeenCalled();
            expect(container.textContent).toContain('01:15');

            await act(async () => {
                dispatchPointer(hitLayer!, 'pointerup', { pointerId: 3, clientX: 260 });
            });
            expect(onSeek).toHaveBeenCalledTimes(1);
            expect(onSeek).toHaveBeenCalledWith(0.75);
            expect(container.textContent).not.toContain('01:15');
        } finally {
            document.removeEventListener('touchstart', onDocumentTouchStart);
        }
    });
});

describe('Controls mobile visibility and stacked layout', () => {
    const makePlaybackPreferences = () =>
        ({
            volume: 100,
            setVolume: vi.fn(),
        }) as unknown as PlaybackPreferenceController;

    it('hides controls on mobile when playback starts despite stale mouse coordinates and synthetic mouseover', async () => {
        deviceDetect.isMobile = true;
        const theme = createTheme('dark');
        const clock = new Clock(() => 0);
        const onShow = vi.fn<(show: boolean) => void>();
        // Simulate a stale synthetic touch coordinate in the top hotzone (y < 70).
        const mousePositionRef = { current: { x: 20, y: 10 } };

        await act(async () => {
            root.render(
                <ThemeProvider theme={theme}>
                    <Controls
                        clock={clock}
                        length={100_000}
                        offset={0}
                        playbackRate={1}
                        onAudioTrackSelected={vi.fn()}
                        onSeek={vi.fn()}
                        mousePositionRef={mousePositionRef}
                        onShow={onShow}
                        onPause={vi.fn()}
                        onPlay={vi.fn()}
                        onOffsetChange={vi.fn()}
                        onPlaybackRateChange={vi.fn()}
                        playbackPreferences={makePlaybackPreferences()}
                        previewEnabled={false}
                        showOnMouseMovement={false}
                    />
                </ThemeProvider>
            );
        });

        expect(onShow).toHaveBeenLastCalledWith(true);

        // Simulate iOS synthetic mouseover on the bottom controls container right as Play is tapped.
        const playButton = container.querySelector('[data-testid="PlayArrowIcon"]')!.closest('button')!;
        await act(async () => {
            playButton.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
            clock.start();
        });

        expect(onShow).toHaveBeenLastCalledWith(false);
    });

    it('places the portrait subtitle list toggle in the bottom controls whether the list is shown or hidden', async () => {
        deviceDetect.isMobile = true;
        const theme = createTheme('dark');
        const clock = new Clock(() => 0);

        const renderControls = async (props: {
            subtitlePlayerHidden: boolean;
            subtitlePlayerStacked: boolean;
            topSafeAreaEnabled: boolean;
            bottomSafeAreaEnabled: boolean;
        }) => {
            await act(async () => {
                root.render(
                    <ThemeProvider theme={theme}>
                        <Controls
                            clock={clock}
                            length={100_000}
                            offset={0}
                            playbackRate={1}
                            onAudioTrackSelected={vi.fn()}
                            onSeek={vi.fn()}
                            mousePositionRef={{ current: undefined }}
                            onPause={vi.fn()}
                            onPlay={vi.fn()}
                            onOffsetChange={vi.fn()}
                            onPlaybackRateChange={vi.fn()}
                            playbackPreferences={makePlaybackPreferences()}
                            previewEnabled={false}
                            showOnMouseMovement={false}
                            hideSubtitlePlayerToggleEnabled={true}
                            onHideSubtitlePlayerToggle={vi.fn()}
                            theaterModeEnabled={true}
                            {...props}
                        />
                    </ThemeProvider>
                );
            });
        };

        await renderControls({
            subtitlePlayerHidden: false,
            subtitlePlayerStacked: true,
            topSafeAreaEnabled: false,
            bottomSafeAreaEnabled: false,
        });
        const hideToggle = container.querySelector('button[aria-label="controls.hideSubtitlePlayer"]');
        expect(hideToggle?.querySelector('[data-testid="ExpandMoreIcon"]')).not.toBeNull();
        expect(hideToggle?.getAttribute('aria-expanded')).toBe('true');
        const topBar = container.querySelector<HTMLElement>('.MuiGrid-container');
        expect(topBar?.style.paddingTop).toBe('');
        const subContainer = Array.from(container.querySelectorAll<HTMLElement>('div')).find((el) =>
            el.className.includes('subContainer')
        );
        expect(subContainer?.contains(hideToggle)).toBe(true);
        expect(subContainer?.style.paddingBottom).toBe('0px');

        await renderControls({
            subtitlePlayerHidden: true,
            subtitlePlayerStacked: true,
            topSafeAreaEnabled: true,
            bottomSafeAreaEnabled: true,
        });
        const showToggle = container.querySelector('button[aria-label="controls.showSubtitlePlayer"]');
        expect(showToggle?.querySelector('[data-testid="ExpandLessIcon"]')).not.toBeNull();
        expect(showToggle?.getAttribute('aria-expanded')).toBe('false');
        expect(subContainer?.contains(showToggle)).toBe(true);

        await renderControls({
            subtitlePlayerHidden: true,
            subtitlePlayerStacked: false,
            topSafeAreaEnabled: false,
            bottomSafeAreaEnabled: true,
        });
        expect(topBar?.querySelector('[data-testid="ChevronLeftIcon"]')).not.toBeNull();
    });

    it('reports bottom controls height while visible and resets to 0 when hidden', async () => {
        deviceDetect.isMobile = true;
        const theme = createTheme('dark');
        const clock = new Clock(() => 0);
        const onBottomControlsHeightChange = vi.fn<(height: number) => void>();
        const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (typeof this.className === 'string' && this.className.includes('container')) {
                return new DOMRect(0, 0, 400, 62.4);
            }
            return originalGetBoundingClientRect.call(this);
        });

        try {
            await act(async () => {
                root.render(
                    <ThemeProvider theme={theme}>
                        <Controls
                            clock={clock}
                            length={100_000}
                            offset={0}
                            playbackRate={1}
                            onAudioTrackSelected={vi.fn()}
                            onSeek={vi.fn()}
                            mousePositionRef={{ current: undefined }}
                            onBottomControlsHeightChange={onBottomControlsHeightChange}
                            onPause={vi.fn()}
                            onPlay={vi.fn()}
                            onOffsetChange={vi.fn()}
                            onPlaybackRateChange={vi.fn()}
                            playbackPreferences={makePlaybackPreferences()}
                            previewEnabled={false}
                            showOnMouseMovement={false}
                        />
                    </ThemeProvider>
                );
            });

            expect(onBottomControlsHeightChange).toHaveBeenLastCalledWith(63);

            await act(async () => {
                clock.start();
            });
            expect(onBottomControlsHeightChange).toHaveBeenLastCalledWith(0);

            await act(async () => {
                clock.stop();
            });
            expect(onBottomControlsHeightChange).toHaveBeenLastCalledWith(63);
        } finally {
            vi.restoreAllMocks();
        }
    });
});
