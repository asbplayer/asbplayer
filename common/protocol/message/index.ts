import type {
    SubtitleSourceUpdate,
    SubtitleSourceState,
    SubtitleReference,
} from '@project/common/subtitle-reader/subtitle-stream';
import type {
    AnkiSettings,
    ApplyStrategy,
    AsbplayerSettings,
    MiscSettings,
    PageSettings,
    SettingsFormPageConfig,
    SubtitleSettings,
    TokenState,
    TokenStatus,
} from '@project/common/settings';
import type { GenericParseType, GlobalState, OnlineSubtitleSourceConfig } from '@project/common/global-state';
import type { DictionaryStatisticsSnapshot } from '@project/common/dictionary-statistics';
import type {
    RectModel,
    SubtitleModel,
    SubtitleTrack,
    AudioTrackModel,
    AnkiUiSavedState,
    ConfirmedVideoDataSubtitleTrack,
    PostMineAction,
    PlayMode,
    CardModel,
    CardTextFieldValues,
    MobileOverlayModel,
    VideoTabModel,
    CopyHistoryItem,
    AnkiDialogSettings,
    AnkiExportMode,
    BrowserFeatures,
    IndexedSubtitleModel,
    AudioErrorCode,
} from '@project/common/model';
import type { AsbPlayerToVideoCommandV2 } from '@project/common/protocol/command';
import type { LogLine, LogSnapshot } from '@project/common/util/log-utils';
import type {
    Response as ExternalResponse,
    ExternalCommand,
    ForceCaptureKind,
} from '@project/common/external-commands/commands';
import type {
    DictionaryLocalTokenInput,
    DictionaryTokenKey,
    DictionaryTokenRecord,
    DictionaryRecordUpdateInput,
} from '@project/common/dictionary-db/dictionary-db';

export interface Message {
    readonly command: string;
}

export interface MessageWithId extends Message {
    readonly messageId: string;
}

export interface AsbplayerInstance {
    id: string;
    tabId?: number;
    sidePanel: boolean;
    timestamp: number;
    videoPlayer: boolean;
    loadedSubtitles: boolean;
    subtitleTracks?: SubtitleTrack[];
    syncedVideoElement?: VideoTabModel;
}

export interface AsbplayerHeartbeatMessage extends Message {
    readonly command: 'heartbeat';
    readonly id: string;
    readonly receivedTabs?: VideoTabModel[];
    readonly videoPlayer: boolean;
    readonly sidePanel?: boolean;
    readonly sidePanelAppRequestedLocation?: SidePanelLocation;
    readonly loadedSubtitles?: boolean;
    readonly subtitleTracks?: SubtitleTrack[];
    readonly syncedVideoElement?: VideoTabModel;
}

export interface AckTabsMessage extends Message {
    readonly command: 'ackTabs';
    readonly id: string;
    readonly receivedTabs: VideoTabModel[];
    readonly videoPlayer: boolean;
    readonly sidePanel?: boolean;
    readonly sidePanelAppRequestedLocation?: SidePanelLocation;
    readonly loadedSubtitles?: boolean;
    readonly subtitleTracks?: SubtitleTrack[];
    readonly syncedVideoElement?: VideoTabModel;
}

export interface TabsMessage extends Message {
    readonly command: 'tabs';
    readonly tabs: VideoTabModel[];
    readonly asbplayers: AsbplayerInstance[];
    readonly ackRequested: boolean;
}

export interface VideoHeartbeatMessage extends Message {
    readonly command: 'heartbeat';
    readonly subscribed: boolean;
    readonly synced: boolean;
    readonly syncedTimestamp?: number;
    readonly loadedSubtitles: boolean;
    readonly subtitleTracks?: SubtitleTrack[];
    /* Video element's real src string, as opposed to the registered one in binding.ts */
    readonly realSrc: string;
}

export interface VideoDisappearedMessage extends Message {
    readonly command: 'video-disappeared';
}

export interface HttpPostMessage extends MessageWithId {
    readonly command: 'http-post';
    readonly messageId: string;
    readonly url: string;
    readonly body: any;
}

export interface EncodeMp3Message extends MessageWithId {
    readonly command: 'encode-mp3';
    readonly messageId: string;
    readonly base64: string;
    readonly extension: string;
}

export interface EncodeMp3InServiceWorkerMessage extends Message {
    readonly command: 'encode-mp3';
    readonly base64: string;
    readonly extension: string;
}

export interface SettingsUpdatedMessage extends Message {
    readonly command: 'settings-updated';
}

export interface AppendLogsMessage extends MessageWithId {
    readonly command: 'append-logs';
    readonly lines: readonly LogLine[];
}

export interface GetLogsMessage extends MessageWithId {
    readonly command: 'get-logs';
}

export type GetLogsResponse = LogSnapshot | { readonly error: string };

export interface ImageCaptureParams {
    readonly maxWidth: number;
    readonly maxHeight: number;
    readonly rect: RectModel;
    readonly frameId?: string;
    readonly trimBlackBars: boolean;
}

export interface RecordMediaAndForwardSubtitleMessage extends Message, CardTextFieldValues, ImageCaptureParams {
    readonly command: 'record-media-and-forward-subtitle';
    readonly subtitle: SubtitleModel;
    readonly surroundingSubtitles: SubtitleModel[];
    readonly url?: string;
    readonly subtitleFileName: string;
    readonly record: boolean;
    readonly screenshot: boolean;
    readonly postMineAction: PostMineAction;
    readonly audioPaddingStart: number;
    readonly audioPaddingEnd: number;
    readonly imageDelay: number;
    readonly playbackRate: number;
    readonly mediaTimestamp: number;
    readonly isBulkExport?: boolean;
    readonly noteId?: number;
    readonly id?: string;
    // Set when an animated-WebP tab-capture stream was already armed (getUserMedia negotiated) in the
    // offscreen document before the mining seek, so the recording can skip opening one.
    readonly animatedWebpArmed?: boolean;
}

