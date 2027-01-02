import project from '@project/common/project';
import { useSettings } from '@project/extension/src/ui/hooks/use-settings';
import type {
    AsbPlayerToVideoCommandV2,
    ControlType,
    CopySubtitleMessage,
    CurrentTimeToVideoMessage,
    HiddenMessage,
    LoadSubtitlesMessage,
    MobileOverlayToVideoCommand,
    OffsetToVideoMessage,
    PlaybackModeSelectorClosedMessage,
    PlaybackModeSelectorOpenedMessage,
    PlaybackRateToVideoMessage,
    PlayMode,
    PlayModeMessage,
    ResizeMobileOverlayMessage,
    ToggleSubtitlesMessage,
} from '@project/common';
import { asbLog } from '@project/common/log';
import ThemeProvider from '@mui/material/styles/ThemeProvider';
import CssBaseline from '@mui/material/CssBaseline';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useMobileVideoOverlayModel } from '@project/extension/src/ui/hooks/use-mobile-video-overlay-model';
import { useMobileVideoOverlayLocation } from '@project/extension/src/ui/hooks/use-mobile-video-overlay-location';
import { defaultSettings, SettingsProvider } from '@project/common/settings';
import { ExtensionSettingsStorage } from '@project/extension/src/services/extension-settings-storage';
import MobileVideoOverlay from '@project/common/ui/components/MobileVideoOverlay';
import type { PlaybackModeSelectorSize } from '@project/common/ui/components/PlaybackModeSelector';
import { useI18n } from '@project/extension/src/ui/hooks/use-i18n';
import { isMobile } from '@project/common/environment';
import useLastScrollableControlType from '@project/common/ui/hooks/use-last-scrollable-control-type';
import { createTheme } from '@project/common/ui/theme';
import { StyledEngineProvider } from '@mui/material/styles';
import { request, send } from '@project/extension/src/services/messaging';

const settings = new SettingsProvider(new ExtensionSettingsStorage());
const params = new URLSearchParams(location.search);
const anchor = params.get('anchor') as 'top' | 'bottom';
const tooltipsEnabled = params.get('tooltips') === 'true';
const containerHeight = 48;
const tooltipOverlayHeight = 108;
const popoverHorizontalMargin = 32;
const popoverVerticalMargin = 16;
const scrollBufferHeight = 100;
const lastControlTypeKey = 'lastScrollableControlType';
const baselineOverlayWidth = () => Math.min(window.innerWidth, 410);

const fetchLastControlType = async (): Promise<ControlType | undefined> => {
    const result = await browser.storage.local.get(lastControlTypeKey);
    return result ? (result[lastControlTypeKey] as ControlType) : undefined;
};

const saveLastControlType = async (controlType: ControlType): Promise<void> => {
    await browser.storage.local.set({ [lastControlTypeKey]: controlType });
};

