import type { SubtitleModel } from '@project/common/model';
import { buildSubtitleTracks } from '@project/common/util';
import type {
    BoundMedia,
    SubtitleCue,
    ExternalCommandHandlers,
    GetMiningHistoryCommand,
    GetMiningHistoryResponseBody,
    PlaybackState,
} from '@project/common/external-commands';
import { localMediaId, localMediaTitle } from '@project/common/external-commands/media';
import { copyHistoryItemsToCards, filterByTracks, toSubtitleCues } from '@project/common/external-commands/util';
import type { CopyHistoryRepository } from '@project/common/copy-history';
import type Clock from '@project/common/playback/media/clock';

export interface AppExternalMediaState {
    appId: string;
    subtitles: SubtitleModel[];
    subtitleFileNames: string[];
    isActive: () => boolean;
}

export const appExternalCommandHandlers = (
    { appId, subtitles, subtitleFileNames, isActive }: AppExternalMediaState,
    copyHistoryRepository: CopyHistoryRepository
): Pick<ExternalCommandHandlers, 'onGetBoundMedia' | 'onGetSubtitles' | 'onGetMiningHistory'> => ({
    onGetBoundMedia: async (): Promise<BoundMedia[]> => {
        if (subtitles.length === 0) {
            return [];
        }

        const loadedSubtitles = buildSubtitleTracks(subtitles, subtitleFileNames);
        return [
            {
                id: localMediaId(appId),
                type: 'local',
                title: localMediaTitle(loadedSubtitles),
                loadedSubtitles,
                active: isActive(),
            },
        ];
    },
    onGetSubtitles: async (mediaId, trackNumbers): Promise<SubtitleCue[]> => {
        const targeted = mediaId === undefined ? isActive() : mediaId === localMediaId(appId);

        if (!targeted) {
            return [];
        }

        return toSubtitleCues(filterByTracks(subtitles, trackNumbers));
    },
    onGetMiningHistory: async (command: GetMiningHistoryCommand): Promise<GetMiningHistoryResponseBody> => {
        const copyHistoryItems = await copyHistoryRepository.fetch(command.body.limit, command.body.filter?.cardIds);
        return { cards: copyHistoryItemsToCards(copyHistoryItems) };
    },
});

export interface AppPlaybackState {
    appId: string;
    clock: Clock;
    durationMs: () => number;
    hasMedia: () => boolean;
    subtitlesRevision: () => number;
    isActive: () => boolean;
}

export const appPlaybackStateHandler = ({
    appId,
    clock,
    durationMs,
    hasMedia,
    subtitlesRevision,
    isActive,
}: AppPlaybackState): Pick<ExternalCommandHandlers, 'onGetPlaybackState'> => ({
    onGetPlaybackState: async (mediaId): Promise<PlaybackState | undefined> => {
        const targeted = mediaId === undefined ? isActive() : mediaId === localMediaId(appId);

        if (!targeted || !hasMedia()) {
            return undefined;
        }

        return {
            currentTimeMs: clock.time({ maxMs: durationMs() }),
            paused: !clock.running,
            playbackRate: clock.rate,
            subtitlesRevision: subtitlesRevision(),
            sampledAt: Date.now(),
        };
    },
});