export interface StartRecordingMediaMessage extends Message, ImageCaptureParams {
    readonly command: 'start-recording-media';
    readonly record: boolean;
    readonly mediaTimestamp: number;
    readonly screenshot: boolean;
    readonly postMineAction: PostMineAction;
    readonly imageDelay: number;
    readonly url?: string;
    readonly subtitleFileName: string;
    readonly id?: string;
}

export interface StopRecordingMediaMessage extends Message, ImageCaptureParams {
    readonly command: 'stop-recording-media';
    readonly postMineAction: PostMineAction;
    readonly startTimestamp: number;
    readonly endTimestamp: number;
    readonly playbackRate: number;
    readonly screenshot: boolean;
    readonly videoDuration: number;
    readonly url?: string;
    readonly subtitleFileName: string;
    readonly subtitle?: SubtitleModel;
    readonly surroundingSubtitles?: SubtitleModel[];
    readonly id?: string;
}

export interface CopyMessage extends Message, CardModel {
    readonly command: 'copy';
    readonly postMineAction?: PostMineAction;
    readonly forceCapture?: ForceCaptureKind[];
}

export interface PublishCardMessage extends Message, CardModel {
    readonly command: 'publish-card';
}

export interface CopyToVideoMessage extends Message, CardTextFieldValues {
    readonly command: 'copy';
    readonly postMineAction: PostMineAction;
    readonly subtitle?: SubtitleModel;
    readonly surroundingSubtitles?: SubtitleModel[];
    readonly id?: string;
    readonly forceCapture?: ForceCaptureKind[];
}

export interface CopySubtitleMessage extends Message, CardTextFieldValues {
    readonly command: 'copy-subtitle';
    readonly postMineAction: PostMineAction;
    readonly subtitle?: SubtitleModel;
    readonly surroundingSubtitles?: SubtitleModel[];
    readonly isBulkExport?: boolean;
    readonly forceCapture?: ForceCaptureKind[];
    readonly noteId?: number;
    // Optional, declared card ID that the card should be persisted with in mining history
    readonly id?: string;
}

export interface CopySubtitleWithAdditionalFieldsMessage extends Message, CardTextFieldValues {
    readonly command: 'copy-subtitle-with-additional-fields';
    readonly postMineAction: PostMineAction;
}

export interface TakeScreenshotMessage extends Message {
    readonly command: 'take-screenshot';
}

export interface TakeScreenshotFromExtensionMessage extends Message, ImageCaptureParams {
    readonly command: 'take-screenshot';
    readonly ankiUiState?: AnkiUiSavedState;
    readonly subtitleFileName: string;
    readonly mediaTimestamp: number;
}

export interface TakeScreenshotToVideoPlayerMessage extends Message {
    readonly command: 'takeScreenshot';
}

export interface CardUpdatedMessage extends Message, CardModel {
    readonly command: 'card-updated';
    readonly cardName: string;
}

export interface CardUpdatedDialogMessage extends Message {
    readonly command: 'card-updated-dialog';
}

export interface CardExportedMessage extends Message, CardModel {
    readonly command: 'card-exported';
    readonly cardName: string;
    readonly isBulkExport?: boolean;
    readonly skippedDuplicate?: boolean;
    readonly exportError?: string;
}

export interface CardExportedDialogMessage extends Message {
    readonly command: 'card-exported-dialog';
}

export interface CardSavedMessage extends Message, CardModel {
    readonly command: 'card-saved';
    readonly cardName: string;
}

export interface ScreenshotTakenMessage extends Message {
    readonly command: 'screenshot-taken';
    readonly ankiUiState?: AnkiUiSavedState;
}

export interface ShowAnkiUiMessage extends Message, CardModel {
    readonly command: 'show-anki-ui';
    readonly id: string;
}

export interface ShowCardSelectUiMessage extends Message, CardModel {
    readonly command: 'show-card-select-ui';
}

export interface RecordingStartedMessage extends Message {
    readonly command: 'recording-started';
}

export interface RecordingFinishedMessage extends Message {
    readonly command: 'recording-finished';
}

export interface RerecordMediaMessage extends Message {
    readonly command: 'rerecord-media';
    readonly duration: number;
    readonly uiState: AnkiUiSavedState;
    readonly audioPaddingStart: number;
    readonly audioPaddingEnd: number;
    readonly playbackRate: number;
    readonly timestamp: number;
    readonly subtitleFileName: string;
}

export interface ToggleRecordingMessage extends Message {
    readonly command: 'toggle-recording';
}

export interface SubtitleFile {
    base64: string;
    name: string;
}

export interface ToggleVideoSelectMessage extends Message {
    readonly command: 'toggle-video-select';
    readonly fromAsbplayerId?: string;
    readonly subtitleFiles?: SubtitleFile[];
}

export interface ShowAnkiUiAfterRerecordMessage extends Message {
    readonly command: 'show-anki-ui-after-rerecord';
    readonly uiState: AnkiUiSavedState;
}

export interface SerializedSubtitleFile {
    name: string;
    base64: string;
    /** Selected track index. Older extensions omit this and use `flatten`. */
    track?: number;
}

export interface LegacyPlayerSyncMessage extends Message {
    readonly command: 'sync';
    readonly subtitles: SerializedSubtitleFile;
}