const MobileVideoOverlayUi = () => {
    const location = useMobileVideoOverlayLocation();
    const { settings: recipeSettings, onSettingsChanged } = useSettings();
    const overlayRef = useRef<HTMLDivElement>(null);
    const overlayInstanceId = params.get('overlayId');
    const hiddenRef = useRef<boolean>(false);
    const popoverActiveRef = useRef(false);
    const tooltipExpandedRef = useRef(false);
    const expandedRef = useRef(false);

    const handleMineSubtitle = useCallback(async () => {
        if (!location) {
            return;
        }

        const command: AsbPlayerToVideoCommandV2<CopySubtitleMessage> = {
            sender: 'asbplayerv2',
            message: {
                command: 'copy-subtitle',
                postMineAction: await settings.getSingle('clickToMineDefaultAction'),
            },
            tabId: location.tabId,
            src: location.src,
        };
        send(command);
    }, [location]);

    const handleLoadSubtitles = useCallback(() => {
        if (!location) {
            return;
        }

        const command: AsbPlayerToVideoCommandV2<LoadSubtitlesMessage> = {
            sender: 'asbplayerv2',
            message: { command: 'load-subtitles' },
            tabId: location.tabId,
            src: location.src,
        };
        send(command);
    }, [location]);

    const handleOffset = useCallback(
        (offset: number) => {
            if (!location) {
                return;
            }

            const command: AsbPlayerToVideoCommandV2<OffsetToVideoMessage> = {
                sender: 'asbplayerv2',
                message: { command: 'offset', value: offset, echo: true },
                tabId: location.tabId,
                src: location.src,
            };
            send(command);
        },
        [location]
    );

    const handleSeek = useCallback(
        (timestampMs: number) => {
            if (!location) {
                return;
            }

            const command: AsbPlayerToVideoCommandV2<CurrentTimeToVideoMessage> = {
                sender: 'asbplayerv2',
                message: { command: 'currentTime', value: timestampMs / 1000 },
                tabId: location.tabId,
                src: location.src,
            };
            send(command);
        },
        [location]
    );

    const handlePlaybackRate = useCallback(
        (playbackRate: number) => {
            if (!location) {
                return;
            }

            const command: AsbPlayerToVideoCommandV2<PlaybackRateToVideoMessage> = {
                sender: 'asbplayerv2',
                message: { command: 'playbackRate', value: playbackRate },
                tabId: location.tabId,
                src: location.src,
            };
            send(command);
        },
        [location]
    );

    const { model, isActive } = useMobileVideoOverlayModel({ location });
    const canOpenPlayModeSelectorRef = useRef(false);
    canOpenPlayModeSelectorRef.current = Boolean(isActive && model && !model.emptySubtitleTrack);

    useEffect(() => {
        return () => {
            canOpenPlayModeSelectorRef.current = false;
        };
    }, []);

    const restoreBottomScroll = useCallback(() => {
        if (anchor !== 'bottom') return;
        document.documentElement.scrollTop = document.documentElement.scrollHeight;
        document.body.scrollTop = document.body.scrollHeight;
    }, []);

    const restoreBottomScrollAfterResize = useCallback(() => {
        restoreBottomScroll();
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(restoreBottomScroll);
    }, [restoreBottomScroll]);

    const resizeCommand = useCallback(
        (
            width: number,
            height: number,
            transient: boolean
        ): MobileOverlayToVideoCommand<ResizeMobileOverlayMessage> | undefined => {
            if (!location || !overlayInstanceId) return undefined;
            return {
                sender: 'asbplayer-mobile-overlay-to-video',
                message: {
                    command: 'resize-mobile-overlay',
                    overlayInstanceId,
                    width,
                    height,
                    transient,
                },
                src: location.src,
            };
        },
        [location, overlayInstanceId]
    );

    const handlePlayModeSelectorOpening = useCallback(
        async (popoverSize: PlaybackModeSelectorSize) => {
            if (!location || !isActive || !overlayInstanceId) return;
            popoverActiveRef.current = true;
            tooltipExpandedRef.current = false;
            expandedRef.current = true;

            const width = Math.max(
                baselineOverlayWidth(),
                popoverSize.width > 0 ? popoverSize.width + popoverHorizontalMargin : 0
            );
            const height = containerHeight + popoverSize.height + popoverVerticalMargin;
            const command = resizeCommand(width, height, true);
            if (command) {
                try {
                    await request<void>(command);
                } catch (e) {
                    popoverActiveRef.current = false;
                    tooltipExpandedRef.current = false;
                    expandedRef.current = false;
                    asbLog(
                        'mobile-overlay',
                        'Failed to resize overlay for playback mode selector: ' +
                            (e instanceof Error ? e.message : String(e))
                    );
                    throw e;
                }
                if (!canOpenPlayModeSelectorRef.current) {
                    popoverActiveRef.current = false;
                    tooltipExpandedRef.current = false;
                    expandedRef.current = false;
                    const closeCommand: MobileOverlayToVideoCommand<PlaybackModeSelectorClosedMessage> = {
                        sender: 'asbplayer-mobile-overlay-to-video',
                        message: {
                            command: 'playback-mode-selector-closed',
                            overlayInstanceId,
                        },
                        src: location.src,
                    };
                    send(closeCommand);
                    restoreBottomScrollAfterResize();
                    throw new Error('Playback mode selector is no longer available');
                }
            }
            restoreBottomScrollAfterResize();
        },
        [location, isActive, overlayInstanceId, resizeCommand, restoreBottomScrollAfterResize]
    );

    const handlePlayModeSelectorOpened = useCallback(() => {
        if (!location || !isActive || !overlayInstanceId) return;
        popoverActiveRef.current = true;
        expandedRef.current = true;

        const command: MobileOverlayToVideoCommand<PlaybackModeSelectorOpenedMessage> = {
            sender: 'asbplayer-mobile-overlay-to-video',
            message: {
                command: 'playback-mode-selector-opened',
                overlayInstanceId,
            },
            src: location.src,
        };
        send(command);
    }, [isActive, location, overlayInstanceId]);

    const handlePlayModeSelectorClosed = useCallback(() => {
        popoverActiveRef.current = false;
        tooltipExpandedRef.current = false;
        expandedRef.current = false;
        if (!location || !isActive || !overlayInstanceId) return;

        const command: MobileOverlayToVideoCommand<PlaybackModeSelectorClosedMessage> = {
            sender: 'asbplayer-mobile-overlay-to-video',
            message: {
                command: 'playback-mode-selector-closed',
                overlayInstanceId,
            },
            src: location.src,
        };
        send(command);
        restoreBottomScrollAfterResize();
    }, [isActive, location, overlayInstanceId, restoreBottomScrollAfterResize]);

    const handlePlayModeSelected = useCallback(
        (playMode: PlayMode) => {
            if (!location) {
                return;
            }

            const command: MobileOverlayToVideoCommand<PlayModeMessage> = {
                sender: 'asbplayer-mobile-overlay-to-video',
                message: {
                    command: 'playMode',
                    playMode,
                },
                src: location.src,
            };
            send(command);
        },
        [location]
    );

    const handleToggleSubtitles = useCallback(() => {
        if (!location) {
            return;
        }

        const command: MobileOverlayToVideoCommand<ToggleSubtitlesMessage> = {
            sender: 'asbplayer-mobile-overlay-to-video',
            message: {
                command: 'toggle-subtitles',
            },
            src: location.src,
        };
        send(command);
    }, [location]);

    useEffect(() => {
        const scrollListener = () => {
            if (!location || expandedRef.current) {
                return;
            }

            if (!hiddenRef.current) {
                if (
                    (anchor === 'top' && document.body.scrollTop >= containerHeight) ||
                    (anchor === 'bottom' && document.body.scrollTop <= scrollBufferHeight)
                ) {
                    const command: MobileOverlayToVideoCommand<HiddenMessage> = {
                        sender: 'asbplayer-mobile-overlay-to-video',
                        message: {
                            command: 'hidden',
                        },
                        src: location.src,
                    };
                    send(command);
                    hiddenRef.current = true;
                }
            }
        };

        document.body.addEventListener('scrollend', scrollListener);
        return () => document.body.removeEventListener('scrollend', scrollListener);
    }, [location]);

    useEffect(() => {
        // Depending on anchor, the mobile overlay will be at the bottom or top of the scrolling buffer
        // We need to make sure the iframe is scrolled to the right place so that the overlay shows
        if (anchor === 'top') {
            document.documentElement.scrollTop = 0;
            document.body.scrollTop = 0;
        } else {
            document.documentElement.scrollTop = document.documentElement.scrollHeight;
            document.body.scrollTop = document.body.scrollHeight;
        }
    }, []);

    const { initialized: i18nInitialized } = useI18n({ language: model?.language ?? project.defaultLanguage });
    const { lastControlType, setLastControlType } = useLastScrollableControlType({
        isMobile,
        saveLastControlType,
        fetchLastControlType,
    });
    const theme = useMemo(
        () => (model?.themeType === undefined ? undefined : createTheme(model?.themeType)),
        [model?.themeType]
    );

    useEffect(() => {
        const element = overlayRef.current;
        if (!element || !location || !isActive || !tooltipsEnabled) return;
        const handleMouseEnter = () => {
            if (popoverActiveRef.current || tooltipExpandedRef.current || !overlayInstanceId) return;
            tooltipExpandedRef.current = true;
            expandedRef.current = true;
            const command = resizeCommand(baselineOverlayWidth(), tooltipOverlayHeight, false);
            if (command) send(command);
            restoreBottomScrollAfterResize();
        };
        const handleMouseLeave = () => {
            if (!tooltipExpandedRef.current || popoverActiveRef.current) return;
            tooltipExpandedRef.current = false;
            expandedRef.current = false;
            const command = resizeCommand(baselineOverlayWidth(), containerHeight, false);
            if (command) send(command);
            restoreBottomScrollAfterResize();
        };
        element.addEventListener('mouseenter', handleMouseEnter);
        element.addEventListener('mouseleave', handleMouseLeave);
        return () => {
            element.removeEventListener('mouseenter', handleMouseEnter);
            element.removeEventListener('mouseleave', handleMouseLeave);
        };
    }, [
        i18nInitialized,
        lastControlType,
        theme,
        location,
        isActive,
        overlayInstanceId,
        resizeCommand,
        restoreBottomScrollAfterResize,
    ]);

    useEffect(() => {
        if (!location || !isActive || !tooltipsEnabled) return;
        return () => {
            if (tooltipExpandedRef.current && !popoverActiveRef.current) {
                tooltipExpandedRef.current = false;
                expandedRef.current = false;
                const command = resizeCommand(baselineOverlayWidth(), containerHeight, false);
                if (command) send(command);
                restoreBottomScrollAfterResize();
            }
        };
    }, [location, isActive, overlayInstanceId, resizeCommand, restoreBottomScrollAfterResize]);

    if (!i18nInitialized || lastControlType === undefined || !theme || !isActive) {
        return null;
    }

    return (
        <StyledEngineProvider injectFirst>
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <MobileVideoOverlay
                    ref={overlayRef}
                    model={model}
                    anchor={anchor}
                    tooltipsEnabled={tooltipsEnabled}
                    initialControlType={lastControlType}
                    flexDirection="row"
                    onScrollToControlType={setLastControlType}
                    onMineSubtitle={handleMineSubtitle}
                    onLoadSubtitles={handleLoadSubtitles}
                    onOffset={handleOffset}
                    onSeek={handleSeek}
                    onPlaybackRate={handlePlaybackRate}
                    seekDuration={recipeSettings?.seekDuration ?? defaultSettings.seekDuration}
                    speedChangeStep={recipeSettings?.speedChangeStep ?? defaultSettings.speedChangeStep}
                    recipes={recipeSettings?.recipes}
                    activeRecipeId={recipeSettings?.activeRecipeId}
                    onRecipeSelected={(activeRecipeId) => onSettingsChanged({ activeRecipeId })}
                    onPlayModeSelected={handlePlayModeSelected}
                    onToggleSubtitles={handleToggleSubtitles}
                    onPlayModeSelectorOpening={handlePlayModeSelectorOpening}
                    onPlayModeSelectorOpened={handlePlayModeSelectorOpened}
                    onPlayModeSelectorClosed={handlePlayModeSelectorClosed}
                />
            </ThemeProvider>
        </StyledEngineProvider>
    );
};

export default MobileVideoOverlayUi;
