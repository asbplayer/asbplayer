import type {
    AudioConversionFailedFromVideoMessage,
    SubtitleSourceMessage,
    SubtitleSourceToVideoMessage,
    AlertMessage,
    AnkiSettingsToVideoMessage,
    AppBarToggleMessageToVideoMessage,
    AudioModel,
    AudioTrackModel,
    AudioTrackSelectedFromVideoMessage,
    AudioTrackSelectedToVideoMessage,
    TranscodedAudioPayload,
    TranscodedAudioToVideoMessage,
    MediaBufferedFromVideoMessage,
    RemuxedVideoPayload,
    RemuxedVideoToVideoMessage,
    VideoRemuxFailedFromVideoMessage,
    CardTextFieldValues,
    CopyMessage,
    CopyToVideoMessage,
    CurrentTimeFromVideoMessage,
    CurrentTimeToVideoMessage,
    DurationFromVideoMessage,
    FullscreenToggleMessageToVideoMessage,
    HideSubtitlePlayerToggleToVideoMessage,
    ImageModel,
    MiscSettingsToVideoMessage,
    OffsetFromVideoMessage,
    OffsetToVideoMessage,
    PauseFromVideoMessage,
    PlaybackStateFromVideoMessage,
    PlaybackRateFromVideoMessage,
    PlaybackRateToVideoMessage,
    PlayFromVideoMessage,
    PlayModeMessage,
    PlayModesMessage,
    ReadyFromVideoMessage,
    ReadyStateFromVideoMessage,
    ReadyToVideoMessage,
    SubtitleModel,
    SubtitleSettingsToVideoMessage,
    SubtitlesToVideoMessage,
    TakeScreenshotToVideoPlayerMessage,
    ToggleSubtitleTrackInListFromVideoMessage,
    SubtitlesUpdatedFromVideoMessage,
    SubtitlesUpdatedToVideoMessage,
    SaveTokenLocalFromVideoMessage,
    SaveTokenLocalToVideoMessage,
    IndexedSubtitleModel,
} from '@project/common';
import { asbError } from '@project/common/log';
import { PlayMode, PostMineAction } from '@project/common/model';
import type { ForceCaptureKind } from '@project/common/external-commands/commands';
import type {
    AnkiSettings,
    ApplyStrategy,
    MiscSettings,
    SubtitleSettings,
    TokenState,
    TokenStatus,
} from '@project/common/settings';
import type { VideoProtocol } from '@project/common/app/services/video-protocol';
import type { MediaTimeRange } from '@project/common/playback/media/media';

export default class VideoChannel {
    private readonly protocol: VideoProtocol;
    private time: number;
    private paused: boolean;
    private latestPlaybackState?: PlaybackStateFromVideoMessage;
    private _isReady: boolean;
    private _firstFrameLoaded = false;
    private readyCallbacks: ((paused: boolean) => void)[];
    private playCallbacks: ((echo: boolean) => void)[];
    private pauseCallbacks: ((echo: boolean) => void)[];
    private playbackStateCallbacks: ((state: PlaybackStateFromVideoMessage) => void)[];
    private audioTrackSelectedCallbacks: ((audioTrack: string) => void)[];
    private currentTimeCallbacks: ((currentTime: number, echo: boolean) => void)[];
    private durationCallbacks: ((duration: number) => void)[];
    private exitCallbacks: (() => void)[];
    private offsetCallbacks: ((offset: number) => void)[];
    private playbackRateCallbacks: ((playbackRate: number, echo: boolean) => void)[];
    private popOutToggleCallbacks: (() => void)[];
    private copyCallbacks: ((
        subtitle: SubtitleModel,
        surroundingSubtitles: SubtitleModel[],
        cardTextFieldValues: CardTextFieldValues,
        audio: AudioModel | undefined,
        image: ImageModel | undefined,
        url: string | undefined,
        postMineAction: PostMineAction,
        id: string | undefined,
        mediaTimestamp: number | undefined,
        forceCapture: ForceCaptureKind[] | undefined
    ) => void)[];
    private hideSubtitlePlayerToggleCallbacks: (() => void)[];
    private appBarToggleCallbacks: (() => void)[];
    private ankiDialogRequestCallbacks: (() => void)[];
    private toggleSubtitleTrackInListCallbacks: ((track: number) => void)[];
    private subtitleSourceCallbacks: ((update: SubtitleSourceMessage['update']) => void)[] = [];
    private subtitlesUpdatedCallbacks: ((updatedSubtitles: readonly IndexedSubtitleModel[]) => void)[];
    private saveTokenLocalCallbacks: ((
        track: number,
        token: string,
        status: TokenStatus | null,
        states: TokenState[],
        applyStates: ApplyStrategy
    ) => void)[];
    private loadSubtitlesCallbacks: (() => void)[];
    private playModesCallbacks: ((modes: Set<PlayMode>) => void)[];
    private cardUpdatedDialogCallbacks: (() => void)[];
    private cardExportedDialogCallbacks: (() => void)[];