export interface PlayerSyncMessage extends Message {
    readonly command: 'syncv2';
    readonly subtitles: SerializedSubtitleFile[];
    readonly flatten?: boolean;
    /** Attachment metadata only; cue data travels through subtitleSource messages. */
    readonly subtitleSource?: { readonly tracks: readonly SubtitleSourceState[] };
}

export interface ExtensionSyncMessage extends Message {
    readonly command: 'sync';
    readonly subtitles: SerializedSubtitleFile[];
    readonly flatten?: boolean;
    readonly subtitleSource?: { readonly tracks: readonly SubtitleSourceState[] };
    readonly withSyncedAsbplayerOnly: boolean;
    readonly withAsbplayerId?: string;
}

export interface OffsetFromVideoMessage extends Message {
    readonly command: 'offset';
    readonly value: number;
}

export interface OffsetToVideoMessage extends Message {
    readonly command: 'offset';
    readonly value: number;
    readonly echo?: boolean;
}

export interface PlaybackRateToVideoMessage extends Message {
    readonly command: 'playbackRate';
    readonly value: number;
}

export interface ToggleSubtitlesMessage extends Message {
    readonly command: 'toggle-subtitles';
}

export interface ToggleSubtitlesInListFromVideoMessage extends Message {
    readonly command: 'toggleSubtitleTrackInList';
    readonly track: number;
}

export interface ReadyStateFromVideoMessage extends Message {
    readonly command: 'readyState';
    readonly value: number;
}

export interface InitToVideoMessage extends Message {
    readonly command: 'init';
    readonly channelId: string;
}

export interface ReadyFromVideoMessage extends Message {
    readonly command: 'ready';
    /** Set for an init reply; omitted when a video binding becomes ready for all connected players. */
    readonly channelId?: string;
    readonly duration: number;
    readonly currentTime: number;
    readonly paused: boolean;
    readonly audioTracks?: AudioTrackModel[];
    readonly selectedAudioTrack?: string;
    readonly playbackRate: number;
    readonly videoWidth?: number;
    readonly videoHeight?: number;
}

export interface DurationFromVideoMessage extends Message {
    readonly command: 'duration';
    readonly value: number;
}

export interface ReadyToVideoMessage extends Message {
    readonly command: 'ready';
    readonly duration: number;
    readonly videoFileName?: string;
    readonly resumeBlocked: boolean;
}

export interface PlayFromVideoMessage extends Message {
    readonly command: 'play';
    readonly echo: boolean;
}

export interface PauseFromVideoMessage extends Message {
    readonly command: 'pause';
    readonly echo: boolean;
}

export interface CurrentTimeFromVideoMessage extends Message {
    readonly command: 'currentTime';
    readonly value: number;
    readonly echo: boolean;
}

export interface PlaybackStateFromVideoMessage extends Message {
    readonly command: 'playbackState';
    readonly timestampMs: number;
    readonly showingSubtitleIndexes: readonly number[];
    readonly invisibleSubtitleIndexes?: readonly number[];
    readonly hiddenSubtitleIndexes?: readonly number[];
    readonly paused: boolean;
}

export interface CurrentTimeToVideoMessage extends Message {
    readonly command: 'currentTime';
    readonly value: number;
}

export interface PlaybackRateFromVideoMessage extends Message {
    readonly command: 'playbackRate';
    readonly value: number;
    readonly echo: boolean;
}

export interface AudioTrackSelectedFromVideoMessage extends Message {
    readonly command: 'audioTrackSelected';
    readonly id: string;
}

export interface AudioTrackSelectedToVideoMessage extends Message {
    readonly command: 'audioTrackSelected';
    readonly id: string;
}

/** Live conversion lifecycle and latest immutable encoded prefix shared with the playback document. */
export type TranscodedAudioPayload = {
    /** The original track must not be recorded, even if conversion is unavailable or fails. */
    readonly required: boolean;
    readonly codecName?: string;
} & (
    | { readonly state: 'idle' | 'pending' | 'failed'; readonly conversionId?: never; readonly audio?: never }
    | { readonly state: 'transcoding'; readonly conversionId: number; readonly audio?: Blob }
    | { readonly state: 'ready'; readonly conversionId: number; readonly audio: Blob }
);

export interface AudioConversionFailedFromVideoMessage extends Message {
    readonly command: 'audioConversionFailed';
    readonly conversionId: number;
}

export type TranscodedAudioToVideoMessage = Message &
    TranscodedAudioPayload & {
        readonly command: 'transcodedAudio';
    };

export interface AudioBufferedFromVideoMessage extends Message {
    readonly command: 'audioBuffered';
    /** Milliseconds; undefined removes streaming seek limits after completion or detach. */
    readonly range: { readonly start: number; readonly end: number } | undefined;
}

export interface ToggleSubtitleTrackInListFromVideoMessage extends Message {
    readonly command: 'toggleSubtitleTrackInList';
    readonly track: number;
}

/** App-to-video source data. Offset changes use the separate offset command. */
export interface SubtitleSourceToVideoMessage extends Message {
    readonly command: 'subtitleSource';
    readonly update: SubtitleSourceUpdate;
}

/** Video-to-app updates include the owner's current offset on snapshot replay. */
export interface SubtitleSourceMessage extends Message {
    readonly command: 'subtitleSource';
    readonly update:
        | Exclude<SubtitleSourceUpdate, { type: 'snapshot' }>
        | (Extract<SubtitleSourceUpdate, { type: 'snapshot' }> & {
              /** The video's current offset when replaying its source snapshot. */
              readonly offset: number;
          });
}

export interface SubtitlesToVideoMessage extends Message {
    readonly command: 'subtitles';
    readonly value: SubtitleModel[];
    readonly name?: string;
    readonly names: string[];
}

