import PlaybackModeButton from '@project/common/components/PlaybackModeButton';
import type { MutableRefObject } from 'react';
import React, { useCallback, useEffect, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { makeStyles, withStyles } from '@mui/styles';
import { useTheme } from '@mui/material/styles';
import type { Theme } from '@mui/material/styles';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import BlurOnIcon from '@mui/icons-material/BlurOn';
import BlurOffIcon from '@mui/icons-material/BlurOff';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import FolderIcon from '@mui/icons-material/Folder';
import Fade from '@mui/material/Fade';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import Popover from '@mui/material/Popover';
import FullscreenIcon from '@mui/icons-material/Fullscreen';
import AspectRatioIcon from '@mui/icons-material/AspectRatio';
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit';
import PauseIcon from '@mui/icons-material/Pause';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import QueueMusicIcon from '@mui/icons-material/QueueMusic';
import Slider from '@mui/material/Slider';
import SubtitlesIcon from '@mui/icons-material/Subtitles';
import VerticalAlignTopIcon from '@mui/icons-material/VerticalAlignTop';
import VerticalAlignBottomIcon from '@mui/icons-material/VerticalAlignBottom';
import VideocamIcon from '@mui/icons-material/Videocam';
import VolumeOffIcon from '@mui/icons-material/VolumeOff';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import type { AudioTrackModel, PlayMode, VideoTabModel } from '@project/common';
import type { Recipe, SubtitleAlignment } from '@project/common/settings';
import type Clock from '@project/common/playback/media/clock';
import type PlaybackPreferenceController from '@project/common/playback/controllers/playback-preference-controller';
import Tooltip from '@project/common/components/Tooltip';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import useMediaQuery from '@mui/material/useMediaQuery';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import { isMobile } from 'react-device-detect';
import SubtitleOffsetInput from '@project/common/components/SubtitleOffsetInput';
import PlaybackRateInput from '@project/common/components/PlaybackRateInput';
import VideoElementFavicon from '@project/common/app/components/VideoElementFavicon';
import PlayModeSelector from '@project/common/components/PlayModeSelector';
import TimeDisplay from '@project/common/components/TimeDisplay';
import {
    centeredProgressBarPreviewLeft,
    clampProgressBarPreviewLeft,
    formatProgressTimestamp,
    progressBarProgress,
    progressBarTrackWidth,
} from '@project/common/app/components/progress-bar';
import LoadSubtitlesIcon from '@project/common/components/LoadSubtitlesIcon';
import { iosStatusBarClearanceTop } from '@project/common/components/PanelDialog';

const useControlStyles = makeStyles<Theme>((theme) => ({
    container: {
        position: 'absolute',
        left: '50%',
        width: '50%',
        bottom: 0,
        pointerEvents: 'none',
        color: '#fff',
    },
    buttonContainer: {
        flexDirection: 'row',
    },
    numberInput: {
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        fontSize: 20,
        marginLeft: 10,
        width: 100,
        color: '#fff',
        pointerEvents: 'auto',
    },
    volumeInputContainerShown: {
        transition: theme.transitions.create('margin', {
            easing: theme.transitions.easing.sharp,
            duration: theme.transitions.duration.short,
        }),
        marginRight: 5,
        pointerEvents: 'auto',
    },
    volumeInputContainerHidden: {
        transition: theme.transitions.create('margin', {
            easing: theme.transitions.easing.sharp,
            duration: theme.transitions.duration.short,
        }),
        marginRight: 0,
        pointerEvents: 'auto',
    },
    volumeInputHidden: {
        transition: theme.transitions.create('width', {
            easing: theme.transitions.easing.sharp,
            duration: theme.transitions.duration.short,
        }),
        width: 0,
        opacity: 0,
        pointerEvents: 'auto',
    },
    volumeInputShown: {
        transition: theme.transitions.create('width', {
            easing: theme.transitions.easing.easeOut,
            duration: theme.transitions.duration.short,
        }),
        width: 100,
        opacity: 1,
        pointerEvents: 'auto',
    },
    volumeInputThumbHidden: {
        transition: theme.transitions.create('visibility', {
            easing: theme.transitions.easing.sharp,
            duration: theme.transitions.duration.short,
        }),
        opacity: 0,
        pointerEvents: 'auto',
    },
    volumeInputThumbShown: {
        transition: theme.transitions.create('visibility', {
            easing: theme.transitions.easing.easeOut,
            duration: theme.transitions.duration.short,
        }),
        opacity: 1,
        pointerEvents: 'auto',
    },
    volumeInputRailHidden: {
        transition: theme.transitions.create('visibility', {
            easing: theme.transitions.easing.sharp,
            duration: theme.transitions.duration.short,
        }),
        opacity: 0,
        pointerEvents: 'auto',
    },
    volumeInputRailShown: {
        transition: theme.transitions.create('visibility', {
            easing: theme.transitions.easing.easeOut,
            duration: theme.transitions.duration.short,
        }),
        opacity: 1,
        pointerEvents: 'auto',
    },
    subContainer: {
        background: 'linear-gradient(to bottom, rgba(0, 0, 0, 0), rgba(0, 0, 0, .4) 40%, rgba(0, 0, 0, 0.7))',
        position: 'relative',
        left: '-100%',
        width: '200%',
        zIndex: 10,
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
    },
    button: {
        pointerEvents: 'auto',
    },
    inactiveButton: {
        color: 'rgba(120, 120, 120, 0.7)',
        pointerEvents: 'auto',
    },
    inactiveTopButton: {
        color: 'rgba(255, 255, 255, 0.5)',
        pointerEvents: 'auto',
    },
    progress: {
        margin: isMobile ? '2px 5px 0' : 5,
    },
    topButton: {
        pointerEvents: 'auto',
        color: '#fff',
    },
    gridContainer: {
        pointerEvents: 'auto',
        padding: isMobile ? '0 2px' : 2,
    },
}));

const useProgressBarStyles = makeStyles<Theme>((theme) => ({
    root: {
        height: isMobile ? 20 : 10,
        position: 'relative',
    },
    container: {
        height: isMobile ? 20 : 10,
        pointerEvents: 'auto',
        display: 'flex',
        justifyContent: 'center',
        flexDirection: 'column',
        position: 'absolute',
        width: 'calc(100% - 20px)',
        marginLeft: 10,
    },
    mouseEventListener: {
        zIndex: 1,
        height: isMobile ? 20 : 10,
        cursor: 'pointer',
        pointerEvents: 'auto',
        touchAction: 'none',
        position: 'absolute',
        width: '100%',
    },
    preview: {
        position: 'absolute',
        backgroundColor: 'grey',
        borderRadius: 5,
        height: 79,
        top: -90,
        zIndex: -1,
    },
    thumbnail: {
        height: 79,
        borderRadius: 5,
    },
    timestampPreview: {
        position: 'absolute',
        top: -36,
        height: 24,
        padding: '1px 8px',
        boxSizing: 'border-box',
        border: '1px solid rgba(255, 255, 255, 0.16)',
        borderRadius: 5,
        backgroundColor: 'rgba(24, 24, 24, 0.94)',
        color: '#fff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 13,
        fontWeight: 600,
        fontVariantNumeric: 'tabular-nums',
        letterSpacing: 0,
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        zIndex: 2,
        boxShadow: '0 2px 6px rgba(0, 0, 0, 0.4)',
    },
    timestampPreviewWithThumbnail: {
        top: -120,
    },
    fillContainer: {
        background: theme.palette.mode === 'dark' ? theme.palette.grey[800] : theme.palette.grey[300],
        width: '100%',
        height: 5,
        position: 'relative',
    },
    fillContainerThick: {
        transition: theme.transitions.create('height', {
            easing: theme.transitions.easing.easeInOut,
            duration: 50,
        }),
        height: 8,
    },
    buffered: {
        position: 'absolute',
        height: '100%',
        backgroundColor: theme.palette.mode === 'dark' ? theme.palette.grey[400] : theme.palette.grey[600],
    },
    fill: {
        position: 'relative',
        background: 'linear-gradient(to left, #ff1f62, #49007a)',
        height: '100%',
    },
    handleContainer: {
        position: 'absolute',
        display: 'flex',
        justifyContent: 'center',
        flexDirection: 'column',
        height: '100%',
        bottom: 0,
    },
    handle: {
        borderRadius: '50%',
        width: 16,
        height: 16,
        opacity: 0,
        left: -8,
        background: 'white',
        position: 'absolute',
    },
    handleOn: {
        opacity: 1,
        transition: theme.transitions.create('opacity', {
            easing: theme.transitions.easing.easeInOut,
            duration: theme.transitions.duration.shortest,
        }),
    },
}));

const VolumeSlider = withStyles(() => ({
    root: {
        color: 'white',
        verticalAlign: 'middle',
    },
    thumb: {
        backgroundColor: 'white',
        color: 'white',
        '&:focus': {
            boxShadow: 'inherit',
        },
        '&:hover, &$active': {
            boxShadow: '0px 0px 0px 8px rgba(255, 255, 255, 0.1)',
        },
    },
    active: {
        color: 'white',
    },
}))(Slider);

function elementWidth(element: HTMLElement) {
    const rect = element.getBoundingClientRect();
    return rect.right - rect.left;
}

interface ProgressBarProps {
    onSeek: (progress: number) => void;
    onSeekPreview?: (progress: number) => string | undefined;
    value: number;
    bufferedMs?: number;
    length: number;
    videoHeight: number | undefined;
    videoWidth: number | undefined;
    previewEnabled: boolean;
    timestampPreviewEnabled: boolean;
}

function ProgressBar({
    onSeek,
    onSeekPreview,
    value,
    bufferedMs,
    length,
    videoHeight,
    videoWidth,
    previewEnabled,
    timestampPreviewEnabled,
}: ProgressBarProps) {
    const classes = useProgressBarStyles();
    const [mouseOver, setMouseOver] = useState(false);
    const [scrubProgress, setScrubProgress] = useState<number>();
    const activePointerIdRef = useRef<number | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const [hoverState, setHoverState] = useState({ progress: 0, trackWidth: 0 });
    // x position of pointer
    const [hoverX, setHoverX] = useState(0);
    const [thumbnailSrc, setThumbnailSrc] = useState<string | undefined>(undefined);

    // calculate width of thumbnail based on aspect ratio of video
    if (videoHeight && videoWidth) {
        videoWidth = Math.round((videoWidth / videoHeight) * 79);
    }

    const scrubbing = scrubProgress !== undefined;
    const showPreview = mouseOver || scrubbing;
    const displayValue = scrubbing ? scrubProgress * 100 : value;
    const thumbnailPreviewEnabled = previewEnabled && onSeekPreview !== undefined && thumbnailSrc !== undefined;
    const thumbnailWidth = videoWidth ?? 145;
    const timestampPreviewWidth = length >= 3600000 ? 88 : 64;
    const hoverTimestamp = timestampPreviewEnabled ? formatProgressTimestamp(hoverState.progress, length) : undefined;
    const timestampPreviewClassName = thumbnailPreviewEnabled
        ? classes.timestampPreview + ' ' + classes.timestampPreviewWithThumbnail
        : classes.timestampPreview;
    const timestampPreviewLeft = thumbnailPreviewEnabled
        ? clampProgressBarPreviewLeft(
              hoverX + (thumbnailWidth - timestampPreviewWidth) / 2,
              hoverState.trackWidth,
              timestampPreviewWidth
          )
        : centeredProgressBarPreviewLeft(hoverState.progress, hoverState.trackWidth, timestampPreviewWidth);

    const updatePreview = useCallback(
        (clientX: number, rect: DOMRect) => {
            const trackWidth = progressBarTrackWidth(rect);
            const progress = progressBarProgress(clientX, rect);
            setHoverState({ progress, trackWidth });
            // subtract to center the pointer in the center of the preview box
            setHoverX(progress * trackWidth - 145 / 2 + 10);

            if (onSeekPreview !== undefined) {
                const previewSrc = onSeekPreview(progress);
                if (previewSrc) setThumbnailSrc(previewSrc);
            }

            return progress;
        },
        [onSeekPreview]
    );

    const handlePointerDown = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();
            activePointerIdRef.current = e.pointerId;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            const progress = updatePreview(e.clientX, e.currentTarget.getBoundingClientRect());
            setScrubProgress(progress);
        },
        [updatePreview]
    );

    const handlePointerMove = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            if (activePointerIdRef.current === e.pointerId) {
                const progress = updatePreview(e.clientX, e.currentTarget.getBoundingClientRect());
                setScrubProgress(progress);
                return;
            }
            if (e.pointerType === 'mouse') {
                setMouseOver(true);
                updatePreview(e.clientX, e.currentTarget.getBoundingClientRect());
            }
        },
        [updatePreview]
    );

    const handlePointerUp = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            if (activePointerIdRef.current !== e.pointerId) return;
            activePointerIdRef.current = null;
            e.currentTarget.releasePointerCapture?.(e.pointerId);
            const progress = updatePreview(e.clientX, e.currentTarget.getBoundingClientRect());
            setScrubProgress(undefined);
            if (e.pointerType !== 'mouse') setMouseOver(false);
            onSeek(progress);
        },
        [onSeek, updatePreview]
    );

    const handlePointerCancel = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        if (activePointerIdRef.current !== e.pointerId) return;
        activePointerIdRef.current = null;
        setScrubProgress(undefined);
        setMouseOver(false);
    }, []);

    const handlePointerLeave = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType === 'mouse' && activePointerIdRef.current === null) setMouseOver(false);
    }, []);

    const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
        // Prevent horizontal scrubbing from bubbling to document-level subtitle swipe listeners.
        e.stopPropagation();
    }, []);

    const progressWidth =
        Number.isFinite(displayValue) && containerRef.current
            ? (elementWidth(containerRef.current) * displayValue) / 100
            : 0;
    const fillStyle = { width: progressWidth };
    const handleStyle = { marginLeft: progressWidth };
    const fillContainerClassName = showPreview
        ? classes.fillContainer + ' ' + classes.fillContainerThick
        : classes.fillContainer;
    const handleClassName = showPreview || isMobile ? classes.handle + ' ' + classes.handleOn : classes.handle;

    return (
        <div className={classes.root}>
            {showPreview && hoverTimestamp && (
                <div
                    aria-hidden="true"
                    style={{
                        left: timestampPreviewLeft,
                        width: timestampPreviewWidth,
                    }}
                    className={timestampPreviewClassName}
                >
                    {hoverTimestamp}
                </div>
            )}
            {showPreview && thumbnailPreviewEnabled && (
                <div style={{ left: hoverX, width: videoWidth ?? 145 }} className={classes.preview}>
                    <img src={thumbnailSrc} className={classes.thumbnail} style={{ width: videoWidth ?? 145 }} />
                </div>
            )}
            <div ref={containerRef} className={classes.container}>
                <div className={fillContainerClassName}>
                    {bufferedMs !== undefined && (
                        <div
                            className={classes.buffered}
                            style={{
                                width: `${length > 0 ? Math.min(100, Math.max(0, (100 * bufferedMs) / length)) : 0}%`,
                            }}
                        />
                    )}
                    <div className={classes.fill} style={fillStyle}></div>
                    <div className={classes.handleContainer}>
                        <div className={handleClassName} style={handleStyle} />
                    </div>
                </div>
            </div>
            <div
                className={classes.mouseEventListener}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onPointerLeave={handlePointerLeave}
                onTouchStart={handleTouchStart}
            ></div>
        </div>
    );
}