    readyState: number;
    oncanplay: ((ev: Event) => void) | null = null;
    onTokenSelectionFocus: (() => void) | null = null;
    audioTracks?: AudioTrackModel[];
    private audioConversionFailedCallbacks: ((conversionId: number) => void)[] = [];
    private mediaBufferedCallbacks: ((range: MediaTimeRange | undefined) => void)[] = [];
    mediaBufferedRange?: MediaTimeRange;
    private latestTranscodedAudio?: TranscodedAudioToVideoMessage;
    private videoRemuxFailedCallbacks: ((remuxId: number) => void)[] = [];
    private latestRemuxedVideo?: RemuxedVideoToVideoMessage;
    selectedAudioTrack?: string;
    playModes: Set<PlayMode>;
    duration: number;
    videoWidth?: number;
    videoHeight?: number;
    _playbackRate: number;

    constructor(protocol: VideoProtocol) {
        this.protocol = protocol;
        this.time = 0;
        this.paused = true;
        this.duration = 0;
        this._isReady = false;
        this.readyState = HTMLMediaElement.HAVE_NOTHING;
        this._playbackRate = 1;
        this.playModes = new Set([PlayMode.normal]);
        this.selectedAudioTrack = undefined;
        this.readyCallbacks = [];
        this.playCallbacks = [];
        this.pauseCallbacks = [];
        this.playbackStateCallbacks = [];
        this.currentTimeCallbacks = [];
        this.durationCallbacks = [];
        this.audioTrackSelectedCallbacks = [];
        this.exitCallbacks = [];
        this.offsetCallbacks = [];
        this.playbackRateCallbacks = [];
        this.popOutToggleCallbacks = [];
        this.copyCallbacks = [];
        this.hideSubtitlePlayerToggleCallbacks = [];
        this.appBarToggleCallbacks = [];
        this.ankiDialogRequestCallbacks = [];
        this.toggleSubtitleTrackInListCallbacks = [];
        this.subtitlesUpdatedCallbacks = [];
        this.subtitleSourceCallbacks = [];
        this.saveTokenLocalCallbacks = [];
        this.loadSubtitlesCallbacks = [];
        this.playModesCallbacks = [];
        this.cardUpdatedDialogCallbacks = [];
        this.cardExportedDialogCallbacks = [];

        this.protocol.onMessage = (event) => {
            switch (event.data.command) {
                case 'ready': {
                    const readyMessage = event.data as ReadyFromVideoMessage;
                    this.duration = readyMessage.duration;
                    this.videoWidth = readyMessage.videoWidth;
                    this.videoHeight = readyMessage.videoHeight;
                    this.paused = readyMessage.paused;
                    this._isReady = true;
                    this.audioTracks = readyMessage.audioTracks;
                    this.selectedAudioTrack = readyMessage.selectedAudioTrack;
                    this.readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
                    this.time = readyMessage.currentTime;
                    this._playbackRate = readyMessage.playbackRate;

                    for (const callback of this.readyCallbacks) {
                        callback(readyMessage.paused);
                    }
                    break;
                }
                case 'audioConversionFailed': {
                    const { conversionId } = event.data as AudioConversionFailedFromVideoMessage;
                    for (const callback of this.audioConversionFailedCallbacks) callback(conversionId);
                    break;
                }
                case 'requestTranscodedAudio': {
                    if (this.latestTranscodedAudio) this.protocol.postMessage(this.latestTranscodedAudio);
                    break;
                }
                case 'videoRemuxFailed': {
                    const { remuxId } = event.data as VideoRemuxFailedFromVideoMessage;
                    for (const callback of this.videoRemuxFailedCallbacks) callback(remuxId);
                    break;
                }
                case 'requestRemuxedVideo': {
                    if (this.latestRemuxedVideo) this.protocol.postMessage(this.latestRemuxedVideo);
                    break;
                }
                case 'mediaBuffered': {
                    this.mediaBufferedRange = (event.data as MediaBufferedFromVideoMessage).range;
                    for (const callback of this.mediaBufferedCallbacks) callback(this.mediaBufferedRange);
                    break;
                }
                case 'readyState': {
                    const readyStateMessage = event.data as ReadyStateFromVideoMessage;

                    this.readyState = readyStateMessage.value;
                    this._firstFrameLoaded ||= this.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
                    if (this.readyState === HTMLMediaElement.HAVE_ENOUGH_DATA) {
                        this.oncanplay?.(new Event('canplay'));
                    }
                    break;
                }
                case 'play': {
                    const playMessage = event.data as PlayFromVideoMessage;
                    this.paused = false;
                    for (const callback of this.playCallbacks) {
                        callback(playMessage.echo);
                    }
                    break;
                }
                case 'pause': {
                    const pauseMessage = event.data as PauseFromVideoMessage;
                    this.paused = true;
                    for (const callback of this.pauseCallbacks) {
                        callback(pauseMessage.echo);
                    }
                    break;
                }
                case 'playbackState': {
                    const playbackStateMessage = event.data as PlaybackStateFromVideoMessage;
                    this.latestPlaybackState = playbackStateMessage;
                    this.time = playbackStateMessage.timestampMs / 1000;
                    this.paused = playbackStateMessage.paused;
                    for (const callback of this.playbackStateCallbacks) {
                        callback(playbackStateMessage);
                    }
                    break;
                }
                case 'audioTrackSelected': {
                    const audioTrackSelectedMessage = event.data as AudioTrackSelectedFromVideoMessage;

                    for (const callback of this.audioTrackSelectedCallbacks) {
                        this.selectedAudioTrack = audioTrackSelectedMessage.id;
                        callback(audioTrackSelectedMessage.id);
                    }
                    break;
                }
                case 'currentTime': {
                    const currentTimeMessage = event.data as CurrentTimeFromVideoMessage;

                    for (const callback of this.currentTimeCallbacks) {
                        callback(currentTimeMessage.value, currentTimeMessage.echo);
                    }
                    break;
                }
                case 'duration': {
                    const durationMessage = event.data as DurationFromVideoMessage;
                    this.duration = durationMessage.value;
                    for (const callback of this.durationCallbacks) {
                        callback(this.duration);
                    }
                    break;
                }
                case 'exit':
                    for (const callback of this.exitCallbacks) {
                        callback();
                    }
                    break;
                case 'offset': {
                    const offsetMessage = event.data as OffsetFromVideoMessage;

                    for (const callback of this.offsetCallbacks) {
                        callback(offsetMessage.value);
                    }
                    break;
                }
                case 'playbackRate': {
                    const playbackRateMessage = event.data as PlaybackRateFromVideoMessage;

                    for (const callback of this.playbackRateCallbacks) {
                        callback(playbackRateMessage.value, playbackRateMessage.echo);
                    }
                    break;
                }
                case 'popOutToggle':
                    for (const callback of this.popOutToggleCallbacks) {
                        callback();
                    }
                    break;
                case 'copy':
                    for (const callback of this.copyCallbacks) {
                        const copyMessage = event.data as CopyMessage;
                        const { word, text, definition, customFieldValues } = copyMessage;
                        callback(
                            copyMessage.subtitle,
                            copyMessage.surroundingSubtitles,
                            { word, text, definition, customFieldValues },
                            copyMessage.audio,
                            copyMessage.image,
                            copyMessage.url,
                            copyMessage.postMineAction ?? PostMineAction.none,
                            copyMessage.id,
                            copyMessage.mediaTimestamp,
                            copyMessage.forceCapture
                        );
                    }
                    break;
                case 'hideSubtitlePlayerToggle':
                    for (const callback of this.hideSubtitlePlayerToggleCallbacks) {
                        callback();
                    }
                    break;
                case 'appBarToggle':
                    for (const callback of this.appBarToggleCallbacks) {
                        callback();
                    }
                    break;
                case 'sync':
                    // ignore
                    break;
                case 'syncv2':
                    // ignore
                    break;
                case 'ankiDialogRequest':
                    for (const callback of this.ankiDialogRequestCallbacks) {
                        callback();
                    }
                    break;
                case 'toggleSubtitleTrackInList': {
                    const toggleSubtitleTrackInListMessage = event.data as ToggleSubtitleTrackInListFromVideoMessage;

                    for (const callback of this.toggleSubtitleTrackInListCallbacks) {
                        callback(toggleSubtitleTrackInListMessage.track);
                    }
                    break;
                }
                case 'subtitleSource': {
                    const { update } = event.data as SubtitleSourceMessage;
                    for (const callback of this.subtitleSourceCallbacks) callback(update);
                    break;
                }
                case 'subtitlesUpdated': {
                    const subtitlesUpdatedMessage = event.data as SubtitlesUpdatedFromVideoMessage;

                    for (const callback of this.subtitlesUpdatedCallbacks) {
                        callback(subtitlesUpdatedMessage.updatedSubtitles);
                    }
                    break;
                }
                case 'saveTokenLocal': {
                    const { track, token, status, states, applyStates } = event.data as SaveTokenLocalFromVideoMessage;

                    for (const callback of this.saveTokenLocalCallbacks) {
                        callback(track, token, status, states, applyStates);
                    }
                    break;
                }
                case 'loadSubtitles': {
                    for (const callback of this.loadSubtitlesCallbacks) {
                        callback();
                    }
                    break;
                }
                case 'playModes': {
                    const playModesMessage = event.data as PlayModesMessage;
                    const modes = new Set<PlayMode>(playModesMessage.playModes);
                    this.playModes = modes;
                    for (const callback of this.playModesCallbacks) {
                        callback(new Set(modes));
                    }
                    break;
                }
                case 'card-updated-dialog': {
                    for (const callback of this.cardUpdatedDialogCallbacks) {
                        callback();
                    }
                    break;
                }
                case 'card-exported-dialog': {
                    for (const callback of this.cardExportedDialogCallbacks) {
                        callback();
                    }
                    break;
                }
                case 'tokenSelectionFocus': {
                    this.onTokenSelectionFocus?.();
                    break;
                }
                default:
                    asbError('app/messages', 'Unrecognized event ' + event.data.command);
            }
        };
    }