export interface SubtitlesUpdatedToVideoMessage extends Message {
    readonly command: 'subtitlesUpdated';
    readonly subtitles: readonly IndexedSubtitleModel[];
}

export interface RequestCurrentSubtitleMessage extends Message {
    readonly command: 'request-current-subtitle';
}

export interface RequestSubtitlesMessage extends Message {
    readonly command: 'request-subtitles';
}

export interface RequestPlaybackStateMessage extends Message {
    readonly command: 'request-playback-state';
}

export interface SubtitlesUpdatedFromVideoMessage extends Message {
    readonly command: 'subtitlesUpdated';
    readonly updatedSubtitles: readonly IndexedSubtitleModel[];
}

export interface RequestSubtitlesFromAppMessage extends MessageWithId {
    readonly command: 'request-subtitles';
}

export interface RequestLocalSubtitlesMessage extends MessageWithId {
    readonly command: 'request-local-subtitles';
}

export interface LocalSubtitlesResponseMessage extends MessageWithId {
    readonly command: 'local-subtitles-response';
    readonly response: RequestSubtitlesResponse;
}

export interface SubtitleSettingsToVideoMessage extends Message {
    readonly command: 'subtitleSettings';
    readonly value: SubtitleSettings;
}

export interface PlayModeMessage extends Message {
    readonly command: 'playMode';
    readonly playMode: PlayMode;
}

export interface PlayModesMessage extends Message {
    readonly command: 'playModes';
    readonly playModes: PlayMode[];
}

export interface HideSubtitlePlayerToggleToVideoMessage extends Message {
    readonly command: 'hideSubtitlePlayerToggle';
    readonly value: boolean;
}

export interface AppBarToggleMessageToVideoMessage extends Message {
    readonly command: 'appBarToggle';
    readonly value: boolean;
}

export interface FullscreenToggleMessageToVideoMessage extends Message {
    readonly command: 'fullscreenToggle';
    readonly value: boolean;
}

export interface FinishedAnkiDialogRequestToVideoMessage extends Message {
    readonly command: 'finishedAnkiDialogRequest';
    readonly resume: boolean;
}

export interface AnkiSettingsToVideoMessage extends Message {
    readonly command: 'ankiSettings';
    readonly value: AnkiSettings;
}

export interface AnkiDialogSettingsMessage extends Message {
    readonly command: 'settings';
    readonly settings: AnkiDialogSettings;
    readonly activeProfile?: string;
    readonly profiles?: { name: string }[];
}

export interface ActiveProfileMessage extends Message {
    readonly command: 'activeProfile';
    readonly profile?: string;
}

export interface AnkiDialogDismissedQuickSelectFtueMessage extends Message {
    readonly command: 'dismissedQuickSelectFtue';
}

export interface MiscSettingsToVideoMessage extends Message {
    readonly command: 'miscSettings';
    readonly value: MiscSettings;
}

export interface AnkiUiBridgeRewindMessage extends Message {
    readonly command: 'rewind';
    readonly uiState: AnkiUiSavedState;
}

export interface AnkiUiBridgeResumeMessage extends Message {
    readonly command: 'resume';
    readonly uiState: AnkiUiSavedState;
    readonly cardExported: boolean;
}

export interface AnkiUiBridgeRerecordMessage extends Message {
    readonly command: 'rerecord';
    readonly uiState: AnkiUiSavedState;
    readonly recordStart: number;
    readonly recordEnd: number;
}

export interface AnkiUiBridgeExportedMessage extends Message {
    readonly command: 'exported';
    readonly mode: AnkiExportMode;
}

export interface VideoDataUiBridgeConfirmMessage extends Message {
    readonly command: 'confirm';
    readonly data: ConfirmedVideoDataSubtitleTrack[];
    readonly shouldRememberTrackChoices: boolean;
    readonly syncWithAsbplayerId?: string;
}

export interface VideoDataUiBridgeOpenFileMessage extends Message {
    readonly command: 'openFile';
    readonly subtitles: SerializedSubtitleFile[];
}

export interface VideoDataUiBridgeSetOnlineSubtitleSourceConfigMessage extends Message {
    readonly command: 'setOnlineSubtitleSourceConfig';
    readonly state: Partial<OnlineSubtitleSourceConfig>;
}

export interface VideoDataUiBridgeSetGenericSubtitleParserMessage extends Message {
    readonly command: 'setGenericSubtitleParser';
    readonly parse: GenericParseType;
}

export interface CropAndResizeMessage extends Message, ImageCaptureParams {
    readonly command: 'crop-and-resize';
    readonly dataUrl: string;
}

// The page's viewport, which the captured tab frames correspond to
export interface CaptureViewport {
    readonly width: number;
    readonly height: number;
    readonly devicePixelRatio: number;
}

// The area of the tab to capture, in the page's coordinates (offset by the iframe for a video inside one)
export interface CaptureArea {
    readonly rect: RectModel;
    readonly viewport: CaptureViewport;
}

// Asks the root frame to turn a video's rect into a CaptureArea
export interface ResolveCaptureAreaMessage extends Message {
    readonly command: 'resolve-capture-area';
    readonly rect: RectModel;
    readonly frameId?: string;
}

// Asks the offscreen document to also capture the video as an animated WebP, from the same tab-capture stream
export interface AnimatedWebpCaptureRequest extends CaptureArea {
    readonly maxWidth: number;
    readonly maxHeight: number;
    readonly fps: number;
    readonly quality: number;
}

export interface StartRecordingAudioWithTimeoutMessage extends Message {
    readonly command: 'start-recording-audio-with-timeout';
    readonly timeout: number;
    // Omitted when the offscreen document already armed a capture for the animated WebP
    readonly streamId?: string;
    readonly requestId: string;
    readonly encodeAsMp3: boolean;
    readonly image?: AnimatedWebpCaptureRequest;
}