interface AudioTrackSelectorProps {
    open: boolean;
    anchorEl?: Element;
    audioTracks?: AudioTrackModel[];
    selectedAudioTrack?: string;
    onAudioTrackSelected: (id: string) => void;
    onClose: () => void;
}

function AudioTrackSelector({
    open,
    anchorEl,
    audioTracks,
    selectedAudioTrack,
    onAudioTrackSelected,
    onClose,
}: AudioTrackSelectorProps) {
    if (!audioTracks || audioTracks.length === 0) {
        return null;
    }

    const list = audioTracks.map((t) => {
        return (
            <ListItem key={t.id} disablePadding onClick={() => onAudioTrackSelected(t.id)}>
                <ListItemButton selected={t.id === selectedAudioTrack}>
                    <ListItemText>
                        {t.language} {t.label}
                    </ListItemText>
                </ListItemButton>
            </ListItem>
        );
    });

    return (
        <div>
            <Popover
                disableEnforceFocus={true}
                open={open}
                anchorEl={anchorEl}
                onClose={onClose}
                anchorOrigin={{
                    vertical: 'top',
                    horizontal: 'center',
                }}
                transformOrigin={{
                    vertical: 'bottom',
                    horizontal: 'center',
                }}
            >
                <List>{list}</List>
            </Popover>
        </div>
    );
}