    get currentTime() {
        return this.time;
    }

    set currentTime(value: number) {
        this.time = value;
        this.readyState = HTMLMediaElement.HAVE_FUTURE_DATA;
        const message: CurrentTimeToVideoMessage = { command: 'currentTime', value: this.time };
        this.protocol.postMessage(message);
    }

    get playbackRate() {
        return this._playbackRate;
    }

    set playbackRate(playbackRate: number) {
        const message: PlaybackRateToVideoMessage = { command: 'playbackRate', value: playbackRate };
        this.protocol.postMessage(message);
    }

    /** Whether this channel has received its initial ready message and is still open. */
    get isReady(): boolean {
        return this._isReady;
    }

    /** Tracks actual media readiness. The initial ready message can arrive with only metadata. */
    get firstFrameLoaded(): boolean {
        return this._firstFrameLoaded;
    }

    onReady(callback: (paused: boolean) => void) {
        if (this.isReady) {
            callback(this.paused);
        }
        this.readyCallbacks.push(callback);
        return () => this._remove(callback, this.readyCallbacks);
    }

    onDuration(callback: (duration: number) => void) {
        this.durationCallbacks.push(callback);
        return () => this._remove(callback, this.durationCallbacks);
    }

    onPlay(callback: (echo: boolean) => void) {
        this.playCallbacks.push(callback);
        return () => this._remove(callback, this.playCallbacks);
    }