// Opens the tab-capture stream in the offscreen document ahead of the mining seek, see
// PrepareAnimatedWebpRecordingMessage
export interface ArmAnimatedWebpCaptureMessage extends Message {
    readonly command: 'arm-animated-webp-capture';
    readonly streamId: string;
    readonly fps: number;
    readonly quality: number;
    readonly viewport: CaptureViewport;
}

export interface ArmAnimatedWebpCaptureResponse {
    readonly armed: boolean;
    readonly error?: string;
}

// Sent by the content script before the mining seek, so the tab-capture stream (settings lookup +
// chrome.tabCapture negotiation + getUserMedia) is already flowing by the time playback resumes at the
// padding-adjusted start, instead of only starting afterward and clipping the beginning of the clip.
export interface PrepareAnimatedWebpRecordingMessage extends Message, ImageCaptureParams {
    readonly command: 'prepare-animated-webp-recording';
}

export interface PrepareAnimatedWebpRecordingResponse {
    readonly armed: boolean;
    readonly error?: string;
}

export interface StartRecordingAudioWithTimeoutViaCaptureStreamMessage extends Message {
    readonly command: 'start-recording-audio-with-timeout';
    readonly timeout: number;
    readonly requestId: string;
    readonly encodeAsMp3: boolean;
}

export interface StartRecordingAudioMessage extends Message {
    readonly command: 'start-recording-audio';
    readonly streamId?: string;
    readonly requestId: string;
    readonly image?: AnimatedWebpCaptureRequest;
}

export interface StartRecordingAudioViaCaptureStreamMessage extends Message {
    readonly command: 'start-recording-audio';
    readonly requestId: string;
}

export interface StopRecordingAudioMessage extends Message {
    readonly command: 'stop-recording-audio';
    readonly encodeAsMp3: boolean;
}

export enum StartRecordingErrorCode {
    noActiveTabPermission = 1,
    drmProtected = 2,
    other = 3,
    recordingInProgress = 4,
}

export interface StartRecordingResponse {
    started: boolean;
    // The animated WebP capture armed ahead of the seek was gone (discarded after a timeout), so the sender
    // should ask again with a stream id
    armedCaptureMissing?: boolean;
    error?: {
        code: StartRecordingErrorCode;
        message: string;
    };
}

export enum StopRecordingErrorCode {
    timedAudioRecordingInProgress = 1,
    other = 2,
}

export interface StopRecordingResponse {
    stopped: boolean;
    error?: {
        code: StopRecordingErrorCode;
        message: string;
    };
}

export interface BackgroundPageReadyMessage extends Message {
    readonly command: 'background-page-ready';
}

export interface AudioBase64Message extends Message {
    readonly command: 'audio-base64';
    readonly base64: string;
    readonly requestId: string;
    // Set when an animated WebP was captured along with the audio. base64 is empty when the capture failed.
    readonly image?: { readonly base64: string };
    readonly audioError?: AudioErrorCode;
}

export interface EditKeyboardShortcutsMessage extends Message {
    readonly command: 'edit-keyboard-shortcuts';
}

export interface OpenAsbplayerSettingsMessage extends Message {
    readonly command: 'open-asbplayer-settings';
    readonly tutorial?: boolean;
    readonly scrollToId?: string;
}

export interface ExtensionVersionMessage extends Message {
    readonly command: 'version';
    version: string;
    extensionCommands?: { [key: string]: string | undefined };
    pageConfig?: { [K in keyof PageSettings]: SettingsFormPageConfig };
    browserFeatures?: BrowserFeatures;
}

export interface AlertMessage extends Message {
    readonly command: 'alert';
    readonly severity: string;
    readonly message: string;
}

export interface VideoSelectModeConfirmMessage extends Message {
    readonly command: 'confirm';
    readonly selectedVideoElementSrc: string;
}

export interface VideoSelectModeCancelMessage extends Message {
    readonly command: 'cancel';
}

export interface CaptureVisibleTabMessage extends Message {
    readonly command: 'capture-visible-tab';
}

export interface ClipboardWriteForegroundMessage extends Message {
    readonly command: 'clipboard-write-foreground';
    readonly data: string;
}

export interface ClipboardWriteBackgroundMessage extends Message {
    readonly command: 'clipboard-write-background';
    readonly data: string;
}

export interface LoadSubtitlesMessage extends Message {
    readonly command: 'load-subtitles';
    readonly fromAsbplayerId?: string;
}

export interface RequestActiveTabPermissionMessage extends Message {
    readonly command: 'request-active-tab-permission';
}

export interface RequestingActiveTabPermissionMessage extends Message {
    readonly command: 'requesting-active-tab-permission';
    readonly requesting: boolean;
}

export interface GrantedActiveTabPermissionMessage extends Message {
    readonly command: 'granted-active-tab-permission';
}

export type SidePanelLocation = 'mining-history' | 'statistics';

export interface ToggleSidePanelMessage extends Message {
    readonly command: 'toggle-side-panel';
    readonly location?: SidePanelLocation;
}

export interface OpenSidePanelLocationMessage extends Message {
    readonly command: 'open-side-panel-location';
    readonly location: SidePanelLocation;
}

export interface OpenStatisticsMessage extends Message {
    readonly command: 'open-statistics';
}

export interface CloseSidePanelMessage extends Message {
    readonly command: 'close-side-panel';
}

export interface GetSettingsMessage extends MessageWithId {
    readonly command: 'get-settings';
    readonly keysAndDefaults: Partial<AsbplayerSettings>;
}

export interface SetSettingsMessage extends MessageWithId {
    readonly command: 'set-settings';
    readonly settings: Partial<AsbplayerSettings>;
}