interface TabSelectorProps {
    open: boolean;
    anchorEl?: Element;
    tabs?: VideoTabModel[];
    selectedTab?: VideoTabModel;
    onTabSelected: (tab: VideoTabModel) => void;
    onClose: () => void;
}

function TabSelector({ open, anchorEl, onClose, tabs, selectedTab, onTabSelected }: TabSelectorProps) {
    if (!tabs || tabs.length === 0) {
        return null;
    }

    const list = tabs.map((t) => {
        return (
            <ListItem key={`${t.id}:${t.src}`} disablePadding onClick={() => onTabSelected(t)}>
                <ListItemButton selected={selectedTab && t.id === selectedTab.id && t.src === selectedTab.src}>
                    <VideoElementFavicon videoElement={t} /> {t.title}
                </ListItemButton>
            </ListItem>
        );
    });

    return (
        <div>
            <Popover
                disableEnforceFocus={true}
                open={open}
                anchorEl={anchorEl}
                onClose={onClose}
                anchorOrigin={{
                    vertical: 'top',
                    horizontal: 'center',
                }}
                transformOrigin={{
                    vertical: 'bottom',
                    horizontal: 'center',
                }}
            >
                <List>{list}</List>
            </Popover>
        </div>
    );
}

interface ResponsiveButtonGroupProps {
    children: React.ReactNode[];
}

