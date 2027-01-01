import { displaySubtitleSnapshot, SubtitleStream, subtitleKey } from '@project/common/subtitle-reader/subtitle-stream';
import { canMineWithAudio, usesConvertedAudio } from '@project/common/audio-transcode';
import { registerFfmpegMediaSource } from '@project/common/media-stream/ffmpeg-media-source';
import { webmOpusMimeType } from '@project/common/audio-transcode/webm-audio';
import type { AudioTranscodeHost } from '@project/common/audio-transcode';
import type { VideoRemuxHost } from '@project/common/video-remux';
import { getExtension } from '@project/common/media-sources';
import { combinedBufferedRange } from '@project/common/playback/media/media';
import type { MediaBufferPlanQuery, MediaTimeRange } from '@project/common/playback/media/media';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isIOS, isMobile } from 'react-device-detect';
import { makeStyles } from '@mui/styles';
import { useWindowSize } from '@project/common/ui/hooks/use-window-size';
import { PostMineAction, PlayMode, PostMinePlayback } from '@project/common/model';
import type { ForceCaptureKind } from '@project/common/external-commands/commands';
import type {
    FileModel,
    SubtitleModel,
    AudioTrackModel,
    OffscreenDomCache,
    CardTextFieldValues,
    ControlType,
    IndexedSubtitleModel,
    PlaybackState,
    RemuxedVideoPayload,
} from '@project/common';

import {
    settingsWithActiveRecipe,
    changeForTextSubtitleSetting,
    subtitlesWidthCssValue,
    textSubtitleSettingsForTrack,
    PauseOnHoverMode,
    allTextSubtitleSettings,
    TokenState,
    ApplyStrategy,
    SubtitleVisibility,
} from '@project/common/settings';
import type {
    MiscSettings,
    SubtitleSettings,
    AnkiSettings,
    AsbplayerSettings,
    SubtitleAlignment,
    DictionaryTrack,
    SettingsProvider,
    TokenStatus,
} from '@project/common/settings';

import {
    adjacentSubtitle,
    arrayEquals,
    autoCopySubtitleText,
    copySubtitleText,
    enabledSubtitlesInDisplayOrder,
    seekWithNudge,
    setsEqual,
    surroundingSubtitles,
    mockSurroundingSubtitles,
    surroundingSubtitlesAroundInterval,
    ensureStoragePersisted,
    subtitleTimestampWithDelay,
    errorMessageFromVideo,
    formatAsSignedMs,
    imageSubtitleHtml,
    mapSubtitlesForDisplay,
    timeDurationDisplay,
} from '@project/common/util';
import {
    formatPlaybackModeNotifications,
    playbackModeNotificationJoin,
} from '@project/common/playback/controllers/playback-mode-controller';
import PlaybackEngine, {
    formatRecipeNotification,
    formatRecipeSettingLockedNotification,
} from '@project/common/playback/playback-engine';
import type {
    PlaybackModeNotificationFormatOptions,
    PlayModeTransition,
} from '@project/common/playback/controllers/playback-mode-controller';

import { asbTrace } from '@project/common/log';
import {
    mergeSubtitleAnnotations,
    renderRichTextOntoSubtitles,
    ASB_SUBTITLE_COPY_CUE_ATTRIBUTE,
    ASB_SUBTITLE_INDEX_ATTRIBUTE,
    ASB_SUBTITLE_KEY_ATTRIBUTE,
    ASB_PLAYBACK_PAUSED_CLASS,
    ASB_TOKEN_CONTAINER_CLASS,
    subtitleDomKey,
} from '@project/common/annotations';
import { HoveredToken } from '@project/common/annotations/dom-hovered-token';
import { showTokenCollectionFeedback } from '@project/common/annotations/dom-token-feedback';
import { bindNativeTokenSelection, clearTouchHoverInRoot } from '@project/common/annotations/dom-native-selection';
import type { TokenJumpMatch } from '@project/common/annotations/token-navigation';
import Clock from '@project/common/playback/media/clock';

import VideoFrameTimingDriver from '@project/common/playback/media/video-frame-timing-driver';
import Controls from '@project/common/app/ui/components/Controls';
import type { Point } from '@project/common/app/ui/components/Controls';

import PlayerChannel from '@project/common/app/services/player-channel';
import type ChromeExtension from '@project/common/app/services/chrome-extension';
import Alert, { AlertStack } from '@project/common/app/ui/components/Alert';
import MuiAlert from '@mui/material/Alert';
import type { AlertNotification } from '@project/common/app/ui/components/Alert';
import { useMediaSourceWindow } from '@project/common/app/ui/hooks/use-media-source-window';
import { useVideoLoadNotifications } from '@project/common/app/ui/hooks/use-video-load-notifications';
import type { TranscodedAudioPayload } from '@project/common/protocol/message';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import FastForwardIcon from '@mui/icons-material/FastForward';
import FastRewindIcon from '@mui/icons-material/FastRewind';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import { useSubtitleDomCache } from '@project/common/app/ui/hooks/use-subtitle-dom-cache';
import { useAppKeyBinder } from '@project/common/app/ui/hooks/use-app-key-binder';
import { useVideoMediaSession } from '@project/common/app/ui/hooks/use-video-media-session';
import { useRecipeKeyBindings } from '@project/common/ui/hooks/use-recipe-key-bindings';
import { useDoubleTapSeek } from '@project/common/app/ui/hooks/use-double-tap-seek';
import { useSwipe } from '@project/common/app/ui/hooks/use-swipe';
import type { Direction } from '@project/common/app/ui/hooks/use-swipe';

import '@project/common/ui/components/subtitles.css';
import i18n from 'i18next';
import type { TFunction } from 'i18next';

import { useTranslation } from 'react-i18next';
import { usePlaybackPreferences } from '@project/common/app/ui/hooks/use-playback-preferences';
import type { MiningContext } from '@project/common/app/services/mining-context';
import { useResumePlaybackSnackbar } from '@project/common/app/ui/hooks/use-resume-playback-snackbar';
import { useStableDictionaryTracks, useSubtitleStyles } from '@project/common/app/ui/hooks/use-subtitle-styles';
import { useTokenSelection } from '@project/common/app/ui/hooks/use-token-selection';
import { useFullscreen } from '@project/common/app/ui/hooks/use-fullscreen';
import { isVideoInPictureInPicture, usePictureInPicture } from '@project/common/app/ui/hooks/use-picture-in-picture';
import MobileVideoOverlay from '@project/common/ui/components/MobileVideoOverlay';
import { useTouchSelectedToken } from '@project/common/app/ui/hooks/use-touch-selected-token';
import BlurOverlay from '@project/common/app/ui/components/BlurOverlay';
import { iosStatusBarClearanceTop } from '@project/common/ui/components/PanelDialog';
import { CachedLocalStorage } from '@project/common/util/cached-local-storage';
import useLastScrollableControlType from '@project/common/ui/hooks/use-last-scrollable-control-type';
import type { Theme } from '@mui/material/styles';

const overlayContainerHeight = 48;
const bottomControlsSubtitleGapPx = 4;

const formatDoubleTapSeekDelta = (deltaMs: number): string => {
    const roundedSeconds = Math.round(Math.abs(deltaMs) / 100) / 10;
    return `${deltaMs < 0 ? '-' : '+'}${roundedSeconds}s`;
};
interface ExperimentalHTMLVideoElement extends HTMLVideoElement {
    readonly audioTracks: any;
}

interface VideoPlayerStyleProps {
    topSafeAreaEnabled: boolean;
    compactMobileOverlay: boolean;
    mobileOverlayAsymmetryOffset: number;
}

const useStyles = makeStyles<Theme, VideoPlayerStyleProps>(() => ({
    root: {
        position: 'relative',
        backgroundColor: 'black',
        height: '100dvh',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        touchAction: 'manipulation',
    },
    video: {
        margin: 'auto',
    },
    cursorHidden: {
        cursor: 'none',
    },
    // The browser draws a picture-in-picture notice in the inline video, which would sit under the controls.
    inPictureInPicture: {
        opacity: 0,
    },
    mobileOverlay: ({ topSafeAreaEnabled, compactMobileOverlay, mobileOverlayAsymmetryOffset }) => ({
        position: 'absolute',
        zIndex: 10,
        top: topSafeAreaEnabled ? iosStatusBarClearanceTop : 0,
        marginRight: mobileOverlayAsymmetryOffset,
        ...(compactMobileOverlay
            ? {
                  '& .MuiIconButton-root': {
                      paddingLeft: 5,
                      paddingRight: 5,
                  },
              }
            : {}),
    }),
    doubleTapSeekIndicator: {
        position: 'absolute',
        top: '50%',
        transform: 'translateY(-50%)',
        zIndex: 10,
        pointerEvents: 'none',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        color: '#fff',
        backgroundColor: 'rgba(0, 0, 0, 0.55)',
        borderRadius: 24,
        padding: '10px 18px',
        fontSize: 16,
        fontWeight: 600,
        userSelect: 'none',
    },
    doubleTapSeekLeft: {
        left: '10%',
    },
    doubleTapSeekRight: {
        right: '10%',
    },
    iosPlayOverlayButton: {
        position: 'absolute',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        zIndex: 10,
        color: '#fff',
        backgroundColor: 'rgba(0, 0, 0, 0.55)',
        padding: 16,
        '&:hover': {
            backgroundColor: 'rgba(0, 0, 0, 0.72)',
        },
    },
}));

function notifyReady(
    element: ExperimentalHTMLVideoElement,
    playerChannel: PlayerChannel,
    setAudioTracks: React.Dispatch<React.SetStateAction<AudioTrackModel[] | undefined>>,
    setSelectedAudioTrack: React.Dispatch<React.SetStateAction<string | undefined>>
) {
    if (window.outerWidth && element.videoWidth > 0 && element.videoHeight > 0) {
        const availWidth = window.screen.availWidth - (window.outerWidth - window.innerWidth);
        const availHeight = window.screen.availHeight - (window.outerHeight - window.innerHeight);
        const resizeRatio = Math.min(1, Math.min(availWidth / element.videoWidth, availHeight / element.videoHeight));

        window.resizeTo(
            resizeRatio * element.videoWidth + (window.outerWidth - window.innerWidth),
            resizeRatio * element.videoHeight + (window.outerHeight - window.innerHeight)
        );
    }

    let tracks: AudioTrackModel[] | undefined;
    let selectedTrack: string | undefined;

    if (element.audioTracks) {
        tracks = [];

        for (const t of element.audioTracks) {
            tracks.push({
                id: t.id,
                label: t.label,
                language: t.language,
            });

            if (t.enabled) {
                selectedTrack = t.id;
            }
        }
    } else {
        tracks = undefined;
        selectedTrack = undefined;
    }

    setAudioTracks(tracks);
    setSelectedAudioTrack(selectedTrack);
    asbTrace('playback/video-player', 'Video media is ready', {
        durationMs: element.duration * 1000,
        currentTimeMs: element.currentTime * 1000,
        paused: element.paused,
        playbackRate: element.playbackRate,
        readyState: element.readyState,
        videoWidth: element.videoWidth,
        videoHeight: element.videoHeight,
        audioTrackCount: tracks?.length ?? 0,
        hasSelectedAudioTrack: selectedTrack !== undefined,
    });
    playerChannel.ready(
        element.duration,
        element.paused,
        element.playbackRate,
        tracks,
        selectedTrack,
        element.videoWidth > 0 ? element.videoWidth : undefined,
        element.videoHeight > 0 ? element.videoHeight : undefined
    );
}

const showingSubtitleHtml = (
    subtitle: IndexedSubtitleModel,
    subtitleStyles: string,
    subtitleClasses: string,
    imageBasedSubtitleScaleFactor: number,
    dictionaryTracks: DictionaryTrack[],
    adaptiveWordVisibilityEnabled: boolean
) => {
    if (subtitle.textImage) {
        return imageSubtitleHtml(subtitle.textImage, {
            scale: imageBasedSubtitleScaleFactor,
            track: subtitle.track,
            className: subtitleClasses,
        });
    }
    const allSubtitleClasses = subtitleClasses ? `${subtitleClasses} asbplayer-subtitles` : 'asbplayer-subtitles';
    const rendered = renderRichTextOntoSubtitles([subtitle], 'video', dictionaryTracks, {
        adaptiveWordVisibilityEnabled,
    })?.get(subtitle.index);
    return `<span class="${allSubtitleClasses}" style="${subtitleStyles}" data-track="${subtitle.track}" ${ASB_SUBTITLE_INDEX_ATTRIBUTE}="${subtitle.index}" ${ASB_SUBTITLE_KEY_ATTRIBUTE}="${subtitleDomKey(subtitle)}" ${ASB_SUBTITLE_COPY_CUE_ATTRIBUTE}>${rendered?.richText ?? subtitle.text}</span>`;
};

interface CachedShowingSubtitleProps {
    subtitle: IndexedSubtitleModel;
    visible: boolean;
    domCache: OffscreenDomCache;
    renderHtml: (subtitle: IndexedSubtitleModel) => string;
    className?: string;
    onMouseOver: React.MouseEventHandler<HTMLDivElement>;
    onMouseOut: React.MouseEventHandler<HTMLDivElement>;
}

const CachedShowingSubtitle = React.memo(function CachedShowingSubtitle({
    subtitle,
    visible,
    domCache,
    renderHtml,
    className,
    onMouseOver,
    onMouseOut,
}: CachedShowingSubtitleProps) {
    const currentSubtitle = useRef(subtitle);
    currentSubtitle.current = subtitle;
    const key = subtitleKey(subtitle);
    const attach = useCallback(
        (element: HTMLDivElement | null) => {
            if (!element) return;
            while (element.firstChild) {
                const child = element.lastChild! as HTMLElement;
                clearTouchHoverInRoot(child);
                domCache.return(child);
            }
            element.appendChild(domCache.get(key, () => renderHtml(currentSubtitle.current)));
        },
        [domCache, key, renderHtml]
    );
    return (
        <div
            className={className ? className : ''}
            aria-hidden={!visible}
            style={visible ? { pointerEvents: 'auto' } : { visibility: 'hidden', pointerEvents: 'none' }}
            onMouseOver={onMouseOver}
            onMouseOut={onMouseOut}
            ref={attach}
        />
    );
});

