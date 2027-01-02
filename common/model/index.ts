import type { EmbeddedSubtitleDescriptor } from '@project/common/embedded-subtitles/subtitle-source';
import type { AnkiSettings, TokenState, TokenStatus } from '@project/common/settings';
import type { GenericParseType, OnlineSubtitleSourceConfig } from '@project/common/global-state';
import type { TokenStatusInfo } from '@project/common/dictionary-db';
import type { PitchAccentPosition } from '@project/common/integrations/yomitan';

type Profile = { name: string };

export interface RectModel {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

export interface DimensionsModel {
    readonly width: number;
    readonly height: number;
}

export interface SubtitleTextImage {
    readonly dataUrl: string;
    readonly screen: DimensionsModel;
    readonly image: DimensionsModel;
}

export interface TokenReading {
    pos: [number, number]; // Start/end relative position inside parent token
    reading: string;
}

export interface Token {
    pos: [number, number]; // Start/end relative position inside parent text
    states: TokenState[];
    status?: TokenStatus | null; // null means "error"
    readings: TokenReading[];
    frequency?: number | null; // null means no frequency data
    gloss?: string | null; // null means no gloss data
    pitchAccent?: PitchAccentPosition | null; // null means no pitch accent data
    groupingKey?: string; // Stable key for equivalence aggregation
    lemmasGroupingKey?: string; // Stable key for equivalence aggregation based on lemmas (statistics)
    externalCandidateStatuses?: TokenStatusInfo[];
}

export interface Tokenization {
    tokens: Token[];
    error?: boolean;
}

/**
 * One selected subtitle track. fileParts contains a single complete subtitle
 * file or multiple fragments of that track; it never contains separate tracks.
 * An empty array preserves an unfilled track slot. Each part keeps its own name;
 * the first part's name is used to identify the track in the UI.
 */
export interface LoadableSubtitleTrack<TFilePart = File> {
    fileParts: TFilePart[];
}

export interface SubtitleModel {
    readonly source?: { readonly loadId: string; readonly cueId: number };
    readonly text: string;
    readonly originalText?: string;
    readonly textImage?: SubtitleTextImage;
    readonly start: number;
    readonly end: number;
    readonly originalStart: number;
    readonly originalEnd: number;
    readonly displayTime?: string;
    readonly displayEndTime?: string;
    readonly track: number;
    readonly index?: number;
    readonly tokenization?: Tokenization;
}

export interface IndexedSubtitleModel extends SubtitleModel {
    readonly index: number;
}

export interface PlaybackState {
    readonly timestampMs: number;
    /** Indexes of subtitles currently being shown on the screen. */
    readonly showingSubtitleIndexes: readonly number[];
    /** Indexes of invisible layout placeholders. Absent when empty. */
    readonly invisibleSubtitleIndexes?: readonly number[];
    /** Indexes suppressed from rendering by user preference. Absent when empty. */
    readonly hiddenSubtitleIndexes?: readonly number[];
    readonly paused: boolean;
}

export interface DisplaySubtitleModel extends IndexedSubtitleModel {
    readonly displayTime: string;
    readonly displayEndTime: string;
}

export interface TokenizedSubtitleModel extends IndexedSubtitleModel {
    originalText?: string;
    tokenization?: Tokenization;
}

export interface CardTextFieldValues {
    readonly word?: string;
    readonly definition?: string;
    readonly text?: string;
    readonly customFieldValues?: { [fieldName: string]: string };
    readonly customFieldOverrides?: { [fieldName: string]: string };
}

export interface CardModel extends CardTextFieldValues {
    readonly id?: string;
    readonly subtitle: SubtitleModel;
    readonly surroundingSubtitles: SubtitleModel[];
    readonly subtitleFileName: string;
    readonly url?: string;
    readonly image?: ImageModel;
    readonly audio?: AudioModel;
    readonly file?: FileModel;
    readonly mediaTimestamp: number;
}

export interface FileModel {
    readonly name: string;
    readonly blobUrl: string;
    readonly playbackRate?: number;
    readonly audioTrack?: string;
    /** Session-scoped converted prefix captured when this card was mined. */
    readonly transcodedAudio?: TranscodedAudioModel;
}

/** Immutable converted prefix and its state at the time an audio source is captured. */
export interface TranscodedAudioState {
    /** The original track cannot be recorded, including before conversion emits audio. */
    readonly required: boolean;
    readonly audio?: Blob;
    readonly complete: boolean;
}

export interface TranscodedAudioModel {
    /** Absent before any converted audio has been emitted; the original track must not be used. */
    readonly blobUrl?: string;
    readonly complete: boolean;
}

export interface CopyHistoryItem extends CardModel {
    readonly id: string;
    readonly timestamp: number;
}

export enum MediaFragmentErrorCode {
    captureFailed = 1,
    fileLinkLost = 2,
}

export interface MediaFragmentModel {
    readonly base64: string;
    readonly extension: 'jpeg' | 'webm' | 'webp';
    readonly error?: MediaFragmentErrorCode;
    // Whether the image has more than one frame. Formats like webp can be either, so this can't be inferred from
    // the extension. Stored in the mining history, so later versions must keep reading it the same way.
    readonly animated?: boolean;
}

export const ImageErrorCode = MediaFragmentErrorCode;
export type ImageErrorCode = MediaFragmentErrorCode;
export type ImageModel = MediaFragmentModel;

export enum AudioErrorCode {
    drmProtected = 1,
    fileLinkLost = 2,
    captureFailed = 3,
}

export interface AudioModel {
    readonly base64: string;
    readonly extension: 'ogg' | 'webm' | 'mp3';
    readonly paddingStart: number;
    readonly paddingEnd: number;
    readonly start?: number;
    readonly end?: number;
    readonly playbackRate?: number;
    readonly error?: AudioErrorCode;
}

export const ankiExportModes = ['gui', 'updateLast', 'updateSpecific', 'default'] as const;
export type AnkiExportMode = (typeof ankiExportModes)[number];

export interface AnkiDialogSettings extends AnkiSettings {
    themeType: string;
    lastSelectedAnkiExportMode: AnkiExportMode;
}

/** Where an Anki dialog's card came from. Absent is treated as a fresh mine. */
export type AnkiUiOrigin = 'mine' | 'history';

export interface AnkiUiState extends CardTextFieldValues {
    readonly type: 'initial' | 'resume';
    readonly open: boolean;
    readonly canRerecord: boolean;
    readonly settings: AnkiDialogSettings;
    readonly profiles: Profile[];
    readonly activeProfile?: string;
    readonly ftueHasSeenAnkiDialogQuickSelect: boolean;
    readonly subtitle: SubtitleModel;
    readonly surroundingSubtitles: SubtitleModel[];
    readonly url?: string;
    readonly source: string;
    readonly image?: ImageModel;
    readonly audio?: AudioModel;
    readonly file?: FileModel;
    readonly dialogRequestedTimestamp: number;
    readonly inTutorial: boolean;
}

export interface AnkiUiInitialState extends AnkiUiState {
    readonly type: 'initial';
    readonly cardSelectOpen?: boolean;
    readonly origin?: AnkiUiOrigin;
}

export interface AnkiUiResumeState extends AnkiUiState {
    readonly type: 'resume';
    readonly text: string;
    readonly initialTimestampInterval: number[];
    readonly timestampInterval: number[];
    readonly timestampBoundaryInterval?: number[];
    readonly definition: string;
    readonly word: string;
    readonly customFieldValues: { [key: string]: string };
    readonly lastAppliedTimestampIntervalToText: number[];
    readonly lastAppliedTimestampIntervalToAudio?: number[];
}

export interface AnkiUiSavedState {
    subtitle: SubtitleModel;
    surroundingSubtitles: SubtitleModel[];
    text: string;
    definition: string;
    image?: ImageModel;
    audio?: AudioModel;
    file?: FileModel;
    word: string;
    source: string;
    url: string;
    customFieldValues: { [key: string]: string };
    customFieldOverrides?: { [key: string]: string };
    timestampInterval: number[];
    initialTimestampInterval: number[];
    timestampBoundaryInterval?: number[];
    lastAppliedTimestampIntervalToText: number[];
    lastAppliedTimestampIntervalToAudio?: number[];
    dialogRequestedTimestamp: number;
}

export interface VideoDataSubtitleTrackDef {
    /** Read complete cues as they arrive instead of waiting for the whole response. */
    progressive?: boolean;
    embedded?: EmbeddedSubtitleDescriptor;
    disabledReason?: string;
    label: string;
    language?: string;
    url?: string | string[];
    file?: File;
    extension: string;
    capturedDuringPlayback?: boolean;
}

export interface VideoDataSubtitleTrack extends VideoDataSubtitleTrackDef {
    id: string;
}

export interface ConfirmedVideoDataSubtitleTrack extends VideoDataSubtitleTrack {
    name: string;
}

export interface VideoData {
    basename: string;
    error?: string;
    subtitles?: VideoDataSubtitleTrack[];
}

export enum VideoDataUiOpenReason {
    miningCommand = 1,
    failedToAutoLoadPreferredTrack = 2,
    userRequested = 3,
}

export interface VideoDataUiSettings {
    themeType?: string;
    profiles: Profile[];
    activeProfile?: string;
}

export interface VideoDataUiModel {
    open?: boolean;
    isLoading?: boolean;
    suggestedName?: string;
    subtitles?: VideoDataSubtitleTrack[];
    error?: string;
    selectedSubtitle?: string[];
    openReason?: VideoDataUiOpenReason;
    openedFromAsbplayerId?: string;
    defaultCheckboxState?: boolean;
    onlineSubtitleSourceConfig?: OnlineSubtitleSourceConfig;
    settings: VideoDataUiSettings;
    hasSeenFtue: boolean;
    hideRememberTrackPreferenceToggle: boolean;
    isGenericPage: boolean;
    showGenericPageOption: boolean;
    genericSubtitleParser: GenericParseType;
}

export interface SubtitleTrack {
    trackNumber: number;
    fileName: string;
}

export interface VideoTabModel {
    id: number; // Actually the tab ID
    title?: string;
    src: string; // Video src
    subscribed: boolean; // Whether the video element is subscribed to extension messages
    synced: boolean; // Whether the video element has received subtitles
    loadedSubtitles: boolean; // Whether a non-empty subtitle track is loaded
    subtitleTracks?: SubtitleTrack[]; // The loaded non-empty subtitle tracks (track number + file name)
    syncedTimestamp?: number;
    faviconUrl?: string;
}

export interface Rgb {
    r: number;
    g: number;
    b: number;
}

export interface AudioTrackModel {
    id: string;
    label: string;
    language: string;
}

export enum PostMineAction {
    none = 0,
    showAnkiDialog = 1,
    updateLastCard = 2,
    exportCard = 3,
    showUpdateCardDialog = 4,
}

export enum PostMinePlayback {
    remember = 0,
    play = 1,
    pause = 2,
}

export enum AutoPausePreference {
    atStart = 1,
    atEnd = 2,
    atStartAndEnd = 3,
}

export enum SubtitleHtml {
    remove = 0,
    render = 1,
}

export enum PlayMode {
    normal = 1,
    condensed = 2,
    autoPause = 3,
    fastForward = 4,
    repeat = 5,
}

export interface MobileOverlayModel {
    offset: number;
    playbackRate: number;
    emptySubtitleTrack: boolean;
    recordingEnabled: boolean;
    recording: boolean;
    previousSubtitleTimestamp?: number;
    nextSubtitleTimestamp?: number;
    currentTimestamp: number;
    language?: string;
    postMineAction: PostMineAction;
    subtitleDisplaying: boolean;
    subtitlesAreVisible: boolean;
    themeType: 'dark' | 'light';
    playModes: PlayMode[];
    overlayInstanceId?: string;
}

export type NotificationStackSeverity = 'error' | 'warning' | 'info' | 'success';

export interface NotificationStackUpdateAlert {
    version: string;
    href: string;
}

export interface NotificationStackEntry {
    key: string;
    severity: NotificationStackSeverity;
    text?: string;
    locKey?: string;
    replacements?: Readonly<Record<string, string>>;
    updateAlert?: NotificationStackUpdateAlert;
    action?: { label: string };
}

export type NotificationStackEvent =
    | { type: 'dismiss'; key: string }
    | { type: 'action'; key: string }
    | { type: 'hover-enter'; key: string }
    | { type: 'hover-leave'; key: string };

export interface NotificationStackModel {
    stackId: string;
    notifications: readonly NotificationStackEntry[];
    anchor: 'top' | 'bottom';
    maxWidth?: number;
}

export enum ControlType {
    timeDisplay = 0,
    subtitleOffset = 1,
    playbackRate = 2,
}

export interface BrowserFeatures {
    sidePanel: boolean;
}