const ResponsiveButtonGroup = ({ children }: ResponsiveButtonGroupProps) => {
    const theme = useTheme();
    const isSmallScreen = useMediaQuery(theme.breakpoints.down(600));
    const [anchorEl, setAnchorEl] = React.useState<HTMLButtonElement>();

    const handleCloseMenu = () => {
        setAnchorEl(undefined);
    };

    const handleOpenMenu = (e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
        setAnchorEl(e.currentTarget);
    };

    const anchorExists = anchorEl !== undefined && document.body.contains(anchorEl);
    const definedChildren = children.filter((c) => c !== undefined && c !== false);

    if (isSmallScreen && definedChildren.length > 1) {
        return (
            <>
                <Grid item>
                    <IconButton color="inherit" onClick={handleOpenMenu}>
                        <MoreVertIcon />
                    </IconButton>
                </Grid>
                <Menu anchorEl={anchorExists ? anchorEl : undefined} open={anchorExists} onClose={handleCloseMenu}>
                    {definedChildren.map((child, i) => {
                        return <MenuItem key={i}>{child}</MenuItem>;
                    })}
                </Menu>
            </>
        );
    }

    return (
        <>
            {children.map((child, i) => {
                return (
                    <Grid item key={i}>
                        {child}
                    </Grid>
                );
            })}
        </>
    );
};

export interface Point {
    x: number;
    y: number;
}

interface ControlsProps {
    clock: Clock;
    length: number;
    offsetEnabled?: boolean;
    displayLength?: number;
    bufferedMs?: number;
    offset: number;
    playbackRate: number;
    playbackRateEnabled?: boolean;
    onAudioTrackSelected: (id: string) => void;
    onSeek: (progress: number) => void;
    onSeekPreview?: (progress: number) => string | undefined;
    mousePositionRef: MutableRefObject<Point | undefined>;
    onShow?: (show: boolean) => void;
    onBottomControlsHeightChange?: (height: number) => void;
    onPause: () => void;
    onPlay: () => void;
    onTabSelected?: (tab: VideoTabModel) => void;
    onOffsetChange: (offset: number) => void;
    onPlaybackRateChange: (playbackRate: number) => void;
    onVolumeChange?: (volume: number) => void;
    disableKeyEvents?: boolean;
    playbackPreferences: PlaybackPreferenceController;
    volumeEnabled?: boolean;
    recipes?: readonly Recipe[];
    activeRecipeId?: number | null;
    onRecipeSelect?: (index: number | null) => void;
    playModes?: Set<PlayMode>;
    previewEnabled: boolean;
    playModeEnabled?: boolean;
    onPlayMode?: (playMode: PlayMode) => void;
    subtitlesEnabled?: boolean;
    subtitlesToggle?: boolean;
    onSubtitlesToggle?: () => void;
    audioTracks?: AudioTrackModel[];
    selectedAudioTrack?: string;
    tabs?: VideoTabModel[];
    selectedTab?: VideoTabModel;
    popOutEnabled?: boolean;
    popOut?: boolean;
    onPopOutToggle?: () => void;
    fullscreenEnabled?: boolean;
    fullscreen?: boolean;
    onFullscreenToggle?: () => void;
    hideSubtitlePlayerToggleEnabled?: boolean;
    subtitlePlayerHidden?: boolean;
    subtitlePlayerStacked?: boolean;
    onHideSubtitlePlayerToggle?: () => void;
    showOnMouseMovement: boolean;
    theaterModeToggleEnabled?: boolean;
    theaterModeEnabled?: boolean;
    topSafeAreaEnabled?: boolean;
    bottomSafeAreaEnabled?: boolean;
    onTheaterModeToggle?: () => void;
    subtitleAlignmentEnabled?: boolean;
    subtitleAlignment?: SubtitleAlignment;
    onSubtitleAlignment?: (alignment: SubtitleAlignment) => void;
    hideToolbar?: boolean;
    onLoadFiles?: () => void;
    onLoadSubtitles?: () => void;
    blurOverlayEnabled?: boolean;
    onBlurOverlayToggle?: () => void;
    videoWidth?: number | undefined;
    videoHeight?: number | undefined;
    timestampPreviewEnabled?: boolean;
}

