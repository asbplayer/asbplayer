import { resolveSubtitleReference } from '@project/common/subtitle-reader/subtitle-stream';
import type { SubtitleSourceProducer, SubtitleSourceState } from '@project/common/subtitle-reader/subtitle-stream';
import { settingsWithActiveRecipe } from '@project/common/settings/settings-recipes';
import { supportsNativeAudioRecording } from '@project/common/audio-clip';
import React, { useEffect, useLayoutEffect, useState, useMemo, useCallback, useRef, useImperativeHandle } from 'react';
import type { MutableRefObject } from 'react';

import { makeStyles } from '@mui/styles';
import Button from '@mui/material/Button';
import { useTranslation } from 'react-i18next';
import { v4 as uuidv4 } from 'uuid';
import { AutoPausePreference, PlayMode, PostMinePlayback } from '@project/common/model';
import type { ForceCaptureKind } from '@project/common/external-commands/commands';
import type {
    AudioTrackModel,
    CardModel,
    CardTextFieldValues,
    IndexedSubtitleModel,
    PlaybackState,
    PostMineAction,
    SubtitleModel,
    DisplaySubtitleModel,
    RequestSubtitlesResponse,
    VideoTabModel,
    FfmpegAudioClip,
    TranscodedAudioPayload,
    RemuxedVideoPayload,
} from '@project/common';
import { canMineWithAudio } from '@project/common/audio-transcode';
import { registerFfmpegMediaSource } from '@project/common/media-stream/ffmpeg-media-source';
import type { VideoRemuxHost } from '@project/common/video-remux';
import { useFfmpegAudioClip } from '@project/common/app/ui/hooks/use-ffmpeg-audio-clip';
import type { FfmpegAudioClipTarget } from '@project/common/app/ui/hooks/use-ffmpeg-audio-clip';
import { useRemuxedVideo } from '@project/common/app/ui/hooks/use-remuxed-video';

import { ApplyStrategy, TokenState, VideoSubtitleSplitBehavior } from '@project/common/settings';
import type { AsbplayerSettings, SettingsProvider, TokenStatus } from '@project/common/settings';
import { isIOS, isMobile } from 'react-device-detect';

import type { DictionaryProvider } from '@project/common/dictionary-db';
import { SubtitleCollection } from '@project/common/subtitle-collection';
import { mergeSubtitleAnnotations, SubtitleAnnotations } from '@project/common/annotations';
import { HoveredToken } from '@project/common/annotations/dom-hovered-token';
import { showTokenCollectionFeedback } from '@project/common/annotations/dom-token-feedback';
import { bindNativeTokenSelection } from '@project/common/annotations/dom-native-selection';
import type { SubtitleReader } from '@project/common/subtitle-reader';
import type { KeyBinder } from '@project/common/key-binder';
import { asbTrace } from '@project/common/util/log';
import {
    autoCopySubtitleText,
    clampMediaTimestamp,
    download,
    formatAsSignedMs,
    surroundingSubtitles,
    timeDurationDisplay,
    ensureStoragePersisted,
} from '@project/common/util';
import PlaybackEngine, {
    formatRecipeNotification,
    formatRecipeSettingLockedNotification,
} from '@project/common/playback/playback-engine';
import { playbackModeNotificationJoin } from '@project/common/playback/controllers/playback-mode-controller';
import BroadcastChannelVideoProtocol from '@project/common/app/services/broadcast-channel-video-protocol';
import ChromeTabVideoProtocol from '@project/common/app/services/chrome-tab-video-protocol';
import Clock from '@project/common/playback/media/clock';
import Controls from '@project/common/app/ui/components/Controls';
import type { Point } from '@project/common/app/ui/components/Controls';

import Grid from '@mui/material/Grid';
import MediaAdapter from '@project/common/app/services/media-adapter';
import SubtitlePlayer, { minSubtitlePlayerSize } from '@project/common/app/ui/components/SubtitlePlayer';
import type { SubtitlePlayerHandle } from '@project/common/app/ui/components/SubtitlePlayer';
import VideoChannel from '@project/common/app/services/video-channel';
import type ChromeExtension from '@project/common/app/services/chrome-extension';
import type PlaybackPreferenceController from '@project/common/playback/controllers/playback-preference-controller';
import { useWindowSize } from '@project/common/ui/hooks/use-window-size';
import { useSubtitleTracks } from '@project/common/app/ui/hooks/use-subtitle-tracks';
import { useSubtitlePickerPlayback } from '@project/common/app/ui/hooks/use-subtitle-picker-playback';
import { useAppBarHeight } from '@project/common/ui/hooks/use-app-bar-height';
import { createBlobUrl } from '@project/common/util/blob-url';
import type { MiningContext } from '@project/common/app/services/mining-context';
import type { SeekTimestampCommand, ExternalCommandDispatcher } from '@project/common/external-commands';
import { localMediaId } from '@project/common/external-commands/media';
import {
    calculateStackedPortraitVideoHeight,
    calculateSubtitlePlayerMinResizeWidth,
    clampSubtitlePlayerSize,
    minPortraitVideoHeightPx,
    resolveVideoSubtitleSplitLayout,
} from '@project/common/app/ui/components/video-subtitle-split';
import { iosStatusBarClearanceTop } from '@project/common/ui/components/PanelDialog';
import type { MediaSources } from '@project/common/media-sources';
import AnimationFrameTimingDriver from '@project/common/playback/media/animation-frame-timing-driver';

import {
    buildPlaybackTimelineExportPlan,
    playbackTimelineSettingsSummary,
    playbackTimelineToHtml,
} from '@project/common/playback/timeline/playback-timeline-html';
import type {
    PlaybackTimelineModeLabels,
    PlaybackTimelineOptionLabels,
} from '@project/common/playback/timeline/playback-timeline-html';

import { createTheme } from '@project/common/ui/theme/theme';
import Alert, { AlertStack } from '@project/common/app/ui/components/Alert';
import type { AlertNotification } from '@project/common/app/ui/components/Alert';
import { useTranscodedAudio } from '@project/common/app/ui/hooks/use-transcoded-audio';
import type { MediaTimeRange } from '@project/common/playback/media/media';
import type { AudioTranscodeHost } from '@project/common/audio-transcode';
import useSnackbar from '@project/common/ui/hooks/use-snackbar';
import {
    claimTokenSelectionFocus,
    releaseTokenSelectionFocus,
    restoreClaimedTokenSelectionFocus,
} from '@project/common/app/ui/hooks/use-token-selection';

const minVideoPlayerWidth = 300;
const subtitleCollectionOptions = { returnLastShown: true, returnNextToShow: true, showingCheckRadiusMs: 150 };
const useStyles = makeStyles(() => ({
    root: {
        height: '100%',
        position: 'relative',
        overflowX: 'hidden',
    },
    container: {
        width: '100%',
        height: '100%',
    },
    videoFrame: {
        width: '100%',
        height: '100%',
        border: 0,
        display: 'block',
    },
}));

function trackLengthMs(videoDuration: number | undefined, subtitles: SubtitleModel[] | undefined): number {
    let subtitlesLength;
    if (subtitles && subtitles.length > 0) {
        subtitlesLength = subtitles[subtitles.length - 1].originalEnd;
    } else {
        subtitlesLength = 0;
    }

    const videoLength = videoDuration ? 1000 * videoDuration : 0;
    return Math.max(videoLength, subtitlesLength);
}

function subtitlesForPlayer<T extends IndexedSubtitleModel>(subtitles: readonly T[]): T[] {
    return subtitles.map((subtitle) => ({ ...subtitle }));
}

function pause(clock: Clock, mediaAdapter: MediaAdapter, forwardToMedia: boolean) {
    clock.stop();

    if (forwardToMedia) {
        mediaAdapter.pause();
    }
}

interface PlayerProps {
    subtitleProducer?: SubtitleSourceProducer;
    audioTranscodeHost?: AudioTranscodeHost;
    videoRemuxHost?: VideoRemuxHost;
    subtitlePickerOpen: boolean;
    resumePlaybackBlocked: boolean;
    sources?: MediaSources;
    subtitles: DisplaySubtitleModel[];
    mediaId?: string;
    subtitleReader: SubtitleReader;
    dictionaryProvider: DictionaryProvider;
    settingsProvider: SettingsProvider;
    settings: AsbplayerSettings;
    onSettingsChanged: (settings: Partial<AsbplayerSettings>) => void;
    profile?: string;
    playbackPreferences: PlaybackPreferenceController;
    keyBinder: KeyBinder;
    extension: ChromeExtension;
    supportsDictionaryPlayback: boolean;
    videoFrameRef?: MutableRefObject<HTMLIFrameElement | null>;
    videoChannelRef?: MutableRefObject<VideoChannel | null>;
    drawerOpen: boolean;
    appBarHidden: boolean;
    showCopyButton: boolean;
    videoFullscreen: boolean;
    hideSubtitlePlayer: boolean;
    videoPopOut: boolean;
    tab?: VideoTabModel;
    availableTabs: VideoTabModel[];
    miningContext: MiningContext;
    origin: string;
    statisticsOverlay?: React.ReactNode;
    onError: (error: any) => void;
    onUnloadVideo: (url: string) => void;
    onCopy: (card: CardModel, postMineAction: PostMineAction | undefined, forceCapture?: ForceCaptureKind[]) => void;
    onLoaded: (file: File[]) => void;
    onTabSelected: (tab: VideoTabModel) => void;
    onAnkiDialogRequest: () => void;
    onAnkiDialogRewind: () => void;
    onAppBarToggle: () => void;
    onHideSubtitlePlayer: () => void;
    onVideoPopOut: () => void;
    onSubtitles: React.Dispatch<React.SetStateAction<DisplaySubtitleModel[] | undefined>>;
    onSubtitleSourcesChanged?: (sources: readonly SubtitleSourceState[]) => void;
    onLoadSubtitles?: () => void;
    disableKeyEvents: boolean;
    jumpToSubtitle?: SubtitleModel;
    onJumpToSubtitleHandled?: () => void;
    rewindSubtitle?: SubtitleModel;
    hideControls?: boolean;
    forceCompressedMode?: boolean;
    externalCommands?: ExternalCommandDispatcher;
    playbackTimelineFileName?: string;
    playbackTimelineModeLabels: PlaybackTimelineModeLabels;
    playbackTimelineOptionLabels: PlaybackTimelineOptionLabels;
}