    onPause(callback: (echo: boolean) => void) {
        this.pauseCallbacks.push(callback);
        return () => this._remove(callback, this.pauseCallbacks);
    }

    onPlaybackState(callback: (state: PlaybackStateFromVideoMessage) => void) {
        this.playbackStateCallbacks.push(callback);
        if (this.latestPlaybackState !== undefined) callback(this.latestPlaybackState);
        return () => this._remove(callback, this.playbackStateCallbacks);
    }

    onCurrentTime(callback: (currentTime: number, echo: boolean) => void) {
        this.currentTimeCallbacks.push(callback);
        return () => this._remove(callback, this.currentTimeCallbacks);
    }

    onAudioTrackSelected(callback: (id: string) => void) {
        this.audioTrackSelectedCallbacks.push(callback);
        return () => this._remove(callback, this.audioTrackSelectedCallbacks);
    }

    onExit(callback: () => void) {
        this.exitCallbacks.push(callback);
        return () => this._remove(callback, this.exitCallbacks);
    }

    onOffset(callback: (offset: number) => void) {
        this.offsetCallbacks.push(callback);
        return () => this._remove(callback, this.offsetCallbacks);
    }

    onPlaybackRate(callback: (playbackRate: number, echo: boolean) => void) {
        this.playbackRateCallbacks.push(callback);
        return () => this._remove(callback, this.playbackRateCallbacks);
    }

