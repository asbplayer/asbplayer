import type { AudioModel, MediaFragmentModel, SubtitleTrack } from '@project/common/model';
import type { KeyBindName } from '@project/common/settings';

export type { SubtitleTrack };

export type ForceCaptureKind = 'image' | 'audio';

export interface MineSubtitleCommand {
    command: 'mine-subtitle';
    messageId: string;
    body: {
        fields: { [key: string]: string };
        postMineAction: number;
        mediaId?: string;
        noteId?: number;
        asbplayerCardId?: string;
        forceCapture?: ForceCaptureKind[];
    };
}

export interface Response<T> {
    command: 'response';
    messageId: string;
    body: T;
}

export interface MineSubtitleResponseBody {
    published: boolean;
}

export type LoadSubtitlesResponseBody = Record<string, never>;

export interface SubtitleFile {
    base64: string;
    name: string;
}

export interface LoadSubtitlesCommand {
    command: 'load-subtitles';
    messageId: string;
    body: {
        files?: SubtitleFile[];
        mediaId?: string;
    };
}

export interface GetMiningHistoryCommand {
    command: 'get-mining-history';
    messageId: string;
    body: {
        filter?: {
            cardIds?: string[];
        };
        limit: number;
    };
}

export interface GetMiningHistoryResponseBody {
    cards: Card[];
}

export interface Card {
    id: string;
    subtitle: SubtitleCue;
    url?: string;
    audio?: AudioModel;
    image?: MediaFragmentModel;
}

export interface SeekTimestampCommand {
    command: 'seek-timestamp';
    messageId: string;
    body: {
        timestamp: number;
        mediaId?: string;
    };
}

export interface GetBoundMediaCommand {
    command: 'get-bound-media';
    messageId: string;
    body: Record<string, never>;
}

export interface BoundMedia {
    id: string; // Derived from a hash of `streaming:<tabId>:<src>` or `local:<asbplayerId>`.
    type: 'streaming' | 'local';
    title?: string;
    faviconUrl?: string;
    loadedSubtitles: SubtitleTrack[];
    active: boolean;
}

export interface GetBoundMediaResponseBody {
    media: BoundMedia[];
}

export interface GetSubtitlesCommand {
    command: 'get-subtitles';
    messageId: string;
    body: {
        mediaId?: string;
        trackNumbers?: number[];
    };
}

export interface SubtitleCue {
    text: string;
    start: number;
    end: number;
    track: number;
}

export interface GetSubtitlesResponseBody {
    subtitles: SubtitleCue[];
}

export interface GetPlaybackStateCommand {
    command: 'get-playback-state';
    messageId: string;
    body: {
        mediaId?: string;
    };
}

export interface PlaybackState {
    currentTimeMs: number;
    paused: boolean;
    playbackRate: number;
    subtitlesRevision: number;
    sampledAt: number;
}

export interface GetPlaybackStateResponseBody {
    playbackState?: PlaybackState;
}

// Left out: shortcuts that need a real key press or a hovered word.
export type ExternalShortcut = Exclude<
    KeyBindName,
    | 'toggleSidePanel'
    | 'openStatistics'
    | 'copyCurrentSubtitle'
    | 'toggleHoveredTokenIgnored'
    | `markHoveredToken${number}`
>;

export interface ShortcutCommand {
    command: 'shortcut';
    messageId: string;
    body: {
        name: ExternalShortcut;
        mediaId?: string;
    };
}

export interface ShortcutResponseBody {
    executed: boolean;
}

// Also used by the WebSocket servers, which accept the legacy `{command, messageId, body}` framing.

export type ExternalCommand =
    | MineSubtitleCommand
    | LoadSubtitlesCommand
    | GetMiningHistoryCommand
    | SeekTimestampCommand
    | GetBoundMediaCommand
    | GetSubtitlesCommand
    | GetPlaybackStateCommand
    | ShortcutCommand;

export interface ExternalCommandHandlers {
    onMineSubtitle: (command: MineSubtitleCommand) => Promise<boolean>;
    onLoadSubtitles: (command: LoadSubtitlesCommand) => Promise<void>;
    onGetMiningHistory: (command: GetMiningHistoryCommand) => Promise<GetMiningHistoryResponseBody>;
    onSeekTimestamp: (command: SeekTimestampCommand) => Promise<void>;
    onGetBoundMedia: () => Promise<BoundMedia[]>;
    onGetSubtitles: (mediaId: string | undefined, trackNumbers: number[] | undefined) => Promise<SubtitleCue[]>;
    onGetPlaybackState: (mediaId: string | undefined) => Promise<PlaybackState | undefined>;
    onShortcut: (command: ShortcutCommand) => Promise<boolean>;
}