export interface GetActiveProfileMessage extends MessageWithId {
    readonly command: 'get-active-profile';
}

export interface SetActiveProfileMessage extends MessageWithId {
    readonly command: 'set-active-profile';
    readonly name: string | undefined;
}

export interface GetProfilesMessage extends MessageWithId {
    readonly command: 'get-profiles';
}

export interface AddProfileMessage extends MessageWithId {
    readonly command: 'add-profile';
    readonly name: string;
}

export interface RemoveProfileMessage extends MessageWithId {
    readonly command: 'remove-profile';
    readonly name: string;
}

export interface GetGlobalStateMessage extends MessageWithId {
    readonly command: 'get-global-state';
    readonly keys?: (keyof GlobalState)[];
}

export interface SetGlobalStateMessage extends MessageWithId {
    readonly command: 'set-global-state';
    readonly state: Partial<GlobalState>;
}

export interface GlobalStateUpdatedMessage extends Message {
    readonly command: 'global-state-updated';
    readonly state: Partial<GlobalState>;
}

export interface ForwardCommandMessage extends Message {
    readonly command: 'forward-command';
    readonly commandToForward: AsbPlayerToVideoCommandV2<Message>;
}

export interface UpdateStateMessage extends Message {
    readonly command: 'updateState';
    readonly state: any;
}

export interface AckMessage extends MessageWithId {
    readonly command: 'ack-message';
}

export interface RequestSubtitlesResponse {
    subtitles: IndexedSubtitleModel[];
    subtitleFileNames: string[];
}

export interface RequestPlaybackStateResponse {
    readonly currentTimeMs: number;
    readonly paused: boolean;
    readonly playbackRate: number;
    readonly subtitlesRevision: number;
    readonly sampledAt: number;
}

export interface RequestCurrentSubtitleResponse {
    readonly currentSubtitle: SubtitleModel | null;
    readonly currentSubtitleIndex: number | null;
}

export interface JumpToSubtitleMessage extends Message {
    readonly command: 'jump-to-subtitle';
    readonly subtitle: SubtitleModel;
    readonly subtitleFileName: string;
}

export interface ExternalCommandMessage extends MessageWithId {
    readonly command: 'external-command';
    readonly externalCommand: ExternalCommand;
}

export interface ExternalCommandResponseMessage extends MessageWithId {
    readonly command: 'external-command-response';
    readonly response?: ExternalResponse<object>;
}

export interface DownloadImageMessage extends Message, CardModel {
    readonly command: 'download-image';
}

export interface DownloadAudioMessage extends Message, CardModel {
    readonly command: 'download-audio';
}

export interface NotifyErrorMessage extends Message {
    readonly command: 'notify-error';
    readonly message: string;
}

export interface RequestMobileOverlayModelMessage extends Message {
    readonly command: 'request-mobile-overlay-model';
    readonly overlayInstanceId: string;
}

export interface UpdateMobileOverlayModelMessage extends Message {
    readonly command: 'update-mobile-overlay-model';
    readonly model: MobileOverlayModel;
}

export interface CurrentTabMessage extends Message {
    readonly command: 'current-tab';
}

export interface NotificationDialogMessage extends Message {
    readonly command: 'notification-dialog';
    readonly titleLocKey: string;
    readonly messageLocKey: string;
}

export interface HiddenMessage extends Message {
    readonly command: 'hidden';
}

export interface PlaybackModeSelectorOpenedMessage extends Message {
    readonly command: 'playback-mode-selector-opened';
}

export interface PlaybackModeSelectorClosedMessage extends Message {
    readonly command: 'playback-mode-selector-closed';
}

export interface RequestCopyHistoryMessage extends MessageWithId {
    readonly command: 'request-copy-history';
    readonly count: number;
    readonly cardIds?: string[];
}

export interface RequestCopyHistoryResponse {
    readonly copyHistoryItems: CopyHistoryItem[];
}

export interface SaveCopyHistoryMessage extends MessageWithId {
    readonly command: 'save-copy-history';
    readonly copyHistoryItems: CopyHistoryItem[];
}

export interface DeleteCopyHistoryMessage extends MessageWithId {
    readonly command: 'delete-copy-history';
    readonly ids: string[];
}

export interface ClearCopyHistoryMessage extends MessageWithId {
    readonly command: 'clear-copy-history';
}

export interface CopyHistoryChangedMessage extends Message {
    readonly command: 'copy-history-changed';
}

export interface DictionaryGetBulkMessage extends MessageWithId {
    readonly command: 'dictionary-get-bulk';
    readonly profile: string | undefined;
    readonly track: number;
    readonly tokens: string[];
}

export interface DictionaryGetByLemmaBulkMessage extends MessageWithId {
    readonly command: 'dictionary-get-by-lemma-bulk';
    readonly profile: string | undefined;
    readonly track: number;
    readonly lemmas: string[];
}

export interface DictionarySaveRecordLocalBulkMessage extends MessageWithId {
    readonly command: 'dictionary-save-record-local-bulk';
    readonly profile: string | undefined;
    readonly localTokenInputs: readonly DictionaryLocalTokenInput[];
    readonly applyStates: ApplyStrategy;
}

export interface DictionaryDeleteRecordLocalBulkMessage extends MessageWithId {
    readonly command: 'dictionary-delete-record-local-bulk';
    readonly profile: string | undefined;
    readonly tokens: string[];
}

export interface DictionaryDeleteProfileMessage extends MessageWithId {
    readonly command: 'dictionary-delete-profile';
    readonly profile: string;
}

export interface DictionaryExportRecordLocalBulkMessage extends MessageWithId {
    readonly command: 'dictionary-export-record-local-bulk';
}