    onPopOutToggle(callback: () => void) {
        this.popOutToggleCallbacks.push(callback);
        return () => this._remove(callback, this.popOutToggleCallbacks);
    }

    onCopy(
        callback: (
            subtitle: SubtitleModel,
            surroundingSubtitles: SubtitleModel[],
            cardTextFieldValues: CardTextFieldValues,
            audio: AudioModel | undefined,
            image: ImageModel | undefined,
            url: string | undefined,
            postMineAction: PostMineAction,
            id: string | undefined,
            mediaTimestamp: number | undefined,
            forceCapture: ForceCaptureKind[] | undefined
        ) => void
    ) {
        this.copyCallbacks.push(callback);
        return () => this._remove(callback, this.copyCallbacks);
    }

    onHideSubtitlePlayerToggle(callback: () => void) {
        this.hideSubtitlePlayerToggleCallbacks.push(callback);
        return () => this._remove(callback, this.hideSubtitlePlayerToggleCallbacks);
    }

    onAppBarToggle(callback: () => void) {
        this.appBarToggleCallbacks.push(callback);
        return () => this._remove(callback, this.appBarToggleCallbacks);
    }

    onAnkiDialogRequest(callback: () => void) {
        this.ankiDialogRequestCallbacks.push(callback);
        return () => this._remove(callback, this.ankiDialogRequestCallbacks);
    }

    onToggleSubtitleTrackInList(callback: (track: number) => void) {
        this.toggleSubtitleTrackInListCallbacks.push(callback);
        return () => this._remove(callback, this.toggleSubtitleTrackInListCallbacks);
    }

    onSubtitleSource(callback: (update: SubtitleSourceMessage['update']) => void) {
        this.subtitleSourceCallbacks.push(callback);
        return () => this._remove(callback, this.subtitleSourceCallbacks);
    }

    requestSubtitleSource() {
        this.protocol.postMessage({ command: 'requestSubtitleSource' });
    }

    subtitleSource(update: SubtitleSourceToVideoMessage['update']) {
        const message: SubtitleSourceToVideoMessage = { command: 'subtitleSource', update };
        this.protocol.postMessage(message);
    }

    onSubtitlesUpdated(callback: (updatedSubtitles: readonly IndexedSubtitleModel[]) => void) {
        this.subtitlesUpdatedCallbacks.push(callback);
        return () => this._remove(callback, this.subtitlesUpdatedCallbacks);
    }

    onSaveTokenLocal(
        callback: (
            track: number,
            token: string,
            status: TokenStatus | null,
            states: TokenState[],
            applyStates: ApplyStrategy
        ) => void
    ) {
        this.saveTokenLocalCallbacks.push(callback);
        return () => this._remove(callback, this.saveTokenLocalCallbacks);
    }

    onLoadSubtitles(callback: () => void) {
        this.loadSubtitlesCallbacks.push(callback);
        return () => this._remove(callback, this.loadSubtitlesCallbacks);
    }

    onPlayModes(callback: (modes: Set<PlayMode>) => void) {
        this.playModesCallbacks.push(callback);
        return () => this._remove(callback, this.playModesCallbacks);
    }

    onCardUpdatedDialog(callback: () => void) {
        this.cardUpdatedDialogCallbacks.push(callback);
        return () => this._remove(callback, this.cardUpdatedDialogCallbacks);
    }

    onCardExportedDialog(callback: () => void) {
        this.cardExportedDialogCallbacks.push(callback);
        return () => this._remove(callback, this.cardExportedDialogCallbacks);
    }

    ready({ duration, videoFileName, resumeBlocked }: Omit<ReadyToVideoMessage, 'command'>) {
        const message: ReadyToVideoMessage = { command: 'ready', duration, videoFileName, resumeBlocked };
        this.protocol.postMessage(message);
    }

    init() {
        this.protocol.postMessage({ command: 'init' });
    }

    // Return a promise to implement the analogous HTMLMediaElement method
    play(): Promise<void> {
        this.protocol.postMessage({ command: 'play' });
        return new Promise((resolve) => resolve());
    }

    pause() {
        this.protocol.postMessage({ command: 'pause' });
    }

    audioTrackSelected(id: string) {
        const message: AudioTrackSelectedToVideoMessage = { command: 'audioTrackSelected', id: id };
        this.protocol.postMessage(message);
    }