export default function Controls({
    clock,
    length,
    offsetEnabled,
    displayLength,
    bufferedMs,
    offset,
    playbackRate,
    playbackRateEnabled,
    onAudioTrackSelected,
    onSeek,
    onSeekPreview,
    mousePositionRef,
    onShow,
    onBottomControlsHeightChange,
    onPause,
    onPlay,
    onTabSelected,
    onOffsetChange,
    onPlaybackRateChange,
    onVolumeChange,
    disableKeyEvents,
    playbackPreferences,
    volumeEnabled,
    recipes,
    activeRecipeId,
    onRecipeSelect,
    playModes,
    playModeEnabled,
    onPlayMode,
    subtitlesEnabled,
    subtitlesToggle,
    onSubtitlesToggle,
    audioTracks,
    selectedAudioTrack,
    tabs,
    selectedTab,
    popOutEnabled,
    popOut,
    onPopOutToggle,
    fullscreenEnabled,
    fullscreen,
    onFullscreenToggle,
    hideSubtitlePlayerToggleEnabled,
    subtitlePlayerHidden,
    subtitlePlayerStacked = false,
    onHideSubtitlePlayerToggle,
    showOnMouseMovement,
    theaterModeToggleEnabled,
    theaterModeEnabled,
    topSafeAreaEnabled,
    bottomSafeAreaEnabled = true,
    onTheaterModeToggle,
    subtitleAlignment,
    subtitleAlignmentEnabled,
    onSubtitleAlignment,
    hideToolbar,
    onLoadFiles,
    onLoadSubtitles,
    blurOverlayEnabled,
    onBlurOverlayToggle,
    videoWidth,
    videoHeight,
    previewEnabled,
    timestampPreviewEnabled = false,
}: ControlsProps) {
    const classes = useControlStyles();
    const { t } = useTranslation();
    const [show, setShow] = useState<boolean>(true);
    const [audioTrackSelectorOpen, setAudioTrackSelectorOpen] = useState<boolean>(false);
    const [audioTrackSelectorAnchorEl, setAudioTrackSelectorAnchorEl] = useState<Element>();
    const [tabSelectorOpen, setTabSelectorOpen] = useState<boolean>(false);
    const [tabSelectorAnchorEl, setTabSelectorAnchorEl] = useState<Element>();
    const playModeSelectorAvailable = playModeEnabled || (!!recipes?.length && !!onRecipeSelect);
    const [playModeSelectorOpen, setPlayModeSelectorOpen] = useState<boolean>(false);
    const [playModeSelectorAnchorEl, setPlayModeSelectorAnchorEl] = useState<Element>();
    const [showVolumeBar, setShowVolumeBar] = useState<boolean>(false);
    const [volume, setVolume] = useState<number>(100);
    const [lastCommittedVolume, setLastCommittedVolume] = useState<number>(100);
    const theme = useTheme();
    const isReallySmallScreen = useMediaQuery(theme.breakpoints.down(380));
    const lastMousePositionRef = useRef<Point | undefined>(undefined);
    const lastShowTimestampRef = useRef<number>(Date.now());
    const lastNumberInputChangeTimestampRef = useRef<number>(isMobile ? 0 : Date.now());
    const lastShowRef = useRef<boolean>(true);
    const forceShowRef = useRef<boolean>(false);
    const offsetInputRef = useRef<HTMLInputElement>(undefined);
    const playbackRateInputRef = useRef<HTMLInputElement>(undefined);
    const containerRef = useRef<HTMLDivElement>(null);
    const [, updateState] = useState<any>();
    const forceUpdate = useCallback(() => updateState({}), []);

    const handleSeek = useCallback(
        (progress: number) => {
            onSeek(progress);
        },
        [onSeek]
    );

    function handleMouseOver() {
        if (isMobile) return;
        forceShowRef.current = true;
    }

    function handleMouseOut() {
        forceShowRef.current = false;
    }

    useEffect(() => {
        const savedVolume = Number(playbackPreferences.volume);
        setVolume(savedVolume);
        onVolumeChange?.(savedVolume / 100);

        if (savedVolume > 0) {
            setLastCommittedVolume(savedVolume);
        }
    }, [playbackPreferences, onVolumeChange]);

    const [playing, setPlaying] = useState<boolean>(clock.running);
    useEffect(() => {
        const remove = clock.onEvent('start', () => setPlaying(true));
        setPlaying(clock.running);
        return remove;
    }, [clock]);
    useEffect(() => {
        const remove = clock.onEvent('stop', () => setPlaying(false));
        setPlaying(clock.running);
        return remove;
    }, [clock]);

    useEffect(() => {
        const updateVisibility = () => {
            let currentShow: boolean;

            if (isMobile) {
                // Touch taps leave synthetic mouse coordinates/mouseover state on the last tapped button,
                // so keep mobile visibility driven by playback state and active inputs instead of hover zones.
                currentShow =
                    !playing ||
                    offsetInputRef.current === document.activeElement ||
                    playbackRateInputRef.current === document.activeElement ||
                    Date.now() - lastNumberInputChangeTimestampRef.current < 2000;
            } else {
                if (showOnMouseMovement) {
                    currentShow =
                        Date.now() - lastShowTimestampRef.current < 2000 ||
                        (mousePositionRef.current !== undefined &&
                            lastMousePositionRef.current !== undefined &&
                            Math.pow(mousePositionRef.current.x - lastMousePositionRef.current.x, 2) +
                                Math.pow(mousePositionRef.current.y - lastMousePositionRef.current.y, 2) >
                                100);
                } else {
                    currentShow =
                        mousePositionRef.current !== undefined &&
                        ((containerRef.current !== null &&
                            mousePositionRef.current.y > containerRef.current.offsetTop - 20) ||
                            mousePositionRef.current.y < 70);
                }

                currentShow =
                    currentShow ||
                    forceShowRef.current ||
                    offsetInputRef.current === document.activeElement ||
                    playbackRateInputRef.current === document.activeElement ||
                    Date.now() - lastNumberInputChangeTimestampRef.current < 2000;
            }

            if (currentShow && !lastShowRef.current) {
                lastShowTimestampRef.current = Date.now();
                setShow(currentShow);
            } else if (!currentShow && lastShowRef.current) {
                setShow(currentShow);
            }

            lastShowRef.current = currentShow;
            lastMousePositionRef.current = { x: mousePositionRef.current?.x ?? 0, y: mousePositionRef.current?.y ?? 0 };
        };

        updateVisibility();
        const interval = setInterval(updateVisibility, 100);
        return () => clearInterval(interval);
    }, [mousePositionRef, showOnMouseMovement, playing]);

    useEffect(() => onShow?.(show), [onShow, show]);

    useEffect(() => {
        if (!onBottomControlsHeightChange) return;
        const element = containerRef.current;
        if (!show || !element) {
            onBottomControlsHeightChange(0);
            return;
        }
        const report = () => onBottomControlsHeightChange(Math.ceil(element.getBoundingClientRect().height));
        report();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(report);
        observer.observe(element);
        return () => observer.disconnect();
    }, [onBottomControlsHeightChange, show, bottomSafeAreaEnabled, hideToolbar]);

    const handleOffsetChange = useCallback(
        (offset: number) => {
            lastNumberInputChangeTimestampRef.current = Date.now();
            onOffsetChange(offset);
        },
        [onOffsetChange]
    );

    const handlePlaybackRateChange = useCallback(
        (playbackRate: number) => {
            lastNumberInputChangeTimestampRef.current = Date.now();
            onPlaybackRateChange(playbackRate);
        },
        [onPlaybackRateChange]
    );

    useEffect(() => {
        const remove = clock.onEvent('settime', () => forceUpdate());
        return remove;
    }, [clock, forceUpdate]);

    useEffect(() => {
        if (!show || !playing) {
            return;
        }

        const interval = setInterval(() => forceUpdate(), 100);
        return () => clearInterval(interval);
    }, [show, playing, forceUpdate]);

    const handleAudioTrackSelectorClosed = useCallback(() => {
        setAudioTrackSelectorAnchorEl(undefined);
        setAudioTrackSelectorOpen(false);
    }, []);

    const handleAudioTrackSelectorOpened = useCallback((e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
        setAudioTrackSelectorAnchorEl(e.currentTarget);
        setAudioTrackSelectorOpen(true);
    }, []);

    const handleAudioTrackSelected = useCallback(
        (id: string) => {
            onAudioTrackSelected(id);
            setAudioTrackSelectorAnchorEl(undefined);
            setAudioTrackSelectorOpen(false);
        },
        [onAudioTrackSelected]
    );

    const handleTabSelectorClosed = useCallback(() => {
        setTabSelectorAnchorEl(undefined);
        setTabSelectorOpen(false);
    }, []);

    const handleTabSelectorOpened = useCallback((e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
        setTabSelectorAnchorEl(e.currentTarget);
        setTabSelectorOpen(true);
    }, []);

    const handleTabSelected = useCallback(
        (tab: VideoTabModel) => {
            onTabSelected?.(tab);
            setTabSelectorAnchorEl(undefined);
            setTabSelectorOpen(false);
        },
        [onTabSelected]
    );

    const handlePlayModeSelectorClosed = useCallback(() => {
        setPlayModeSelectorAnchorEl(undefined);
        setPlayModeSelectorOpen(false);
    }, []);

    const handlePlayModeSelectorClicked = useCallback((e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
        setPlayModeSelectorAnchorEl(e.currentTarget);
        setPlayModeSelectorOpen(true);
    }, []);

    const handlePlayModeSelected = useCallback(
        (playMode: PlayMode) => {
            onPlayMode?.(playMode);
        },
        [onPlayMode]
    );

    const handleVolumeMouseOut = useCallback(() => setShowVolumeBar(false), []);
    const handleVolumeMouseOver = useCallback(() => setShowVolumeBar(true), []);

    const handleVolumeChange = useCallback(
        (_: Event, value: number | number[]) => {
            if (typeof value !== 'number') {
                return;
            }

            setVolume(value);
            onVolumeChange?.(value / 100);
        },
        [onVolumeChange]
    );

    const handleVolumeChangeCommitted = useCallback(
        (_: Event | React.SyntheticEvent, value: number | number[]) => {
            if (typeof value !== 'number') {
                return;
            }

            if (value > 0) {
                setLastCommittedVolume(value);
            }

            playbackPreferences.volume = value;
        },
        [playbackPreferences]
    );

    const handleVolumeToggle = useCallback(() => {
        setVolume((volume) => {
            const newVolume = volume > 0 ? 0 : lastCommittedVolume;
            onVolumeChange?.(newVolume / 100);
            return newVolume;
        });
    }, [onVolumeChange, lastCommittedVolume]);

    const handleSubtitleAlignment = useCallback(() => {
        if (!subtitleAlignmentEnabled || subtitleAlignment === undefined || onSubtitleAlignment === undefined) {
            return;
        }

        const newAlignment = subtitleAlignment === 'top' ? 'bottom' : 'top';
        onSubtitleAlignment(newAlignment);
    }, [subtitleAlignment, subtitleAlignmentEnabled, onSubtitleAlignment]);

    const progress = clock.progress({ durationMs: length });
    const effectiveTopSafeArea = topSafeAreaEnabled ?? theaterModeEnabled;
    const topPadding = effectiveTopSafeArea ? iosStatusBarClearanceTop : undefined;
    const bottomPadding = !bottomSafeAreaEnabled
        ? 0
        : isMobile
          ? 'calc(env(safe-area-inset-bottom) * 0.35)'
          : 'env(safe-area-inset-bottom)';
    let subtitlePlayerToggleIcon: React.ReactNode;
    if (subtitlePlayerStacked) {
        subtitlePlayerToggleIcon = subtitlePlayerHidden ? <ArrowUpwardIcon /> : <ArrowDownwardIcon />;
    } else {
        subtitlePlayerToggleIcon = subtitlePlayerHidden ? <ArrowBackIcon /> : <ArrowForwardIcon />;
    }

    return (
        <React.Fragment>
            <Fade in={show} timeout={200}>
                <Grid
                    container
                    style={{
                        position: 'absolute',
                        top: 0,
                        zIndex: 10,
                        pointerEvents: 'none',
                        paddingTop: topPadding,
                        paddingLeft: 'env(safe-area-inset-left)',
                        paddingRight: 'env(safe-area-inset-right)',
                    }}
                >
                    {onLoadFiles && (
                        <Grid item>
                            <IconButton
                                color="inherit"
                                className={classes.topButton}
                                onClick={onLoadFiles}
                                onMouseOver={handleMouseOver}
                                onMouseOut={handleMouseOut}
                            >
                                <FolderIcon />
                            </IconButton>
                        </Grid>
                    )}
                    <Grid item style={{ flexGrow: 1 }} />
                    <Grid item>
                        {theaterModeToggleEnabled && (
                            <Tooltip title={t('controls.toggleTheaterMode')}>
                                <IconButton
                                    color="inherit"
                                    className={theaterModeEnabled ? classes.topButton : classes.inactiveTopButton}
                                    onClick={onTheaterModeToggle}
                                    onMouseOver={handleMouseOver}
                                    onMouseOut={handleMouseOut}
                                >
                                    <AspectRatioIcon />
                                </IconButton>
                            </Tooltip>
                        )}
                        {fullscreenEnabled && (
                            <Tooltip title={t('controls.toggleFullscreen')}>
                                <IconButton color="inherit" className={classes.topButton} onClick={onFullscreenToggle}>
                                    {fullscreen ? (
                                        <FullscreenExitIcon className={classes.topButton} />
                                    ) : (
                                        <FullscreenIcon className={classes.topButton} />
                                    )}
                                </IconButton>
                            </Tooltip>
                        )}
                        {hideSubtitlePlayerToggleEnabled && (
                            <Tooltip
                                title={
                                    subtitlePlayerHidden
                                        ? t('controls.showSubtitlePlayer')
                                        : t('controls.hideSubtitlePlayer')
                                }
                            >
                                <IconButton
                                    color="inherit"
                                    className={classes.topButton}
                                    onClick={onHideSubtitlePlayerToggle}
                                    onMouseOver={handleMouseOver}
                                    onMouseOut={handleMouseOut}
                                >
                                    {subtitlePlayerToggleIcon}
                                </IconButton>
                            </Tooltip>
                        )}
                    </Grid>
                </Grid>
            </Fade>
            <div
                ref={containerRef}
                className={classes.container}
                onMouseOver={handleMouseOver}
                onMouseOut={handleMouseOut}
            >
                <Fade in={show} timeout={200}>
                    <div className={classes.subContainer} style={{ paddingBottom: bottomPadding }}>
                        <ProgressBar
                            onSeekPreview={onSeekPreview}
                            onSeek={handleSeek}
                            value={progress * 100}
                            bufferedMs={bufferedMs}
                            length={length}
                            videoHeight={videoHeight}
                            videoWidth={videoWidth}
                            previewEnabled={previewEnabled}
                            timestampPreviewEnabled={timestampPreviewEnabled}
                        />
                        {!hideToolbar && (
                            <Grid container className={classes.gridContainer} direction="row" wrap="nowrap">
                                <Grid item>
                                    <IconButton color="inherit" onClick={() => (playing ? onPause() : onPlay())}>
                                        {playing ? (
                                            <PauseIcon className={classes.button} />
                                        ) : (
                                            <PlayArrowIcon className={classes.button} />
                                        )}
                                    </IconButton>
                                </Grid>
                                {volumeEnabled && (
                                    <Grid
                                        item
                                        onMouseOver={handleVolumeMouseOver}
                                        onMouseOut={handleVolumeMouseOut}
                                        className={
                                            showVolumeBar
                                                ? classes.volumeInputContainerShown
                                                : classes.volumeInputContainerHidden
                                        }
                                    >
                                        <Grid container spacing={0} direction="row" wrap="nowrap">
                                            <Grid item>
                                                <IconButton color="inherit" onClick={handleVolumeToggle}>
                                                    {volume === 0 ? <VolumeOffIcon /> : <VolumeUpIcon />}
                                                </IconButton>
                                            </Grid>
                                            <Grid
                                                item
                                                style={{
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    justifyContent: 'center',
                                                }}
                                            >
                                                <VolumeSlider
                                                    onChange={handleVolumeChange}
                                                    onChangeCommitted={handleVolumeChangeCommitted}
                                                    value={volume}
                                                    defaultValue={100}
                                                    classes={{
                                                        root: showVolumeBar
                                                            ? classes.volumeInputShown
                                                            : classes.volumeInputHidden,
                                                        thumb: showVolumeBar
                                                            ? classes.volumeInputThumbShown
                                                            : classes.volumeInputThumbHidden,
                                                    }}
                                                />
                                            </Grid>
                                        </Grid>
                                    </Grid>
                                )}
                                {Number.isFinite(length) && (
                                    <Grid item style={{ marginLeft: 10 }}>
                                        <TimeDisplay
                                            currentMilliseconds={progress * length}
                                            totalMilliseconds={displayLength || length}
                                        />
                                    </Grid>
                                )}
                                {offsetEnabled && !showVolumeBar && !isReallySmallScreen && (
                                    <Tooltip title={t('controls.subtitleOffset')}>
                                        <Grid item style={{ marginLeft: 10 }}>
                                            <SubtitleOffsetInput
                                                inputRef={offsetInputRef}
                                                offset={offset}
                                                onOffset={handleOffsetChange}
                                                disableKeyEvents={disableKeyEvents}
                                            />
                                        </Grid>
                                    </Tooltip>
                                )}
                                {playbackRateEnabled && !showVolumeBar && !isReallySmallScreen && (
                                    <Grid item style={{ marginLeft: 10 }}>
                                        <Tooltip title={t('controls.playbackRate')}>
                                            <PlaybackRateInput
                                                inputRef={playbackRateInputRef}
                                                playbackRate={playbackRate}
                                                onPlaybackRate={handlePlaybackRateChange}
                                            />
                                        </Tooltip>
                                    </Grid>
                                )}
                                <Grid item style={{ flexGrow: 1 }}></Grid>
                                <ResponsiveButtonGroup>
                                    {subtitleAlignmentEnabled && subtitleAlignment !== undefined && (
                                        <Tooltip title={t('controls.subtitleAlignment')}>
                                            <IconButton color="inherit" onClick={handleSubtitleAlignment}>
                                                {subtitleAlignment === 'top' ? (
                                                    <VerticalAlignTopIcon />
                                                ) : (
                                                    <VerticalAlignBottomIcon />
                                                )}
                                            </IconButton>
                                        </Tooltip>
                                    )}
                                    {subtitlesToggle && (
                                        <Tooltip title={t('controls.toggleSubtitles')}>
                                            <IconButton color="inherit" onClick={onSubtitlesToggle}>
                                                <SubtitlesIcon
                                                    className={
                                                        subtitlesEnabled ? classes.button : classes.inactiveButton
                                                    }
                                                />
                                            </IconButton>
                                        </Tooltip>
                                    )}
                                    {audioTracks && audioTracks.length > 1 && (
                                        <Tooltip title={t('controls.selectAudioTrack')}>
                                            <IconButton color="inherit" onClick={handleAudioTrackSelectorOpened}>
                                                <QueueMusicIcon className={classes.button} />
                                            </IconButton>
                                        </Tooltip>
                                    )}
                                    {onLoadSubtitles && (
                                        <Tooltip title={t('action.loadSubtitles')}>
                                            <IconButton
                                                color="inherit"
                                                onClick={onLoadSubtitles}
                                                onMouseOver={handleMouseOver}
                                                onMouseOut={handleMouseOut}
                                            >
                                                <LoadSubtitlesIcon />
                                            </IconButton>
                                        </Tooltip>
                                    )}
                                    {tabs && tabs.length > 0 && (
                                        <Tooltip title={t('controls.selectVideoElement')}>
                                            <IconButton color="inherit" onClick={handleTabSelectorOpened}>
                                                {selectedTab && selectedTab.faviconUrl ? (
                                                    <img style={{ maxWidth: 24 }} src={selectedTab.faviconUrl} />
                                                ) : (
                                                    <VideocamIcon className={classes.button} />
                                                )}
                                            </IconButton>
                                        </Tooltip>
                                    )}
                                    {playModeSelectorAvailable && (
                                        <PlaybackModeButton
                                            color="inherit"
                                            className={classes.button}
                                            onClick={handlePlayModeSelectorClicked}
                                            aria-expanded={playModeSelectorOpen && show}
                                            recipes={onRecipeSelect ? recipes : undefined}
                                            activeRecipeId={activeRecipeId}
                                        />
                                    )}
                                    {popOutEnabled && (
                                        <Tooltip title={popOut ? t('controls.popIn') : t('controls.popOut')}>
                                            <IconButton color="inherit" onClick={onPopOutToggle}>
                                                <OpenInNewIcon
                                                    className={classes.button}
                                                    style={popOut ? { transform: 'rotateX(180deg)' } : {}}
                                                />
                                            </IconButton>
                                        </Tooltip>
                                    )}
                                    {onBlurOverlayToggle && (
                                        <Tooltip
                                            title={
                                                blurOverlayEnabled
                                                    ? t('controls.hideBlurOverlay')
                                                    : t('controls.showBlurOverlay')
                                            }
                                        >
                                            <IconButton color="inherit" onClick={onBlurOverlayToggle}>
                                                {blurOverlayEnabled ? (
                                                    <BlurOnIcon className={classes.button} />
                                                ) : (
                                                    <BlurOffIcon className={classes.inactiveButton} />
                                                )}
                                            </IconButton>
                                        </Tooltip>
                                    )}
                                </ResponsiveButtonGroup>
                            </Grid>
                        )}
                    </div>
                </Fade>
                <TabSelector
                    open={tabSelectorOpen && show}
                    anchorEl={tabSelectorAnchorEl}
                    tabs={tabs}
                    selectedTab={selectedTab}
                    onClose={handleTabSelectorClosed}
                    onTabSelected={handleTabSelected}
                />
                <AudioTrackSelector
                    open={audioTrackSelectorOpen && show}
                    anchorEl={audioTrackSelectorAnchorEl}
                    audioTracks={audioTracks}
                    selectedAudioTrack={selectedAudioTrack}
                    onClose={handleAudioTrackSelectorClosed}
                    onAudioTrackSelected={handleAudioTrackSelected}
                />
                <PlayModeSelector
                    open={playModeSelectorOpen && show && playModeSelectorAvailable}
                    anchorEl={playModeSelectorAnchorEl}
                    selectedPlayModes={playModes || new Set()}
                    onClose={handlePlayModeSelectorClosed}
                    onPlayMode={handlePlayModeSelected}
                    listStyle={{ flexDirection: 'column' }}
                    recipes={recipes}
                    activeRecipeId={activeRecipeId}
                    onRecipeSelect={onRecipeSelect}
                    playModesEnabled={!!playModeEnabled}
                />
            </div>
        </React.Fragment>
    );
}