export interface DictionaryImportRecordLocalBulkMessage extends MessageWithId {
    readonly command: 'dictionary-import-record-local-bulk';
    readonly records: Partial<DictionaryTokenRecord>[];
    readonly profiles: string[];
}

export interface DictionaryGetRecordsMessage extends MessageWithId {
    readonly command: 'dictionary-get-records';
    readonly profile: string | undefined;
    readonly track: number | undefined;
}

export interface DictionaryUpdateRecordsMessage extends MessageWithId {
    readonly command: 'dictionary-update-records';
    readonly profile: string | undefined;
    readonly updates: DictionaryRecordUpdateInput[];
    readonly applyStates: ApplyStrategy;
}

export interface DictionaryDeleteRecordsMessage extends MessageWithId {
    readonly command: 'dictionary-delete-records';
    readonly profile: string | undefined;
    readonly tokenKeys: DictionaryTokenKey[];
}

export interface DictionaryBuildAnkiCacheMessage extends MessageWithId {
    readonly command: 'dictionary-build-anki-cache';
    readonly profile: string | undefined;
    readonly settings?: AsbplayerSettings;
}

export interface DictionaryBuildWaniKaniCacheMessage extends MessageWithId {
    readonly command: 'dictionary-build-wanikani-cache';
    readonly profile: string | undefined;
}

export interface DictionaryBuildAnkiCacheStateBody {
    modifiedTokens?: string[];
}

export interface DictionaryBuildWaniKaniCacheStateBody extends DictionaryBuildAnkiCacheStateBody {
    track: number;
}

export interface DictionaryBuildAnkiCacheState {
    body?: DictionaryBuildAnkiCacheStateBody;
    type: DictionaryBuildAnkiCacheStateType;
}

export interface DictionaryBuildAnkiCacheStateMessage extends DictionaryBuildAnkiCacheState, Message {
    readonly command: 'dictionary-build-anki-cache-state';
}

export interface DictionaryBuildWaniKaniCacheState {
    body: DictionaryBuildWaniKaniCacheStateBody;
    type: DictionaryBuildWaniKaniCacheStateType;
}

export interface DictionaryBuildWaniKaniCacheStateMessage extends DictionaryBuildWaniKaniCacheState, Message {
    readonly command: 'dictionary-build-wanikani-cache-state';
}

export enum DictionaryBuildAnkiCacheStateType {
    start = 0,
    unknown = 1,
    error = 2,
    stats = 3,
    progress = 4,
}

export enum DictionaryBuildWaniKaniCacheStateType {
    start = 0,
    unknown = 1,
    error = 2,
    stats = 3,
    progress = 4,
}

export interface DictionaryBuildAnkiCacheStart extends DictionaryBuildAnkiCacheStateBody {
    buildTimestamp: number;
}

export interface DictionaryBuildWaniKaniCacheStart extends DictionaryBuildWaniKaniCacheStateBody {
    buildTimestamp: number;
}

export interface Progress {
    current: number;
    total: number;
    startedAt: number;
}

export interface DictionaryBuildAnkiCacheProgress extends DictionaryBuildAnkiCacheStateBody {
    current: number;
    total: number;
    buildTimestamp: number;
    forAnkiSync?: boolean;
}

export interface DictionaryBuildWaniKaniCacheProgress extends DictionaryBuildWaniKaniCacheStateBody {
    current: number;
    total: number;
    buildTimestamp: number;
}

export interface DictionaryBuildAnkiCacheStats extends DictionaryBuildAnkiCacheStateBody {
    buildTimestamp: number;
    tracksToBuild?: number[];
    tracksToClear?: number[];
    orphanedCards?: number;
    modifiedCards?: number;
}

export interface DictionaryBuildWaniKaniCacheStats extends DictionaryBuildWaniKaniCacheStateBody {
    buildTimestamp: number;
    numFetchedAssignments?: number;
    numFetchedSubjects?: number;
    numImportedTokens?: number;
    isTokensCleared?: boolean;
}

export enum DictionaryBuildAnkiCacheStateErrorCode {
    concurrentBuild = 1,
    noAnki = 2,
    noYomitan = 3,
    failedToSyncTrackStates = 4,
    failedToBuild = 5,
}

export enum DictionaryBuildWaniKaniCacheStateErrorCode {
    concurrentBuild = 1,
    invalidWaniKaniToken = 2,
    noYomitan = 3,
    failedToBuild = 4,
}

export interface DictionaryBuildAnkiCacheStateErrorTrackNumberData {
    track: number;
}

export interface DictionaryBuildAnkiCacheStateErrorBuildExpirationData {
    expiration: number;
}

export type DictionaryBuildAnkiCacheStateErrorData =
    | DictionaryBuildAnkiCacheStateErrorTrackNumberData
    | DictionaryBuildAnkiCacheStateErrorBuildExpirationData;

export interface DictionaryBuildAnkiCacheStateError extends DictionaryBuildAnkiCacheStateBody {
    code: DictionaryBuildAnkiCacheStateErrorCode;
    msg?: string;
    data?: DictionaryBuildAnkiCacheStateErrorData;
}

export type DictionaryBuildWaniKaniCacheStateErrorData = DictionaryBuildAnkiCacheStateErrorBuildExpirationData;

export interface DictionaryBuildWaniKaniCacheStateError extends DictionaryBuildWaniKaniCacheStateBody {
    code: DictionaryBuildWaniKaniCacheStateErrorCode;
    msg?: string;
    data?: DictionaryBuildWaniKaniCacheStateErrorData;
}