    onAudioConversionFailed(callback: (conversionId: number) => void) {
        this.audioConversionFailedCallbacks.push(callback);
        return () => this._remove(callback, this.audioConversionFailedCallbacks);
    }

    onMediaBuffered(callback: (range: MediaTimeRange | undefined) => void) {
        this.mediaBufferedCallbacks.push(callback);
        return () => this._remove(callback, this.mediaBufferedCallbacks);
    }

    transcodedAudio(payload: TranscodedAudioPayload) {
        const message: TranscodedAudioToVideoMessage = { command: 'transcodedAudio', ...payload };
        this.latestTranscodedAudio = message;
        this.protocol.postMessage(message);
    }

    onVideoRemuxFailed(callback: (remuxId: number) => void) {
        this.videoRemuxFailedCallbacks.push(callback);
        return () => this._remove(callback, this.videoRemuxFailedCallbacks);
    }

    remuxedVideo(payload: RemuxedVideoPayload) {
        const message: RemuxedVideoToVideoMessage = { command: 'remuxedVideo', ...payload };
        this.latestRemuxedVideo = message;
        this.protocol.postMessage(message);
    }

    subtitles(subtitles: SubtitleModel[], subtitleFileNames: string[]) {
        this.protocol.postMessage({
            command: 'subtitles',
            value: subtitles,
            name: subtitleFileNames.length > 0 ? subtitleFileNames[0] : null,
            names: subtitleFileNames,
        } as SubtitlesToVideoMessage);
    }

    saveTokenLocal(token: string, status: TokenStatus, states: TokenState[]) {
        this.protocol.postMessage({
            command: 'saveTokenLocal',
            token,
            status,
            states,
        } as SaveTokenLocalToVideoMessage);
    }

    subtitlesUpdated(subtitles: readonly IndexedSubtitleModel[]) {
        this.protocol.postMessage({
            command: 'subtitlesUpdated',
            subtitles,
        } as SubtitlesUpdatedToVideoMessage);
    }

    offset(offset: number) {
        const message: OffsetToVideoMessage = { command: 'offset', value: offset };
        this.protocol.postMessage(message);
    }

    subtitleSettings(settings: SubtitleSettings) {
        const {
            subtitleColor,
            subtitleSize,
            subtitleThickness,
            subtitleOutlineThickness,
            subtitleOutlineColor,
            subtitleShadowThickness,
            subtitleShadowColor,
            subtitleBackgroundOpacity,
            subtitleBackgroundColor,
            subtitleFontFamily,
            subtitleCustomStyles,
            subtitleBlur,
            imageBasedSubtitleScaleFactor,
            subtitleAlignment,
            subtitleTracksV2,
            subtitlePositionOffset: bottomSubtitlePositionOffset,
            topSubtitlePositionOffset,
            subtitlesWidth,
            subtitlesWidthUnit,
        } = settings;
        const message: SubtitleSettingsToVideoMessage = {
            command: 'subtitleSettings',
            value: {
                subtitleColor,
                subtitleSize,
                subtitleThickness,
                subtitleOutlineThickness,
                subtitleOutlineColor,
                subtitleShadowThickness,
                subtitleShadowColor,
                subtitleBackgroundOpacity,
                subtitleBackgroundColor,
                subtitleFontFamily,
                subtitleCustomStyles,
                subtitleBlur,
                imageBasedSubtitleScaleFactor,
                subtitleAlignment,
                subtitleTracksV2,
                subtitlePositionOffset: bottomSubtitlePositionOffset,
                topSubtitlePositionOffset,
                subtitlesWidth,
                subtitlesWidthUnit,
            },
        };
        this.protocol.postMessage(message);
    }

    playMode(playMode: PlayMode) {
        const message: PlayModeMessage = {
            command: 'playMode',
            playMode,
        };
        this.protocol.postMessage(message);
    }

    hideSubtitlePlayerToggle(hidden: boolean) {
        const message: HideSubtitlePlayerToggleToVideoMessage = {
            command: 'hideSubtitlePlayerToggle',
            value: hidden,
        };
        this.protocol.postMessage(message);
    }

    appBarToggle(hidden: boolean) {
        const message: AppBarToggleMessageToVideoMessage = {
            command: 'appBarToggle',
            value: hidden,
        };
        this.protocol.postMessage(message);
    }

    fullscreenToggle(fullscreen: boolean) {
        const message: FullscreenToggleMessageToVideoMessage = {
            command: 'fullscreenToggle',
            value: fullscreen,
        };
        this.protocol.postMessage(message);
    }

