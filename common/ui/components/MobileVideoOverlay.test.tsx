import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ThemeProvider } from '@mui/material/styles';
import { createTheme } from '@project/common/ui/theme';
import MobileVideoOverlay from '@project/common/ui/components/MobileVideoOverlay';
import { ControlType, PlayMode, PostMineAction } from '@project/common';
import { TokenStatus } from '@project/common/settings';
import type { MobileOverlayModel } from '@project/common';
import { minimumPlaybackRate } from '@project/common/util';

const reactActEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const deviceDetect = vi.hoisted(() => ({ isMobile: false }));
vi.mock('react-device-detect', () => deviceDetect);
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const mousePointerEvent = (type: 'pointerdown' | 'pointerup' | 'pointercancel') =>
    new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse' });

const makeModel = (overrides: Partial<MobileOverlayModel> = {}): MobileOverlayModel => ({
    offset: 0,
    playbackRate: 1,
    emptySubtitleTrack: true,
    recordingEnabled: true,
    recording: false,
    currentTimestamp: 10_000,
    postMineAction: PostMineAction.showAnkiDialog,
    subtitleDisplaying: false,
    subtitlesAreVisible: true,
    playModes: [PlayMode.normal],
    themeType: 'dark',
    ...overrides,
});

describe('MobileVideoOverlay arrow controls', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        deviceDetect.isMobile = false;
        act(() => {
            root.unmount();
        });
        container.remove();
        reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    });

    const tapArrow = (testId: 'NavigateBeforeIcon' | 'NavigateNextIcon') => {
        const button = container.querySelector(`[data-testid="${testId}"]`)?.closest('button');
        expect(button).not.toBeNull();
        act(() => {
            button!.dispatchEvent(mousePointerEvent('pointerdown'));
        });
        act(() => {
            button!.dispatchEvent(mousePointerEvent('pointerup'));
        });
    };

    it('falls back to seekDuration when seeking without subtitles', () => {
        const onSeek = vi.fn<(timestamp: number) => void>();
        act(() => {
            root.render(
                <ThemeProvider theme={createTheme('dark')}>
                    <MobileVideoOverlay
                        model={makeModel({ currentTimestamp: 10_000, emptySubtitleTrack: true })}
                        anchor="top"
                        tooltipsEnabled={false}
                        initialControlType={ControlType.timeDisplay}
                        flexDirection="column"
                        seekDuration={5}
                        speedChangeStep={0.25}
                        onScrollToControlType={() => {}}
                        onMineSubtitle={() => {}}
                        onOffset={() => {}}
                        onPlaybackRate={() => {}}
                        onPlayModeSelected={() => {}}
                        onSeek={onSeek}
                        onToggleSubtitles={() => {}}
                    />
                </ThemeProvider>
            );
        });

        expect(getComputedStyle(container.firstElementChild as HTMLElement).backgroundColor).toBe(
            'rgba(18, 18, 18, 0.7)'
        );

        tapArrow('NavigateBeforeIcon');
        tapArrow('NavigateNextIcon');

        expect(onSeek).toHaveBeenNthCalledWith(1, 5_000);
        expect(onSeek).toHaveBeenNthCalledWith(2, 15_000);
    });

    it('adjusts playback rate by speedChangeStep and clamps to minimumPlaybackRate', () => {
        const onPlaybackRate = vi.fn<(playbackRate: number) => void>();
        act(() => {
            root.render(
                <ThemeProvider theme={createTheme('dark')}>
                    <MobileVideoOverlay
                        model={makeModel({ playbackRate: 1 })}
                        anchor="top"
                        tooltipsEnabled={false}
                        initialControlType={ControlType.playbackRate}
                        flexDirection="column"
                        seekDuration={5}
                        speedChangeStep={0.25}
                        onScrollToControlType={() => {}}
                        onMineSubtitle={() => {}}
                        onOffset={() => {}}
                        onPlaybackRate={onPlaybackRate}
                        onPlayModeSelected={() => {}}
                        onSeek={() => {}}
                        onToggleSubtitles={() => {}}
                    />
                </ThemeProvider>
            );
        });

        tapArrow('NavigateBeforeIcon');
        tapArrow('NavigateNextIcon');

        expect(onPlaybackRate).toHaveBeenNthCalledWith(1, 0.75);
        expect(onPlaybackRate).toHaveBeenNthCalledWith(2, 1.25);

        act(() => {
            root.render(
                <ThemeProvider theme={createTheme('dark')}>
                    <MobileVideoOverlay
                        model={makeModel({ playbackRate: 0.2 })}
                        anchor="top"
                        tooltipsEnabled={false}
                        initialControlType={ControlType.playbackRate}
                        flexDirection="column"
                        seekDuration={5}
                        speedChangeStep={0.25}
                        onScrollToControlType={() => {}}
                        onMineSubtitle={() => {}}
                        onOffset={() => {}}
                        onPlaybackRate={onPlaybackRate}
                        onPlayModeSelected={() => {}}
                        onSeek={() => {}}
                        onToggleSubtitles={() => {}}
                    />
                </ThemeProvider>
            );
        });

        tapArrow('NavigateBeforeIcon');
        expect(onPlaybackRate).toHaveBeenNthCalledWith(3, minimumPlaybackRate);
    });

    it.each([
        { flexDirection: 'column' as const, maxHeight: 'calc(100% - 32px)', overflowX: 'hidden', overflowY: 'auto' },
        { flexDirection: 'row' as const, maxHeight: 'none', overflowX: 'auto', overflowY: 'hidden' },
    ])(
        'configures the playback mode popover for scrolling in $flexDirection layout',
        ({ flexDirection, maxHeight, overflowX, overflowY }) => {
            act(() => {
                root.render(
                    <ThemeProvider theme={createTheme('dark')}>
                        <MobileVideoOverlay
                            model={makeModel({ emptySubtitleTrack: false })}
                            anchor="top"
                            tooltipsEnabled={false}
                            initialControlType={ControlType.timeDisplay}
                            flexDirection={flexDirection}
                            seekDuration={5}
                            speedChangeStep={0.25}
                            recipes={[{ name: 'Reading', playbackModes: [PlayMode.autoPause], settings: {} }]}
                            activeRecipeId={null}
                            onRecipeSelected={() => {}}
                            onScrollToControlType={() => {}}
                            onMineSubtitle={() => {}}
                            onOffset={() => {}}
                            onPlaybackRate={() => {}}
                            onPlayModeSelected={() => {}}
                            onSeek={() => {}}
                            onToggleSubtitles={() => {}}
                        />
                    </ThemeProvider>
                );
            });

            const modeButton = container.querySelector<HTMLButtonElement>('button[aria-expanded]');
            expect(modeButton).not.toBeNull();
            act(() => {
                modeButton!.click();
            });

            const paper = document.body.querySelector<HTMLElement>('.MuiPopover-paper');
            expect(paper).not.toBeNull();
            const styles = getComputedStyle(paper!);
            expect(styles.maxHeight).toBe(maxHeight);
            expect(styles.overflowX).toBe(overflowX);
            expect(styles.overflowY).toBe(overflowY);
        }
    );

    it('supports mouse and keyboard activation and mouse holds on the mobile overlay', () => {
        deviceDetect.isMobile = true;
        vi.useFakeTimers();
        const onMineSubtitle = vi.fn();
        const onToggleRecording = vi.fn();
        const onCopyCurrentSubtitle = vi.fn();
        const onTakeScreenshot = vi.fn();
        const onToggleSubtitles = vi.fn();
        const onToggleSubtitleTrack = vi.fn();
        const onMarkTokenStatus = vi.fn();
        const onToggleTokenIgnored = vi.fn();

        try {
            act(() => {
                root.render(
                    <ThemeProvider theme={createTheme('dark')}>
                        <MobileVideoOverlay
                            model={makeModel({ emptySubtitleTrack: false, subtitleDisplaying: false })}
                            anchor="top"
                            tooltipsEnabled={false}
                            initialControlType={ControlType.timeDisplay}
                            flexDirection="column"
                            seekDuration={5}
                            speedChangeStep={0.25}
                            onScrollToControlType={() => {}}
                            onMineSubtitle={onMineSubtitle}
                            onToggleRecording={onToggleRecording}
                            onCopyCurrentSubtitle={onCopyCurrentSubtitle}
                            onTakeScreenshot={onTakeScreenshot}
                            onOffset={() => {}}
                            onPlaybackRate={() => {}}
                            onPlayModeSelected={() => {}}
                            onSeek={() => {}}
                            onToggleSubtitles={onToggleSubtitles}
                            subtitleTracks={[
                                { track: 0, disabled: false },
                                { track: 1, disabled: true },
                            ]}
                            onToggleSubtitleTrack={onToggleSubtitleTrack}
                            selectedToken={{ token: '猫', track: 0 }}
                            selectedTokenStatusColors={['#f00', '#fa0', '#ff0', '#0f0', '#00f', '#fff']}
                            onMarkTokenStatus={onMarkTokenStatus}
                            onToggleTokenIgnored={onToggleTokenIgnored}
                        />
                    </ThemeProvider>
                );
            });

            // Hold Mine button even while !subtitleDisplaying -> opens capture menu with Start Recording & Screenshot.
            const mineButton = container.querySelector<HTMLButtonElement>('button[aria-label="action.mine"]')!;
            act(() => {
                mineButton.dispatchEvent(mousePointerEvent('pointerdown'));
            });
            act(() => {
                vi.advanceTimersByTime(450);
            });
            act(() => {
                mineButton.dispatchEvent(mousePointerEvent('pointerup'));
            });
            expect(onMineSubtitle).not.toHaveBeenCalled();
            const menuItems = Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'));
            expect(menuItems.length).toBe(2);
            act(() => menuItems[0].click());
            expect(onToggleRecording).toHaveBeenCalledTimes(1);

            // Hold Subtitles button -> opens per-track toggle menu without toggling global visibility.
            const subtitlesButton = container.querySelector<HTMLButtonElement>(
                'button[aria-label="binds.toggleSubtitles"]'
            )!;
            act(() => {
                subtitlesButton.dispatchEvent(mousePointerEvent('pointerdown'));
            });
            act(() => {
                vi.advanceTimersByTime(450);
            });
            act(() => {
                subtitlesButton.dispatchEvent(mousePointerEvent('pointerup'));
            });
            expect(onToggleSubtitles).not.toHaveBeenCalled();
            const trackItems = Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'));
            expect(trackItems.length).toBe(2);
            act(() => trackItems[1].click());
            expect(onToggleSubtitleTrack).toHaveBeenCalledWith(1);

            // Close tracks menu and flush MUI's exit transition before opening token menu.
            const backdrop = document.body.querySelector<HTMLElement>('.MuiBackdrop-root');
            if (backdrop) {
                act(() => {
                    backdrop.click();
                });
                act(() => {
                    vi.runAllTimers();
                });
            }

            act(() => subtitlesButton.click());
            expect(onToggleSubtitles).toHaveBeenCalledTimes(1);

            act(() => {
                subtitlesButton.dispatchEvent(mousePointerEvent('pointerdown'));
            });
            act(() => {
                subtitlesButton.dispatchEvent(mousePointerEvent('pointerup'));
                subtitlesButton.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
            });
            expect(onToggleSubtitles).toHaveBeenCalledTimes(2);

            act(() => void subtitlesButton.dispatchEvent(mousePointerEvent('pointerdown')));
            act(() => void subtitlesButton.dispatchEvent(mousePointerEvent('pointercancel')));
            act(() => void vi.advanceTimersByTime(450));
            expect(document.body.querySelector('[role="menuitem"]')).toBeNull();
            expect(onToggleSubtitles).toHaveBeenCalledTimes(2);

            // Option B token status button opens status + ignore menu.
            const tokenButton = container.querySelector('[data-testid="LabelOutlinedIcon"]')!.closest('button')!;
            act(() => tokenButton.click());
            const tokenMenuItems = Array.from(
                document.body.querySelectorAll<HTMLElement>('[data-asb-token-action] [role="menuitem"]')
            );
            expect(tokenMenuItems.length).toBe(7); // 6 statuses + Ignored
            act(() => tokenMenuItems[0].click());
            expect(onMarkTokenStatus).toHaveBeenCalledWith('猫', 0, TokenStatus.MATURE);
        } finally {
            vi.useRealTimers();
        }
    });

    it('prevents native touch long-press selection and context menu on holdable buttons on mobile', () => {
        deviceDetect.isMobile = true;
        vi.useFakeTimers();
        const onToggleRecording = vi.fn();

        try {
            act(() => {
                root.render(
                    <ThemeProvider theme={createTheme('dark')}>
                        <MobileVideoOverlay
                            model={makeModel({ emptySubtitleTrack: false, subtitleDisplaying: true })}
                            anchor="top"
                            tooltipsEnabled={false}
                            initialControlType={ControlType.timeDisplay}
                            flexDirection="column"
                            seekDuration={5}
                            speedChangeStep={0.25}
                            onScrollToControlType={() => {}}
                            onMineSubtitle={() => {}}
                            onToggleRecording={onToggleRecording}
                            onOffset={() => {}}
                            onPlaybackRate={() => {}}
                            onPlayModeSelected={() => {}}
                            onSeek={() => {}}
                            onToggleSubtitles={() => {}}
                        />
                    </ThemeProvider>
                );
            });

            const mineButton = container.querySelector('[data-testid="NoteAddIcon"]')!.closest('button')!;
            const touchStart = new Event('touchstart', { bubbles: true, cancelable: true });
            const contextMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
            const pointer = { bubbles: true, pointerType: 'touch', pointerId: 1 };

            act(() => {
                mineButton.dispatchEvent(new PointerEvent('pointerdown', pointer));
                mineButton.dispatchEvent(touchStart);
                mineButton.dispatchEvent(contextMenu);
            });
            expect(touchStart.defaultPrevented).toBe(true);
            expect(contextMenu.defaultPrevented).toBe(true);

            act(() => {
                vi.advanceTimersByTime(450);
            });
            act(() => {
                mineButton.dispatchEvent(new PointerEvent('pointerup', pointer));
            });

            const menuItems = Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'));
            expect(menuItems.length).toBe(1);
            act(() => menuItems[0].click());
            expect(onToggleRecording).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('closes the token menu and notifies onPlayModeSelectorClosed when selectedToken clears', () => {
        const onPlayModeSelectorOpened = vi.fn();
        const onPlayModeSelectorClosed = vi.fn();
        const renderOverlay = (selectedToken: { token: string; track: number } | null) => {
            act(() => {
                root.render(
                    <ThemeProvider theme={createTheme('dark')}>
                        <MobileVideoOverlay
                            model={makeModel({ emptySubtitleTrack: false, subtitleDisplaying: true })}
                            anchor="top"
                            tooltipsEnabled={false}
                            initialControlType={ControlType.timeDisplay}
                            flexDirection="column"
                            seekDuration={5}
                            speedChangeStep={0.25}
                            onScrollToControlType={() => {}}
                            onMineSubtitle={() => {}}
                            onOffset={() => {}}
                            onPlaybackRate={() => {}}
                            onPlayModeSelected={() => {}}
                            onSeek={() => {}}
                            onToggleSubtitles={() => {}}
                            selectedToken={selectedToken}
                            onMarkTokenStatus={() => {}}
                            onToggleTokenIgnored={() => {}}
                            onPlayModeSelectorOpened={onPlayModeSelectorOpened}
                            onPlayModeSelectorClosed={onPlayModeSelectorClosed}
                        />
                    </ThemeProvider>
                );
            });
        };

        renderOverlay({ token: '猫', track: 0 });
        const tokenButton = container.querySelector('[data-testid="LabelOutlinedIcon"]')!.closest('button')!;
        act(() => tokenButton.click());
        expect(onPlayModeSelectorOpened).toHaveBeenCalledTimes(1);

        renderOverlay(null);
        expect(onPlayModeSelectorClosed).toHaveBeenCalledTimes(1);
    });

    it('closes the tracks menu when multiple tracks are no longer available and shows stopRecording tooltip with subtitles', () => {
        vi.useFakeTimers();
        try {
            const onPlayModeSelectorOpened = vi.fn();
            const onPlayModeSelectorClosed = vi.fn();
            const renderOverlay = ({
                tracks,
                recording = false,
            }: {
                tracks: { track: number; disabled: boolean }[];
                recording?: boolean;
            }) => {
                act(() => {
                    root.render(
                        <ThemeProvider theme={createTheme('dark')}>
                            <MobileVideoOverlay
                                model={makeModel({
                                    emptySubtitleTrack: false,
                                    subtitleDisplaying: true,
                                    subtitlesAreVisible: true,
                                    recording,
                                })}
                                anchor="top"
                                tooltipsEnabled={true}
                                initialControlType={ControlType.timeDisplay}
                                flexDirection="column"
                                seekDuration={5}
                                speedChangeStep={0.25}
                                onScrollToControlType={() => {}}
                                onMineSubtitle={() => {}}
                                onOffset={() => {}}
                                onPlaybackRate={() => {}}
                                onPlayModeSelected={() => {}}
                                onSeek={() => {}}
                                onToggleSubtitles={() => {}}
                                subtitleTracks={tracks}
                                onToggleSubtitleTrack={() => {}}
                                onPlayModeSelectorOpened={onPlayModeSelectorOpened}
                                onPlayModeSelectorClosed={onPlayModeSelectorClosed}
                            />
                        </ThemeProvider>
                    );
                });
            };

            renderOverlay({
                tracks: [
                    { track: 0, disabled: false },
                    { track: 1, disabled: false },
                ],
            });
            const subtitlesButton = container.querySelector('[aria-label="binds.toggleSubtitles"] button')!;
            act(() => {
                subtitlesButton.dispatchEvent(mousePointerEvent('pointerdown'));
            });
            act(() => {
                vi.advanceTimersByTime(450);
            });
            act(() => {
                subtitlesButton.dispatchEvent(mousePointerEvent('pointerup'));
            });
            expect(onPlayModeSelectorOpened).toHaveBeenCalledTimes(1);

            renderOverlay({ tracks: [{ track: 0, disabled: false }] });
            expect(onPlayModeSelectorClosed).toHaveBeenCalledTimes(1);

            // Recording with subtitles loaded shows the stopRecording tooltip.
            renderOverlay({ tracks: [{ track: 0, disabled: false }], recording: true });
            const stopButton = container.querySelector('[data-testid="FiberManualRecordIcon"]')!.closest('button')!;
            expect(stopButton.closest('[aria-label]')?.getAttribute('aria-label')).toBe('action.stopRecording');
        } finally {
            vi.useRealTimers();
        }
    });

    it('displays the current subtitle visibility state on the subtitles toggle button', () => {
        const renderWithVisibility = (subtitlesAreVisible: boolean) => {
            act(() => {
                root.render(
                    <ThemeProvider theme={createTheme('dark')}>
                        <MobileVideoOverlay
                            model={makeModel({ emptySubtitleTrack: false, subtitlesAreVisible })}
                            anchor="top"
                            tooltipsEnabled={false}
                            initialControlType={ControlType.timeDisplay}
                            flexDirection="row"
                            seekDuration={5}
                            speedChangeStep={0.25}
                            onScrollToControlType={() => {}}
                            onMineSubtitle={() => {}}
                            onOffset={() => {}}
                            onPlaybackRate={() => {}}
                            onPlayModeSelected={() => {}}
                            onSeek={() => {}}
                            onToggleSubtitles={() => {}}
                        />
                    </ThemeProvider>
                );
            });
        };

        renderWithVisibility(true);
        const button = () => container.querySelector<HTMLButtonElement>('button[aria-label="binds.toggleSubtitles"]')!;
        expect(button().getAttribute('aria-pressed')).toBe('true');
        expect(button().querySelector('[data-testid="SubtitlesIcon"]')).not.toBeNull();

        renderWithVisibility(false);
        expect(button().getAttribute('aria-pressed')).toBe('false');
        expect(button().querySelector('[data-testid="SubtitlesIcon"]')).toBeNull();
        expect(button().querySelector('svg')).not.toBeNull();
    });
});