export interface SaveTokenLocalMessage extends Message {
    readonly command: 'save-token-local';
    readonly track: number;
    readonly token: string;
    readonly status: TokenStatus | null;
    readonly states: TokenState[];
    readonly applyStates: ApplyStrategy;
}

export interface SaveTokenLocalFromAppMessage extends MessageWithId {
    readonly command: 'save-token-local';
    readonly track: number;
    readonly token: string;
    readonly status: TokenStatus | null;
    readonly states: TokenState[];
    readonly applyStates: ApplyStrategy;
}

export interface SaveTokenLocalFromVideoMessage extends Message {
    readonly command: 'saveTokenLocal';
    readonly track: number;
    readonly token: string;
    readonly status: TokenStatus | null;
    readonly states: TokenState[];
    readonly applyStates: ApplyStrategy;
}

export interface SaveTokenLocalToVideoMessage extends Message {
    readonly command: 'saveTokenLocal';
    readonly track: number;
    readonly token: string;
    readonly status: TokenStatus | null;
    readonly states: TokenState[];
    readonly applyStates: ApplyStrategy;
}

export interface DictionaryGetAllTokensMessage extends MessageWithId {
    readonly command: 'dictionary-get-all-tokens';
    readonly profile: string | undefined;
    readonly track: number;
}

export interface DictionaryStatisticsMessage extends Message {
    readonly command: 'dictionary-statistics';
    readonly mediaId: string;
    readonly snapshot?: DictionaryStatisticsSnapshot;
}

export interface DictionaryRequestStatisticsGenerationMessage extends Message {
    readonly command: 'dictionary-request-statistics-generation';
    readonly mediaId?: string;
}

export interface DictionaryRequestStatisticsSnapshotMessage extends Message {
    readonly command: 'dictionary-request-statistics-snapshot';
    readonly mediaId?: string;
}

export interface DictionaryRequestStatisticsSeekMessage extends Message {
    readonly command: 'dictionary-request-statistics-seek';
    readonly mediaId: string;
    readonly timestamp: number;
}

export interface DictionaryRequestStatisticsMineSentencesMessage extends Message {
    readonly command: 'dictionary-request-statistics-mine-sentences';
    readonly mediaId: string;
    /** Retained in the wire payload for receivers that only understand sentence indexes. */
    readonly indexes: number[];
    readonly subtitles: readonly SubtitleReference[];
}

export interface OpenStatisticsOverlayMessage extends Message {
    readonly command: 'open-statistics-overlay';
    readonly mediaId: string;
    readonly force: boolean;
}

export interface ResizeStatisticsOverlayMessage extends Message {
    readonly command: 'resize-statistics-overlay';
    readonly width: number;
    readonly height: number;
}

export interface MoveStatisticsOverlayMessage extends Message {
    readonly command: 'move-statistics-overlay';
    readonly deltaX: number;
    readonly deltaY: number;
}

export interface CloseStatisticsOverlayMessage extends Message {
    readonly command: 'close-statistics-overlay';
    readonly mediaId: string;
}

export interface ElementExistsStatisticsOverlayMessage extends Message {
    readonly command: 'element-exists';
    readonly mediaId: string;
}

export interface AuthState {
    readonly signedIn: boolean;
    readonly accountId?: string;
    readonly amr?: string[];
    readonly scope?: string;
}

export type AuthMethodKind = 'passkey' | 'oidc' | 'oauth2';

export interface AuthMethod {
    readonly id: string;
    readonly kind: AuthMethodKind;
    readonly createdAt: number;
    readonly lastUsedAt?: number;
    readonly backupEligible?: boolean;
    readonly backupState?: boolean;
    readonly issuer?: string;
}

export interface PasskeyLinkBeginResponse {
    readonly ceremonyId: string;
    readonly registerOptions: Record<string, unknown>;
}

export interface PasskeyCeremonyStartResponse {
    readonly ceremonyId: string;
    readonly options: Record<string, unknown>;
}

export interface AuthGetStateMessage extends MessageWithId {
    readonly command: 'auth-get-state';
}

export interface AuthStartLoginMessage extends MessageWithId {
    readonly command: 'auth-start-login';
}

export interface AuthLogoutMessage extends MessageWithId {
    readonly command: 'auth-logout';
}

export interface AuthGetMethodsMessage extends MessageWithId {
    readonly command: 'auth-get-methods';
}

export interface AuthDeleteMethodMessage extends MessageWithId {
    readonly command: 'auth-delete-method';
    readonly methodId: string;
}

export interface AuthLinkPasskeyBeginMessage extends MessageWithId {
    readonly command: 'auth-link-passkey-begin';
}

export interface AuthLinkPasskeyFinishMessage extends MessageWithId {
    readonly command: 'auth-link-passkey-finish';
    readonly ceremonyId: string;
    readonly credential: Record<string, unknown>;
}

export interface AuthLogoutEverywhereMessage extends MessageWithId {
    readonly command: 'auth-logout-everywhere';
}

export interface AuthLinkOidcBeginMessage extends MessageWithId {
    readonly command: 'auth-link-oidc-begin';
    readonly provider: string;
}

export interface AuthLinkOidcFinishMessage extends MessageWithId {
    readonly command: 'auth-link-oidc-finish';
    readonly linkFlowId: string;
}

export interface AuthLoginOidcStartMessage extends MessageWithId {
    readonly command: 'auth-login-oidc-start';
    readonly provider: string;
}

export interface AuthLoginPasskeyStartMessage extends MessageWithId {
    readonly command: 'auth-login-passkey-start';
}

export interface AuthLoginPasskeyRegisterStartMessage extends MessageWithId {
    readonly command: 'auth-login-passkey-register-start';
}

export interface AuthStateMessage extends Message {
    readonly command: 'auth-state';
    readonly state: AuthState;
}