export interface PlayerRef {
    downloadSubtitleTimeline: () => void;
}

const Player = React.memo(React.forwardRef<PlayerRef, PlayerProps>(PlayerComponent));

/** Send only cross-document playback and FFmpeg clip state across the channel. */
function toTranscodedAudioPayload(
    conversion: ReturnType<typeof useTranscodedAudio>,
    ffmpegClip: FfmpegAudioClip | undefined
): TranscodedAudioPayload {
    const { required, replacesMediaSource, codecName } = conversion;
    if (conversion.state === 'on-demand') {
        return {
            state: 'on-demand',
            conversionId: conversion.conversionId,
            file: conversion.file,
            trackIndex: conversion.trackIndex,
            required,
            replacesMediaSource,
            codecName,
            ffmpegClip,
        };
    }
    return { state: conversion.state, required, replacesMediaSource, codecName, ffmpegClip };
}

function toRemuxedVideoPayload(remux: ReturnType<typeof useRemuxedVideo>): RemuxedVideoPayload {
    if (remux.state === 'failed') return { state: 'failed' };
    if (remux.state !== 'on-demand') return { state: 'idle' };
    return {
        state: 'on-demand',
        remuxId: remux.remuxId,
        source: remux.source,
        trackIndex: remux.trackIndex,
        mimeType: remux.mimeType,
    };
}

function buildVideoPlayerUrl({
    origin,
    videoFileUrl,
    channelId,
    popOut,
    replaceMediaSource,
}: {
    origin: string;
    videoFileUrl: string;
    channelId: string;
    popOut: boolean;
    replaceMediaSource: boolean;
}) {
    return (
        origin +
        '?video=' +
        encodeURIComponent(videoFileUrl) +
        '&channel=' +
        channelId +
        '&popout=' +
        String(popOut) +
        (replaceMediaSource ? '&replace-source=true' : '')
    );
}

// Apply offsets to the latest state so late offset messages preserve newly loaded subtitles.
const subtitleOffsetUpdate = (offset: number) => (subtitles: DisplaySubtitleModel[] | undefined) => {
    if (subtitles === undefined) return subtitles;
    const length = subtitles.reduce((end, subtitle) => Math.max(end, subtitle.originalEnd + offset), 0);
    return subtitles.map((subtitle, index) => ({
        ...subtitle,
        start: subtitle.originalStart + offset,
        end: subtitle.originalEnd + offset,
        displayTime: timeDurationDisplay(subtitle.originalStart + offset, length),
        displayEndTime: timeDurationDisplay(subtitle.originalEnd + offset, length),
        index,
    }));
};

