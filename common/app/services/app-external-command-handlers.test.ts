import { describe, expect, it } from 'vitest';
import type { SubtitleModel } from '@project/common/model';
import {
    appExternalCommandHandlers,
    appPlaybackStateHandler,
} from '@project/common/app/services/app-external-command-handlers';
import Clock from '@project/common/playback/media/clock';
import { localMediaId } from '@project/common/external-commands/media';
import { SettingsProvider } from '@project/common/settings';
import { MockSettingsStorage } from '@project/common/settings/mock-settings-storage';
import { IndexedDBCopyHistoryRepository } from '@project/common/copy-history/copy-history-repository';

const appId = 'b2c9c0f4-6a7f-4a1a-9d6c-2c1a1d3e4f50';

const subtitle = (text: string, track: number, start: number): SubtitleModel => ({
    text,
    start,
    end: start + 1000,
    originalStart: start,
    originalEnd: start + 1000,
    track,
});

const handlers = ({
    subtitles = [],
    subtitleFileNames = [],
    active = true,
}: Partial<{ subtitles: SubtitleModel[]; subtitleFileNames: string[]; active: boolean }> = {}) => {
    const settings = new SettingsProvider(new MockSettingsStorage());
    const repository = new IndexedDBCopyHistoryRepository(settings);
    return appExternalCommandHandlers({ appId, subtitles, subtitleFileNames, isActive: () => active }, repository);
};

describe('get-bound-media', () => {
    it('reports no media when no subtitles are loaded', async () => {
        expect(await handlers().onGetBoundMedia()).toEqual([]);
    });

    it('reports one local media item with the shared local media ID and metadata', async () => {
        const media = await handlers({
            subtitles: [subtitle('one', 0, 0), subtitle('two', 1, 1000)],
            subtitleFileNames: ['japanese.srt', 'english.srt'],
        }).onGetBoundMedia();

        expect(media).toEqual([
            {
                id: localMediaId(appId),
                type: 'local',
                title: 'japanese',
                loadedSubtitles: [
                    { trackNumber: 0, fileName: 'japanese.srt' },
                    { trackNumber: 1, fileName: 'english.srt' },
                ],
                active: true,
            },
        ]);
    });

    it('reports the app as inactive while it is hidden', async () => {
        const [media] = await handlers({
            subtitles: [subtitle('one', 0, 0)],
            subtitleFileNames: ['japanese.srt'],
            active: false,
        }).onGetBoundMedia();

        expect(media.active).toEqual(false);
    });
});

describe('get-subtitles', () => {
    const subtitles = [subtitle('one', 0, 0), subtitle('two', 1, 1000)];
    const subtitleFileNames = ['japanese.srt', 'english.srt'];
    const cues = [
        { text: 'one', start: 0, end: 1000, track: 0 },
        { text: 'two', start: 1000, end: 2000, track: 1 },
    ];

    it('returns the loaded subtitles without a media ID only while the app is visible', async () => {
        expect(
            await handlers({ subtitles, subtitleFileNames, active: true }).onGetSubtitles(undefined, undefined)
        ).toEqual(cues);
        expect(
            await handlers({ subtitles, subtitleFileNames, active: false }).onGetSubtitles(undefined, undefined)
        ).toEqual([]);
    });

    it('returns the loaded subtitles only for its own media ID, even while hidden', async () => {
        const hidden = handlers({ subtitles, subtitleFileNames, active: false });

        expect(await hidden.onGetSubtitles(localMediaId(appId), undefined)).toEqual(cues);
        expect(await hidden.onGetSubtitles(localMediaId('other-app'), undefined)).toEqual([]);
    });

    it('filters by the requested track numbers', async () => {
        expect(await handlers({ subtitles, subtitleFileNames }).onGetSubtitles(undefined, [1])).toEqual([cues[1]]);
    });
});

describe('get-playback-state', () => {
    const playbackStateHandler = ({
        clock = new Clock(() => 0),
        durationMs = 60000,
        hasMedia = true,
        active = true,
    }: Partial<{ clock: Clock; durationMs: number; hasMedia: boolean; active: boolean }> = {}) =>
        appPlaybackStateHandler({
            appId,
            clock,
            durationMs: () => durationMs,
            hasMedia: () => hasMedia,
            subtitlesRevision: () => 7,
            isActive: () => active,
        });

    it("reports the clock's position, pause state and rate for its own media ID", async () => {
        let nowMs = 0;
        const clock = new Clock(() => nowMs);
        clock.setTime(1000, { paused: false });
        clock.rate = 1.5;
        nowMs = 2000;

        const playbackState = await playbackStateHandler({ clock, active: false }).onGetPlaybackState(
            localMediaId(appId)
        );

        expect(playbackState).toEqual({
            currentTimeMs: 4000,
            paused: false,
            playbackRate: 1.5,
            subtitlesRevision: 7,
            sampledAt: expect.any(Number),
        });
    });

    it('reports a paused clock and caps the position at the media duration', async () => {
        const clock = new Clock(() => 0);
        clock.setTime(90000, { paused: true });

        expect(await playbackStateHandler({ clock }).onGetPlaybackState(undefined)).toMatchObject({
            currentTimeMs: 60000,
            paused: true,
        });
    });

    it('answers without a media ID only while the app is visible', async () => {
        expect(await playbackStateHandler({ active: true }).onGetPlaybackState(undefined)).toBeDefined();
        expect(await playbackStateHandler({ active: false }).onGetPlaybackState(undefined)).toBeUndefined();
    });

    it('returns undefined for other media IDs or when no media is loaded', async () => {
        expect(await playbackStateHandler().onGetPlaybackState(localMediaId('other-app'))).toBeUndefined();
        expect(await playbackStateHandler({ hasMedia: false }).onGetPlaybackState(localMediaId(appId))).toBeUndefined();
    });
});