    ankiSettings(settings: AnkiSettings) {
        const {
            ankiConnectUrl,
            ankiConnectApiKey,
            ankiRefreshBrowserAfterUpdate,
            deck,
            noteType,
            sentenceField,
            definitionField,
            audioField,
            imageField,
            wordField,
            sourceField,
            urlField,
            track1Field,
            track2Field,
            track3Field,
            customAnkiFields,
            tags,
            preferMp3,
            normalizeAudio,
            alwaysUseSubtitleForSentence,
            updateLastCardSentenceForSameSubtitle,
            updateLastCardForSameSubtitle,
            audioPaddingStart,
            audioPaddingEnd,
            maxImageWidth,
            maxImageHeight,
            mediaFragmentFormat,
            mediaFragmentTrimStart,
            mediaFragmentTrimEnd,
            mediaFragmentMaxClipLength,
            trimBlackBars,
            surroundingSubtitlesCountRadius,
            surroundingSubtitlesTimeRadius,
            ankiFieldSettings,
            customAnkiFieldSettings,
            recordWithAudioPlayback,
            useFfmpegForAudioCapture,
        } = settings;
        const message: AnkiSettingsToVideoMessage = {
            command: 'ankiSettings',
            value: {
                ankiConnectUrl,
                ankiConnectApiKey,
                ankiRefreshBrowserAfterUpdate,
                deck,
                noteType,
                sentenceField,
                definitionField,
                audioField,
                imageField,
                wordField,
                sourceField,
                urlField,
                track1Field,
                track2Field,
                track3Field,
                customAnkiFields,
                tags,
                preferMp3,
                normalizeAudio,
                alwaysUseSubtitleForSentence,
                updateLastCardSentenceForSameSubtitle,
                updateLastCardForSameSubtitle,
                audioPaddingStart,
                audioPaddingEnd,
                maxImageWidth,
                maxImageHeight,
                mediaFragmentFormat,
                mediaFragmentTrimStart,
                mediaFragmentTrimEnd,
                mediaFragmentMaxClipLength,
                trimBlackBars,
                surroundingSubtitlesCountRadius,
                surroundingSubtitlesTimeRadius,
                ankiFieldSettings,
                customAnkiFieldSettings,
                recordWithAudioPlayback,
                useFfmpegForAudioCapture,
            },
        };
        this.protocol.postMessage(message);
    }

    miscSettings(settings: MiscSettings) {
        const {
            themeType,
            videoSubtitleSplitBehavior,
            showSubtitleListMiningButton,
            subtitleListTimestampDisplay,
            copyToClipboardOnMine,
            autoPausePreference,
            subtitleTriggerStartOffset,
            subtitleTriggerEndOffset,
            subtitleTriggerGapEndOffset,
            subtitleTriggerGapStartOffset,
            seekableTracks,
            autoCopyableTracks,
            seekDuration,
            speedChangeStep,
            playbackRate,
            playbackRateNotificationEnabled,
            rememberPlaybackRate,
            fastForwardModePlaybackRate,
            fastForwardPlaybackMinimumSkipIntervalMs,
            streamingCondensedPlaybackMinimumSkipIntervalMs,
            repeatCountPreference,
            repeatsBeforeShowingSubtitles,
            autoPauseResumeMode,
            autoPauseResumeDelayMs,
            autoPauseFixedDurationMs,
            autoPauseMinimumDurationMs,
            autoPauseMaximumDurationMs,
            autoPauseTimePerCharacterMs,
            subtitleVisibility,
            rememberPlaybackModes,
            lastPlaybackModes,
            lastPlaybackPositions,
            keyBindSet,
            rememberSubtitleOffset,
            autoCopyCurrentSubtitle,
            alwaysPlayOnSubtitleRepeat,
            subtitleRegexFilter,
            subtitleRegexFilterTextReplacement,
            subtitleHtml,
            convertNetflixRuby: convertNetflixRuby,
            miningHistoryStorageLimit,
            clickToMineDefaultAction,
            postMiningPlaybackState,
            language,
            lastSubtitleOffset,
            tabName,
            pauseOnHoverMode,
            lastSelectedAnkiExportMode,
            thumbnailPreview,
            subtitleAboveThumbnail,
        } = settings;
        const message: MiscSettingsToVideoMessage = {
            command: 'miscSettings',
            value: {
                recipes: settings.recipes,
                activeRecipeId: settings.activeRecipeId,
                themeType,
                videoSubtitleSplitBehavior,
                showSubtitleListMiningButton,
                subtitleListTimestampDisplay,
                copyToClipboardOnMine,
                autoPausePreference,
                subtitleTriggerStartOffset,
                subtitleTriggerEndOffset,
                subtitleTriggerGapEndOffset,
                subtitleTriggerGapStartOffset,
                seekableTracks,
                autoCopyableTracks,
                seekDuration,
                speedChangeStep,
                playbackRate,
                playbackRateNotificationEnabled,
                rememberPlaybackRate,
                fastForwardModePlaybackRate,
                fastForwardPlaybackMinimumSkipIntervalMs,
                streamingCondensedPlaybackMinimumSkipIntervalMs,
                repeatCountPreference,
                repeatsBeforeShowingSubtitles,
                autoPauseResumeMode,
                autoPauseResumeDelayMs,
                autoPauseFixedDurationMs,
                autoPauseMinimumDurationMs,
                autoPauseMaximumDurationMs,
                autoPauseTimePerCharacterMs,
                subtitleVisibility,
                rememberPlaybackModes,
                lastPlaybackModes,
                lastPlaybackPositions,
                keyBindSet,
                rememberSubtitleOffset,
                autoCopyCurrentSubtitle,
                alwaysPlayOnSubtitleRepeat,
                subtitleRegexFilter,
                subtitleRegexFilterTextReplacement,
                subtitleHtml,
                convertNetflixRuby: convertNetflixRuby,
                miningHistoryStorageLimit,
                clickToMineDefaultAction,
                postMiningPlaybackState,
                language,
                lastSubtitleOffset,
                tabName,
                pauseOnHoverMode,
                lastSelectedAnkiExportMode,
                thumbnailPreview,
                subtitleAboveThumbnail,
            },
        };
        this.protocol.postMessage(message);
    }