const useSubtitleContainerStyles = makeStyles(() => ({
    subtitleContainer: {
        position: 'absolute',
        zIndex: 6,
        maxWidth: '100%',
        paddingLeft: 20,
        paddingRight: 20,
        textAlign: 'center',
        whiteSpace: 'normal',
        lineHeight: 'inherit',
    },
}));

interface SubtitleContainerProps {
    subtitleSettings: SubtitleSettings;
    alignment: SubtitleAlignment;
    subtitleZIndex: boolean;
    minOffset: number | string;
    children: React.ReactNode;
}

function SubtitleContainer({
    subtitleSettings,
    alignment,
    minOffset,
    children,
    subtitleZIndex,
}: SubtitleContainerProps) {
    const classes = useSubtitleContainerStyles();
    const width = subtitlesWidthCssValue(subtitleSettings);
    const configuredOffset =
        alignment === 'bottom' ? subtitleSettings.subtitlePositionOffset : subtitleSettings.topSubtitlePositionOffset;
    const offset =
        typeof minOffset === 'number'
            ? Math.max(configuredOffset, minOffset)
            : `max(${configuredOffset}px, ${minOffset})`;
    return (
        <div
            className={classes.subtitleContainer}
            style={{
                [alignment]: offset,
                transition: `${alignment} 200ms cubic-bezier(0.4, 0, 0.2, 1)`,
                ...(width === undefined ? {} : { width }),
                zIndex: subtitleZIndex ? 12 : 0,
                pointerEvents: 'none',
            }}
        >
            {children}
        </div>
    );
}

export interface SeekRequest {
    timestamp: number;
}

export interface VideoPlayerAnkiDialogRequest {
    readonly file: FileModel;
    readonly subtitle: SubtitleModel;
    readonly surroundingSubtitles: SubtitleModel[];
    readonly cardTextFieldValues: CardTextFieldValues;
    readonly timestamp: number;
}

type PrimaryVideoSourceMode = 'remux' | 'transcoded-audio' | 'awaiting-replacement' | 'native';

interface Props {
    settings: AsbplayerSettings;
    settingsProvider: SettingsProvider;
    extension: ChromeExtension;
    supportsDictionaryPlayback: boolean;
    audioTranscodeHost: AudioTranscodeHost;
    videoRemuxHost: VideoRemuxHost;
    videoFile: string;
    artworkUrl: string;
    channel: string;
    popOut: boolean;
    replaceMediaSource: boolean;
    miningContext: MiningContext;
    ankiDialogOpen: boolean;
    seekRequest?: SeekRequest;
    onAnkiDialogRequest: (request: VideoPlayerAnkiDialogRequest) => void;
    onSettingsChanged: (settings: Partial<AsbplayerSettings>) => void;
    profile?: string;
    onAnkiDialogRewind: () => void;
    onError: (error: string) => void;
}

interface MinedRecord {
    videoFileUrl: string;
    videoFileName: string;
    selectedAudioTrack: string | undefined;
    playbackRate: number;
    subtitle: SubtitleModel;
    surroundingSubtitles: SubtitleModel[];
    timestamp: number;
}

const allSubtitleAlignments = (subtitleSettings: SubtitleSettings) => {
    return allTextSubtitleSettings(subtitleSettings).map((s) => s.subtitleAlignment);
};

const lastControlTypeKey = 'lastScrollableControlType';
const storage = new CachedLocalStorage();

const fetchLastControlType = async (): Promise<ControlType | undefined> => {
    const val = storage.get(lastControlTypeKey);

    if (val == null) {
        return undefined;
    }

    return parseInt(val);
};

const saveLastControlType = async (controlType: ControlType): Promise<void> => {
    storage.set(lastControlTypeKey, String(controlType));
};