function PlayerComponent(
    {
        sources,
        audioTranscodeHost,
        videoRemuxHost,
        subtitleProducer,
        subtitlePickerOpen,
        resumePlaybackBlocked,
        subtitles,
        mediaId,
        subtitleReader,
        dictionaryProvider,
        settingsProvider,
        settings,
        onSettingsChanged,
        profile,
        playbackPreferences,
        keyBinder,
        extension,
        supportsDictionaryPlayback,
        videoFrameRef,
        videoChannelRef,
        drawerOpen,
        appBarHidden,
        showCopyButton,
        videoFullscreen,
        hideSubtitlePlayer,
        videoPopOut,
        tab,
        availableTabs,
        miningContext,
        origin,
        statisticsOverlay,
        onError,
        onUnloadVideo,
        onCopy,
        onLoaded,
        onTabSelected,
        onAnkiDialogRequest,
        onAppBarToggle,
        onHideSubtitlePlayer,
        onVideoPopOut,
        onSubtitles,
        onSubtitleSourcesChanged,
        onLoadSubtitles,
        disableKeyEvents,
        jumpToSubtitle,
        onJumpToSubtitleHandled,
        rewindSubtitle,
        hideControls,
        forceCompressedMode,
        externalCommands,
        playbackTimelineFileName,
        playbackTimelineModeLabels,
        playbackTimelineOptionLabels,
    }: PlayerProps,
    ref: React.ForwardedRef<PlayerRef>
) {
    const { t } = useTranslation();
    const hasSubtitles = Boolean(subtitles?.length);
    const playbackSettings = useMemo(
        () => (hasSubtitles ? settingsWithActiveRecipe(settings) : settings),
        [hasSubtitles, settings]
    );
    const [playModes, setPlayModes] = useState<Set<PlayMode>>(() => new Set([PlayMode.normal]));
    const playModesRef = useRef<Set<PlayMode>>(playModes);
    playModesRef.current = playModes;
    const subtitlesRef = useRef<DisplaySubtitleModel[]>(undefined);
    const sourceStatesRef = useRef<readonly SubtitleSourceState[]>([]);
    const annotationSubtitlesRef = useRef<DisplaySubtitleModel[]>(undefined);
    subtitlesRef.current = subtitles;
    const [subtitleCollection, setSubtitleCollection] = useState<
        SubtitleAnnotations | SubtitleCollection<DisplaySubtitleModel>
    >(SubtitleCollection.empty<DisplaySubtitleModel>());
    const subtitleCollectionRef = useRef<SubtitleAnnotations | SubtitleCollection<DisplaySubtitleModel>>(
        subtitleCollection
    );
    subtitleCollectionRef.current = subtitleCollection;

    const subtitleTracks = sources?.subtitleTracks;
    const videoFile = sources?.videoFile;
    const videoFileUrl = sources?.videoFileUrl;
    const tabId = tab?.id;
    const tabSrc = tab?.src;
    const playbackPositionKey = videoFile?.file.name;
    const ffmpegSource = useMemo(
        () =>
            videoFile && audioTranscodeHost && videoRemuxHost ? { id: videoFile.id, file: videoFile.file } : undefined,
        [videoFile, audioTranscodeHost, videoRemuxHost]
    );
    const remuxedVideo = useRemuxedVideo(ffmpegSource);
    const failVideoRemux = remuxedVideo.fail;
    const remuxedVideoRef = useRef(remuxedVideo);
    remuxedVideoRef.current = remuxedVideo;
    const transcodedAudio = useTranscodedAudio({
        videoFile: remuxedVideo.state === 'idle' || remuxedVideo.state === 'on-demand' ? videoFile : undefined,
        host: audioTranscodeHost,
        audioTrackIndex: sources?.audioTrackIndex,
        requireExternalAudio: remuxedVideo.state === 'on-demand',
    });
    const mediaProbeReady =
        remuxedVideo.state !== 'probing' &&
        (remuxedVideo.state === 'failed' ||
            !videoFile ||
            !audioTranscodeHost ||
            transcodedAudio.probedFile === videoFile);
    // Keep replaceMediaSource enabled on failure so the iframe never falls back to loading an unplayable
    // container/codec blob URL directly while the error alert is shown.
    const replaceMediaSource =
        remuxedVideo.state === 'on-demand' ||
        remuxedVideo.state === 'failed' ||
        Boolean(transcodedAudio.replacesMediaSource);
    const failAudioConversion = transcodedAudio.fail;
    const transcodedAudioRef = useRef(transcodedAudio);
    transcodedAudioRef.current = transcodedAudio;
    const syntheticPlayback = videoFileUrl === undefined && tab === undefined && !!subtitleTracks?.length;
    const playModeEnabled = subtitles && subtitles.length > 0 && Boolean(videoFileUrl);
    const [subtitlePlayerResizing, setSubtitlePlayerResizing] = useState<boolean>(false);
    const [lastJumpToTopTimestamp, setLastJumpToTopTimestamp] = useState<number>(0);
    const [offset, setOffset] = useState<number>(0);
    const offsetRef = useRef(offset);
    offsetRef.current = offset;
    const [playbackRate, setPlaybackRate] = useState<number>(settings.playbackRate);
    const [alert, setAlert] = useState<{ open: boolean; notifications: AlertNotification[] }>({
        open: false,
        notifications: [],
    });
    const [audioTracks, setAudioTracks] = useState<AudioTrackModel[]>();
    const [mediaBufferedRange, setMediaBufferedRange] = useState<MediaTimeRange>();
    const [selectedAudioTrack, setSelectedAudioTrack] = useState<string>();
    const nativeAudioTrackIndex = useMemo(() => {
        if (!audioTracks?.length || !selectedAudioTrack) return;
        const index = audioTracks.findIndex((track) => track.id === selectedAudioTrack);
        return index >= 0 ? index : undefined;
    }, [audioTracks, selectedAudioTrack]);
    const ffmpegAudioClipTarget = useMemo<FfmpegAudioClipTarget>(() => {
        if (transcodedAudio.state === 'on-demand') return { mode: 'track', trackIndex: transcodedAudio.trackIndex };
        if (
            remuxedVideo.state === 'idle' &&
            transcodedAudio.state === 'idle' &&
            !transcodedAudio.required &&
            (settings.useFfmpegForAudioCapture || !supportsNativeAudioRecording())
        ) {
            return { mode: 'native', trackIndex: nativeAudioTrackIndex };
        }
        return { mode: 'disabled' };
    }, [
        transcodedAudio.state,
        transcodedAudio.trackIndex,
        transcodedAudio.required,
        remuxedVideo.state,
        settings.useFfmpegForAudioCapture,
        nativeAudioTrackIndex,
    ]);
    const ffmpegAudioClip = useFfmpegAudioClip(ffmpegSource, ffmpegAudioClipTarget);
    const ffmpegAudioClipRef = useRef(ffmpegAudioClip);
    ffmpegAudioClipRef.current = ffmpegAudioClip;
    const [channelId, setChannelId] = useState<string>();
    const [channel, setChannel] = useState<VideoChannel>();
    const videoDurationRef = useRef<number>(0);
    const channelRef = useRef<VideoChannel>(undefined);
    channelRef.current = channel;
    const [wasPlayingWhenMiningStarted, setWasPlayingWhenMiningStarted] = useState<boolean>();
    const hideSubtitlePlayerRef = useRef<boolean>(undefined);
    hideSubtitlePlayerRef.current = hideSubtitlePlayer;
    const [disabledSubtitleTracks, setDisabledSubtitleTracks] = useState<{ [track: number]: boolean }>({});
    useEffect(() => {
        asbTrace('playback/player', 'Subtitle list track display state', { disabledSubtitleTracks });
    }, [disabledSubtitleTracks]);
    const mousePositionRef = useRef<Point>({ x: 0, y: 0 });
    const mediaAdapter = useMemo(() => {
        asbTrace('playback/player', 'Creating media adapter', {
            hasChannel: channel !== undefined,
            hasVideoFileUrl: videoFileUrl !== undefined,
            hasTab: tab !== undefined,
        });
        if (videoFileUrl || tab) {
            return new MediaAdapter({ current: channel });
        }

        return new MediaAdapter({ current: undefined });
    }, [channel, videoFileUrl, tab]);
    const clock = useMemo<Clock>(() => new Clock(() => performance.now()), []);
    const clockRef = useRef<Clock>(clock);
    clockRef.current = clock;
    const syntheticPlaybackEngineRef = useRef<PlaybackEngine<DisplaySubtitleModel>>(undefined);
    const getSubtitleOffset = useCallback(
        () => syntheticPlaybackEngineRef.current?.currentSubtitleOffset ?? offsetRef.current,
        []
    );
    const subtitlePlayerRef = useRef<SubtitlePlayerHandle>(null);
    const profileRef = useRef(profile);
    const applyOffsetRef = useRef<(offset: number, forwardToVideo: boolean) => void>(undefined);
    const [pendingPlaybackPosition, setPendingPlaybackPosition] = useState<number>();
    const [resumeSubtitlesReady, setResumeSubtitlesReady] = useState(true);
    const resumePlaybackSnackbar = useSnackbar({
        open: pendingPlaybackPosition !== undefined,
        refreshKey: resumeSubtitlesReady,
        onClose: () => syntheticPlaybackEngineRef.current?.dismissPlaybackPosition(),
        onTimeout: () => {
            if (resumeSubtitlesReady) syntheticPlaybackEngineRef.current?.dismissPlaybackPosition();
        },
    });
    const [videoAspectRatio, setVideoAspectRatio] = useState<number>();
    useEffect(() => {
        setVideoAspectRatio(undefined);
    }, [videoFileUrl]);
    const [playbackState, setPlaybackState] = useState<PlaybackState>();
    const appBarHeight = useAppBarHeight();
    const classes = useStyles();
    const calculateLengthMs = (videoDurationRef: MutableRefObject<number>, playerSubtitles = subtitlesRef.current) =>
        trackLengthMs(videoDurationRef.current, playerSubtitles);

    const handleDownloadSubtitleTimeline = useCallback(() => {
        const displaySubtitles = subtitlesRef.current ?? [];
        const timelineSettingsSummary = playbackTimelineSettingsSummary(playbackSettings, playbackTimelineOptionLabels);
        const timelineTracks = [...new Set(displaySubtitles.map((subtitle) => subtitle.track))]
            .sort((left, right) => left - right)
            .map((track) => ({
                track,
                label: playbackTimelineOptionLabels.subtitleTrack(track + 1),
            }));
        const selectedTrack = timelineTracks[0]?.track;
        const playbackSubtitles =
            selectedTrack === undefined ? [] : displaySubtitles.filter((subtitle) => subtitle.track === selectedTrack);
        const currentPlayModes = syntheticPlaybackEngineRef.current?.playbackModes ?? playModesRef.current;
        const playbackPlan = buildPlaybackTimelineExportPlan({
            subtitles: playbackSubtitles,
            durationMs: calculateLengthMs(videoDurationRef, displaySubtitles),
            settings: playbackSettings,
            playbackRate,
        });
        const title = playbackTimelineFileName ?? 'Subtitle playback timeline';
        download(
            new Blob(
                [
                    playbackTimelineToHtml({
                        plan: playbackPlan,
                        themeColor: createTheme(playbackSettings.themeType).palette.primary.main,
                        title,
                        modeLabels: playbackTimelineModeLabels,
                        timelineOptionsTitle: timelineSettingsSummary.title,
                        timelineOptions: timelineSettingsSummary.options,
                        timelineSettings: timelineSettingsSummary.settings,
                        timelineTracks,
                        initialModeVisibility: {
                            normal: currentPlayModes.has(PlayMode.normal),
                            fastForward: currentPlayModes.has(PlayMode.fastForward),
                            condensed: currentPlayModes.has(PlayMode.condensed),
                            autoPauseAtStart:
                                currentPlayModes.has(PlayMode.autoPause) &&
                                playbackSettings.autoPausePreference !== AutoPausePreference.atEnd,
                            autoPauseAtEnd:
                                currentPlayModes.has(PlayMode.autoPause) &&
                                playbackSettings.autoPausePreference !== AutoPausePreference.atStart,
                            repeat: currentPlayModes.has(PlayMode.repeat),
                        },
                        timelineSubtitles: displaySubtitles,
                    }),
                ],
                { type: 'text/html' }
            ),
            `${title}.html`
        );
    }, [
        playbackRate,
        playbackTimelineFileName,
        playbackTimelineModeLabels,
        playbackTimelineOptionLabels,
        playbackSettings,
    ]);

    const canSeek = useCallback(
        () => !isIOS || !videoFileUrl || channelRef.current?.firstFrameLoaded === true,
        [videoFileUrl]
    );
    const seek = useCallback(
        async (time: number, clock: Clock, forwardToMedia: boolean, options: { readonly paused: boolean }) => {
            if (forwardToMedia && !canSeek()) return;
            const clampedTime = clampMediaTimestamp(time, (channelRef.current?.duration ?? 0) * 1000);
            clock.setTime(clampedTime, options);

            if (forwardToMedia) {
                await mediaAdapter.seek(clampedTime / 1000);
            }
        },
        [canSeek, mediaAdapter]
    );

    const updatePlaybackRate = useCallback(
        (playbackRate: number, forwardToMedia: boolean) => {
            if (clock.rate !== playbackRate) {
                clock.rate = playbackRate;
                setPlaybackRate(playbackRate);
                if (forwardToMedia) mediaAdapter.playbackRate(playbackRate);
            }
        },
        [clock, mediaAdapter]
    );

    const notifyOffset = useCallback((offset: number, key: string) => {
        setAlert({
            open: true,
            notifications: [{ key, message: formatAsSignedMs(offset), severity: 'info' }],
        });
    }, []);

    const notifyPlaybackRate = useCallback(
        (options: ReturnType<PlaybackEngine<DisplaySubtitleModel>['playbackRateChanged']>) => {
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

    const synchronizePlaybackModes = useCallback((modes: ReadonlySet<PlayMode>) => {
        const synchronizedModes = new Set(modes);
        playModesRef.current = synchronizedModes;
        setPlayModes(synchronizedModes);
    }, []);

    useEffect(() => {
        if (!syntheticPlayback) {
            setPlaybackState(undefined);
            return;
        }

        asbTrace('playback/player', 'Creating synthetic playback owner', {
            subtitleCount: subtitlesRef.current?.length ?? 0,
            hasPlaybackPositionKey: playbackPositionKey !== undefined,
            appIntegration: extension.supportsAppIntegration,
        });
        const playbackEngine = new PlaybackEngine({
            settingsProvider,
            appIntegration: extension.supportsAppIntegration,
            autoPauseCorrectionDisabled: false,
            guardBackgroundPlayback: false,
            subtitles: subtitlesRef.current ?? [],
            sources: sourceStatesRef.current,
            playbackModesDisabled: true,
            playbackModesSuppressed: false,
            playbackPositionKeys: playbackPositionKey ? [playbackPositionKey] : [],
            timingDriver: new AnimationFrameTimingDriver({
                paused: () => !clock.running,
                durationMs: () => trackLengthMs(undefined, subtitlesRef.current),
                currentTimeMs: () => clock.time({ maxMs: Number.POSITIVE_INFINITY }),
                playbackRate: () => clock.rate,
                requestAnimationFrameCallback: (callback) => requestAnimationFrame(callback),
                cancelAnimationFrameCallback: (handle) => cancelAnimationFrame(handle),
                addEventListener: (type, listener) => {
                    switch (type) {
                        case 'play':
                            clock.onEvent('start', listener);
                            break;
                        case 'pause':
                            clock.onEvent('stop', listener);
                            break;
                        case 'seeked':
                            clock.onEvent('settime', listener);
                            break;
                        case 'timeupdate':
                            clock.onEvent('timeupdate', listener);
                            break;
                    }
                },
                removeEventListener: (type, listener) => {
                    switch (type) {
                        case 'play':
                            clock.removeEvent('start', listener);
                            break;
                        case 'pause':
                            clock.removeEvent('stop', listener);
                            break;
                        case 'seeked':
                            clock.removeEvent('settime', listener);
                            break;
                        case 'timeupdate':
                            clock.removeEvent('timeupdate', listener);
                            break;
                    }
                },
            }),
            callbacks: {
                selectToken: (target, options) => subtitlePlayerRef.current?.selectPauseToken(target, options) ?? false,
                clearAutoPauseTokenSelection: () => subtitlePlayerRef.current?.clearPauseTokenSelection(),
                pause: () => clock.stop(),
                play: async () => {
                    clock.start();
                },
                seek: async (timestampMs) => {
                    clock.setTime(timestampMs, { paused: !clock.running });
                },
                setMuted: () => {},
                setPlaybackRate: (rate) => updatePlaybackRate(rate, false),
                setSubtitleOffset: (offset, options, notificationKey) => {
                    applyOffsetRef.current?.(offset, false);
                    if (options.notifyPlayer) notifyOffset(offset, notificationKey);
                },
                playbackStateChanged: setPlaybackState,
                playbackPositionChanged: (position, ready) => {
                    setPendingPlaybackPosition(position);
                    setResumeSubtitlesReady(ready);
                },
                saveSettings: onSettingsChanged,
                settingChangeBlocked: (settingLocKey) => {
                    const notification = formatRecipeSettingLockedNotification(settingLocKey);
                    setAlert({
                        open: true,
                        notifications: [
                            {
                                key: notification.key,
                                message: notification.text(t),
                                severity: 'info',
                            },
                        ],
                    });
                },
                recipeChanged: (name, transition) => {
                    synchronizePlaybackModes(transition.modes);
                    if (!subtitlesRef.current?.length) return;
                    const notification = formatRecipeNotification(name);
                    setAlert({
                        open: true,
                        notifications: [
                            {
                                key: notification.key,
                                message: notification.text(t),
                                severity: 'info',
                            },
                        ],
                    });
                },
                playbackModesChanged: ({ modes }) => synchronizePlaybackModes(modes),
                initialPlaybackSettingsChanged: (settings) => {
                    asbTrace('playback/player', 'Applying initial synthetic playback settings', {
                        subtitleOffset: settings.subtitleOffset,
                        playbackRate: settings.playbackRate,
                        playbackModes: [...settings.playbackModeTransition.modes],
                    });
                    const notifications = settings.notifications.offsetAndRate.map((notification) =>
                        notification.type === 'message'
                            ? notification.message
                            : t(notification.notification.locKey, notification.notification.replacements)
                    );
                    synchronizePlaybackModes(settings.playbackModeTransition.modes);
                    const alerts: AlertNotification[] = [];
                    if (notifications.length) {
                        alerts.push({
                            message: notifications.join(playbackModeNotificationJoin),
                            severity: 'info',
                            autoHideDuration: settings.autoHideDuration,
                        });
                    }
                    if (settings.recipeName !== null) {
                        const notification = formatRecipeNotification(settings.recipeName);
                        alerts.push({
                            key: notification.key,
                            message: notification.text(t),
                            severity: 'info',
                            autoHideDuration: settings.autoHideDuration,
                        });
                    }
                    if (alerts.length) setAlert({ open: true, notifications: alerts });
                },
                onError: (error) => {
                    asbTrace('playback/player', 'Synthetic playback owner reported an error', { error });
                    onError(error);
                },
            },
        });
        syntheticPlaybackEngineRef.current = playbackEngine;
        asbTrace('playback/player', 'Binding synthetic playback owner');
        playbackEngine.bind();
        const clearPauseTokenSelection = subtitlePlayerRef.current?.clearPauseTokenSelection;

        return () => {
            asbTrace('playback/player', 'Unbinding synthetic playback owner');
            playbackEngine.unbind();
            clearPauseTokenSelection?.();
            if (syntheticPlaybackEngineRef.current === playbackEngine) {
                syntheticPlaybackEngineRef.current = undefined;
            }
        };
    }, [
        clock,
        extension,
        onError,
        onSettingsChanged,
        playbackPositionKey,
        settingsProvider,
        syntheticPlayback,
        t,
        notifyOffset,
        synchronizePlaybackModes,
        updatePlaybackRate,
    ]);

    useEffect(() => {
        if (profileRef.current === profile) return;
        profileRef.current = profile;
        syntheticPlaybackEngineRef.current?.profileChanged(profile);
        if (subtitleCollectionRef.current instanceof SubtitleAnnotations) {
            subtitleCollectionRef.current.profileChanged();
        }
    }, [profile]);

    useEffect(() => {
        if (!syntheticPlayback) return;
        syntheticPlaybackEngineRef.current?.settingsChanged(settings);
    }, [settings, syntheticPlayback]);

    useEffect(() => {
        if (syntheticPlayback || !tab || subtitles.length === 0) return;
        setOffset(subtitles[0].start - subtitles[0].originalStart);
    }, [subtitles, syntheticPlayback, tab]);

    const shouldRestoreSubtitles = useCallback(
        async (subtitleCount: number) => {
            if (tabId === undefined || tabSrc === undefined || extension.supportsProgressiveSubtitles) return true;
            if (subtitleCount === 0) return false; // Older side panels broadcast init replies. Only recover a nonempty source into an empty binding.
            const current = (await extension.requestSubtitles(tabId, tabSrc)) as RequestSubtitlesResponse | undefined;
            return current?.subtitles.length === 0;
        },
        [extension, tabId, tabSrc]
    );

    const handleSubtitleSourceInitialized = useCallback(
        () => onLoaded(subtitleTracks?.flatMap(({ fileParts }) => fileParts.map(({ file }) => file)) ?? []),
        [onLoaded, subtitleTracks]
    );

    const {
        loadingSubtitles,
        subtitleFileNames: loadedSubtitleFileNames,
        sourceStates,
    } = useSubtitleTracks({
        source:
            tab && (sources === undefined || sources.subtitleSource.kind === 'remote')
                ? {
                      kind: 'remote',
                      supportsProgressiveSubtitles: extension.supportsProgressiveSubtitles,
                      onOffset: (offset) => applyOffsetRef.current?.(offset, false),
                      onSourcesChanged: onSubtitleSourcesChanged,
                  }
                : subtitleProducer
                  ? {
                        kind: 'producer',
                        producer: subtitleProducer,
                        supportsProgressiveSubtitles: !tab || extension.supportsProgressiveSubtitles,
                        onInitialized: handleSubtitleSourceInitialized,
                        onSourcesChanged: onSubtitleSourcesChanged,
                    }
                  : {
                        kind: 'local',
                        tracks: subtitleTracks,
                        reader: subtitleReader,
                        onInitialized: handleSubtitleSourceInitialized,
                        onSourcesChanged:
                            sources?.subtitleSource.kind === 'files' ? onSubtitleSourcesChanged : undefined,
                    },
        subtitles,
        channel,
        getSubtitleOffset,
        shouldRestoreSubtitles,
        onSubtitles,
        onError,
    });
    const subtitleFileNames =
        sources?.subtitleSource.kind === 'remote' ? sources.subtitleFileNames : loadedSubtitleFileNames;

    sourceStatesRef.current = sourceStates;
    useEffect(() => {
        if (!syntheticPlayback) return;
        syntheticPlaybackEngineRef.current?.subtitlesChanged(subtitles, {
            timingChanged: subtitles !== annotationSubtitlesRef.current,
            sources: sourceStates,
        });
    }, [subtitles, sourceStates, syntheticPlayback]);

    useImperativeHandle(ref, () => ({ downloadSubtitleTimeline: handleDownloadSubtitleTimeline }), [
        handleDownloadSubtitleTimeline,
    ]);

    const applyOffset = useCallback(
        (offset: number, forwardToVideo: boolean) => {
            offsetRef.current = offset;
            setOffset(offset);
            const update = subtitleOffsetUpdate(offset);
            onSubtitles(update);

            if (forwardToVideo) {
                if (channel !== undefined) {
                    channel.offset(offset);

                    // Older versions of extension don't support the offset message
                    if (tab !== undefined && extension.installed && !extension.supportsOffsetMessage) {
                        const newSubtitles = update(subtitlesRef.current);
                        if (newSubtitles) channel.subtitles(newSubtitles, subtitleFileNames);
                    }
                }
            }
        },
        [subtitleFileNames, extension, tab, channel, onSubtitles]
    );
    applyOffsetRef.current = applyOffset;

    useEffect(() => {
        if (!videoFile && (tabId === undefined || tabSrc === undefined)) {
            if (videoChannelRef) videoChannelRef.current = null;
            videoDurationRef.current = 0;
            setChannel(undefined);
            setAudioTracks(undefined);
            setSelectedAudioTrack(undefined);
            return;
        }

        let channel: VideoChannel;
        setPlaybackState(undefined);

        asbTrace('playback/player', 'Creating media channel', {
            source: videoFile ? 'file' : 'tab',
            hasVideoFile: videoFile !== undefined,
            hasTab: tabId !== undefined,
        });

        if (videoFile) {
            const channelId = uuidv4();
            channel = new VideoChannel(new BroadcastChannelVideoProtocol(channelId));
            setChannelId(channelId);
            onLoaded([videoFile.file]);
        } else {
            channel = new VideoChannel(new ChromeTabVideoProtocol(tabId!, tabSrc!, extension));
            channel.init();
        }

        if (videoChannelRef) {
            videoChannelRef.current = channel;
        }

        setChannel(channel);

        return () => {
            asbTrace('playback/player', 'Closing media channel');
            setPlaybackState(undefined);
            clock.setTime(0, { paused: true });
            channel.close();
        };
    }, [clock, videoPopOut, videoFile, tabId, tabSrc, extension, videoChannelRef, onLoaded]);

    const videoInWindow = Boolean(videoFileUrl && !videoPopOut);

    useEffect(() => {
        if (!channel || !videoFrameRef || !mediaProbeReady || !channelId || !videoInWindow) return;

        const frame = videoFrameRef.current;
        if (!frame) return;

        channel.onTokenSelectionFocus = () => claimTokenSelectionFocus(frame);
        const restoreVideoFocus = () => {
            requestAnimationFrame(() => {
                if (restoreClaimedTokenSelectionFocus(frame)) frame.contentWindow?.focus();
            });
        };
        window.addEventListener('focus', restoreVideoFocus);

        return () => {
            channel.onTokenSelectionFocus = null;
            window.removeEventListener('focus', restoreVideoFocus);
            releaseTokenSelectionFocus(frame);
        };
    }, [channel, videoFrameRef, mediaProbeReady, channelId, videoInWindow]);

    useEffect(() => {
        if (tab) {
            const newCol = new SubtitleCollection<DisplaySubtitleModel>(subtitleCollectionOptions);
            newCol.setSubtitles(subtitlesRef.current ?? []);
            setSubtitleCollection(newCol);
            subtitleCollectionRef.current = newCol;
            return; // Handled by extension
        }
        if (!mediaId) return;

        const subtitleAnnotations = new SubtitleAnnotations(
            dictionaryProvider,
            settingsProvider,
            subtitleCollectionOptions,
            mediaId,
            (updatedSubtitles) => {
                const playerSubtitles = subtitlesForPlayer(updatedSubtitles);
                if (channel) channel.subtitlesUpdated(updatedSubtitles);
                onSubtitles((prevSubtitles) => {
                    if (!prevSubtitles?.length) return prevSubtitles;
                    const allSubtitles = mergeSubtitleAnnotations(prevSubtitles, playerSubtitles);
                    annotationSubtitlesRef.current = allSubtitles;
                    return allSubtitles;
                });
            },
            () => clockRef.current.time({ maxMs: calculateLengthMs(videoDurationRef) })
        );
        if (subtitlesRef.current) subtitleAnnotations.setSubtitles(subtitlesRef.current, sourceStatesRef.current);
        subtitleAnnotations.bind();
        asbTrace('playback/player', 'Bound subtitle annotation collection', {
            subtitleCount: subtitlesRef.current?.length ?? 0,
            hasMediaId: mediaId !== undefined,
        });
        setSubtitleCollection(subtitleAnnotations);
        subtitleCollectionRef.current = subtitleAnnotations;
        return () => {
            if (!(subtitleCollectionRef.current instanceof SubtitleAnnotations)) return;
            asbTrace('playback/player', 'Unbinding subtitle annotation collection');
            subtitleCollectionRef.current.unbind();
        };
    }, [channel, dictionaryProvider, settingsProvider, mediaId, tab, onSubtitles]);

    useEffect(() => {
        if (!subtitleCollectionRef.current) return;
        if (subtitleCollectionRef.current instanceof SubtitleAnnotations) {
            subtitleCollectionRef.current.setSubtitles(subtitles, sourceStates);
        } else {
            subtitleCollectionRef.current.setSubtitles(subtitles);
        }
    }, [subtitles, sourceStates]);

    useEffect(() => {
        if (!(subtitleCollectionRef.current instanceof SubtitleAnnotations)) return;
        subtitleCollectionRef.current.settingsUpdated(settings, { force: false });
    }, [settings]);

    const allowLegacyIndexFallback = tab !== undefined && !extension.supportsProgressiveSubtitles; // Older extensions drop cue identities when applying a subtitle offset
    useEffect(() => {
        return channel?.onSubtitlesUpdated((updatedSubtitles) => {
            const playerSubtitles = subtitlesForPlayer(updatedSubtitles);
            onSubtitles((prevSubtitles) => {
                if (!prevSubtitles?.length) return prevSubtitles;
                const allSubtitles = mergeSubtitleAnnotations(prevSubtitles, playerSubtitles, {
                    allowLegacyIndexFallback,
                });
                annotationSubtitlesRef.current = allSubtitles;
                return allSubtitles;
            });
        });
    }, [channel, onSubtitles, allowLegacyIndexFallback]);

    useEffect(() => {
        if (!tab) return; // Only matters for extension

        const removeCardUpdatedDialog = channel?.onCardUpdatedDialog(() =>
            extension.cardUpdatedDialog(tab.id, tab.src)
        );
        const removeCardExportedDialog = channel?.onCardExportedDialog(() =>
            extension.cardExportedDialog(tab.id, tab.src)
        );
        return () => {
            if (removeCardUpdatedDialog) removeCardUpdatedDialog();
            if (removeCardExportedDialog) removeCardExportedDialog();
        };
    }, [channel, extension, tab, onSubtitles]);

    const hoveredToken = useMemo(() => new HoveredToken(), []);
    useEffect(() => (hasSubtitles ? bindNativeTokenSelection(document) : undefined), [hasSubtitles]);

    const handleMouseOver = useCallback(
        (e: React.MouseEvent) => hoveredToken.handleMouseOver(e.nativeEvent),
        [hoveredToken]
    );

    const handleMouseOut = useCallback(
        (e: React.MouseEvent) => hoveredToken.handleMouseOut(e.nativeEvent),
        [hoveredToken]
    );

    const saveTokenLocal = useCallback(
        (
            track: number,
            token: string,
            status: TokenStatus | null,
            states: TokenState[],
            applyStates: ApplyStrategy
        ) => {
            void ensureStoragePersisted();
            if (subtitleCollectionRef.current instanceof SubtitleAnnotations) {
                void subtitleCollectionRef.current.saveTokenLocal(track, token, status, states, applyStates);
                return;
            }
            if (!tab) return;
            void extension.saveTokenLocal(tab.id, tab.src, track, token, status, states, applyStates);
        },
        [extension, tab]
    );

    const handleMarkTokenStatus = useCallback(
        (token: string, track: number, status: TokenStatus) => {
            saveTokenLocal(track, token, status, [], ApplyStrategy.ADD);
        },
        [saveTokenLocal]
    );

    const handleToggleTokenIgnored = useCallback(
        (token: string, track: number) => {
            saveTokenLocal(track, token, null, [TokenState.IGNORED], ApplyStrategy.TOGGLE);
        },
        [saveTokenLocal]
    );

    useEffect(() => {
        return keyBinder.bindMarkHoveredToken(
            (event, tokenStatus) => {
                const res = hoveredToken.parse();
                if (!res) return;
                showTokenCollectionFeedback(res, tokenStatus, t);
                event.preventDefault();
                event.stopImmediatePropagation();
                saveTokenLocal(res.track, res.token, tokenStatus, [], ApplyStrategy.ADD);
            },
            () => disableKeyEvents
        );
    }, [hoveredToken, keyBinder, disableKeyEvents, saveTokenLocal, t]);

    useEffect(() => {
        return keyBinder.bindToggleHoveredTokenIgnored(
            (event) => {
                const res = hoveredToken.parse();
                if (!res) return;
                showTokenCollectionFeedback(res, null, t);
                event.preventDefault();
                event.stopImmediatePropagation();
                saveTokenLocal(res.track, res.token, null, [TokenState.IGNORED], ApplyStrategy.TOGGLE);
            },
            () => disableKeyEvents
        );
    }, [hoveredToken, keyBinder, disableKeyEvents, saveTokenLocal, t]);

    useEffect(() => {
        return channel?.onSaveTokenLocal((track, token, status, states, applyStates) => {
            saveTokenLocal(track, token, status, states, applyStates);
        });
    }, [channel, saveTokenLocal]);

    useEffect(
        () => channel?.onExit(() => videoFileUrl && onUnloadVideo(videoFileUrl)),
        [channel, onUnloadVideo, videoFileUrl]
    );
    useEffect(() => channel?.onPopOutToggle(() => onVideoPopOut()), [channel, onVideoPopOut]);
    useEffect(() => channel?.onHideSubtitlePlayerToggle(onHideSubtitlePlayer), [channel, onHideSubtitlePlayer]);
    useEffect(() => channel?.onAppBarToggle(onAppBarToggle), [channel, onAppBarToggle]);
    useEffect(
        () =>
            channel?.onReady(() => {
                asbTrace('playback/player', 'Media channel reported ready', {
                    durationMs: channel.duration * 1000,
                    subtitleCount: subtitles.length,
                    hasVideoFileName: videoFile?.file?.name !== undefined,
                });
                videoDurationRef.current = channel.duration;
                if (channel.videoWidth && channel.videoHeight) {
                    setVideoAspectRatio(channel.videoWidth / channel.videoHeight);
                }
                channel.ready({
                    duration: calculateLengthMs(videoDurationRef, subtitles),
                    videoFileName: videoFile?.file.name,
                    resumeBlocked: resumePlaybackBlocked,
                });
            }),
        [channel, subtitles, videoFile, resumePlaybackBlocked]
    );
    useEffect(
        () =>
            channel?.onReady(() => {
                asbTrace('playback/player', 'Sending subtitle settings to media channel');
                channel?.subtitleSettings(settings);
            }),
        [channel, settings]
    );
    useEffect(
        () => channel?.onReady(() => channel?.hideSubtitlePlayerToggle(hideSubtitlePlayer)),
        [channel, hideSubtitlePlayer]
    );
    // Sent over the channel rather than as an iframe query parameter: changing the iframe src
    // unloads the player frame, which the outer frame treats as the video being closed.
    useEffect(() => {
        if (!channel) return;

        // The channel caches this state so a newly subscribed frame can request it before video readiness.
        channel.transcodedAudio(toTranscodedAudioPayload(transcodedAudio, ffmpegAudioClip));
    }, [channel, transcodedAudio, ffmpegAudioClip]);
    useEffect(() => {
        if (!channel) return;

        channel.remuxedVideo(toRemuxedVideoPayload(remuxedVideo));
    }, [channel, remuxedVideo]);
    useSubtitlePickerPlayback(subtitlePickerOpen, channel);
    useEffect(
        () =>
            channel?.onAudioConversionFailed((conversionId) =>
                failAudioConversion(conversionId, new Error('On-demand audio playback failed'))
            ),
        [channel, failAudioConversion]
    );
    useEffect(() => {
        setMediaBufferedRange(channel?.mediaBufferedRange);
        return channel?.onMediaBuffered(setMediaBufferedRange);
    }, [channel]);
    useEffect(
        () =>
            channel?.onVideoRemuxFailed((remuxId) => failVideoRemux(remuxId, new Error('Video remux playback failed'))),
        [channel, failVideoRemux]
    );
    useEffect(() => channel?.ankiSettings(settings), [channel, settings]);
    useEffect(() => channel?.miscSettings(settings), [channel, settings]);
    useEffect(
        () =>
            channel?.onReady(() => {
                if (channel?.audioTracks && channel?.audioTracks?.length > 1) {
                    setAudioTracks(channel?.audioTracks);
                    setSelectedAudioTrack(channel?.selectedAudioTrack);
                } else {
                    setAudioTracks(undefined);
                    setSelectedAudioTrack(undefined);
                }
            }),
        [channel]
    );
    useEffect(
        () =>
            channel?.onReady((paused) => {
                asbTrace('playback/player', 'Media channel initial playback state', {
                    paused,
                    currentTimeMs: channel.currentTime * 1000,
                    playbackRate: channel.playbackRate,
                });
                if (channel) {
                    clock.setTime(channel.currentTime * 1000, { paused });
                }

                if (channel?.playbackRate) {
                    clock.rate = channel.playbackRate;
                    setPlaybackRate(channel.playbackRate);
                }
            }),
        [channel, clock]
    );
    useEffect(() => {
        return channel?.onPlaybackState((state) => {
            setPlaybackState(state);
            clock.setTime(state.timestampMs, { paused: state.paused });
        });
    }, [channel, clock]);
    useEffect(
        () =>
            channel?.onDuration(() => {
                videoDurationRef.current = channel.duration;
            }),
        [channel]
    );
    const play = useCallback((clock: Clock, mediaAdapter: MediaAdapter, forwardToMedia: boolean) => {
        clock.start();

        if (forwardToMedia) {
            mediaAdapter.play();
        }
    }, []);

    useEffect(
        () => channel?.onPlay((forwardToMedia) => play(clock, mediaAdapter, forwardToMedia)),
        [channel, mediaAdapter, clock, play]
    );
    useEffect(
        () => channel?.onPause((forwardToMedia) => pause(clock, mediaAdapter, forwardToMedia)),
        [channel, mediaAdapter, clock]
    );
    useEffect(() => {
        return channel?.onOffset((offset) => applyOffset(offset, false));
    }, [channel, applyOffset]);
    useEffect(() => channel?.onPlaybackRate(updatePlaybackRate), [channel, updatePlaybackRate]);
    useEffect(
        () =>
            channel?.onCopy(
                (
                    subtitle,
                    surroundingSubtitles,
                    cardTextFieldValues,
                    audio,
                    image,
                    url,
                    postMineAction,
                    id,
                    mediaTimestamp,
                    forceCapture
                ) => {
                    try {
                        const ffmpegClip = ffmpegAudioClipRef.current;
                        const remuxedVideo = remuxedVideoRef.current;
                        const miningAudio = toTranscodedAudioPayload(transcodedAudioRef.current, ffmpegClip);
                        if (videoFile && !canMineWithAudio(miningAudio)) return;
                        if (
                            videoFile &&
                            (ffmpegClip || remuxedVideo.trackIndex !== undefined) &&
                            audioTranscodeHost &&
                            videoRemuxHost
                        ) {
                            registerFfmpegMediaSource(videoFile.id, {
                                file: videoFile.file,
                                clipAudio: audioTranscodeHost.clipAudio,
                                remuxVideoGop: videoRemuxHost.remuxVideoGop,
                            });
                        }
                        onCopy(
                            {
                                subtitle,
                                surroundingSubtitles,
                                subtitleFileName: subtitle ? (subtitleFileNames[subtitle.track] ?? '') : '',
                                ...cardTextFieldValues,
                                mediaTimestamp: mediaTimestamp ?? 0,
                                file: videoFile
                                    ? {
                                          id: videoFile.id,
                                          name: videoFile.file.name,
                                          blobUrl: createBlobUrl(videoFile.file),
                                          audioTrack: channel?.selectedAudioTrack,
                                          ffmpegAudioTrackIndex: ffmpegClip?.trackIndex,
                                          ffmpegVideoTrackIndex: remuxedVideo.trackIndex,
                                          audioUnavailable: miningAudio.required && !ffmpegClip ? true : undefined,
                                      }
                                    : undefined,
                                audio,
                                image,
                                url,
                                id,
                            },
                            postMineAction,
                            forceCapture
                        );
                    } catch (error) {
                        onError(error);
                    }
                }
            ),
        [channel, onCopy, videoFile, audioTranscodeHost, videoRemuxHost, subtitleFileNames, onError]
    );
    useEffect(() => {
        if (channel === undefined) return;

        const unsubscribe = channel.onPlayModes((playModes) => {
            playModesRef.current = playModes;
            setPlayModes(playModes);
        });
        const playModes = channel.playModes;
        playModesRef.current = playModes;
        setPlayModes(playModes);
        return unsubscribe;
    }, [channel]);
    useEffect(() => {
        return channel?.onCurrentTime((currentTime, forwardToMedia) => {
            void (async () => {
                const playing = clock.running;
                await seek(currentTime * 1000, clock, forwardToMedia, { paused: true });
                if (playing) clock.start();
            })();
        });
    }, [channel, clock, seek]);
    useEffect(
        () =>
            channel?.onAudioTrackSelected((id) => {
                void (async () => {
                    const playing = clock.running;

                    if (playing) {
                        clock.stop();
                    }

                    await mediaAdapter.onReady();
                    if (playing) {
                        clock.start();
                    }

                    setSelectedAudioTrack(id);
                })();
            }),
        [channel, clock, mediaAdapter]
    );
    useEffect(() => channel?.onAnkiDialogRequest(() => onAnkiDialogRequest()), [channel, onAnkiDialogRequest]);
    useEffect(
        () =>
            channel?.onToggleSubtitleTrackInList((track) =>
                setDisabledSubtitleTracks((tracks) => {
                    const newTracks = { ...tracks };
                    newTracks[track] = !tracks[track];
                    return newTracks;
                })
            ),
        [channel]
    );
    useEffect(() => channel?.onLoadSubtitles(() => onLoadSubtitles?.()), [channel, onLoadSubtitles]);
    useEffect(() => {
        return miningContext.onEvent('stopped-mining', () => {
            switch (settings.postMiningPlaybackState) {
                case PostMinePlayback.play:
                    play(clock, mediaAdapter, true);
                    break;
                case PostMinePlayback.pause:
                    pause(clock, mediaAdapter, true);
                    break;
                case PostMinePlayback.remember:
                    if (wasPlayingWhenMiningStarted) {
                        play(clock, mediaAdapter, true);
                    }
                    break;
            }
        });
    }, [miningContext, settings, wasPlayingWhenMiningStarted, clock, mediaAdapter, play]);

    useEffect(() => {
        return miningContext.onEvent('started-mining', () => {
            if (clock.running) {
                pause(clock, mediaAdapter, true);
                setWasPlayingWhenMiningStarted(true);
            } else {
                setWasPlayingWhenMiningStarted(false);
            }
        });
    }, [miningContext, clock, mediaAdapter]);

    useEffect(() => {
        if (videoPopOut && videoFileUrl && channelId && mediaProbeReady) {
            window.open(
                buildVideoPlayerUrl({ origin, videoFileUrl, channelId, popOut: true, replaceMediaSource }),
                'asbplayer-video-' + videoFileUrl,
                'resizable,width=800,height=450'
            );
        }

        setLastJumpToTopTimestamp(Date.now());
    }, [videoPopOut, channelId, videoFileUrl, origin, mediaProbeReady, replaceMediaSource]);

    const handlePlay = useCallback(() => play(clock, mediaAdapter, true), [clock, mediaAdapter, play]);
    const handlePause = useCallback(() => pause(clock, mediaAdapter, true), [clock, mediaAdapter]);
    const handleSeek = useCallback(
        async (progress: number) => {
            const playing = clock.running;
            await seek(progress * calculateLengthMs(videoDurationRef), clock, true, { paused: true });

            if (playing) {
                clock.start();
            }
        },
        [clock, seek]
    );

    const handleSeekToTimestamp = useCallback(
        async (time: number, shouldPlay: boolean) => {
            if (!canSeek()) return;
            if (!shouldPlay) {
                pause(clock, mediaAdapter, true);
            }

            await seek(time, clock, true, { paused: shouldPlay ? !clock.running : true });

            if (shouldPlay && !clock.running) {
                // play method will start the clock again
                play(clock, mediaAdapter, true);
            }
        },
        [canSeek, clock, seek, play, mediaAdapter]
    );

    const handleCopyFromSubtitlePlayer = useCallback(
        (
            subtitle: SubtitleModel,
            surroundingSubtitles: SubtitleModel[],
            postMineAction: PostMineAction,
            forceUseGivenSubtitle?: boolean,
            cardTextFieldValues?: CardTextFieldValues,
            cardId?: string,
            forceCapture?: ForceCaptureKind[]
        ) => {
            if (videoFileUrl) {
                if (forceUseGivenSubtitle) {
                    channel?.copy(
                        postMineAction,
                        subtitle,
                        surroundingSubtitles,
                        cardTextFieldValues,
                        cardId,
                        forceCapture
                    );
                } else {
                    // Let VideoPlayer do the copying to ensure copied subtitle is consistent with the VideoPlayer clock
                    channel?.copy(postMineAction, undefined, undefined, undefined, cardId, forceCapture);
                }
            } else {
                try {
                    onCopy(
                        {
                            id: cardId,
                            subtitle,
                            surroundingSubtitles,
                            subtitleFileName: subtitleFileNames[subtitle.track] ?? '',
                            mediaTimestamp: clock.time({ maxMs: calculateLengthMs(videoDurationRef) }),
                            ...cardTextFieldValues,
                        },
                        postMineAction,
                        forceCapture
                    );
                } catch (error) {
                    onError(error);
                }
            }
        },
        [channel, onCopy, clock, videoFileUrl, subtitleFileNames, onError]
    );

    const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        mousePositionRef.current.x = e.screenX;
        mousePositionRef.current.y = e.screenY;
    }, []);

    const handleAudioTrackSelected = useCallback(
        async (id: string) => {
            channel?.audioTrackSelected(id);
            pause(clock, mediaAdapter, true);

            await seek(0, clock, true, { paused: true });

            if (clock.running) {
                play(clock, mediaAdapter, true);
            }
        },
        [channel, clock, mediaAdapter, seek, play]
    );

    const handleOffsetChange = useCallback(
        (offset: number) => {
            if (syntheticPlaybackEngineRef.current) {
                syntheticPlaybackEngineRef.current.subtitleOffsetChanged(offset, { notifyPlayer: true });
                return;
            }

            applyOffset(offset, true);
        },
        [applyOffset]
    );

    const handlePlaybackRateChange = useCallback(
        (playbackRate: number) => {
            if (syntheticPlaybackEngineRef.current) {
                notifyPlaybackRate(
                    syntheticPlaybackEngineRef.current.playbackRateChanged(playbackRate, { notifyBlocked: true })
                );
                return;
            }
            mediaAdapter.playbackRate(playbackRate);
        },
        [notifyPlaybackRate, mediaAdapter]
    );

    const handlePlayMode = useCallback(
        (targetMode: PlayMode) => {
            channel?.playMode(targetMode);
        },
        [channel]
    );

    const handleToggleSubtitleTrack = useCallback(
        (track: number) =>
            setDisabledSubtitleTracks((tracks) => {
                const newTracks = { ...tracks };
                newTracks[track] = !tracks[track];
                return newTracks;
            }),
        []
    );

    const handleAutoCopySubtitles = useCallback(
        (subtitles: SubtitleModel[]) => {
            if (!settings.autoCopyCurrentSubtitle) return;
            // A streaming tab or popped-out player copies its own cues when background writes are supported;
            // otherwise fall back to copying while the app tab has focus (e.g. older extensions or no extension).
            if (
                (tab || (videoFileUrl && videoPopOut)) &&
                (extension.supportsBackgroundClipboardWrite || !document.hasFocus())
            ) {
                return;
            }
            autoCopySubtitleText(
                subtitles,
                settings.autoCopyableTracks,
                extension.backgroundClipboardWrite,
                'app/clipboard'
            );
        },
        [extension, settings.autoCopyCurrentSubtitle, settings.autoCopyableTracks, tab, videoFileUrl, videoPopOut]
    );

    useEffect(() => {
        if (tab) {
            return;
        }

        const interval = setInterval(() => {
            void (async () => {
                const progress = clock.progress({ durationMs: calculateLengthMs(videoDurationRef) });

                if (progress >= 1) {
                    pause(clock, mediaAdapter, true);
                }
            })();
        }, 1000);

        return () => clearInterval(interval);
    }, [clock, mediaAdapter, seek, tab]);

    useEffect(() => {
        const unbind = keyBinder.bindPlay(
            (event) => {
                event.preventDefault();

                if (clock.running) {
                    pause(clock, mediaAdapter, true);
                } else {
                    play(clock, mediaAdapter, true);
                }
            },
            () => disableKeyEvents
        );

        return () => unbind();
    }, [keyBinder, clock, mediaAdapter, disableKeyEvents, play]);

    useEffect(() => {
        return keyBinder.bindAdjustPlaybackRate(
            (event, increase) => {
                event.preventDefault();
                if (increase) {
                    handlePlaybackRateChange(playbackRate + settings.speedChangeStep);
                } else {
                    handlePlaybackRateChange(playbackRate - settings.speedChangeStep);
                }
            },
            () => disableKeyEvents
        );
    }, [handlePlaybackRateChange, playbackRate, settings.speedChangeStep, disableKeyEvents, keyBinder]);

    const togglePlayMode = useCallback(
        (event: KeyboardEvent, targetMode: PlayMode) => {
            if (!playModeEnabled) return;
            event.preventDefault();
            channel?.playMode(targetMode);
        },
        [playModeEnabled, channel]
    );

    useEffect(() => {
        return keyBinder.bindAutoPause(
            (event) => togglePlayMode(event, PlayMode.autoPause),
            () => disableKeyEvents || !playModeEnabled
        );
    }, [togglePlayMode, keyBinder, disableKeyEvents, playModeEnabled]);

    useEffect(() => {
        return keyBinder.bindCondensedPlayback(
            (event) => togglePlayMode(event, PlayMode.condensed),
            () => disableKeyEvents || !playModeEnabled
        );
    }, [togglePlayMode, keyBinder, disableKeyEvents, playModeEnabled]);

    useEffect(() => {
        return keyBinder.bindFastForwardPlayback(
            (event) => togglePlayMode(event, PlayMode.fastForward),
            () => disableKeyEvents || !playModeEnabled
        );
    }, [togglePlayMode, keyBinder, disableKeyEvents, playModeEnabled]);

    useEffect(() => {
        return keyBinder.bindToggleRepeat(
            (event) => togglePlayMode(event, PlayMode.repeat),
            () => disableKeyEvents || !playModeEnabled
        );
    }, [keyBinder, disableKeyEvents, togglePlayMode, playModeEnabled]);

    useEffect(() => {
        return keyBinder.bindCycleAutoPauseResumeMode(
            (event) => {
                event.preventDefault();
                const notification = syntheticPlaybackEngineRef.current?.cycleAutoPauseResumeMode();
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
            () => disableKeyEvents || !playModeEnabled
        );
    }, [disableKeyEvents, keyBinder, playModeEnabled, t]);

    useEffect(() => {
        return keyBinder.bindToggleSubtitleVisibility(
            (event) => {
                event.preventDefault();
                const notification = syntheticPlaybackEngineRef.current?.toggleSubtitleVisibility();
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
            () => disableKeyEvents || !playModeEnabled
        );
    }, [disableKeyEvents, keyBinder, playModeEnabled, t]);

    useEffect(() => channel?.appBarToggle(appBarHidden), [channel, appBarHidden]);
    useEffect(() => channel?.fullscreenToggle(videoFullscreen), [channel, videoFullscreen]);

    useEffect(() => {
        if (rewindSubtitle?.start === undefined) {
            return;
        }

        pause(clock, mediaAdapter, true);

        void seek(rewindSubtitle.start, clock, true, { paused: true });
    }, [clock, rewindSubtitle?.start, mediaAdapter, seek]);

    useEffect(() => {
        const unsubscribeSeek = dictionaryProvider.onRequestStatisticsSeek((timestamp) => {
            void seek(timestamp, clock, true, { paused: !clock.running });
        });
        const unsubscribeMine = dictionaryProvider.onRequestStatisticsMineSentences((_mediaId, references) => {
            const reference = references[0];
            if (reference === undefined) return;
            const subtitles = subtitlesRef.current;
            if (!subtitles) return;
            const subtitle = resolveSubtitleReference(subtitles, reference);
            if (!subtitle) return;
            handleCopyFromSubtitlePlayer(
                subtitle,
                surroundingSubtitles(
                    subtitles,
                    subtitle.index,
                    settings.surroundingSubtitlesCountRadius,
                    settings.surroundingSubtitlesTimeRadius
                ),
                settings.clickToMineDefaultAction,
                true
            );
        });

        return () => {
            unsubscribeSeek();
            unsubscribeMine();
        };
    }, [clock, dictionaryProvider, handleCopyFromSubtitlePlayer, seek, settings]);

    useEffect(
        () =>
            externalCommands?.setHandlers({
                onSeekTimestamp: async ({ body: { timestamp, mediaId } }: SeekTimestampCommand) => {
                    if (mediaId !== undefined && mediaId !== localMediaId(extension.id)) {
                        return;
                    }

                    void seek(timestamp * 1000, clock, true, { paused: !clock.running });
                },
            }),
        [externalCommands, extension, seek, clock]
    );

    const [windowWidth, windowHeight] = useWindowSize(true);

    const loaded = videoFileUrl || (sources?.subtitleTracks.length ?? 0) > 0 || tab;
    const playerHeight = appBarHidden ? windowHeight : Math.max(0, windowHeight - appBarHeight);
    const stackedPortrait = isMobile && videoInWindow && windowHeight > windowWidth;
    const resizeOrientation = stackedPortrait ? 'vertical' : 'horizontal';
    const aspectFitVideoWidth = videoAspectRatio
        ? Math.max(minVideoPlayerWidth, Math.round(playerHeight * videoAspectRatio))
        : undefined;
    const autoSubtitlePlayerWidth =
        videoInWindow && aspectFitVideoWidth !== undefined ? Math.max(0, windowWidth - aspectFitVideoWidth) : undefined;
    const subtitlePlayerMaxResizeWidth = Math.max(0, windowWidth - minVideoPlayerWidth);
    const subtitlePlayerMinResizeWidth = calculateSubtitlePlayerMinResizeWidth({
        windowWidth,
        playerHeight,
        videoAspectRatio,
        minSubtitleWidth: minSubtitlePlayerSize,
        maxResizeWidth: subtitlePlayerMaxResizeWidth,
    });
    const videoContainerRef = useRef<HTMLDivElement>(null);
    const [iosTopClearancePx, setIosTopClearancePx] = useState(0);
    const [draggedPortraitVideoHeight, setDraggedPortraitVideoHeight] = useState<number>();
    const availablePortraitHeight = Math.max(0, playerHeight - (appBarHidden ? iosTopClearancePx : 0));
    const stackedPortraitVideoHeight = stackedPortrait
        ? calculateStackedPortraitVideoHeight({
              windowWidth,
              playerHeight: availablePortraitHeight,
              videoAspectRatio,
          })
        : undefined;
    const maxPortraitVideoHeight = Math.max(minPortraitVideoHeightPx, availablePortraitHeight - minSubtitlePlayerSize);
    const portraitFlushVideoHeight =
        stackedPortrait && videoAspectRatio && videoAspectRatio > 0
            ? Math.round(windowWidth / videoAspectRatio)
            : undefined;
    const subtitlePlayerSnapResizeSize =
        portraitFlushVideoHeight !== undefined &&
        portraitFlushVideoHeight >= minPortraitVideoHeightPx &&
        portraitFlushVideoHeight <= maxPortraitVideoHeight
            ? portraitFlushVideoHeight
            : undefined;

    const subtitlePlayerMaxResizeSize = stackedPortrait ? maxPortraitVideoHeight : subtitlePlayerMaxResizeWidth;
    const subtitlePlayerMinResizeSize = stackedPortrait ? minPortraitVideoHeightPx : subtitlePlayerMinResizeWidth;
    const subtitlePlayerInitialSize = resolveVideoSubtitleSplitLayout({
        behavior: settings.videoSubtitleSplitBehavior,
        persistedSize: stackedPortrait
            ? (playbackPreferences.portraitVideoHeight ?? stackedPortraitVideoHeight)
            : playbackPreferences.subtitlePlayerWidth,
        autoSize: stackedPortrait ? stackedPortraitVideoHeight : autoSubtitlePlayerWidth,
    });
    const notEnoughSpaceForSubtitlePlayer = !stackedPortrait && subtitlePlayerMaxResizeWidth < minSubtitlePlayerSize;
    const actuallyHideSubtitlePlayer =
        videoInWindow &&
        (hideSubtitlePlayer || !subtitles || subtitles?.length === 0 || notEnoughSpaceForSubtitlePlayer);
    const stackedPortraitWithSubtitles = stackedPortrait && !actuallyHideSubtitlePlayer;
    const effectivePortraitVideoHeight =
        stackedPortrait && stackedPortraitVideoHeight !== undefined
            ? clampSubtitlePlayerSize(
                  draggedPortraitVideoHeight ?? subtitlePlayerInitialSize ?? stackedPortraitVideoHeight,
                  minPortraitVideoHeightPx,
                  maxPortraitVideoHeight
              )
            : undefined;

    useLayoutEffect(() => {
        const sourceEl = appBarHidden
            ? videoContainerRef.current
            : document.querySelector<HTMLElement>('header.MuiAppBar-root');
        if (!sourceEl) return;
        setIosTopClearancePx(Math.round(parseFloat(getComputedStyle(sourceEl).paddingTop) || 0));
    }, [appBarHidden, stackedPortraitWithSubtitles, windowWidth, windowHeight]);

    useEffect(() => {
        setDraggedPortraitVideoHeight(undefined);
    }, [stackedPortrait, videoFileUrl, settings.videoSubtitleSplitBehavior]);

    const handleAlertClosed = useCallback(() => setAlert((alert) => ({ ...alert, open: false })), []);
    const handleSubtitlePlayerResizeStart = useCallback(() => setSubtitlePlayerResizing(true), []);
    const handleSubtitlePlayerResize = useCallback(
        (size: number) => {
            if (stackedPortrait) setDraggedPortraitVideoHeight(size);
        },
        [stackedPortrait]
    );
    const handleSubtitlePlayerResizeEnd = useCallback(
        (size: number) => {
            setSubtitlePlayerResizing(false);

            if (stackedPortrait) {
                const snappedToDefault = size === stackedPortraitVideoHeight;
                setDraggedPortraitVideoHeight(snappedToDefault ? undefined : size);
                if (settings.videoSubtitleSplitBehavior === VideoSubtitleSplitBehavior.rememberSplitPosition) {
                    playbackPreferences.portraitVideoHeight = snappedToDefault ? undefined : size;
                }
            } else if (settings.videoSubtitleSplitBehavior === VideoSubtitleSplitBehavior.rememberSplitPosition) {
                playbackPreferences.subtitlePlayerWidth = size;
            }
        },
        [playbackPreferences, settings.videoSubtitleSplitBehavior, stackedPortrait, stackedPortraitVideoHeight]
    );

    return (
        <div onMouseMove={handleMouseMove} className={classes.root}>
            <AlertStack anchor="top">
                <Alert
                    inline
                    open={resumePlaybackSnackbar.open}
                    useAppLogo={false}
                    onClose={resumePlaybackSnackbar.close}
                    onMouseEnter={resumePlaybackSnackbar.onMouseEnter}
                    onMouseLeave={resumePlaybackSnackbar.onMouseLeave}
                    autoHideDuration={0}
                    disableAutoHide={true}
                    severity="info"
                >
                    {t('info.resumePlaybackPrompt', {
                        time: timeDurationDisplay(pendingPlaybackPosition ?? 0, pendingPlaybackPosition ?? 0, false),
                    })}
                    <Button
                        size="small"
                        color="inherit"
                        style={{ pointerEvents: 'auto', marginLeft: 12 }}
                        onClick={() => void syntheticPlaybackEngineRef.current?.resumePlaybackPosition()}
                    >
                        {t('info.resumePlaybackButton')}
                    </Button>
                </Alert>
                <Alert
                    inline
                    open={alert.open}
                    onClose={handleAlertClosed}
                    notifications={alert.notifications}
                    useAppLogo={false}
                />
                <Alert
                    inline
                    open={transcodedAudio.state === 'failed'}
                    useAppLogo={false}
                    dismissible
                    onClose={() => {}} // Alert owns dismissal; closing it must not change the conversion result.
                    autoHideDuration={0}
                    disableAutoHide={true}
                    severity="error"
                >
                    {t('error.audioConversionFailed', { codec: transcodedAudio.codecName ?? '' })}
                </Alert>
                <Alert
                    inline
                    open={remuxedVideo.state === 'failed'}
                    useAppLogo={false}
                    dismissible
                    onClose={() => {}}
                    autoHideDuration={0}
                    disableAutoHide={true}
                    severity="error"
                >
                    {t('error.videoRemuxFailed')}
                </Alert>
            </AlertStack>
            {!videoInWindow && statisticsOverlay}
            <Grid
                container
                direction={stackedPortraitWithSubtitles ? 'column' : 'row'}
                wrap="nowrap"
                className={classes.container}
            >
                {videoInWindow && (
                    <Grid
                        ref={videoContainerRef}
                        item
                        style={
                            stackedPortraitWithSubtitles
                                ? {
                                      flexGrow: 0,
                                      flexShrink: 0,
                                      boxSizing: 'content-box',
                                      height: effectivePortraitVideoHeight,
                                      width: '100%',
                                      position: 'relative',
                                      backgroundColor: '#000',
                                      paddingTop: appBarHidden ? iosStatusBarClearanceTop : undefined,
                                  }
                                : { flexGrow: 1, minWidth: minVideoPlayerWidth, position: 'relative' }
                        }
                    >
                        {statisticsOverlay}
                        {mediaProbeReady && channelId && (
                            <iframe
                                ref={videoFrameRef}
                                className={classes.videoFrame}
                                style={{
                                    pointerEvents: subtitlePlayerResizing ? 'none' : 'auto',
                                }}
                                src={buildVideoPlayerUrl({
                                    origin,
                                    videoFileUrl: videoFileUrl!,
                                    channelId,
                                    popOut: false,
                                    replaceMediaSource,
                                })}
                                title="asbplayer"
                            />
                        )}
                    </Grid>
                )}

                <Grid
                    item
                    hidden={actuallyHideSubtitlePlayer}
                    style={
                        stackedPortraitWithSubtitles
                            ? {
                                  flexGrow: 1,
                                  minHeight: 0,
                                  width: '100%',
                              }
                            : {
                                  flexGrow: videoInWindow ? 0 : 1,
                                  width: 'auto',
                              }
                    }
                >
                    {loaded && !(videoFileUrl && !videoPopOut) && !hideControls && (
                        <Controls
                            mousePositionRef={mousePositionRef}
                            clock={clock}
                            length={calculateLengthMs(videoDurationRef)}
                            displayLength={calculateLengthMs(videoDurationRef, subtitles)}
                            bufferedRange={
                                transcodedAudio.state === 'on-demand' || remuxedVideo.state === 'on-demand'
                                    ? mediaBufferedRange
                                    : undefined
                            }
                            audioTracks={transcodedAudio.required ? undefined : audioTracks}
                            selectedAudioTrack={selectedAudioTrack}
                            tabs={(!videoFileUrl && availableTabs) || undefined}
                            selectedTab={tab}
                            offsetEnabled={!!subtitles?.length}
                            offset={offset}
                            playbackRate={playbackRate}
                            playbackRateEnabled={!tab || extension.supportsPlaybackRateMessage}
                            onPlaybackRateChange={handlePlaybackRateChange}
                            playModeEnabled={playModeEnabled}
                            playModes={playModes}
                            onPlay={handlePlay}
                            onPause={handlePause}
                            onSeek={handleSeek}
                            onAudioTrackSelected={handleAudioTrackSelected}
                            onTabSelected={onTabSelected}
                            onOffsetChange={handleOffsetChange}
                            recipes={
                                subtitles?.length && supportsDictionaryPlayback && !syntheticPlayback
                                    ? settings.recipes
                                    : undefined
                            }
                            activeRecipeId={settings.activeRecipeId}
                            onRecipeSelect={(activeRecipeId) => onSettingsChanged({ activeRecipeId })}
                            onPlayMode={handlePlayMode}
                            onLoadSubtitles={onLoadSubtitles}
                            disableKeyEvents={disableKeyEvents}
                            playbackPreferences={playbackPreferences}
                            showOnMouseMovement={true}
                            previewEnabled={false}
                        />
                    )}
                    <SubtitlePlayer
                        onSettingsChanged={onSettingsChanged}
                        ref={subtitlePlayerRef}
                        subtitles={subtitles}
                        subtitleCollection={subtitleCollection}
                        playbackState={playbackState}
                        clock={clock}
                        extension={extension}
                        length={calculateLengthMs(videoDurationRef)}
                        jumpToSubtitle={jumpToSubtitle}
                        onJumpToSubtitleHandled={onJumpToSubtitleHandled}
                        drawerOpen={drawerOpen}
                        compressed={videoInWindow || (forceCompressedMode ?? false)}
                        resizable={videoInWindow}
                        resizeOrientation={resizeOrientation}
                        showCopyButton={showCopyButton}
                        loading={loadingSubtitles}
                        displayHelp={(videoPopOut && videoFile?.file?.name) || undefined}
                        disableKeyEvents={disableKeyEvents}
                        // On later versions of the extension, VideoPlayer will receive the mining commands instead
                        disableMiningBinds={extension.supportsVideoPlayerMiningCommands && videoFile !== undefined}
                        lastJumpToTopTimestamp={lastJumpToTopTimestamp}
                        hidden={actuallyHideSubtitlePlayer}
                        disabledSubtitleTracks={disabledSubtitleTracks}
                        onSeek={handleSeekToTimestamp}
                        onCopy={handleCopyFromSubtitlePlayer}
                        onMouseOver={handleMouseOver}
                        onMouseOut={handleMouseOut}
                        onOffsetChange={handleOffsetChange}
                        onToggleSubtitleTrack={handleToggleSubtitleTrack}
                        onMarkTokenStatus={handleMarkTokenStatus}
                        onToggleTokenIgnored={handleToggleTokenIgnored}
                        onAutoCopySubtitles={handleAutoCopySubtitles}
                        onResizeStart={handleSubtitlePlayerResizeStart}
                        onResize={handleSubtitlePlayerResize}
                        onResizeEnd={handleSubtitlePlayerResizeEnd}
                        maxResizeSize={subtitlePlayerMaxResizeSize}
                        minResizeSize={subtitlePlayerMinResizeSize}
                        snapResizeSize={subtitlePlayerSnapResizeSize}
                        settings={settings}
                        keyBinder={keyBinder}
                        externalCommands={externalCommands}
                        initialSize={stackedPortrait ? effectivePortraitVideoHeight : subtitlePlayerInitialSize}
                    />
                </Grid>
            </Grid>
        </div>
    );
}

export default Player;
