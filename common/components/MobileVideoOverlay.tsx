import PlaybackModeButton from '@project/common/components/PlaybackModeButton';
import type { Recipe, TokenStatus } from '@project/common/settings';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Grid from '@mui/material/Grid';
import type { GridProps } from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import Checkbox from '@mui/material/Checkbox';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import LabelOutlinedIcon from '@mui/icons-material/LabelOutlined';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';
import FiberManualRecordIcon from '@mui/icons-material/FiberManualRecord';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import { ControlType, PostMineAction } from '@project/common';
import type { MobileOverlayModel, PlayMode } from '@project/common';
import { ASB_TOKEN_ACTION_ATTRIBUTE } from '@project/common/annotations/dom-annotations';
import type { TouchSelectedToken } from '@project/common/app/hooks/use-touch-selected-token';
import TokenStatusMenu from '@project/common/components/TokenStatusMenu';

import { makeStyles } from '@mui/styles';
import type { Theme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import LogoIcon from '@project/common/components/LogoIcon';
import SubtitlesIcon from '@mui/icons-material/Subtitles';
import SubtitlesOffIcon from '@project/common/components/SubtitlesOffIcon';
import HoldableIconButton from '@project/common/components/HoldableIconButton';
import PlaybackModeSelector from '@project/common/components/PlaybackModeSelector';
import ScrollableNumberControls from '@project/common/components/ScrollableNumberControls';
import Tooltip from '@project/common/components/Tooltip';
import { minimumPlaybackRate } from '@project/common/util';

type Anchor = 'top' | 'bottom';

interface StyleProps {
    anchor: Anchor;
    flexDirection: React.CSSProperties['flexDirection'];
}

const useStyles = makeStyles<Theme, StyleProps>(() => ({
    button: {
        color: 'white',
    },
    inactiveButton: {
        color: 'rgba(120, 120, 120, 0.7)',
    },
    recordingButton: {
        color: 'red',
    },
    container: {
        display: 'inline-flex',
        width: 'auto',
        backgroundColor: 'rgba(0, 0, 0, .7)',
        borderRadius: 16,
    },
    playModePopOver: ({ flexDirection }) => ({
        '& .MuiPopover-paper': {
            maxHeight: flexDirection === 'column' ? 'calc(100% - 32px)' : 'none',
            maxWidth: 'calc(100% - 16px)',
            overflowX: flexDirection === 'column' ? 'hidden' : 'auto',
            overflowY: flexDirection === 'column' ? 'auto' : 'hidden',
            overscrollBehavior: 'contain',
        },
    }),
    tooltip: ({ anchor }) => ({
        '& .MuiTooltip-tooltipPlacementTop':
            anchor === 'top'
                ? {
                      marginTop: 16,
                  }
                : {},
        '& .MuiTooltip-tooltipPlacementBottom':
            anchor === 'bottom'
                ? {
                      marginBottom: 16,
                  }
                : {},
    }),
}));

interface GridContainerProps extends GridProps {
    children: React.ReactNode;
}

const GridContainer = React.forwardRef<HTMLDivElement, GridContainerProps>(function GridContainer(
    { children, ...props }: GridContainerProps,
    ref
) {
    return (
        <Grid ref={ref} container alignContent="center" justifyContent="center" {...props}>
            {children}
        </Grid>
    );
});

export interface MobileSubtitleTrackItem {
    readonly track: number;
    readonly disabled: boolean;
}

const menuHoldMs = 450;

interface Props {
    model?: MobileOverlayModel;
    className?: string;
    anchor: Anchor;
    tooltipsEnabled: boolean;
    initialControlType: ControlType;
    onScrollToControlType: (controlType: ControlType) => void;
    onMineSubtitle: () => void;
    onToggleRecording?: () => void;
    onCopyCurrentSubtitle?: () => void;
    onTakeScreenshot?: () => void;
    onLoadSubtitles?: () => void;
    onOffset: (offset: number) => void;
    onPlaybackRate: (playbackRate: number) => void;
    seekDuration: number;
    speedChangeStep: number;
    recipes?: readonly Recipe[];
    activeRecipeId?: number | null;
    onRecipeSelected?: (index: number | null) => void;
    onPlayModeSelected: (playMode: PlayMode) => void;
    onSeek: (timestamp: number) => void;
    onToggleSubtitles: () => void;
    subtitleTracks?: readonly MobileSubtitleTrackItem[];
    onToggleSubtitleTrack?: (track: number) => void;
    selectedToken?: TouchSelectedToken | null;
    selectedTokenStatusColors?: readonly string[];
    onMarkTokenStatus?: (token: string, track: number, status: TokenStatus) => void;
    onToggleTokenIgnored?: (token: string, track: number) => void;
    onClearSelectedToken?: () => void;
    flexDirection: React.CSSProperties['flexDirection'];
    onPlayModeSelectorOpened?: () => void;
    onPlayModeSelectorClosed?: () => void;
}

const MobileVideoOverlay = React.forwardRef<HTMLDivElement, Props>(function MobileVideoOverlay(
    {
        model,
        className,
        anchor,
        tooltipsEnabled,
        initialControlType,
        onScrollToControlType,
        onMineSubtitle,
        onToggleRecording,
        onCopyCurrentSubtitle,
        onTakeScreenshot,
        onLoadSubtitles,
        onOffset,
        onPlaybackRate,
        seekDuration,
        speedChangeStep,
        recipes,
        activeRecipeId,
        onRecipeSelected,
        onPlayModeSelected,
        onSeek,
        onToggleSubtitles,
        subtitleTracks,
        onToggleSubtitleTrack,
        selectedToken,
        selectedTokenStatusColors,
        onMarkTokenStatus,
        onToggleTokenIgnored,
        onClearSelectedToken,
        flexDirection,
        onPlayModeSelectorOpened,
        onPlayModeSelectorClosed,
    }: Props,
    ref
) {
    const classes = useStyles({ anchor, flexDirection });
    const offsetInputRef = useRef<HTMLInputElement>(undefined);
    const playbackInputRef = useRef<HTMLInputElement>(undefined);
    const mineButtonRef = useRef<HTMLButtonElement>(null);
    const subtitlesButtonRef = useRef<HTMLButtonElement>(null);
    const [captureMenuAnchorEl, setCaptureMenuAnchorEl] = useState<HTMLElement | null>(null);
    const [tracksMenuAnchorEl, setTracksMenuAnchorEl] = useState<HTMLElement | null>(null);
    const [tokenMenuAnchorEl, setTokenMenuAnchorEl] = useState<HTMLElement | null>(null);
    const [numberControlType, setNumberControlType] = useState<ControlType>(ControlType.timeDisplay);

    const openCaptureMenu = useCallback(() => {
        if (!mineButtonRef.current) return;
        onPlayModeSelectorOpened?.();
        setCaptureMenuAnchorEl(mineButtonRef.current);
    }, [onPlayModeSelectorOpened]);

    const closeCaptureMenu = useCallback(() => {
        setCaptureMenuAnchorEl(null);
        onPlayModeSelectorClosed?.();
    }, [onPlayModeSelectorClosed]);

    const openTracksMenu = useCallback(() => {
        if (!subtitlesButtonRef.current) return;
        onPlayModeSelectorOpened?.();
        setTracksMenuAnchorEl(subtitlesButtonRef.current);
    }, [onPlayModeSelectorOpened]);

    const closeTracksMenu = useCallback(() => {
        setTracksMenuAnchorEl(null);
        onPlayModeSelectorClosed?.();
    }, [onPlayModeSelectorClosed]);

    const openTokenMenu = useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            onPlayModeSelectorOpened?.();
            setTokenMenuAnchorEl(event.currentTarget);
        },
        [onPlayModeSelectorOpened]
    );

    const closeTokenMenu = useCallback(() => {
        setTokenMenuAnchorEl(null);
        onPlayModeSelectorClosed?.();
    }, [onPlayModeSelectorClosed]);

    useEffect(() => {
        if ((!selectedToken || model?.recording) && tokenMenuAnchorEl !== null) {
            closeTokenMenu();
        }
    }, [closeTokenMenu, model?.recording, selectedToken, tokenMenuAnchorEl]);

    useEffect(() => {
        if (model?.recording && captureMenuAnchorEl !== null) closeCaptureMenu();
        if (model?.recording && tracksMenuAnchorEl !== null) closeTracksMenu();
    }, [captureMenuAnchorEl, closeCaptureMenu, closeTracksMenu, model?.recording, tracksMenuAnchorEl]);

    const handleScrollToControlType = useCallback(
        (controlType: ControlType) => {
            setNumberControlType(controlType);
            onScrollToControlType(controlType);
        },
        [onScrollToControlType]
    );

    const handleOffsetToPrevious = useCallback(() => {
        if (!model || model.previousSubtitleTimestamp === undefined) {
            return;
        }

        onOffset(model.currentTimestamp - model.previousSubtitleTimestamp);
    }, [onOffset, model]);

    const handleOffsetToNext = useCallback(() => {
        if (!model || model.nextSubtitleTimestamp === undefined) {
            return;
        }

        onOffset(model.currentTimestamp - model.nextSubtitleTimestamp);
    }, [onOffset, model]);

    const handleIncrementOffset = useCallback(() => {
        if (!model) {
            return;
        }

        onOffset(model.offset + 100);
    }, [onOffset, model]);

    const handleDecrementOffset = useCallback(() => {
        if (!model) {
            return;
        }

        onOffset(model.offset - 100);
    }, [onOffset, model]);

    const handleDecrementPlaybackRate = useCallback(() => {
        if (!model) {
            return;
        }

        onPlaybackRate(Math.max(minimumPlaybackRate, model.playbackRate - speedChangeStep));
    }, [onPlaybackRate, model, speedChangeStep]);

    const handleIncrementPlaybackRate = useCallback(() => {
        if (!model) {
            return;
        }

        onPlaybackRate(model.playbackRate + speedChangeStep);
    }, [onPlaybackRate, model, speedChangeStep]);

    const handleSeekToPreviousSubtitle = useCallback(() => {
        if (!model || model.previousSubtitleTimestamp === undefined) {
            return;
        }

        onSeek(model.previousSubtitleTimestamp);
    }, [onSeek, model]);

    const handleSeekBackwards = useCallback(() => {
        if (!model) {
            return;
        }

        onSeek(Math.max(0, model.currentTimestamp - seekDuration * 1000));
    }, [onSeek, model, seekDuration]);

    const handleSeekToNextSubtitle = useCallback(() => {
        if (!model || model.nextSubtitleTimestamp === undefined) {
            return;
        }

        onSeek(model.nextSubtitleTimestamp);
    }, [onSeek, model]);

    const handleSeekForwards = useCallback(() => {
        if (!model) {
            return;
        }

        onSeek(model.currentTimestamp + seekDuration * 1000);
    }, [onSeek, model, seekDuration]);

    const handleLeftNumberControl = useCallback(() => {
        switch (numberControlType) {
            case ControlType.timeDisplay:
                if (model?.emptySubtitleTrack) {
                    handleSeekBackwards();
                } else {
                    handleSeekToPreviousSubtitle();
                }
                break;
            case ControlType.subtitleOffset:
                handleOffsetToPrevious();
                break;
            case ControlType.playbackRate:
                handleDecrementPlaybackRate();
                break;
        }
    }, [
        numberControlType,
        model?.emptySubtitleTrack,
        handleSeekBackwards,
        handleSeekToPreviousSubtitle,
        handleOffsetToPrevious,
        handleDecrementPlaybackRate,
    ]);

    const handleRightNumberControl = useCallback(() => {
        switch (numberControlType) {
            case ControlType.timeDisplay:
                if (model?.emptySubtitleTrack) {
                    handleSeekForwards();
                } else {
                    handleSeekToNextSubtitle();
                }
                break;
            case ControlType.subtitleOffset:
                handleOffsetToNext();
                break;
            case ControlType.playbackRate:
                handleIncrementPlaybackRate();
                break;
        }
    }, [
        numberControlType,
        model?.emptySubtitleTrack,
        handleSeekForwards,
        handleSeekToNextSubtitle,
        handleOffsetToNext,
        handleIncrementPlaybackRate,
    ]);

    const handleHoldLeftNumberControl = useCallback(() => {
        switch (numberControlType) {
            case ControlType.timeDisplay:
                // ignore
                break;
            case ControlType.subtitleOffset:
                handleIncrementOffset();
                break;
            case ControlType.playbackRate:
                handleDecrementPlaybackRate();
                break;
        }
    }, [numberControlType, handleIncrementOffset, handleDecrementPlaybackRate]);

    const handleHoldRightNumberControl = useCallback(() => {
        switch (numberControlType) {
            case ControlType.timeDisplay:
                // ignore
                break;
            case ControlType.subtitleOffset:
                handleDecrementOffset();
                break;
            case ControlType.playbackRate:
                handleIncrementPlaybackRate();
                break;
        }
    }, [numberControlType, handleDecrementOffset, handleIncrementPlaybackRate]);

    const { t } = useTranslation();
    const { leftNumberControlTitle, numberControlTitle, rightNumberControlTitle } = useMemo(() => {
        switch (numberControlType) {
            case ControlType.subtitleOffset:
                return {
                    leftNumberControlTitle: t('action.increaseOffsetButton'),
                    numberControlTitle: t('controls.subtitleOffset'),
                    rightNumberControlTitle: t('action.decreaseOffsetButton'),
                };

            case ControlType.playbackRate:
                return {
                    leftNumberControlTitle: t('binds.decreasePlaybackRate'),
                    numberControlTitle: t('controls.playbackRate'),
                    rightNumberControlTitle: t('binds.increasePlaybackRate'),
                };

            case ControlType.timeDisplay:
            default:
                return {
                    leftNumberControlTitle: model?.emptySubtitleTrack
                        ? t('binds.seekBackward')
                        : t('binds.seekToPreviousSubtitle'),
                    numberControlTitle: t('controls.currentTimestamp'),
                    rightNumberControlTitle: model?.emptySubtitleTrack
                        ? t('binds.seekForward')
                        : t('binds.seekToNextSubtitle'),
                };
        }
    }, [numberControlType, model, t]);

    if (!model) {
        return null;
    }

    let rightNumberControlDisabled: boolean;
    let leftNumberControlDisabled: boolean;

    switch (numberControlType) {
        case ControlType.subtitleOffset:
            rightNumberControlDisabled = model.nextSubtitleTimestamp === undefined || model.recording;
            leftNumberControlDisabled = model.previousSubtitleTimestamp === undefined || model.recording;
            break;
        case ControlType.playbackRate:
            rightNumberControlDisabled = model.recording;
            leftNumberControlDisabled = model.playbackRate <= minimumPlaybackRate || model.recording;
            break;
        case ControlType.timeDisplay:
        default:
            rightNumberControlDisabled =
                (!model.emptySubtitleTrack && model.nextSubtitleTimestamp === undefined) || model.recording;
            leftNumberControlDisabled =
                (!model.emptySubtitleTrack && model.previousSubtitleTimestamp === undefined) ||
                model.recording ||
                model.currentTimestamp === 0;
            break;
    }

    const miningButtonDisabled = (!model.emptySubtitleTrack && !model.subtitleDisplaying) || model.recording;
    const hasCaptureMenu =
        !model.recording &&
        Boolean(
            (!model.emptySubtitleTrack && onToggleRecording && model.recordingEnabled) ||
                (onCopyCurrentSubtitle && !model.emptySubtitleTrack && model.subtitleDisplaying) ||
                onTakeScreenshot
        );
    const hasSubtitleTrackMenu =
        !model.recording && Boolean(onToggleSubtitleTrack && subtitleTracks && subtitleTracks.length > 1);
    const popoverOrigin = {
        anchorOrigin: {
            vertical: anchor === 'top' ? ('bottom' as const) : ('top' as const),
            horizontal: 'center' as const,
        },
        transformOrigin: {
            vertical: anchor === 'top' ? ('top' as const) : ('bottom' as const),
            horizontal: 'center' as const,
        },
    };

    function miningButtonTooltip(model: MobileOverlayModel) {
        if (!model) {
            return null;
        }

        if (model.emptySubtitleTrack) {
            if (model.recordingEnabled) {
                return model.recording ? t('action.stopRecording') : t('action.startRecording');
            }

            return t('action.mine');
        }

        switch (model.postMineAction) {
            case PostMineAction.exportCard:
            case PostMineAction.showAnkiDialog:
            case PostMineAction.none:
                return t('action.mine');
            case PostMineAction.updateLastCard:
                return t('action.updateLastCard');
            case PostMineAction.showUpdateCardDialog:
                return t('postMineAction.showUpdateCardDialog');
        }
    }

    const defaultTooltipProps = {
        className: classes.tooltip,
        placement: anchor,
        disabled: !tooltipsEnabled,
    };

    const containerClassName = className === undefined ? classes.container : `${className} ${classes.container}`;
    return (
        <>
            <GridContainer ref={ref} direction="row" wrap="nowrap" className={containerClassName}>
                {onLoadSubtitles && (
                    <Grid item>
                        <Tooltip {...defaultTooltipProps} title={t('action.loadSubtitles')}>
                            <span>
                                <IconButton disabled={model.recording} onClick={onLoadSubtitles}>
                                    <LogoIcon className={model.recording ? classes.inactiveButton : classes.button} />
                                </IconButton>
                            </span>
                        </Tooltip>
                    </Grid>
                )}
                <Grid item>
                    <Tooltip
                        {...defaultTooltipProps}
                        disableTouchListener={hasCaptureMenu}
                        title={miningButtonTooltip(model)}
                    >
                        {model.recording ? (
                            <span>
                                <IconButton onClick={onToggleRecording ?? onMineSubtitle}>
                                    <FiberManualRecordIcon className={classes.recordingButton} />
                                </IconButton>
                            </span>
                        ) : model.emptySubtitleTrack && model.recordingEnabled ? (
                            // Wrap in span so that Tooltip doesn't complain about disabled child. Spacing also looks better.
                            <span>
                                <HoldableIconButton
                                    ref={mineButtonRef}
                                    repeat={false}
                                    holdMs={menuHoldMs}
                                    onClick={onMineSubtitle}
                                    onHold={hasCaptureMenu ? openCaptureMenu : undefined}
                                >
                                    <FiberManualRecordIcon className={classes.button} />
                                </HoldableIconButton>
                            </span>
                        ) : (
                            <span>
                                <HoldableIconButton
                                    ref={mineButtonRef}
                                    repeat={false}
                                    holdMs={menuHoldMs}
                                    disabled={miningButtonDisabled && !hasCaptureMenu}
                                    onClick={() => {
                                        if (!miningButtonDisabled) onMineSubtitle();
                                    }}
                                    onHold={hasCaptureMenu ? openCaptureMenu : undefined}
                                >
                                    <NoteAddIcon
                                        className={miningButtonDisabled ? classes.inactiveButton : classes.button}
                                    />
                                </HoldableIconButton>
                            </span>
                        )}
                    </Tooltip>
                    <Menu
                        anchorEl={captureMenuAnchorEl}
                        open={captureMenuAnchorEl !== null}
                        onClose={closeCaptureMenu}
                        {...popoverOrigin}
                    >
                        {!model.emptySubtitleTrack && onToggleRecording && model.recordingEnabled && (
                            <MenuItem
                                onClick={() => {
                                    closeCaptureMenu();
                                    onToggleRecording();
                                }}
                            >
                                <ListItemIcon>
                                    <FiberManualRecordIcon fontSize="small" />
                                </ListItemIcon>
                                <ListItemText primary={t('action.startRecording')} />
                            </MenuItem>
                        )}
                        {onCopyCurrentSubtitle && !model.emptySubtitleTrack && model.subtitleDisplaying && (
                            <MenuItem
                                onClick={() => {
                                    closeCaptureMenu();
                                    onCopyCurrentSubtitle();
                                }}
                            >
                                <ListItemIcon>
                                    <ContentCopyIcon fontSize="small" />
                                </ListItemIcon>
                                <ListItemText primary={t('action.copy')} />
                            </MenuItem>
                        )}
                        {onTakeScreenshot && (
                            <MenuItem
                                onClick={() => {
                                    closeCaptureMenu();
                                    onTakeScreenshot();
                                }}
                            >
                                <ListItemIcon>
                                    <PhotoCameraIcon fontSize="small" />
                                </ListItemIcon>
                                <ListItemText primary={t('settings.mediaFragmentFormatScreenshot')} />
                            </MenuItem>
                        )}
                    </Menu>
                </Grid>
                {!model.emptySubtitleTrack && (
                    <Grid item>
                        <Tooltip
                            {...defaultTooltipProps}
                            disableTouchListener={hasSubtitleTrackMenu}
                            title={t('binds.toggleSubtitles')}
                        >
                            <span>
                                <HoldableIconButton
                                    ref={subtitlesButtonRef}
                                    repeat={false}
                                    holdMs={menuHoldMs}
                                    disabled={model.recording}
                                    onClick={onToggleSubtitles}
                                    onHold={hasSubtitleTrackMenu ? openTracksMenu : undefined}
                                >
                                    {model.subtitlesAreVisible && (
                                        <SubtitlesOffIcon
                                            className={model.recording ? classes.inactiveButton : classes.button}
                                        />
                                    )}
                                    {!model.subtitlesAreVisible && (
                                        <SubtitlesIcon
                                            className={model.recording ? classes.inactiveButton : classes.button}
                                        />
                                    )}
                                </HoldableIconButton>
                            </span>
                        </Tooltip>
                        {hasSubtitleTrackMenu && subtitleTracks && onToggleSubtitleTrack && (
                            <Menu
                                anchorEl={tracksMenuAnchorEl}
                                open={tracksMenuAnchorEl !== null}
                                onClose={closeTracksMenu}
                                {...popoverOrigin}
                            >
                                {subtitleTracks.map(({ track, disabled }) => (
                                    <MenuItem key={track} onClick={() => onToggleSubtitleTrack(track)}>
                                        <Checkbox size="small" checked={!disabled} sx={{ p: 0, mr: 1 }} />
                                        <ListItemText
                                            primary={t('settings.subtitleTrackChoice', { trackNumber: track + 1 })}
                                        />
                                    </MenuItem>
                                ))}
                            </Menu>
                        )}
                    </Grid>
                )}
                {!model.emptySubtitleTrack && (
                    <Grid item>
                        <PlaybackModeSelector
                            selectedPlayModes={new Set(model.playModes)}
                            onPlayMode={onPlayModeSelected}
                            keepManualSelectorOpen
                            onSelectorOpened={onPlayModeSelectorOpened}
                            onSelectorClosed={onPlayModeSelectorClosed}
                            renderButton={({ anchorRef, open, onClick, onMouseEnter, onMouseLeave }) => (
                                <PlaybackModeButton
                                    ref={anchorRef}
                                    disabled={model.recording}
                                    className={model.recording ? classes.inactiveButton : classes.button}
                                    onClick={onClick}
                                    onMouseEnter={onMouseEnter}
                                    onMouseLeave={onMouseLeave}
                                    aria-expanded={open}
                                    recipes={onRecipeSelected ? recipes : undefined}
                                    activeRecipeId={activeRecipeId}
                                    tooltipProps={defaultTooltipProps}
                                />
                            )}
                            selectorProps={{
                                recipes,
                                activeRecipeId,
                                onRecipeSelect: onRecipeSelected,
                                playModesEnabled: !model.emptySubtitleTrack,
                                listStyle: {
                                    display: 'flex',
                                    justifyContent: 'flex-start',
                                    padding: 0,
                                    overflowX: flexDirection === 'column' ? undefined : 'auto',
                                    flexDirection: flexDirection ?? 'row',
                                },
                                className: classes.playModePopOver,
                                anchorOrigin: {
                                    vertical: anchor === 'top' ? 'bottom' : 'top',
                                    horizontal: 'center',
                                },
                                transformOrigin: {
                                    vertical: anchor === 'top' ? 'top' : 'bottom',
                                    horizontal: 'center',
                                },
                            }}
                        />
                    </Grid>
                )}
                {!model.recording && (
                    <>
                        <Grid item>
                            <Tooltip {...defaultTooltipProps} title={leftNumberControlTitle}>
                                <span>
                                    <HoldableIconButton
                                        onClick={handleLeftNumberControl}
                                        onHold={handleHoldLeftNumberControl}
                                        disabled={leftNumberControlDisabled}
                                    >
                                        <NavigateBeforeIcon
                                            className={
                                                leftNumberControlDisabled ? classes.inactiveButton : classes.button
                                            }
                                        />
                                    </HoldableIconButton>
                                </span>
                            </Tooltip>
                        </Grid>
                        <Tooltip {...defaultTooltipProps} title={numberControlTitle}>
                            <Grid item>
                                <ScrollableNumberControls
                                    offsetInputRef={offsetInputRef}
                                    playbackRateInputRef={playbackInputRef}
                                    offset={model.offset}
                                    onOffset={onOffset}
                                    playbackRate={model.playbackRate}
                                    onPlaybackRate={onPlaybackRate}
                                    initialControlType={initialControlType}
                                    onScrollTo={handleScrollToControlType}
                                    currentMilliseconds={model.currentTimestamp}
                                />
                            </Grid>
                        </Tooltip>
                        <Grid item>
                            <Tooltip {...defaultTooltipProps} title={rightNumberControlTitle}>
                                <span>
                                    <HoldableIconButton
                                        onClick={handleRightNumberControl}
                                        onHold={handleHoldRightNumberControl}
                                        disabled={rightNumberControlDisabled}
                                    >
                                        <NavigateNextIcon
                                            className={
                                                rightNumberControlDisabled ? classes.inactiveButton : classes.button
                                            }
                                        />
                                    </HoldableIconButton>
                                </span>
                            </Tooltip>
                        </Grid>
                    </>
                )}
                {!model.recording && selectedToken && onMarkTokenStatus && onToggleTokenIgnored && (
                    <Grid item {...{ [ASB_TOKEN_ACTION_ATTRIBUTE]: '' }}>
                        <Tooltip {...defaultTooltipProps} title={selectedToken.token}>
                            <span>
                                <IconButton onClick={openTokenMenu}>
                                    <LabelOutlinedIcon className={classes.button} />
                                </IconButton>
                            </span>
                        </Tooltip>
                        <TokenStatusMenu
                            anchorEl={tokenMenuAnchorEl}
                            selectedToken={selectedToken}
                            statusColors={selectedTokenStatusColors}
                            onClose={closeTokenMenu}
                            onMarkStatus={onMarkTokenStatus}
                            onToggleIgnored={onToggleTokenIgnored}
                            onActionComplete={onClearSelectedToken}
                            {...popoverOrigin}
                        />
                    </Grid>
                )}
            </GridContainer>
        </>
    );
});

export default MobileVideoOverlay;