export default function VideoPlayer({
    settings,
    settingsProvider,
    extension,
    supportsDictionaryPlayback,
    audioTranscodeHost,
    videoRemuxHost,
    videoFile,
    artworkUrl,
    channel,
    popOut,
    replaceMediaSource,
    miningContext,
    ankiDialogOpen,
    seekRequest,
    onAnkiDialogRequest,
    onError,
    onAnkiDialogRewind,
    onSettingsChanged,
    profile,
}: Props) {
    const { t } = useTranslation();
    const poppingInRef = useRef<boolean>(undefined);
    const onSettingsChangedRef = useRef(onSettingsChanged);
    onSettingsChangedRef.current = onSettingsChanged;
    const videoRef = useRef<ExperimentalHTMLVideoElement>(undefined);
    const [firstFrameLoaded, setFirstFrameLoaded] = useState(false);
    const firstFrameLoadedRef = useRef(false);
    const canSeek = useCallback(() => !isIOS || firstFrameLoadedRef.current, []);
    const [video, setVideo] = useState<ExperimentalHTMLVideoElement>();
    const playbackEngineRef = useRef<PlaybackEngine<IndexedSubtitleModel>>(undefined);
    const profileRef = useRef(profile);
    const hiddenVideoRef = useRef<HTMLVideoElement | null>(null); // seek preview thumbnail
    const [hiddenVideoReady, setHiddenVideoReady] = useState(false);
    const [transcodedAudio, setTranscodedAudio] = useState<TranscodedAudioPayload>({
        required: false,
        state: 'idle',
    });
    const transcodedAudioRef = useRef(transcodedAudio);
    transcodedAudioRef.current = transcodedAudio;
    const [audioBufferedRange, setAudioBufferedRange] = useState<MediaTimeRange>();
    const [videoBufferedRange, setVideoBufferedRange] = useState<MediaTimeRange>();
    const hasSentMediaBufferedRef = useRef(false);
    const [externalAudio, setExternalAudio] = useState<HTMLAudioElement | null>(null);
    const externalAudioRefCallback = useCallback((element: HTMLAudioElement | null) => {
        setExternalAudio(element);
    }, []);
    const [windowWidth, windowHeight] = useWindowSize(true);
    if (videoRef.current) {
        videoRef.current.width = windowWidth;
        videoRef.current.height = windowHeight;
    }
    const playerChannel = useMemo(() => {
        asbTrace('playback/video-player', 'Creating player channel');
        return new PlayerChannel(channel);
    }, [channel]);
    const getBufferPlan = useCallback(
        (currentTimeMs: number, query: MediaBufferPlanQuery) =>
            playbackEngineRef.current?.bufferPlan(currentTimeMs, query),
        []
    );
    const [remuxedVideo, setRemuxedVideo] = useState<RemuxedVideoPayload>({ state: 'idle' });
    const remuxedVideoRef = useRef(remuxedVideo);
    remuxedVideoRef.current = remuxedVideo;
    let primaryVideoSourceMode: PrimaryVideoSourceMode;
    if (remuxedVideo.state === 'on-demand') primaryVideoSourceMode = 'remux';
    else if (transcodedAudio.replacesMediaSource) primaryVideoSourceMode = 'transcoded-audio';
    else if (replaceMediaSource) primaryVideoSourceMode = 'awaiting-replacement';
    else primaryVideoSourceMode = 'native';
    const primaryTranscodedAudio = primaryVideoSourceMode === 'transcoded-audio';
    const externalAudioInUse = usesConvertedAudio(transcodedAudio.state) && !primaryTranscodedAudio;
    const replacedVideoSource = primaryVideoSourceMode !== 'native';
    const videoStreamRequest = useMemo(
        () =>
            remuxedVideo.state === 'on-demand'
                ? {
                      id: remuxedVideo.remuxId,
                      mimeType: remuxedVideo.mimeType,
                      open: (signal: AbortSignal) =>
                          videoRemuxHost.openVideoRemux({
                              file: remuxedVideo.source.file,
                              trackIndex: remuxedVideo.trackIndex,
                              signal,
                          }),
                  }
                : undefined,
        [remuxedVideo, videoRemuxHost]
    );
    const handleVideoStreamError = useCallback(
        (remuxId: number) => playerChannel.videoRemuxFailed(remuxId),
        [playerChannel]
    );
    const remuxedVideoUrl = useMediaSourceWindow({
        request: videoStreamRequest,
        element: video,
        hostKey: videoRemuxHost,
        logCategory: 'video/remux',
        getBufferPlan,
        onBuffered: setVideoBufferedRange,
        onError: handleVideoStreamError,
    });
    const audioStreamRequest = useMemo(
        () =>
            transcodedAudio.state === 'on-demand'
                ? {
                      id: transcodedAudio.conversionId,
                      mimeType: webmOpusMimeType,
                      open: (signal: AbortSignal) =>
                          audioTranscodeHost.openAudioStream({
                              file: transcodedAudio.file,
                              trackIndex: transcodedAudio.trackIndex,
                              signal,
                          }),
                  }
                : undefined,
        [transcodedAudio, audioTranscodeHost]
    );
    const handleAudioStreamError = useCallback(
        (conversionId: number) => playerChannel.audioConversionFailed(conversionId),
        [playerChannel]
    );
    const audioFile = useMediaSourceWindow({
        request: audioStreamRequest,
        element: primaryTranscodedAudio ? video : externalAudio,
        hostKey: audioTranscodeHost,
        logCategory: 'audio/streaming',
        getBufferPlan,
        onBuffered: setAudioBufferedRange,
        onError: handleAudioStreamError,
    });
    const videoSrcByMode: Record<PrimaryVideoSourceMode, string | undefined> = {
        remux: remuxedVideoUrl,
        'transcoded-audio': audioFile,
        'awaiting-replacement': undefined,
        native: videoFile,
    };
    const videoSrc = videoSrcByMode[primaryVideoSourceMode];
    const activeBufferedRanges: (MediaTimeRange | undefined)[] = [];
    if (transcodedAudio.state === 'on-demand') activeBufferedRanges.push(audioBufferedRange);
    if (remuxedVideo.state === 'on-demand') activeBufferedRanges.push(videoBufferedRange);
    const bufferedRange = combinedBufferedRange(activeBufferedRanges);
    const bufferedStartMs = bufferedRange?.startMs;
    const bufferedEndMs = bufferedRange?.endMs;
    useEffect(() => {
        const range =
            bufferedStartMs !== undefined && bufferedEndMs !== undefined
                ? { startMs: bufferedStartMs, endMs: bufferedEndMs }
                : undefined;
        if (range || hasSentMediaBufferedRef.current) {
            hasSentMediaBufferedRef.current = Boolean(range);
            playerChannel.mediaBuffered(range);
        }
    }, [playerChannel, bufferedStartMs, bufferedEndMs]);
    const externalAudioState = {
        element: externalAudio,
        source: primaryTranscodedAudio ? undefined : audioFile,
        active: externalAudioInUse,
        onError: () => {
            if (transcodedAudio.state === 'on-demand') {
                playerChannel.audioConversionFailed(transcodedAudio.conversionId);
            }
        },
    };
    const externalAudioStateRef = useRef(externalAudioState);
    externalAudioStateRef.current = externalAudioState;
    useEffect(() => {
        if (!video) return;
        asbTrace('playback/video-player', 'Playback environment', {
            userAgent: navigator.userAgent,
            standalone: (navigator as Navigator & { standalone?: boolean }).standalone,
            inFrame: window !== window.top,
            isMobile,
            playsInline: video.playsInline,
            viewport: { width: window.innerWidth, height: window.innerHeight },
        });
    }, [video]);
    const [playerChannelSubscribed, setPlayerChannelSubscribed] = useState<boolean>(false);
    const { fullscreen, requestFullscreen, supported: fullscreenSupported } = useFullscreen();
    const [iosPlayOverlayDismissed, setIosPlayOverlayDismissed] = useState(false);
    const playing = () => !videoRef.current?.paused || false;
    const [lengthMs, setLengthMs] = useState<number>(0);
    const lengthMsRef = useRef(lengthMs);
    lengthMsRef.current = lengthMs;
    const [videoFileName, setVideoFileName] = useState<string>();
    const videoFileNameRef = useRef(videoFileName);
    videoFileNameRef.current = videoFileName;
    const [videoWidth, setVideoWidth] = useState<number>(); // width and height are original width and height from metadata
    const [videoHeight, setVideoHeight] = useState<number>();
    const showIosPlayOverlay = isIOS && !iosPlayOverlayDismissed && !firstFrameLoaded;
    const videoLoadNotifications = useVideoLoadNotifications({
        video,
        source: videoFile,
        conversion: transcodedAudio,
        remux: remuxedVideo,
        deferLoadDetection: showIosPlayOverlay,
    });
    const [offset, setOffset] = useState<number>(0);
    const offsetRef = useRef(offset);
    offsetRef.current = offset;
    const [audioTracks, setAudioTracks] = useState<AudioTrackModel[]>();
    const [selectedAudioTrack, setSelectedAudioTrack] = useState<string>();
    const [wasPlayingOnAnkiDialogRequest, setWasPlayingOnAnkiDialogRequest] = useState<boolean>(false);
    const [subtitles, setSubtitles] = useState<IndexedSubtitleModel[]>([]);
    const hasSubtitles = subtitles.length > 0;
    const subtitleStream = useRef(new SubtitleStream());
    const subtitlesRef = useRef(subtitles);
    const annotationSubtitlesRef = useRef<IndexedSubtitleModel[] | undefined>(undefined);
    subtitlesRef.current = subtitles;
    const [showSubtitles, setShowSubtitles] = useState<IndexedSubtitleModel[]>([]);
    const [invisibleSubtitles, setInvisibleSubtitles] = useState<IndexedSubtitleModel[]>([]);
    const [miscSettings, setMiscSettings] = useState<MiscSettings>(settings);
    const playbackSettings = useMemo(() => {
        const baseSettings = { ...settings, ...miscSettings };
        return hasSubtitles ? settingsWithActiveRecipe(baseSettings) : baseSettings;
    }, [settings, miscSettings, hasSubtitles]);
    const miscSettingsRef = useRef(miscSettings);
    miscSettingsRef.current = miscSettings;
    const [subtitleSettings, setSubtitleSettings] = useState<SubtitleSettings>(settings);
    const [ankiSettings, setAnkiSettings] = useState<AnkiSettings>(settings);
    const playbackPreferences = usePlaybackPreferences();
    const [displaySubtitles, setDisplaySubtitles] = useState(playbackPreferences.displaySubtitles);
    const [disabledSubtitleTracks, setDisabledSubtitleTracks] = useState<{ [index: number]: boolean }>({});
    const disabledSubtitleTracksRef = useRef(disabledSubtitleTracks);
    disabledSubtitleTracksRef.current = disabledSubtitleTracks;
    useEffect(() => {
        asbTrace('playback/video-player', 'Subtitle display state', { displaySubtitles, disabledSubtitleTracks });
    }, [displaySubtitles, disabledSubtitleTracks]);
    const [playModes, setPlayModes] = useState<Set<PlayMode>>(() => new Set([PlayMode.normal]));
    const synchronizePlaybackModes = useCallback(
        (modes: ReadonlySet<PlayMode>) => {
            const synchronizedModes = new Set(modes);
            setPlayModes(synchronizedModes);
            playerChannel.playModes(synchronizedModes);
        },
        [playerChannel]
    );
    const [subtitlePlayerHidden, setSubtitlePlayerHidden] = useState<boolean>(false);
    const [appBarHidden, setAppBarHidden] = useState<boolean>(playbackPreferences.theaterMode);
    const parentBody = parent?.document?.body;
    const stackedPortrait =
        isMobile && !popOut && !fullscreen && !!parentBody && parentBody.clientHeight > parentBody.clientWidth;
    // Player can hide the list for lack of width in the side-by-side layout.
    const notEnoughRoomForSubtitlePlayer =
        !stackedPortrait && !subtitlePlayerHidden && parentBody?.clientWidth === document.body.clientWidth;
    const hideSubtitlePlayerToggleEnabled =
        subtitles?.length > 0 && !popOut && !fullscreen && !notEnoughRoomForSubtitlePlayer;
    const stackedPortraitWithSubtitles = stackedPortrait && !subtitlePlayerHidden && hasSubtitles;
    const topSafeAreaEnabled = fullscreen || (appBarHidden && !stackedPortraitWithSubtitles);
    const bottomSafeAreaEnabled = !stackedPortraitWithSubtitles;
    // With every button shown, the overlay only fits between the top buttons from about 380px wide.
    const compactMobileOverlay = isMobile && windowWidth < 380;
    const theaterModeToggleEnabled = !popOut && !fullscreen;
    const leftTopButtonCount = theaterModeToggleEnabled ? 1 : 0;
    const rightTopButtonCount =
        (fullscreenSupported ? 1 : 0) + (hideSubtitlePlayerToggleEnabled && !stackedPortrait ? 1 : 0);
    // Centers the overlay between the top buttons rather than on the player, so it clears them on narrow screens.
    const mobileOverlayAsymmetryOffset = (rightTopButtonCount - leftTopButtonCount) * 40;
    const classes = useStyles({
        topSafeAreaEnabled,
        compactMobileOverlay,
        mobileOverlayAsymmetryOffset,
    });
    const [subtitleAlignments, setSubtitleAlignments] = useState<SubtitleAlignment[]>(
        allSubtitleAlignments(subtitleSettings)
    );
    const [, setBottomSubtitlePositionOffset] = useState<number>(subtitleSettings.subtitlePositionOffset);
    const [, setTopSubtitlePositionOffset] = useState<number>(subtitleSettings.topSubtitlePositionOffset);
    const showSubtitlesRef = useRef<IndexedSubtitleModel[]>([]);
    showSubtitlesRef.current = showSubtitles;
    const invisibleSubtitlesRef = useRef<IndexedSubtitleModel[]>([]);
    invisibleSubtitlesRef.current = invisibleSubtitles;
    const showingSubtitleIndexesRef = useRef<readonly number[]>([]);
    const invisibleSubtitleIndexesRef = useRef<readonly number[]>([]);
    const autoCopySubtitleIndexesRef = useRef<ReadonlySet<number>>(new Set());
    const playbackStateChangedRef = useRef<(state: PlaybackState) => void>(() => {});
    const clock = useMemo<Clock>(() => new Clock(() => performance.now()), []);
    const mousePositionRef = useRef<Point | undefined>(undefined);
    const [showCursor, setShowCursor] = useState<boolean>(isMobile);
    const lastMouseMovementTimestamp = useRef<number>(0);
    const containerRef = useRef<HTMLDivElement>(null);
    const tokenSelectionRef = useRef<ReturnType<typeof useTokenSelection>>(null);
    const [alert, setAlert] = useState<{ open: boolean; notifications: AlertNotification[] }>({
        open: false,
        notifications: [],
    });
    const [alertDisableAutoHide, setAlertDisableAutoHide] = useState<boolean>(false);
    const [pendingPlaybackPosition, setPendingPlaybackPosition] = useState<number>();
    const [resumeSubtitlesReady, setResumeSubtitlesReady] = useState(true);
    const [resumeBlocked, setResumeBlocked] = useState(false);
    const resumePlaybackSnackbar = useResumePlaybackSnackbar({
        position: pendingPlaybackPosition,
        audioReady: transcodedAudio.state !== 'pending',
        subtitlesReady: resumeSubtitlesReady,
        blocked: resumeBlocked || (isIOS && !firstFrameLoaded),
        onDismiss: () => playbackEngineRef.current?.dismissPlaybackPosition(),
    });
    const [lastMinedRecord, setLastMinedRecord] = useState<MinedRecord>();
    const [trackCount, setTrackCount] = useState<number>(0);
    const [, forceRender] = useState<any>();
    const [mineIntervalStartTimestamp, setMineIntervalStartTimestamp] = useState<number>();
    const [blurOverlayVisible, setBlurOverlayVisible] = useState<boolean>(false);
    const handleBlurOverlayToggle = useCallback(() => setBlurOverlayVisible((v) => !v), []);
    const [bottomControlsHeight, setBottomControlsHeight] = useState<number>(0);
    const thumbnailsRef = useRef<Map<number, string>>(new Map()); // cache thumbnails, in intervals of 5s
    const isGeneratingRef = useRef(false); // avoid subsequent calls to generate thumbnail while generating one

    useEffect(() => {
        setMiscSettings(settings);
        setSubtitleSettings(settings);
        setAnkiSettings(settings);
    }, [settings]);

    useEffect(() => {
        setSubtitleAlignments(allSubtitleAlignments(subtitleSettings));
        setBottomSubtitlePositionOffset(subtitleSettings.subtitlePositionOffset);
        setTopSubtitlePositionOffset(subtitleSettings.topSubtitlePositionOffset);
    }, [subtitleSettings]);

    const keyBinder = useAppKeyBinder(miscSettings.keyBindSet, extension);
    useRecipeKeyBindings(keyBinder, miscSettings, onSettingsChanged, false, subtitles);

    useEffect(() => {
        if (i18n.language !== miscSettings.language) {
            void i18n.changeLanguage(miscSettings.language);
        }
    }, [miscSettings]);

    const updatePlayerState = useCallback(() => {
        const video = videoRef.current;

        if (!video) {
            return;
        }

        if (video.paused) {
            playerChannel.pause(false);
        } else {
            playerChannel.play(false);
        }

        playerChannel.playbackRate(video.playbackRate, false);
        playerChannel.currentTime(video.currentTime, false);
        forceRender({});

        if (!video.paused) {
            isPausedDueToHoverRef.current = false;
        }
    }, [playerChannel]);

    const onErrorRef = useRef(onError);
    onErrorRef.current = onError;

    const pictureInPicture = usePictureInPicture(video);

    const notifyPlaybackRate = useCallback(
        (options: ReturnType<PlaybackEngine<IndexedSubtitleModel>['playbackRateChanged']>) => {
            if (!options?.notify) return;
            setAlert({
                open: true,
                notifications: [
                    {
                        key: options.notification.key,
                        message: {
                            locKey: options.notification.locKey,
                            replacements: options.notification.replacements,
                        },
                        severity: 'info',
                    },
                ],
            });
        },
        []
    );

    const updatePlaybackRate = useCallback(
        (playbackRate: number, notifyBlocked: boolean) => {
            const playbackEngine = playbackEngineRef.current;
            if (!playbackEngine) return;

            const result = playbackEngine.playbackRateChanged(playbackRate, { notifyBlocked });
            if (result === undefined) return;
            clock.rate = result.playbackRate;
            playerChannel.playbackRate(result.playbackRate, false);
            notifyPlaybackRate(result);
        },
        [clock, notifyPlaybackRate, playerChannel]
    );
    const synchronizePlaybackModesRef = useRef(synchronizePlaybackModes);
    synchronizePlaybackModesRef.current = synchronizePlaybackModes;

    const handlePlaybackModesChanged = useCallback(
        (transition: PlayModeTransition, options: PlaybackModeNotificationFormatOptions = {}): AlertNotification[] => {
            synchronizePlaybackModesRef.current(transition.modes);
            if (!transition.added.size && !transition.removed.size) return [];
            return formatPlaybackModeNotifications(transition, options).map(({ key, text }) => ({
                key,
                message: text,
                severity: 'info',
            }));
        },
        []
    );

    const handlePlaybackRateChanged = useCallback(
        (playbackRate: number) => updatePlaybackRate(playbackRate, false),
        [updatePlaybackRate]
    );
    const handleDurationChanged = useCallback(
        (durationMs: number) => {
            setLengthMs(durationMs);
            playerChannel.duration(durationMs / 1000);
            playbackEngineRef.current?.durationChanged(durationMs);
        },
        [playerChannel]
    );

    const videoRefCallback = useCallback(
        (element: HTMLVideoElement | null) => {
            if (!element) {
                asbTrace('playback/video-player', 'Detached video element');
                videoRef.current = undefined;
                firstFrameLoadedRef.current = false;
                setFirstFrameLoaded(false);
                setIosPlayOverlayDismissed(false);
                setVideo(undefined);
                setVideoWidth(undefined);
                setVideoHeight(undefined);
                return;
            }
            if (element === videoRef.current) return;

            const videoElement = element as ExperimentalHTMLVideoElement;
            asbTrace('playback/video-player', 'Attached video element', {
                readyState: videoElement.readyState,
                currentTimeMs: videoElement.currentTime * 1000,
                paused: videoElement.paused,
                videoWidth: videoElement.videoWidth,
                videoHeight: videoElement.videoHeight,
            });
            videoRef.current = videoElement;
            firstFrameLoadedRef.current = false;
            setFirstFrameLoaded(false);
            setIosPlayOverlayDismissed(false);
            setVideo(videoElement);
            clock.setTime(videoElement.currentTime * 1000, { paused: videoElement.paused });

            const markFirstFrameLoaded = () => {
                if (videoRef.current !== videoElement) return;
                if (!firstFrameLoadedRef.current) {
                    firstFrameLoadedRef.current = true;
                    setFirstFrameLoaded(true);
                }
                if (videoElement.videoWidth > 0 && videoElement.videoHeight > 0) {
                    setVideoWidth(videoElement.videoWidth);
                    setVideoHeight(videoElement.videoHeight);
                }
            };
            const handleLoadedData = () => {
                notifyReady(videoElement, playerChannel, setAudioTracks, setSelectedAudioTrack);
                markFirstFrameLoaded();
                if (isIOS) playerChannel.readyState(videoElement.readyState);
            };
            if (videoElement.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
                handleLoadedData();
            } else {
                videoElement.onloadeddata = handleLoadedData;
                videoElement.ondurationchange = () =>
                    notifyReady(videoElement, playerChannel, setAudioTracks, setSelectedAudioTrack);
            }

            videoElement.oncanplay = () => {
                asbTrace('playback/video-player', 'Video became playable', {
                    readyState: videoElement.readyState,
                    currentTimeMs: videoElement.currentTime * 1000,
                });
                if (isIOS) markFirstFrameLoaded();
                playerChannel.readyState(HTMLMediaElement.HAVE_ENOUGH_DATA);
                clock.setTime(videoElement.currentTime * 1000, { paused: videoElement.paused });
            };

            if (isMobile) videoElement.volume = 1; // Force volume to 1 on mobile - users can control device volume
        },
        [clock, playerChannel]
    );

    const updateSubtitlesWithOffset = useCallback((offset: number, notifyPlayer: boolean, notificationKey: string) => {
        const previousOffset = offsetRef.current;
        offsetRef.current = offset;
        setOffset(offset);
        if (notifyPlayer) {
            setAlert({
                open: true,
                notifications: [{ key: notificationKey, message: formatAsSignedMs(offset), severity: 'info' }],
            });
        }
        if (offset === previousOffset) return;

        const shiftedSubtitles = subtitlesRef.current.map((s, i) => ({
            ...s,
            start: s.originalStart + offset,
            end: s.originalEnd + offset,
            index: i,
        }));
        subtitlesRef.current = shiftedSubtitles;
        setSubtitles(shiftedSubtitles);
    }, []);

    useEffect(() => {
        if (!video) return;

        asbTrace('playback/video-player', 'Creating video playback owner', {
            subtitleCount: subtitlesRef.current.length,
            hasVideoFileName: videoFileNameRef.current !== undefined,
            appIntegration: extension.supportsAppIntegration,
        });
        const onPauseOrEnded = () => {
            clock.setTime(video.currentTime * 1000, { paused: true });
            updatePlayerState();
        };
        const playbackEngine = new PlaybackEngine({
            settingsProvider,
            videoIsVisible: () => !video.ownerDocument.hidden || isVideoInPictureInPicture(video),
            appIntegration: extension.supportsAppIntegration,
            autoPauseCorrectionDisabled: false,
            guardBackgroundPlayback: isIOS,
            subtitles: subtitlesRef.current,
            sources: subtitleStream.current.sourceStates(),
            playbackModesDisabled: false,
            playbackModesSuppressed: false,
            playbackPositionKeys: videoFileNameRef.current ? [videoFileNameRef.current] : [],
            timingDriver: new VideoFrameTimingDriver(
                {
                    paused: () => video.paused,
                    playbackRate: () => video.playbackRate,
                    durationMs: () => video.duration * 1000,
                    currentTimeMs: () => video.currentTime * 1000,
                    ready: () => video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA,
                    preservesPitch: () => video.preservesPitch,
                    volume: () => video.volume,
                    muted: () => video.muted,
                    subscribePlaybackRequests: (onRequest) => {
                        const unbindPlay = playerChannel.onPlay(() => onRequest(false));
                        const unbindPause = playerChannel.onPause(() => onRequest(true));
                        return () => {
                            unbindPlay();
                            unbindPause();
                        };
                    },
                    hasVideoTrack: () =>
                        video.readyState >= HTMLMediaElement.HAVE_METADATA &&
                        video.videoWidth > 0 &&
                        video.videoHeight > 0,
                    frameTimestampMs: () => undefined,
                    externalSeekEvents: false,
                    requestVideoFrameCallback: (callback) => video.requestVideoFrameCallback(callback),
                    cancelVideoFrameCallback: (handle) => video.cancelVideoFrameCallback(handle),
                    addEventListener: (type, listener) => video.addEventListener(type, listener),
                    removeEventListener: (type, listener) => video.removeEventListener(type, listener),
                },
                {
                    onPlay: () => {
                        clock.setTime(video.currentTime * 1000, { paused: video.paused });
                        updatePlayerState();
                    },
                    onPause: onPauseOrEnded,
                    onEnded: onPauseOrEnded,
                    onSeeked: (timestampMs) => {
                        clock.setTime(timestampMs, { paused: video.paused }); // rVFC may not run during pause
                        updatePlayerState();
                    },
                    onPlaybackRateChanged: handlePlaybackRateChanged,
                    onDurationChanged: handleDurationChanged,
                    onError: () => {
                        const error = errorMessageFromVideo(video);
                        asbTrace('playback/video-player', 'Observed video error', { error });
                        onErrorRef.current?.(error);
                    },
                }
            ),
            callbacks: {
                selectToken: (target, options) =>
                    tokenSelectionRef.current?.selectToken(target, {
                        ...options,
                        autoPause: true,
                        scrollIntoView: false,
                    }) ?? false,
                clearAutoPauseTokenSelection: () => tokenSelectionRef.current?.clearPauseTokenSelection(),
                pause: () => {
                    video.pause();
                    clock.setTime(video.currentTime * 1000, { paused: true });
                },
                play: async () => {
                    setIosPlayOverlayDismissed(true);
                    try {
                        await video.play();
                    } catch (error) {
                        setIosPlayOverlayDismissed(false);
                        throw error;
                    }
                    clock.setTime(video.currentTime * 1000, { paused: video.paused });
                },
                seek: async (timestampMs) => {
                    const actualTimestampMs = seekWithNudge(video, timestampMs / 1000) * 1000;
                    clock.setTime(actualTimestampMs, { paused: video.paused });
                },
                setMuted: (muted) => {
                    if (video.muted !== muted) {
                        asbTrace('playback/video-player', 'Changing original video muting', {
                            from: video.muted,
                            to: muted,
                            conversionState: transcodedAudioRef.current.state,
                        });
                    }
                    video.muted = muted;
                },
                setPlaybackRate: (playbackRate) => {
                    if (video.playbackRate !== playbackRate) video.playbackRate = playbackRate;
                },
                setSubtitleOffset: (offset, options, notificationKey) =>
                    updateSubtitlesWithOffset(offset, options.notifyPlayer, notificationKey),
                playbackStateChanged: (state) => {
                    containerRef.current?.classList.toggle(ASB_PLAYBACK_PAUSED_CLASS, state.paused);
                    playbackStateChangedRef.current(state);
                    playerChannel.playbackState(state);
                },
                playbackPositionChanged: (position, ready) => {
                    setPendingPlaybackPosition(position);
                    setResumeSubtitlesReady(ready);
                },
                saveSettings: (settings) => onSettingsChangedRef.current(settings),
                settingChangeBlocked: (settingLocKey) => {
                    const notification = formatRecipeSettingLockedNotification(settingLocKey);
                    setAlert({
                        open: true,
                        notifications: [
                            {
                                key: notification.key,
                                message: notification.text,
                                severity: 'info',
                            },
                        ],
                    });
                },
                recipeChanged: (name, transition) => {
                    synchronizePlaybackModesRef.current(transition.modes);
                    if (subtitlesRef.current.length === 0) return;
                    const notification = formatRecipeNotification(name);
                    setAlert({
                        open: true,
                        notifications: [
                            {
                                key: notification.key,
                                message: notification.text,
                                severity: 'info',
                            },
                        ],
                    });
                },
                playbackModesChanged: (transition) => {
                    const notifications = handlePlaybackModesChanged(transition);
                    if (notifications.length) setAlert({ open: true, notifications });
                },
                initialPlaybackSettingsChanged: (settings) => {
                    asbTrace('playback/video-player', 'Applying initial video playback settings', {
                        subtitleOffset: settings.subtitleOffset,
                        playbackRate: settings.playbackRate,
                        playbackModes: [...settings.playbackModeTransition.modes],
                    });
                    if (subtitlesRef.current.length > 0) playerChannel.offset(settings.subtitleOffset);
                    clock.rate = settings.playbackRate;
                    playerChannel.playbackRate(settings.playbackRate, false);

                    const offsetAndRate = (_t: TFunction) =>
                        settings.notifications.offsetAndRate
                            .map((notification) =>
                                notification.type === 'message'
                                    ? notification.message
                                    : _t(notification.notification.locKey, notification.notification.replacements)
                            )
                            .join(playbackModeNotificationJoin);
                    const playbackModeNotifications = handlePlaybackModesChanged(settings.playbackModeTransition, {
                        includeTransition: false,
                    });
                    const notifications: AlertNotification[] = [];
                    if (offsetAndRate.length) {
                        notifications.push({
                            message: offsetAndRate,
                            severity: 'info',
                            autoHideDuration: settings.autoHideDuration,
                        });
                    }
                    notifications.push(
                        ...playbackModeNotifications.map((notification) => ({
                            ...notification,
                            autoHideDuration: settings.autoHideDuration,
                        }))
                    );
                    if (settings.recipeName !== null) {
                        const notification = formatRecipeNotification(settings.recipeName);
                        notifications.push({
                            key: notification.key,
                            message: notification.text,
                            severity: 'info',
                            autoHideDuration: settings.autoHideDuration,
                        });
                    }
                    if (notifications.length) setAlert({ open: true, notifications });
                },
                onError: (error) => {
                    asbTrace('playback/video-player', 'Video playback owner reported an error', { error });
                    onErrorRef.current?.(String(error));
                },
            },
        });

        playbackEngineRef.current = playbackEngine;
        playbackEngine.externalAudioChanged(externalAudioStateRef.current);
        asbTrace('playback/video-player', 'Binding video playback owner');
        playbackEngine.bind();
        const onVisibilityChange = () => playbackEngine.visibilityChanged();
        video.ownerDocument.addEventListener('visibilitychange', onVisibilityChange);

        return () => {
            asbTrace('playback/video-player', 'Unbinding video playback owner');
            video.ownerDocument.removeEventListener('visibilitychange', onVisibilityChange);
            playbackEngine.unbind();
            if (playbackEngineRef.current === playbackEngine) {
                playbackEngineRef.current = undefined;
            }
        };
    }, [
        clock,
        extension,
        handleDurationChanged,
        handlePlaybackRateChanged,
        handlePlaybackModesChanged,
        playerChannel,
        settingsProvider,
        updatePlayerState,
        updateSubtitlesWithOffset,
        video,
    ]);

    useEffect(() => {
        if (video) playbackEngineRef.current?.externalAudioChanged(externalAudioStateRef.current);
    }, [
        audioFile,
        transcodedAudio.state,
        transcodedAudio.conversionId,
        transcodedAudio.replacesMediaSource,
        externalAudio,
        playerChannel,
        video,
    ]);

    useEffect(() => {
        if (profileRef.current === profile) return;
        profileRef.current = profile;
        playbackEngineRef.current?.profileChanged(profile);
    }, [profile]);

    function selectAudioTrack(id: string) {
        const audioTracks = videoRef.current?.audioTracks;

        if (!audioTracks) {
            return;
        }

        for (const t of audioTracks) {
            if (t.id === id) {
                t.enabled = true;
            } else {
                t.enabled = false;
            }
        }
    }

    const togglePlaybackMode = useCallback(
        (targetMode: PlayMode) => playbackEngineRef.current?.togglePlaybackMode(targetMode),
        []
    );

    useEffect(() => {
        const playbackEngine = playbackEngineRef.current;
        if (!playerChannelSubscribed || !playbackEngine) return;
        playbackEngine.settingsChanged({ ...settings, ...miscSettings });
    }, [miscSettings, playerChannelSubscribed, settings, video]);

    useEffect(() => {
        const playbackEngine = playbackEngineRef.current;
        if (!playerChannelSubscribed || !playbackEngine) return;
        playbackEngine.subtitlesChanged(subtitles, {
            timingChanged: subtitles !== annotationSubtitlesRef.current,
            sources: subtitleStream.current.sourceStates(),
        });
    }, [playerChannelSubscribed, subtitles, video]);

    useEffect(() => {
        asbTrace('playback/video-player', 'Subscribing to player channel');
        playerChannel.onReady(({ duration, videoFileName, resumeBlocked }) => {
            asbTrace('playback/video-player', 'Received player-channel ready event', {
                durationMs: duration,
                hasVideoFileName: videoFileName !== undefined,
            });
            setLengthMs(duration);
            setVideoFileName(videoFileName);
            setResumeBlocked(resumeBlocked);
            const isNewSource = videoFileNameRef.current !== videoFileName;
            videoFileNameRef.current = videoFileName;
            if (isNewSource) {
                playbackEngineRef.current?.playbackPositionKeysChanged(videoFileName ? [videoFileName] : [], {
                    isNewSource: true,
                });
            }
        });

        playerChannel.onCurrentTime((currentTime) => {
            if (!canSeek()) return;
            void playbackEngineRef.current?.seek(currentTime * 1000).catch((error: unknown) => {
                onErrorRef.current?.(String(error));
            });
            if (videoRef.current?.readyState === HTMLMediaElement.HAVE_ENOUGH_DATA) {
                playerChannel.readyState(HTMLMediaElement.HAVE_ENOUGH_DATA);
            }
        });

        playerChannel.onAudioTrackSelected((id) => {
            selectAudioTrack(id);
            setSelectedAudioTrack(id);
            playerChannel.audioTrackSelected(id);
        });

        playerChannel.onTranscodedAudio((audio) => {
            const previous = transcodedAudioRef.current;
            if (previous.required !== audio.required || previous.state !== audio.state) {
                asbTrace('playback/video-player', 'Received converted audio state', {
                    required: audio.required,
                    state: audio.state,
                    codecName: audio.codecName,
                });
            }
            transcodedAudioRef.current = audio;
            if (audio.state === 'pending' && !audio.replacesMediaSource) {
                // The play command that closes the picker can arrive before React commits the new source.
                playbackEngineRef.current?.externalAudioChanged({
                    ...externalAudioStateRef.current,
                    source: undefined,
                    active: true,
                });
            }
            setTranscodedAudio(audio);
        });

        playerChannel.onRemuxedVideo((video) => {
            remuxedVideoRef.current = video;
            setRemuxedVideo(video);
        });

        playerChannel.onClose(() => {
            asbTrace('playback/video-player', 'Received player-channel close command');
            playerChannel.close();
            window.close();
        });

        playerChannel.onSubtitleSource((update) => {
            if (!subtitleStream.current.update(update)) return;
            const snapshot = subtitleStream.current.snapshot();
            const current = displaySubtitleSnapshot(snapshot, subtitlesRef.current, offsetRef.current);
            subtitlesRef.current = current;
            setSubtitles(current);
            setTrackCount(snapshot.tracks.reduce((count, track) => Math.max(count, track.track + 1), 0));
        });

        playerChannel.onSubtitles((subtitles) => {
            asbTrace('playback/video-player', 'Received subtitles from player channel', {
                subtitleCount: subtitles.length,
            });
            subtitleStream.current.replace(subtitles, []);
            const offset = playbackEngineRef.current?.lastSubtitleOffset ?? 0;
            const videoSubtitles = subtitles.map((s, i) => ({
                ...s,
                start: s.originalStart + offset,
                end: s.originalEnd + offset,
                index: i,
            }));
            subtitlesRef.current = videoSubtitles;
            setSubtitles(videoSubtitles);
            setTrackCount(Math.max(...videoSubtitles.map((s) => s.track)) + 1);

            if (videoSubtitles.length > 0) {
                offsetRef.current = offset;
                setOffset(offset);
            }

            playerChannel.offset(offset);

            setShowSubtitles([]);
            setInvisibleSubtitles([]);
        });
        playerChannel.onSubtitlesUpdated((updatedSubtitles) => {
            asbTrace('playback/video-player', 'Received subtitle update from player channel', {
                subtitleCount: updatedSubtitles.length,
            });
            setShowSubtitles((previous) => mergeSubtitleAnnotations(previous, updatedSubtitles));
            const allSubtitles = mergeSubtitleAnnotations(subtitlesRef.current, updatedSubtitles);
            subtitlesRef.current = allSubtitles;
            annotationSubtitlesRef.current = allSubtitles;
            setSubtitles(allSubtitles);
        });

        playerChannel.onPlayMode((targetMode) => togglePlaybackMode(targetMode));
        playerChannel.onHideSubtitlePlayerToggle((hidden) => setSubtitlePlayerHidden(hidden));
        playerChannel.onAppBarToggle((hidden) => setAppBarHidden(hidden));
        playerChannel.onFullscreenToggle((fullscreen) => requestFullscreen(fullscreen));
        playerChannel.onSubtitleSettings(setSubtitleSettings);
        playerChannel.onMiscSettings(setMiscSettings);
        playerChannel.onAnkiSettings(setAnkiSettings);
        playerChannel.onOffset((offset) => {
            const playbackEngine = playbackEngineRef.current;
            if (!playbackEngine) return;
            playbackEngine.subtitleOffsetChanged(offset, { notifyPlayer: true });
        });
        playerChannel.onPlaybackRate((playbackRate) => updatePlaybackRate(playbackRate, true));
        playerChannel.onAlert((message, severity) => {
            setAlert({
                open: true,
                notifications: [{ message, severity: severity as AlertNotification['severity'] }],
            });
        });

        const handlePageHide = () => {
            if (!poppingInRef.current) {
                playerChannel.close();
            }
        };
        window.addEventListener('pagehide', handlePageHide);

        setPlayerChannelSubscribed(true);
        playerChannel.requestTranscodedAudio(); // Initial conversion updates can precede this frame's listener, even before video metadata exists.
        playerChannel.requestRemuxedVideo();
        playerChannel.playModes(playbackEngineRef.current?.playbackModes ?? new Set([PlayMode.normal]));
        asbTrace('playback/video-player', 'Player channel subscribed');
        return () => {
            window.removeEventListener('pagehide', handlePageHide);
            asbTrace('playback/video-player', 'Closing player channel');
            playerChannel.close();
        };
    }, [
        canSeek,
        clock,
        playerChannel,
        requestFullscreen,
        togglePlaybackMode,
        updatePlaybackRate,
        updateSubtitlesWithOffset,
    ]);

    const handlePlay = useCallback(() => {
        if (videoRef.current) {
            setIosPlayOverlayDismissed(true);
            playerChannel.play();
        }
    }, [playerChannel]);

    const handlePause = useCallback(() => playerChannel.pause(), [playerChannel]);

    const handleSeek = useCallback(
        (progress: number) => {
            if (!canSeek() || !Number.isFinite(lengthMs)) {
                return;
            }

            if (playing()) {
                clock.stop();
            }

            playerChannel.currentTime((progress * lengthMs) / 1000);
        },
        [canSeek, lengthMs, clock, playerChannel]
    );

    const canPreviewThumbnails = !replacedVideoSource && Boolean(videoWidth && videoHeight);

    const handleSeekPreview = useCallback(
        (progress: number): string | undefined => {
            if (!canSeek() || !Number.isFinite(lengthMs)) {
                return;
            }

            if (!hiddenVideoRef.current) {
                return;
            }

            const time = progress * lengthMs;
            const video = hiddenVideoRef.current;

            const thumbnailKey = Math.floor(time / 1000 / 5);

            // cached url found, return url
            if (thumbnailsRef.current.has(thumbnailKey)) {
                return thumbnailsRef.current.get(thumbnailKey);
            }

            if (isGeneratingRef.current) return;
            // if not in cache, generate new one in the background
            isGeneratingRef.current = true;

            const onSeeked = () => {
                if (video.videoWidth <= 0 || video.videoHeight <= 0) {
                    isGeneratingRef.current = false;
                    return;
                }
                const canvas = document.createElement('canvas');
                canvas.width = video.videoWidth * 0.7;
                canvas.height = video.videoHeight * 0.7;
                const ctx = canvas.getContext('2d');
                ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);

                const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.7);
                thumbnailsRef.current.set(thumbnailKey, thumbnailUrl);
                isGeneratingRef.current = false;
            };

            video.addEventListener('seeked', onSeeked, { once: true });
            video.currentTime = time / 1000;

            return;
        },
        [canSeek, lengthMs]
    );

    // load or unload preview thumbnail
    useEffect(() => {
        const videoPreview = hiddenVideoRef.current;

        if (!videoPreview) return;

        if (settings.thumbnailPreview && canPreviewThumbnails) {
            videoPreview.src = videoFile;
            videoPreview.load();
        } else {
            videoPreview.pause();
            videoPreview.removeAttribute('src');
            videoPreview.load();
        }
    }, [settings.thumbnailPreview, videoFile, hiddenVideoReady, canPreviewThumbnails]);

    const handleSeekByTimestamp = useCallback(
        (timestampMs: number) => {
            if (canSeek()) playerChannel.currentTime(timestampMs / 1000);
        },
        [canSeek, playerChannel]
    );

    const publishMediaSessionPlayback = useVideoMediaSession({
        video,
        title: videoFileName,
        fallbackArtworkUrl: artworkUrl,
        durationMs: lengthMs,
        seekIntervalSeconds: miscSettings.seekDuration,
        onPlay: handlePlay,
        onPause: handlePause,
        onSeek: handleSeekByTimestamp,
    });

    const tokenSelectionCurrentTime = useCallback(() => clock.time({ maxMs: lengthMs }), [clock, lengthMs]);
    const tokenSelectionSeekableTracks = useCallback(
        () => playbackSettings.seekableTracks,
        [playbackSettings.seekableTracks]
    );
    const tokenSelectionDisabled = useCallback(() => false, []);
    const handleTokenSelectionMatch = useCallback(
        (match: TokenJumpMatch) => {
            handleSeekByTimestamp(match.subtitle.start);
        },
        [handleSeekByTimestamp]
    );

    const tokenSelection = useTokenSelection({
        rootRef: containerRef,
        maxAttempts: 60,
        keyBinder,
        subtitles,
        getCurrentTime: tokenSelectionCurrentTime,
        getSeekableTracks: tokenSelectionSeekableTracks,
        onMatch: handleTokenSelectionMatch,
        onTokenSelectionClaimed: playerChannel.tokenSelectionFocus,
        disabledGetter: tokenSelectionDisabled,
    });
    tokenSelectionRef.current = tokenSelection;

    useEffect(() => {
        if (seekRequest !== undefined) {
            handleSeek(seekRequest.timestamp / lengthMs);
        }
    }, [handleSeek, seekRequest, lengthMs]);

    const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        lastMouseMovementTimestamp.current = Date.now();

        if (!containerRef.current) {
            return;
        }

        const bounds = containerRef.current.getBoundingClientRect();
        mousePositionRef.current = { x: e.clientX - bounds.left, y: e.clientY - bounds.top };
    }, []);

    const handleMouseLeave = useCallback(() => {
        mousePositionRef.current = undefined;
    }, []);

    const handleAudioTrackSelected = useCallback(
        (id: string) => {
            if (playing()) {
                clock.stop();
                playerChannel.pause();
            }

            selectAudioTrack(id);
            setSelectedAudioTrack(id);
            playerChannel.currentTime(0);
            playerChannel.audioTrackSelected(id);
        },
        [playerChannel, clock]
    );

    const handleLoadSubtitles = useCallback(() => {
        playerChannel.loadSubtitles();
    }, [playerChannel]);

    const updateShowingSubtitles = useCallback(
        (showingSubtitleIndexes: readonly number[], invisibleSubtitleIndexes: readonly number[]) => {
            const subtitlesForIndexes = (indexes: readonly number[]) =>
                enabledSubtitlesInDisplayOrder(
                    indexes.map((index) => subtitlesRef.current[index]).filter((subtitle) => subtitle !== undefined),
                    disabledSubtitleTracksRef.current
                );
            const showingSubtitles = subtitlesForIndexes(showingSubtitleIndexes);
            const nextInvisibleSubtitles = subtitlesForIndexes(invisibleSubtitleIndexes);
            const showingChanged = !arrayEquals(showingSubtitles, showSubtitlesRef.current);
            const invisibleChanged = !arrayEquals(nextInvisibleSubtitles, invisibleSubtitlesRef.current);
            if (!showingChanged && !invisibleChanged) return;

            if (showingChanged) {
                showSubtitlesRef.current = showingSubtitles;
                setShowSubtitles(showingSubtitles);
            }
            if (invisibleChanged) {
                invisibleSubtitlesRef.current = nextInvisibleSubtitles;
                setInvisibleSubtitles(nextInvisibleSubtitles);
            }
        },
        []
    );

    playbackStateChangedRef.current = (state) => {
        publishMediaSessionPlayback({ paused: state.paused, timestampMs: state.timestampMs, playbackRate: clock.rate });
        const hiddenSubtitleIndexes = state.hiddenSubtitleIndexes ?? [];
        const visibleSubtitleIndexes = state.showingSubtitleIndexes.filter(
            (index) => !hiddenSubtitleIndexes.includes(index)
        );
        showingSubtitleIndexesRef.current = visibleSubtitleIndexes;
        const invisibleSubtitleIndexes = (state.invisibleSubtitleIndexes ?? []).filter(
            (index) => !hiddenSubtitleIndexes.includes(index)
        );
        invisibleSubtitleIndexesRef.current = invisibleSubtitleIndexes;
        updateShowingSubtitles(visibleSubtitleIndexes, invisibleSubtitleIndexes);

        const autoCopySubtitles = state.showingSubtitleIndexes
            .map((index) => subtitlesRef.current[index])
            .filter((subtitle): subtitle is IndexedSubtitleModel => subtitle !== undefined);
        const autoCopySubtitleIndexes = new Set(autoCopySubtitles.map((subtitle) => subtitle.index));
        if (!setsEqual(autoCopySubtitleIndexes, autoCopySubtitleIndexesRef.current)) {
            autoCopySubtitleIndexesRef.current = autoCopySubtitleIndexes;
            if (autoCopySubtitles.length && miscSettingsRef.current.autoCopyCurrentSubtitle && popOut) {
                autoCopySubtitleText(
                    autoCopySubtitles,
                    miscSettingsRef.current.autoCopyableTracks,
                    extension.backgroundClipboardWrite,
                    'app/clipboard'
                );
            }
        }
    };

    useEffect(() => {
        updateShowingSubtitles(showingSubtitleIndexesRef.current, invisibleSubtitleIndexesRef.current);
    }, [disabledSubtitleTracks, updateShowingSubtitles]);

    const handleOffsetChange = useCallback(
        (offset: number) => {
            playbackEngineRef.current?.subtitleOffsetChanged(offset, { notifyPlayer: true });
            playerChannel.offset(offset);
        },
        [playerChannel]
    );

    const handlePlaybackRateChange = useCallback(
        (playbackRate: number) => {
            updatePlaybackRate(playbackRate, true);
        },
        [updatePlaybackRate]
    );

    useEffect(() => {
        return keyBinder.bindSeekToSubtitle(
            (event, subtitle) => {
                event.preventDefault();
                playerChannel.currentTime(subtitle.start / 1000);
            },
            () => !videoRef.current,
            () => clock.time({ maxMs: lengthMs }),
            () => subtitles,
            () => playbackSettings.seekableTracks
        );
    }, [
        keyBinder,
        playerChannel,
        subtitles,
        lengthMs,
        clock,
        playbackSettings.seekableTracks,
        settings.alwaysPlayOnSubtitleRepeat,
    ]);

    useEffect(() => {
        return keyBinder.bindSeekToBeginningOfCurrentSubtitle(
            (event, subtitle) => {
                event.preventDefault();
                playerChannel.currentTime(subtitle.start / 1000);

                if (settings.alwaysPlayOnSubtitleRepeat) {
                    playerChannel.play();
                }
            },
            () => !videoRef.current,
            () => clock.time({ maxMs: lengthMs }),
            () => subtitles,
            () => playbackSettings.seekableTracks
        );
    }, [
        keyBinder,
        playerChannel,
        subtitles,
        lengthMs,
        clock,
        playbackSettings.seekableTracks,
        settings.alwaysPlayOnSubtitleRepeat,
    ]);

    useEffect(() => {
        return keyBinder.bindSeekBackwardOrForward(
            (event, forward) => {
                event.preventDefault();
                const timestamp = clock.time({ maxMs: lengthMs });
                const seekDuration = miscSettings.seekDuration * 1000;

                if (forward) {
                    playerChannel.currentTime(Math.min(lengthMs / 1000, (timestamp + seekDuration) / 1000));
                } else {
                    playerChannel.currentTime(Math.max(0, (timestamp - seekDuration) / 1000));
                }
            },
            () => !videoRef.current
        );
    }, [keyBinder, playerChannel, lengthMs, clock, miscSettings]);

    const calculateSurroundingSubtitles = useCallback(
        (index: number) => {
            return surroundingSubtitles(
                subtitles,
                index,
                ankiSettings.surroundingSubtitlesCountRadius,
                ankiSettings.surroundingSubtitlesTimeRadius
            );
        },
        [subtitles, ankiSettings.surroundingSubtitlesCountRadius, ankiSettings.surroundingSubtitlesTimeRadius]
    );

    useEffect(() => {
        return keyBinder.bindAdjustOffset(
            (event, offset) => {
                event.preventDefault();
                handleOffsetChange(offset);
            },
            () => false,
            () => subtitles
        );
    }, [keyBinder, handleOffsetChange, subtitles]);

    useEffect(() => {
        return keyBinder.bindResetOffet(
            (event) => {
                event.preventDefault();
                handleOffsetChange(0);
            },
            () => !hasSubtitles
        );
    }, [keyBinder, handleOffsetChange, hasSubtitles]);

    useEffect(() => {
        return keyBinder.bindAdjustPlaybackRate(
            (event, increase) => {
                const playbackEngine = playbackEngineRef.current;
                if (!playbackEngine) return;
                event.preventDefault();

                notifyPlaybackRate(
                    playbackEngine.adjustPlaybackRate(
                        increase ? miscSettings.speedChangeStep : -miscSettings.speedChangeStep
                    )
                );
            },
            () => false
        );
    }, [updatePlaybackRate, keyBinder, miscSettings, notifyPlaybackRate]);

    useEffect(() => {
        return keyBinder.bindToggleSubtitles(
            (event) => {
                event.preventDefault();
                setDisplaySubtitles(!displaySubtitles);
                playbackPreferences.displaySubtitles = !displaySubtitles;
            },
            () => !hasSubtitles
        );
    }, [keyBinder, displaySubtitles, playbackPreferences, hasSubtitles]);

    useEffect(() => {
        return keyBinder.bindToggleSubtitleTrackInVideo(
            (event, track) => {
                event.preventDefault();
                setDisabledSubtitleTracks((tracks) => {
                    const newTracks = { ...tracks };
                    newTracks[track] = !tracks[track];
                    return newTracks;
                });
            },
            () => !hasSubtitles
        );
    }, [keyBinder, hasSubtitles]);

    useEffect(() => {
        return keyBinder.bindAdjustSubtitlePositionOffset(
            (event, increase) => {
                const newSubtitleSettings = { ...subtitleSettings };

                event.preventDefault();
                if (increase) {
                    newSubtitleSettings.subtitlePositionOffset = subtitleSettings.subtitlePositionOffset + 20;
                } else {
                    newSubtitleSettings.subtitlePositionOffset = subtitleSettings.subtitlePositionOffset - 20;
                }

                onSettingsChanged(newSubtitleSettings);
                setSubtitleSettings(newSubtitleSettings);
            },
            () => !hasSubtitles
        );
    }, [keyBinder, subtitleSettings, onSettingsChanged, hasSubtitles]);

    useEffect(() => {
        return keyBinder.bindAdjustTopSubtitlePositionOffset(
            (event, increase) => {
                const newSubtitleSettings = { ...subtitleSettings };

                event.preventDefault();
                if (increase) {
                    newSubtitleSettings.topSubtitlePositionOffset = subtitleSettings.topSubtitlePositionOffset + 20;
                } else {
                    newSubtitleSettings.topSubtitlePositionOffset = subtitleSettings.topSubtitlePositionOffset - 20;
                }

                onSettingsChanged(newSubtitleSettings);
                setSubtitleSettings(newSubtitleSettings);
            },
            () => !hasSubtitles
        );
    }, [keyBinder, subtitleSettings, onSettingsChanged, hasSubtitles]);

    useEffect(() => {
        return keyBinder.bindToggleSubtitleTrackInList(
            (event, track) => {
                event.preventDefault();
                playerChannel.toggleSubtitleTrackInList(track);
            },
            () => !hasSubtitles
        );
    }, [keyBinder, playerChannel, hasSubtitles]);

    useEffect(() => {
        return keyBinder.bindUnblurTrack(
            (event, targetTrack) => {
                event.preventDefault();
                let newSubtitleSettings = { ...subtitleSettings };

                for (let currentTrack = 0; currentTrack < trackCount; ++currentTrack) {
                    const originalValue = textSubtitleSettingsForTrack(subtitleSettings, currentTrack).subtitleBlur!;
                    const targetValue = currentTrack === targetTrack ? !originalValue : originalValue;
                    const change = changeForTextSubtitleSetting(
                        { subtitleBlur: targetValue },
                        newSubtitleSettings,
                        currentTrack
                    );
                    newSubtitleSettings = { ...newSubtitleSettings, ...change };
                }

                onSettingsChanged(newSubtitleSettings);
                setSubtitleSettings(newSubtitleSettings);
            },
            () => !hasSubtitles
        );
    }, [keyBinder, subtitleSettings, trackCount, onSettingsChanged, hasSubtitles]);

    useEffect(() => {
        return keyBinder.bindOffsetToSubtitle(
            (event, offset) => {
                event.preventDefault();
                handleOffsetChange(offset);
            },
            () => false,
            () => clock.time({ maxMs: lengthMs }),
            () => subtitles,
            () => playbackSettings.seekableTracks
        );
    }, [keyBinder, handleOffsetChange, subtitles, clock, lengthMs, playbackSettings.seekableTracks]);

    const extractSubtitles = useCallback(() => {
        if (!subtitles || subtitles.length === 0) {
            const timestamp = clock.time({ maxMs: lengthMs });
            const end = Math.min(timestamp + 5000, lengthMs);
            const currentSubtitle = {
                text: '',
                start: timestamp,
                originalStart: timestamp,
                end: end,
                originalEnd: end,
                track: 0,
            };

            return { currentSubtitle, surroundingSubtitles: mockSurroundingSubtitles(currentSubtitle, lengthMs, 5000) };
        } else if (showSubtitlesRef.current && showSubtitlesRef.current.length > 0) {
            const currentSubtitle = showSubtitlesRef.current[0];
            return { currentSubtitle, surroundingSubtitles: calculateSurroundingSubtitles(currentSubtitle.index) };
        }

        return undefined;
    }, [subtitles, calculateSurroundingSubtitles, lengthMs, clock]);

    const mineSubtitle = useCallback(
        (
            postMineAction: PostMineAction,
            videoFileUrl: string,
            videoFileName: string,
            selectedAudioTrack: string | undefined,
            playbackRate: number,
            subtitle: SubtitleModel,
            surroundingSubtitles: SubtitleModel[],
            cardTextFieldValues: CardTextFieldValues,
            timestamp: number,
            cardId?: string,
            forceCapture?: ForceCaptureKind[]
        ) => {
            try {
                const miningAudio = transcodedAudioRef.current;
                if (!canMineWithAudio(miningAudio)) {
                    setAlert({
                        open: true,
                        notifications: [
                            {
                                message: { locKey: 'info.audioNotReadyForMining', replacements: {} },
                                severity: 'info',
                            },
                        ],
                    });
                    return;
                }
                const showLocalAnkiDialog =
                    postMineAction === PostMineAction.showAnkiDialog && (!isMobile || popOut || fullscreen);
                if (showLocalAnkiDialog) {
                    const wasPlaying = playing();
                    if (wasPlaying) playerChannel.pause();
                    setWasPlayingOnAnkiDialogRequest(wasPlaying);
                }
                playerChannel.copy(
                    subtitle,
                    surroundingSubtitles,
                    cardTextFieldValues,
                    videoFileName ?? '',
                    timestamp,
                    showLocalAnkiDialog ? PostMineAction.none : postMineAction,
                    cardId,
                    forceCapture
                );
                if (showLocalAnkiDialog) {
                    const ffmpegClip = miningAudio.ffmpegClip;
                    const remuxedVideo = remuxedVideoRef.current;
                    const source = remuxedVideo.source ?? ffmpegClip?.source;
                    if (source) {
                        registerFfmpegMediaSource(source.id, {
                            file: source.file,
                            clipAudio: audioTranscodeHost.clipAudio,
                            remuxVideoGop: videoRemuxHost.remuxVideoGop,
                        });
                    }
                    onAnkiDialogRequest({
                        file: {
                            id: source?.id,
                            name: videoFileName ?? '',
                            blobUrl: videoFileUrl,
                            audioTrack: selectedAudioTrack,
                            playbackRate,
                            ffmpegAudioTrackIndex: ffmpegClip?.trackIndex,
                            ffmpegVideoTrackIndex: remuxedVideo.trackIndex,
                            audioUnavailable: miningAudio.required && !ffmpegClip ? true : undefined,
                        },
                        subtitle,
                        surroundingSubtitles,
                        cardTextFieldValues,
                        timestamp,
                    });
                }
                setLastMinedRecord({
                    videoFileUrl,
                    videoFileName: videoFileName ?? '',
                    selectedAudioTrack,
                    playbackRate,
                    subtitle,
                    surroundingSubtitles,
                    timestamp,
                });
            } catch (error) {
                onErrorRef.current?.(String(error));
            }
        },
        [audioTranscodeHost, videoRemuxHost, fullscreen, onAnkiDialogRequest, playerChannel, popOut]
    );

    const mineCurrentSubtitle = useCallback(
        (
            postMineAction: PostMineAction,
            subtitle?: SubtitleModel,
            surroundingSubtitles?: SubtitleModel[],
            cardTextFieldValues?: CardTextFieldValues,
            cardId?: string,
            forceCapture?: ForceCaptureKind[]
        ) => {
            const video = videoRef.current;

            if (!video) {
                return;
            }

            const currentTimestamp = clock.time({ maxMs: lengthMs });
            let mediaTimestamp: number;

            if (subtitle === undefined || surroundingSubtitles === undefined) {
                const extracted = extractSubtitles();

                if (extracted === undefined) {
                    return;
                }

                subtitle = extracted.currentSubtitle;
                surroundingSubtitles = extracted.surroundingSubtitles;
                mediaTimestamp = currentTimestamp;
            } else if (currentTimestamp >= subtitle.start && currentTimestamp <= subtitle.end) {
                mediaTimestamp = currentTimestamp;
            } else {
                mediaTimestamp = subtitleTimestampWithDelay(subtitle, settings.streamingScreenshotDelay);
            }

            mineSubtitle(
                postMineAction,
                videoFile,
                videoFileName ?? '',
                selectedAudioTrack,
                video.playbackRate,
                subtitle,
                surroundingSubtitles,
                cardTextFieldValues ?? {},
                mediaTimestamp,
                cardId,
                forceCapture
            );
        },
        [
            mineSubtitle,
            extractSubtitles,
            clock,
            settings.streamingScreenshotDelay,
            selectedAudioTrack,
            videoFile,
            videoFileName,
            lengthMs,
        ]
    );

    const toggleSelectMiningInterval = useCallback(
        (
            postMineAction: PostMineAction,
            cardTextFieldValues?: CardTextFieldValues,
            cardId?: string,
            forceCapture?: ForceCaptureKind[]
        ) => {
            if (mineIntervalStartTimestamp === undefined) {
                setMineIntervalStartTimestamp(clock.time({ maxMs: lengthMs }));

                if (!playing()) {
                    playerChannel.play();
                }

                if (!isMobile) {
                    setAlert({
                        open: true,
                        notifications: [
                            {
                                message: { locKey: 'info.manualMiningIntervalPrompt', replacements: {} },
                                severity: 'info',
                            },
                        ],
                    });
                    setAlertDisableAutoHide(true);
                }
            } else {
                setAlertDisableAutoHide(false);
                setAlert((alert) => ({ ...alert, open: false }));
                const video = videoRef.current;

                if (!video) {
                    return;
                }

                const endTimestamp = clock.time({ maxMs: lengthMs });

                if (endTimestamp > mineIntervalStartTimestamp) {
                    let currentSubtitle: SubtitleModel = {
                        text: '',
                        start: mineIntervalStartTimestamp,
                        originalStart: mineIntervalStartTimestamp,
                        end: endTimestamp,
                        originalEnd: endTimestamp,
                        track: 0,
                    };
                    let surroundingSubtitles: SubtitleModel[];

                    if (subtitles.length === 0) {
                        surroundingSubtitles = mockSurroundingSubtitles(currentSubtitle, lengthMs, 5000);
                    } else {
                        const calculated = surroundingSubtitlesAroundInterval(
                            subtitles,
                            mineIntervalStartTimestamp,
                            endTimestamp,
                            settings.surroundingSubtitlesCountRadius,
                            settings.surroundingSubtitlesTimeRadius
                        );
                        currentSubtitle = {
                            ...currentSubtitle,
                            text: calculated.subtitle?.text ?? '',
                        };
                        surroundingSubtitles = calculated.surroundingSubtitles ?? [];
                    }

                    mineSubtitle(
                        postMineAction,
                        videoFile,
                        videoFileName ?? '',
                        selectedAudioTrack,
                        video.playbackRate,
                        currentSubtitle,
                        surroundingSubtitles,
                        cardTextFieldValues ?? {},
                        mineIntervalStartTimestamp,
                        cardId,
                        forceCapture
                    );
                }

                setMineIntervalStartTimestamp(undefined);
            }
        },
        [
            mineSubtitle,
            playerChannel,
            mineIntervalStartTimestamp,
            clock,
            lengthMs,
            selectedAudioTrack,
            videoFile,
            videoFileName,
            subtitles,
            settings.surroundingSubtitlesCountRadius,
            settings.surroundingSubtitlesTimeRadius,
        ]
    );

    const inferAndExecuteMiningBehavior = useCallback(
        (
            postMineAction: PostMineAction,
            subtitle?: SubtitleModel,
            surroundingSubtitles?: SubtitleModel[],
            cardTextFieldValues?: CardTextFieldValues,
            cardId?: string,
            forceCapture?: ForceCaptureKind[]
        ) => {
            if (!subtitle && !surroundingSubtitles && subtitles.length === 0) {
                toggleSelectMiningInterval(postMineAction, cardTextFieldValues, cardId, forceCapture);
            } else {
                if (mineIntervalStartTimestamp !== undefined) {
                    // Edge case: user started manually recording but are now using an "automatic" mining shortcut
                    // Cancel the "recording" operation
                    setAlertDisableAutoHide(false);
                    setAlert((alert) => ({ ...alert, open: false }));
                    setMineIntervalStartTimestamp(undefined);
                }

                mineCurrentSubtitle(
                    postMineAction,
                    subtitle,
                    surroundingSubtitles,
                    cardTextFieldValues,
                    cardId,
                    forceCapture
                );
            }
        },
        [mineCurrentSubtitle, toggleSelectMiningInterval, mineIntervalStartTimestamp, subtitles]
    );

    useEffect(() => {
        return playerChannel.onCopy(inferAndExecuteMiningBehavior);
    }, [playerChannel, inferAndExecuteMiningBehavior]);

    useEffect(() => {
        return keyBinder.bindAnkiExport(
            (event) => {
                event.preventDefault();
                event.stopPropagation();
                inferAndExecuteMiningBehavior(PostMineAction.showAnkiDialog);
            },
            () => false
        );
    }, [inferAndExecuteMiningBehavior, keyBinder]);

    useEffect(() => {
        return miningContext.onEvent('stopped-mining', () => {
            switch (miscSettings.postMiningPlaybackState) {
                case PostMinePlayback.play:
                    playerChannel.play();
                    break;
                case PostMinePlayback.pause:
                    playerChannel.pause();
                    break;
                case PostMinePlayback.remember:
                    if (wasPlayingOnAnkiDialogRequest) {
                        playerChannel.play();
                    }
                    break;
            }
        });
    }, [miningContext, wasPlayingOnAnkiDialogRequest, miscSettings, playerChannel]);

    useEffect(() => {
        return keyBinder.bindUpdateLastCard(
            (event) => {
                event.preventDefault();
                event.stopPropagation();
                inferAndExecuteMiningBehavior(PostMineAction.updateLastCard);
            },
            () => false
        );
    }, [inferAndExecuteMiningBehavior, keyBinder]);

    useEffect(() => {
        return keyBinder.bindExportCard(
            (event) => {
                event.preventDefault();
                event.stopPropagation();
                inferAndExecuteMiningBehavior(PostMineAction.exportCard);
            },
            () => false
        );
    }, [inferAndExecuteMiningBehavior, keyBinder]);

    const handleTakeScreenshot = useCallback(() => {
        if (!lastMinedRecord) return;
        const currentTimestamp = clock.time({ maxMs: lengthMs });
        mineSubtitle(
            PostMineAction.showAnkiDialog,
            lastMinedRecord.videoFileUrl,
            lastMinedRecord.videoFileName,
            lastMinedRecord.selectedAudioTrack,
            lastMinedRecord.playbackRate,
            lastMinedRecord.subtitle,
            lastMinedRecord.surroundingSubtitles,
            {},
            currentTimestamp
        );
    }, [clock, lastMinedRecord, lengthMs, mineSubtitle]);

    useEffect(() => {
        return keyBinder.bindTakeScreenshot(
            (event) => {
                event.preventDefault();

                if (ankiDialogOpen) {
                    onAnkiDialogRewind();
                } else {
                    handleTakeScreenshot();
                }
            },
            () => false
        );
    }, [keyBinder, handleTakeScreenshot, ankiDialogOpen, onAnkiDialogRewind]);

    useEffect(() => {
        return keyBinder.bindToggleRecording(
            (event) => {
                event.preventDefault();
                toggleSelectMiningInterval(PostMineAction.showAnkiDialog);
            },
            () => false
        );
    }, [keyBinder, toggleSelectMiningInterval]);

    useEffect(() => {
        return keyBinder.bindCopyCurrentSubtitle(
            () => copySubtitleText(showSubtitlesRef.current),
            () => ankiDialogOpen
        );
    }, [keyBinder, ankiDialogOpen]);

    useEffect(() => {
        return keyBinder.bindCopy(
            (event) => {
                event.preventDefault();
                inferAndExecuteMiningBehavior(PostMineAction.none);
            },
            () => false,
            () => {
                const extracted = extractSubtitles();

                if (extracted === undefined) {
                    return undefined;
                }

                return extracted.currentSubtitle;
            }
        );
    }, [extractSubtitles, inferAndExecuteMiningBehavior, keyBinder]);

    useEffect(() => {
        return keyBinder.bindPlay(
            (event) => {
                event.preventDefault();

                if (playing()) {
                    playerChannel.pause();
                } else {
                    playerChannel.play();
                }
            },
            () => false
        );
    }, [keyBinder, playerChannel]);

    useEffect(() => {
        return keyBinder.bindAutoPause(
            (event) => {
                event.preventDefault();
                togglePlaybackMode(PlayMode.autoPause);
            },
            () => !hasSubtitles
        );
    }, [keyBinder, togglePlaybackMode, hasSubtitles]);

    useEffect(() => {
        return keyBinder.bindCondensedPlayback(
            (event) => {
                event.preventDefault();
                togglePlaybackMode(PlayMode.condensed);
            },
            () => !hasSubtitles
        );
    }, [keyBinder, togglePlaybackMode, hasSubtitles]);

    useEffect(() => {
        return keyBinder.bindFastForwardPlayback(
            (event) => {
                event.preventDefault();
                togglePlaybackMode(PlayMode.fastForward);
            },
            () => !hasSubtitles
        );
    }, [keyBinder, togglePlaybackMode, hasSubtitles]);

    useEffect(() => {
        return keyBinder.bindToggleRepeat(
            (event) => {
                event.preventDefault();
                togglePlaybackMode(PlayMode.repeat);
            },
            () => !hasSubtitles
        );
    }, [keyBinder, togglePlaybackMode, hasSubtitles]);

    useEffect(() => {
        return keyBinder.bindCycleAutoPauseResumeMode(
            (event) => {
                event.preventDefault();
                const notification = playbackEngineRef.current?.cycleAutoPauseResumeMode();
                if (notification === undefined) return;
                setAlert({
                    open: true,
                    notifications: [
                        {
                            key: notification.key,
                            message: {
                                locKey: notification.locKey,
                                replacements: { value: t(notification.valueLocKey) },
                            },
                            severity: 'info',
                        },
                    ],
                });
            },
            () => subtitles.length === 0
        );
    }, [keyBinder, subtitles.length, t]);

    useEffect(() => {
        return keyBinder.bindToggleSubtitleVisibility(
            (event) => {
                event.preventDefault();
                const notification = playbackEngineRef.current?.toggleSubtitleVisibility();
                if (notification === undefined) return;
                setAlert({
                    open: true,
                    notifications: [
                        {
                            key: notification.key,
                            message: {
                                locKey: notification.locKey,
                                replacements: { value: t(notification.valueLocKey) },
                            },
                            severity: 'info',
                        },
                    ],
                });
            },
            () => subtitles.length === 0
        );
    }, [keyBinder, subtitles.length, t]);

    const handleSubtitlesToggle = useCallback(() => {
        setDisplaySubtitles(!displaySubtitles);
        playbackPreferences.displaySubtitles = !displaySubtitles;
    }, [displaySubtitles, playbackPreferences]);

    const handleFullscreenToggle = useCallback(() => {
        requestFullscreen(!fullscreen);
    }, [fullscreen, requestFullscreen]);

    const handleVolumeChange = useCallback((volume: number) => {
        if (videoRef.current) {
            videoRef.current.volume = volume;
        }
    }, []);

    const handlePopOutToggle = useCallback(() => {
        playerChannel.popOutToggle();
        if (popOut) {
            poppingInRef.current = true;
            window.close();
        }
    }, [playerChannel, popOut]);

    const handlePlayMode = useCallback((targetMode: PlayMode) => togglePlaybackMode(targetMode), [togglePlaybackMode]);

    const handleHideSubtitlePlayerToggle = useCallback(() => {
        playerChannel.hideSubtitlePlayerToggle();
    }, [playerChannel]);

    const handleTheaterModeToggle = useCallback(() => {
        playerChannel.appBarToggle();
    }, [playerChannel]);

    const handleSubtitleAlignment = useCallback(
        (alignment: SubtitleAlignment) => {
            let change: Partial<SubtitleSettings> = {};

            for (let track = 0; track < subtitleAlignments.length; ++track) {
                change = {
                    ...change,
                    ...changeForTextSubtitleSetting({ subtitleAlignment: alignment }, subtitleSettings, track),
                };
            }

            const newSubtitleSettings = { ...subtitleSettings, ...change };
            setSubtitleAlignments([alignment]);
            onSettingsChanged(newSubtitleSettings);
            setSubtitleSettings(newSubtitleSettings);
        },
        [onSettingsChanged, subtitleSettings, subtitleAlignments]
    );

    const handleClick = useCallback(() => {
        if (playing()) {
            playerChannel.pause();
        } else {
            playerChannel.play();
        }
    }, [playerChannel]);

    const handleDoubleClick = useCallback(() => handleFullscreenToggle(), [handleFullscreenToggle]);

    const getCurrentDoubleTapSeekTimeMs = useCallback(() => {
        const currentVideo = videoRef.current;
        if (!playbackEngineRef.current || !currentVideo || !canSeek()) return undefined;
        return currentVideo.currentTime * 1000;
    }, [canSeek]);
    const executeDoubleTapSeek = useCallback(async (targetMs: number) => {
        return playbackEngineRef.current?.seek(targetMs);
    }, []);
    const handleDoubleTapSeekError = useCallback((error: unknown) => {
        onErrorRef.current?.(String(error));
    }, []);
    const { handleTap: handleDoubleTap, indicator: doubleTapSeekIndicator } = useDoubleTapSeek({
        enabled: isMobile,
        seekDurationMs: miscSettings.seekDuration * 1000,
        getCurrentTimeMs: getCurrentDoubleTapSeekTimeMs,
        seek: executeDoubleTapSeek,
        onSingleTap: handleClick,
        onError: handleDoubleTapSeekError,
    });

    const handleContainerClick = useCallback(
        (e: React.MouseEvent<HTMLDivElement>) => {
            if (e.target !== containerRef.current && e.target !== videoRef.current) return;
            const rect = containerRef.current?.getBoundingClientRect();
            if (!rect) return;
            handleDoubleTap(e.clientX, rect);
        },
        [handleDoubleTap]
    );

    useEffect(() => {
        if (isMobile) {
            return;
        }

        const interval = setInterval(() => {
            if (Date.now() - lastMouseMovementTimestamp.current > 300) {
                if (showCursor) {
                    setShowCursor(false);
                }
            } else if (!showCursor) {
                setShowCursor(true);
            }
        }, 100);

        return () => clearInterval(interval);
    }, [showCursor]);

    const handleAlertClosed = useCallback(() => {
        setAlertDisableAutoHide(false);
        setAlert((alert) => ({ ...alert, open: false }));
    }, []);
    const renderDictionaryTracks = useStableDictionaryTracks(playbackSettings.dictionaryTracks);
    const trackStyles = useSubtitleStyles(subtitleSettings, trackCount ?? 1, renderDictionaryTracks, 'video');

    const getSubtitleHtml = useCallback(
        (subtitle: IndexedSubtitleModel) =>
            showingSubtitleHtml(
                subtitle,
                trackStyles[subtitle.track]?.styleString ?? trackStyles[0]?.styleString ?? '',
                trackStyles[subtitle.track]?.classes ?? trackStyles[0]?.classes ?? '',
                subtitleSettings.imageBasedSubtitleScaleFactor,
                renderDictionaryTracks,
                playbackSettings.subtitleVisibility === SubtitleVisibility.whenDue
            ),
        [
            trackStyles,
            renderDictionaryTracks,
            subtitleSettings.imageBasedSubtitleScaleFactor,
            playbackSettings.subtitleVisibility,
        ]
    );

    const subtitleDomCache = useSubtitleDomCache(subtitles, getSubtitleHtml);

    const handleSwipe = useCallback(
        (direction: Direction) => {
            const subtitle = adjacentSubtitle(
                direction === 'right',
                clock.time({ maxMs: lengthMs }),
                subtitles,
                playbackSettings.seekableTracks
            );
            if (subtitle) {
                playerChannel.currentTime(subtitle.start / 1000);
            }
        },
        [clock, lengthMs, subtitles, playerChannel, playbackSettings.seekableTracks]
    );

    const [playModeSelectorOpen, setPlayModeSelectorOpen] = useState(false);
    const handlePlayModeSelectorOpened = useCallback(() => setPlayModeSelectorOpen(true), []);
    const handlePlayModeSelectorClosed = useCallback(() => setPlayModeSelectorOpen(false), []);

    useSwipe({
        onSwipe: handleSwipe,
        distance: 50,
        ms: 500,
        enabled: !playModeSelectorOpen,
    });

    const isPausedDueToHoverRef = useRef<boolean>(undefined);

    const hoveredToken = useMemo(() => new HoveredToken(), []);
    useEffect(() => (hasSubtitles ? bindNativeTokenSelection(document) : undefined), [hasSubtitles]);

    const handleSubtitleMouseOver = useCallback(
        (e: React.MouseEvent) => {
            if (playbackSettings.pauseOnHoverMode !== PauseOnHoverMode.disabled && videoRef.current?.paused === false) {
                playerChannel.pause();
                isPausedDueToHoverRef.current = true;
            }
            hoveredToken.handleMouseOver(e.nativeEvent);
        },
        [hoveredToken, playbackSettings.pauseOnHoverMode, playerChannel]
    );

    const handleSubtitleMouseOut = useCallback(
        (e: React.MouseEvent) => hoveredToken.handleMouseOut(e.nativeEvent),
        [hoveredToken]
    );

    useEffect(() => {
        return keyBinder.bindMarkHoveredToken(
            (event, tokenStatus) => {
                const res = hoveredToken.parse();
                if (!res) return;
                showTokenCollectionFeedback(res, tokenStatus, t);
                void ensureStoragePersisted();
                event.preventDefault();
                event.stopImmediatePropagation();
                playerChannel.saveTokenLocal(res.track, res.token, tokenStatus, [], ApplyStrategy.ADD);
            },
            () => false
        );
    }, [hoveredToken, keyBinder, playerChannel, t]);

    useEffect(() => {
        return keyBinder.bindToggleHoveredTokenIgnored(
            (event) => {
                const res = hoveredToken.parse();
                if (!res) return;
                showTokenCollectionFeedback(res, null, t);
                void ensureStoragePersisted();
                event.preventDefault();
                event.stopImmediatePropagation();
                playerChannel.saveTokenLocal(res.track, res.token, null, [TokenState.IGNORED], ApplyStrategy.TOGGLE);
            },
            () => false
        );
    }, [hoveredToken, keyBinder, playerChannel, t]);

    const handleVideoMouseOver = useCallback(() => {
        if (playbackSettings.pauseOnHoverMode === PauseOnHoverMode.inAndOut && isPausedDueToHoverRef.current) {
            playerChannel.play();
            isPausedDueToHoverRef.current = false;
        }
    }, [playbackSettings.pauseOnHoverMode, playerChannel]);

    const { lastControlType, setLastControlType } = useLastScrollableControlType({
        isMobile,
        fetchLastControlType,
        saveLastControlType,
    });

    const { selectedToken: touchSelectedToken, clearSelectedToken: clearTouchSelectedToken } = useTouchSelectedToken({
        enabled: isMobile && hasSubtitles,
        scopeRef: containerRef,
    });

    const handleMarkTouchTokenStatus = useCallback(
        (token: string, track: number, status: TokenStatus) => {
            if (touchSelectedToken) showTokenCollectionFeedback(touchSelectedToken, status, t);
            void ensureStoragePersisted();
            playerChannel.saveTokenLocal(track, token, status, [], ApplyStrategy.ADD);
        },
        [playerChannel, touchSelectedToken, t]
    );

    const handleToggleTouchTokenIgnored = useCallback(
        (token: string, track: number) => {
            if (touchSelectedToken) showTokenCollectionFeedback(touchSelectedToken, null, t);
            void ensureStoragePersisted();
            playerChannel.saveTokenLocal(track, token, null, [TokenState.IGNORED], ApplyStrategy.TOGGLE);
        },
        [playerChannel, touchSelectedToken, t]
    );

    const subtitleTrackItems = useMemo(() => {
        const trackNumbers = Array.from(new Set(subtitles.map((s) => s.track))).sort((a, b) => a - b);
        return trackNumbers.map((track) => ({ track, disabled: Boolean(disabledSubtitleTracks[track]) }));
    }, [subtitles, disabledSubtitleTracks]);

    const handleToggleSubtitleTrack = useCallback((track: number) => {
        setDisabledSubtitleTracks((tracks) => ({ ...tracks, [track]: !tracks[track] }));
    }, []);

    const handleToggleRecording = useCallback(() => {
        toggleSelectMiningInterval(PostMineAction.showAnkiDialog);
    }, [toggleSelectMiningInterval]);

    const handleCopyCurrentSubtitle = useCallback(() => {
        const showing = showSubtitlesRef.current;
        if (!showing.length || !copySubtitleText(showing)) return;
        setAlert({
            open: true,
            notifications: [
                {
                    message: {
                        locKey: 'info.copiedSubtitle',
                        replacements: { text: showing.map((s) => s.text).join('\n') },
                    },
                    severity: 'info',
                },
            ],
        });
    }, []);

    const touchSelectedTokenStatusColors = touchSelectedToken
        ? playbackSettings.dictionaryTracks[touchSelectedToken.track]?.dictionaryTokenStatusColors
        : undefined;

    const elementForSubtitle = (subtitle: IndexedSubtitleModel, visible: boolean) => (
        <CachedShowingSubtitle
            key={subtitleKey(subtitle)}
            subtitle={subtitle}
            visible={visible}
            domCache={subtitleDomCache}
            renderHtml={getSubtitleHtml}
            onMouseOver={handleSubtitleMouseOver}
            onMouseOut={handleSubtitleMouseOut}
        />
    );

    const subtitleAlignmentForTrack = (track: number) => subtitleAlignments[track] ?? subtitleAlignments[0];
    const subtitleElementsWithAlignment = (alignment: SubtitleAlignment) => {
        const showing = showSubtitles.filter((subtitle) => subtitleAlignmentForTrack(subtitle.track) === alignment);
        const invisible = invisibleSubtitles.filter(
            (subtitle) => subtitleAlignmentForTrack(subtitle.track) === alignment
        );
        return mapSubtitlesForDisplay(showing, invisible, elementForSubtitle);
    };
    const topSubtitleElements = displaySubtitles ? subtitleElementsWithAlignment('top') : [];
    const bottomSubtitleElements = displaySubtitles ? subtitleElementsWithAlignment('bottom') : [];
    const mobileOverlayVisible = isMobile && (!playing() || mineIntervalStartTimestamp !== undefined);
    const mobileOverlayModel = () => {
        if (!mobileOverlayVisible) {
            return undefined;
        }

        const timestamp = clock.time({ maxMs: lengthMs });

        return {
            offset,
            playbackRate: videoRef.current?.playbackRate ?? 1,
            emptySubtitleTrack: subtitles.length === 0,
            recordingEnabled: true,
            recording: mineIntervalStartTimestamp !== undefined,
            previousSubtitleTimestamp:
                adjacentSubtitle(false, timestamp, subtitles, playbackSettings.seekableTracks)?.originalStart ??
                undefined,
            nextSubtitleTimestamp:
                adjacentSubtitle(true, timestamp, subtitles, playbackSettings.seekableTracks)?.originalStart ??
                undefined,
            currentTimestamp: timestamp,
            postMineAction: settings.clickToMineDefaultAction,
            subtitleDisplaying: showSubtitles.length > 0,
            subtitlesAreVisible: displaySubtitles,
            playModes: Array.from(playModes),
            themeType: settings.themeType,
        };
    };
    const topOverlayClearance = mobileOverlayVisible ? overlayContainerHeight : 0;
    const topSubtitleMinOffset =
        isMobile && topSafeAreaEnabled
            ? `calc(${topOverlayClearance}px + ${iosStatusBarClearanceTop})`
            : topOverlayClearance;
    const bottomControlsClearance = bottomControlsHeight > 0 ? bottomControlsHeight + bottomControlsSubtitleGapPx : 0;
    const bottomSubtitleMinOffset =
        isMobile && bottomSafeAreaEnabled
            ? `max(${bottomControlsClearance}px, env(safe-area-inset-bottom))`
            : bottomControlsClearance;
    const alertAnchor = subtitleAlignments[0] === 'top' ? 'bottom' : 'top';
    const playbackAlert = (
        <Alert
            inline
            open={alert.open}
            disableAutoHide={alertDisableAutoHide}
            onClose={handleAlertClosed}
            notifications={alert.notifications}
            useAppLogo={false}
        />
    );
    const resumePlaybackPrompt = useMemo(
        () => (
            <>
                {t('info.resumePlaybackPrompt', {
                    time: timeDurationDisplay(pendingPlaybackPosition ?? 0, pendingPlaybackPosition ?? 0, false),
                })}
                <Button
                    size="small"
                    color="inherit"
                    style={{ pointerEvents: 'auto', marginLeft: 12 }}
                    onClick={() => {
                        if (canSeek()) void playbackEngineRef.current?.resumePlaybackPosition();
                    }}
                >
                    {t('info.resumePlaybackButton')}
                </Button>
            </>
        ),
        [canSeek, pendingPlaybackPosition, t]
    );

    if (!playerChannelSubscribed || lastControlType === undefined) {
        return null;
    }

    return (
        <div
            ref={containerRef}
            style={
                {
                    '--asb-video-width': `${windowWidth}px`,
                } as React.CSSProperties
            }
            onClick={isMobile ? handleContainerClick : undefined}
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            className={`${classes.root} ${ASB_TOKEN_CONTAINER_CLASS}`}
            tabIndex={-1}
        >
            <AlertStack anchor="bottom">
                <Alert
                    inline
                    open={resumePlaybackSnackbar.open}
                    onClose={resumePlaybackSnackbar.close}
                    onMouseEnter={resumePlaybackSnackbar.onMouseEnter}
                    onMouseLeave={resumePlaybackSnackbar.onMouseLeave}
                    autoHideDuration={0}
                    disableAutoHide={true}
                    useAppLogo={false}
                    severity="info"
                >
                    {resumePlaybackPrompt}
                </Alert>
                {alertAnchor === 'bottom' && playbackAlert}
            </AlertStack>
            <AlertStack anchor="top">
                {alertAnchor === 'top' && playbackAlert}
                {videoLoadNotifications.conversion && (
                    <MuiAlert severity="info">
                        {[
                            remuxedVideo.state === 'on-demand' &&
                                t('info.videoAdaptationStarted', {
                                    ext: getExtension(remuxedVideo.source.file.name).slice(1).toUpperCase() || 'VIDEO',
                                }),
                            transcodedAudio.state === 'on-demand' &&
                                t('info.audioConversionStarted', {
                                    codec: transcodedAudio.codecName ?? '',
                                }),
                        ]
                            .filter(Boolean)
                            .join(' ')}
                    </MuiAlert>
                )}
                {videoLoadNotifications.loading && <MuiAlert severity="info">{t('info.videoLoadingDelayed')}</MuiAlert>}
            </AlertStack>
            <MobileVideoOverlay
                model={mobileOverlayModel()}
                className={classes.mobileOverlay}
                anchor="top"
                tooltipsEnabled={!isMobile}
                initialControlType={lastControlType}
                flexDirection="column"
                onScrollToControlType={setLastControlType}
                onMineSubtitle={() => inferAndExecuteMiningBehavior(settings.clickToMineDefaultAction)}
                onToggleRecording={handleToggleRecording}
                onCopyCurrentSubtitle={handleCopyCurrentSubtitle}
                onTakeScreenshot={lastMinedRecord ? handleTakeScreenshot : undefined}
                onOffset={handleOffsetChange}
                onPlaybackRate={handlePlaybackRateChange}
                seekDuration={miscSettings.seekDuration}
                speedChangeStep={miscSettings.speedChangeStep}
                recipes={hasSubtitles && supportsDictionaryPlayback ? miscSettings.recipes : undefined}
                activeRecipeId={miscSettings.activeRecipeId}
                onRecipeSelected={(activeRecipeId) => onSettingsChanged({ activeRecipeId })}
                onPlayModeSelected={handlePlayMode}
                onSeek={handleSeekByTimestamp}
                onToggleSubtitles={handleSubtitlesToggle}
                subtitleTracks={subtitleTrackItems}
                onToggleSubtitleTrack={handleToggleSubtitleTrack}
                selectedToken={touchSelectedToken}
                selectedTokenStatusColors={touchSelectedTokenStatusColors}
                onMarkTokenStatus={handleMarkTouchTokenStatus}
                onToggleTokenIgnored={handleToggleTouchTokenIgnored}
                onClearSelectedToken={clearTouchSelectedToken}
                onPlayModeSelectorOpened={handlePlayModeSelectorOpened}
                onPlayModeSelectorClosed={handlePlayModeSelectorClosed}
            />
            <video
                playsInline
                preload="auto"
                controls={false}
                onClick={isMobile ? undefined : handleClick}
                onDoubleClick={isMobile ? undefined : handleDoubleClick}
                className={[
                    classes.video,
                    !showCursor && classes.cursorHidden,
                    pictureInPicture?.active && classes.inPictureInPicture,
                ]
                    .filter(Boolean)
                    .join(' ')}
                ref={videoRefCallback}
                src={videoSrc}
                onMouseOver={handleVideoMouseOver}
            />
            {/* iOS defers loading <video> until play() and blocks programmatic muted priming when Auto-Play Video Previews is off (plus muted priming interferes with converted audio), so show a Play button until frame 0 loads. */}
            {showIosPlayOverlay && (
                <IconButton
                    aria-label="Play"
                    className={classes.iosPlayOverlayButton}
                    onClick={(e) => {
                        e.stopPropagation();
                        handlePlay();
                    }}
                >
                    <PlayArrowIcon style={{ fontSize: 48 }} />
                </IconButton>
            )}
            {doubleTapSeekIndicator && (
                <div
                    aria-hidden="true"
                    className={`${classes.doubleTapSeekIndicator} ${
                        doubleTapSeekIndicator.side === 'left' ? classes.doubleTapSeekLeft : classes.doubleTapSeekRight
                    }`}
                >
                    {doubleTapSeekIndicator.side === 'left' ? <FastRewindIcon /> : <FastForwardIcon />}
                    <span>{formatDoubleTapSeekDelta(doubleTapSeekIndicator.deltaMs)}</span>
                </div>
            )}
            {/* this audio replaces the video's own audio track when the browser can't decode it */}
            {externalAudioInUse && <audio preload="auto" style={{ display: 'none' }} ref={externalAudioRefCallback} />}
            {/* Optional blur mask overlay; constrained to the video bounds within the player container */}
            {blurOverlayVisible && <BlurOverlay anchorRef={containerRef} containerRef={videoRef} />}
            {/* this video is for getting the seek preview below */}
            {miscSettings.thumbnailPreview && canPreviewThumbnails && (
                <video
                    src={videoFile}
                    muted
                    preload="none"
                    autoPlay={false}
                    style={{ position: 'absolute', left: '-9999px' }}
                    ref={(node) => {
                        hiddenVideoRef.current = node;
                        setHiddenVideoReady(Boolean(node));
                    }}
                />
            )}
            {topSubtitleElements.length > 0 && (
                <SubtitleContainer
                    alignment={'top'}
                    subtitleSettings={subtitleSettings}
                    minOffset={topSubtitleMinOffset}
                    subtitleZIndex={settings.subtitleAboveThumbnail}
                >
                    {topSubtitleElements}
                </SubtitleContainer>
            )}
            {bottomSubtitleElements.length > 0 && (
                <SubtitleContainer
                    alignment={'bottom'}
                    subtitleSettings={subtitleSettings}
                    minOffset={bottomSubtitleMinOffset}
                    subtitleZIndex={settings.subtitleAboveThumbnail}
                >
                    {bottomSubtitleElements}
                </SubtitleContainer>
            )}
            <Controls
                videoWidth={videoWidth}
                videoHeight={videoHeight}
                mousePositionRef={mousePositionRef}
                onBottomControlsHeightChange={setBottomControlsHeight}
                clock={clock}
                length={lengthMs}
                bufferedRange={bufferedRange}
                audioTracks={transcodedAudio.required ? undefined : audioTracks}
                selectedAudioTrack={selectedAudioTrack}
                subtitlesToggle={!isMobile && subtitles && subtitles.length > 0}
                subtitlesEnabled={displaySubtitles}
                offsetEnabled={!isMobile && hasSubtitles}
                offset={offset}
                playbackRate={videoRef.current?.playbackRate ?? 1}
                playbackRateEnabled={!isMobile}
                fullscreenEnabled={fullscreenSupported}
                fullscreen={fullscreen}
                pictureInPicture={pictureInPicture}
                popOut={popOut}
                volumeEnabled={!isMobile}
                popOutEnabled={!isMobile}
                playModeEnabled={!isMobile && hasSubtitles}
                playModes={playModes}
                previewEnabled={settings.thumbnailPreview && canPreviewThumbnails}
                hideSubtitlePlayerToggleEnabled={hideSubtitlePlayerToggleEnabled}
                subtitlePlayerHidden={subtitlePlayerHidden}
                subtitlePlayerStacked={stackedPortrait}
                onPlay={handlePlay}
                onPause={handlePause}
                onSeek={handleSeek}
                onSeekPreview={handleSeekPreview}
                onAudioTrackSelected={handleAudioTrackSelected}
                onSubtitlesToggle={handleSubtitlesToggle}
                onFullscreenToggle={handleFullscreenToggle}
                onVolumeChange={handleVolumeChange}
                onOffsetChange={handleOffsetChange}
                onPlaybackRateChange={handlePlaybackRateChange}
                onPopOutToggle={handlePopOutToggle}
                recipes={!isMobile && hasSubtitles && supportsDictionaryPlayback ? miscSettings.recipes : undefined}
                activeRecipeId={miscSettings.activeRecipeId}
                onRecipeSelect={(activeRecipeId) => onSettingsChanged({ activeRecipeId })}
                onPlayMode={handlePlayMode}
                onHideSubtitlePlayerToggle={handleHideSubtitlePlayerToggle}
                playbackPreferences={playbackPreferences}
                showOnMouseMovement={false}
                theaterModeToggleEnabled={theaterModeToggleEnabled}
                theaterModeEnabled={appBarHidden}
                topSafeAreaEnabled={topSafeAreaEnabled}
                bottomSafeAreaEnabled={bottomSafeAreaEnabled}
                onTheaterModeToggle={handleTheaterModeToggle}
                subtitleAlignment={subtitleAlignments[0]}
                subtitleAlignmentEnabled={subtitleAlignments.length === 1}
                onSubtitleAlignment={handleSubtitleAlignment}
                onLoadSubtitles={popOut ? undefined : handleLoadSubtitles}
                blurOverlayEnabled={blurOverlayVisible}
                onBlurOverlayToggle={handleBlurOverlayToggle}
                timestampPreviewEnabled={true}
            />
        </div>
    );
}