    alert(message: string, severity: string) {
        const msg: AlertMessage = { command: 'alert', message, severity };
        this.protocol.postMessage(msg);
    }

    copy(
        postMineAction: PostMineAction,
        subtitle?: SubtitleModel,
        surroundingSubtitles?: SubtitleModel[],
        cardTextFieldValues?: CardTextFieldValues,
        cardId?: string,
        forceCapture?: ForceCaptureKind[]
    ) {
        const message: CopyToVideoMessage = {
            command: 'copy',
            postMineAction,
            subtitle,
            surroundingSubtitles,
            ...(cardTextFieldValues ?? {}),
            id: cardId,
            forceCapture,
        };
        this.protocol.postMessage(message);
    }

    takeScreenshot() {
        const message: TakeScreenshotToVideoPlayerMessage = { command: 'takeScreenshot' };
        this.protocol.postMessage(message);
    }

    close() {
        this._isReady = false;
        this._firstFrameLoaded = false;
        this.mediaBufferedRange = undefined;
        this.duration = 0;
        this.protocol.postMessage({ command: 'close' });
        this.protocol.close();
        this.readyCallbacks = [];
        this.audioConversionFailedCallbacks = [];
        this.mediaBufferedCallbacks = [];
        this.latestTranscodedAudio = undefined;
        this.videoRemuxFailedCallbacks = [];
        this.latestRemuxedVideo = undefined;
        this.playCallbacks = [];
        this.pauseCallbacks = [];
        this.playbackStateCallbacks = [];
        this.latestPlaybackState = undefined;
        this.currentTimeCallbacks = [];
        this.audioTrackSelectedCallbacks = [];
        this.exitCallbacks = [];
        this.offsetCallbacks = [];
        this.playbackRateCallbacks = [];
        this.popOutToggleCallbacks = [];
        this.copyCallbacks = [];
        this.hideSubtitlePlayerToggleCallbacks = [];
        this.appBarToggleCallbacks = [];
        this.ankiDialogRequestCallbacks = [];
        this.toggleSubtitleTrackInListCallbacks = [];
        this.subtitlesUpdatedCallbacks = [];
        this.subtitleSourceCallbacks = [];
        this.playModesCallbacks = [];
        this.cardUpdatedDialogCallbacks = [];
        this.cardExportedDialogCallbacks = [];
        this.onTokenSelectionFocus = null;
    }

    _remove<T>(callback: T, callbacks: T[]) {
        for (let i = callbacks.length - 1; i >= 0; --i) {
            if (callback === callbacks[i]) {
                callbacks.splice(i, 1);
                break;
            }
        }
    }
}
