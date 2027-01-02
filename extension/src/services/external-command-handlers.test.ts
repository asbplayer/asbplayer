import '@project/common/copy-history/test-database';
import { afterEach, describe, expect, it } from 'vitest';
import type { AsbplayerInstance, RequestPlaybackStateResponse, SubtitleModel, VideoTabModel } from '@project/common';
import { PostMineAction } from '@project/common';
import { SettingsProvider } from '@project/common/settings';
import { ExtensionSettingsStorage } from '@project/extension/src/services/extension-settings-storage';
import { MockStorageArea } from '@project/extension/src/services/mock-storage-area';
import type TabRegistry from '@project/extension/src/services/tab-registry';
import { externalCommandHandlers } from '@project/extension/src/services/external-command-handlers';
import { localMediaId, streamingMediaId } from '@project/common/external-commands/media';
import { filterByTracks, toSubtitleCues } from '@project/common/external-commands/util';
import { IndexedDBCopyHistoryRepository } from '@project/common/copy-history';
import type { ShortcutCommand } from '@project/common/external-commands';
import { ExternalCommandDispatcher } from '@project/common/external-commands/dispatcher';

const subtitle = (text: string, track: number, start: number): SubtitleModel => ({
    text,
    start,
    end: start + 1000,
    originalStart: start,
    originalEnd: start + 1000,
    track,
});

const videoElement = (id: number, src: string, overrides: Partial<VideoTabModel> = {}): VideoTabModel => ({
    id,
    src,
    subscribed: true,
    synced: true,
    loadedSubtitles: true,
    ...overrides,
});

const asbplayerInstance = (
    id: string,
    tabId: number,
    overrides: Partial<AsbplayerInstance> = {}
): AsbplayerInstance => ({
    id,
    tabId,
    sidePanel: false,
    videoPlayer: false,
    loadedSubtitles: true,
    timestamp: 0,
    ...overrides,
});

interface HarnessOptions {
    videoElements?: VideoTabModel[];
    asbplayers?: AsbplayerInstance[];
    activeTabId?: number;
    videoElementSubtitles?: { [tabId: number]: SubtitleModel[] };
    videoElementPlaybackStates?: { [tabId: number]: RequestPlaybackStateResponse };
    videoElementSrcsAcceptingShortcuts?: string[];
    asbplayerSubtitles?: { [asbplayerId: string]: SubtitleModel[] };
    asbplayerPublishes?: boolean;
    asbplayerResponds?: boolean;
    unreachableTabIds?: number[];
}

const harness = ({
    videoElements = [],
    asbplayers = [],
    activeTabId,
    videoElementSubtitles = {},
    videoElementPlaybackStates = {},
    videoElementSrcsAcceptingShortcuts = [],
    asbplayerSubtitles = {},
    asbplayerPublishes = true,
    asbplayerResponds = true,
    unreachableTabIds = [],
}: HarnessOptions) => {
    const videoElementCommands: any[] = [];
    const asbplayerCommands: any[] = [];
    const videoElementTabCommands: any[] = [];
    const shortcutRequests: any[] = [];
    const tabIds = [...new Set([...videoElements.map((v) => v.id), ...asbplayers.map((a) => a.tabId!)])];

    (globalThis as any).browser = {
        tabs: {
            query: async (query: any) =>
                tabIds
                    .map((id) => ({ id, active: id === activeTabId }))
                    .filter((tab) => query.active !== true || tab.active),
            sendMessage: async (tabId: number, message: any) => {
                if (unreachableTabIds.includes(tabId)) {
                    throw new Error('Tab is not reachable');
                }

                if (message?.message?.command === 'request-playback-state') {
                    return videoElementPlaybackStates[tabId];
                }

                if (message?.message?.command === 'run-shortcut') {
                    shortcutRequests.push({ src: message.src, shortcut: message.message.shortcut });
                    return { executed: videoElementSrcsAcceptingShortcuts.includes(message.src) };
                }

                return { subtitles: videoElementSubtitles[tabId] };
            },
        },
    };

    const tabRegistry = {
        activeVideoTabModels: async () => videoElements,
        asbplayerInstances: async () => asbplayers,
        publishCommandToVideoElements: async (commandFactory: (videoElement: any) => any) => {
            for (const v of videoElements) {
                const command = commandFactory({ tab: { id: v.id }, src: v.src });

                if (command !== undefined) {
                    videoElementCommands.push(command);
                }
            }
        },
        publishCommandToVideoElementTabs: async (commandFactory: (tab: { id: number }) => any) => {
            for (const tabId of new Set(videoElements.map((v) => v.id))) {
                const command = commandFactory({ id: tabId });

                if (command !== undefined) {
                    videoElementTabCommands.push({ tabId, ...command });
                }
            }
        },
        // Answers forwarded commands the way the app's handlers would.
        publishCommandToAsbplayersAndAwaitResponse: async ({ asbplayerId, commandFactory }: any) => {
            const command = commandFactory(
                asbplayers.find((a) => a.id === asbplayerId),
                'forwarded'
            );
            const { externalCommand } = command.message;
            asbplayerCommands.push({ asbplayerId: command.asbplayerId, externalCommand });

            if (!asbplayerResponds) {
                return undefined;
            }

            const subtitles = asbplayerSubtitles[asbplayerId] ?? [];
            const body =
                externalCommand.command === 'get-subtitles'
                    ? { subtitles: toSubtitleCues(filterByTracks(subtitles, externalCommand.body.trackNumbers)) }
                    : externalCommand.command === 'mine-subtitle'
                      ? { published: asbplayerPublishes }
                      : {};
            return {
                command: 'external-command-response',
                messageId: 'forwarded',
                response: { command: 'response', messageId: externalCommand.messageId, body },
            };
        },
    } as unknown as TabRegistry;

    const settings = new SettingsProvider(new ExtensionSettingsStorage(new MockStorageArea()));
    const copyHistoryRepository = new IndexedDBCopyHistoryRepository(settings);
    const handlers = externalCommandHandlers(settings, tabRegistry, copyHistoryRepository);
    return {
        handlers,
        settings,
        copyHistoryRepository,
        videoElementCommands,
        asbplayerCommands,
        videoElementTabCommands,
        shortcutRequests,
    };
};

const mineCommand = (body: any) => ({ command: 'mine-subtitle' as const, messageId: 'm', body });
const seekCommand = (body: any) => ({ command: 'seek-timestamp' as const, messageId: 's', body });

afterEach(() => {
    delete (globalThis as any).browser;
});

describe('seek-timestamp', () => {
    it('seeks only the media named by an explicit media ID', async () => {
        const targeted = videoElement(1, 'https://example.com/a.mp4');
        const other = videoElement(2, 'https://example.com/b.mp4');
        const { handlers, videoElementCommands } = harness({ videoElements: [targeted, other], activeTabId: 2 });

        await handlers.onSeekTimestamp(
            seekCommand({ timestamp: 42, mediaId: streamingMediaId(targeted.id, targeted.src) })
        );

        expect(videoElementCommands).toEqual([
            {
                sender: 'asbplayer-extension-to-video',
                message: { command: 'currentTime', value: 42 },
                src: targeted.src,
            },
        ]);
    });

    it('seeks the active tab when no media ID is given', async () => {
        const active = videoElement(1, 'https://example.com/a.mp4');
        const background = videoElement(2, 'https://example.com/b.mp4');
        const { handlers, videoElementCommands } = harness({ videoElements: [active, background], activeTabId: 1 });

        await handlers.onSeekTimestamp(seekCommand({ timestamp: 7 }));

        expect(videoElementCommands.map((command) => command.src)).toEqual([active.src]);
    });

    it('seeks nothing when the media ID matches no media', async () => {
        const { handlers, videoElementCommands } = harness({
            videoElements: [videoElement(1, 'https://example.com/a.mp4')],
            activeTabId: 1,
        });

        await handlers.onSeekTimestamp(seekCommand({ timestamp: 7, mediaId: 'not-a-media-id' }));

        expect(videoElementCommands).toEqual([]);
    });

    it('seeks a local asbplayer named by an explicit media ID', async () => {
        const targeted = asbplayerInstance('asbplayer-1', 3);
        const other = asbplayerInstance('asbplayer-2', 4);
        const { handlers, videoElementCommands, asbplayerCommands } = harness({
            asbplayers: [targeted, other],
            activeTabId: 4,
        });

        await handlers.onSeekTimestamp(seekCommand({ timestamp: 7, mediaId: localMediaId(targeted.id) }));

        expect(videoElementCommands).toEqual([]);
        expect(asbplayerCommands).toEqual([
            {
                asbplayerId: targeted.id,
                externalCommand: seekCommand({ timestamp: 7, mediaId: localMediaId(targeted.id) }),
            },
        ]);
    });

    it('seeks only the local asbplayer in the active tab when no media ID is given', async () => {
        const active = asbplayerInstance('asbplayer-1', 3);
        const background = asbplayerInstance('asbplayer-2', 4);
        const { handlers, asbplayerCommands } = harness({ asbplayers: [active, background], activeTabId: 3 });

        await handlers.onSeekTimestamp(seekCommand({ timestamp: 7 }));

        expect(asbplayerCommands).toEqual([
            {
                asbplayerId: active.id,
                externalCommand: seekCommand({ timestamp: 7, mediaId: localMediaId(active.id) }),
            },
        ]);
    });
});

describe('mine-subtitle', () => {
    it('publishes mapped Anki fields and the note ID to the targeted video element', async () => {
        const targeted = videoElement(1, 'https://example.com/a.mp4');
        const { handlers, settings, videoElementCommands } = harness({ videoElements: [targeted], activeTabId: 1 });
        await settings.set({
            wordField: 'Word',
            definitionField: 'Definition',
            sentenceField: 'Sentence',
            customAnkiFields: { furigana: 'Reading' },
        });

        const published = await handlers.onMineSubtitle(
            mineCommand({
                fields: { Word: 'ねこ', Definition: 'cat', Sentence: 'ねこがいる', Reading: 'ねこ[猫]' },
                postMineAction: PostMineAction.updateLastCard,
                mediaId: streamingMediaId(targeted.id, targeted.src),
                noteId: 555,
            })
        );

        expect(published).toBe(true);
        expect(videoElementCommands).toEqual([
            {
                sender: 'asbplayer-extension-to-video',
                message: {
                    command: 'copy-subtitle',
                    word: 'ねこ',
                    definition: 'cat',
                    text: 'ねこがいる',
                    customFieldValues: { furigana: 'ねこ[猫]' },
                    postMineAction: PostMineAction.updateLastCard,
                    noteId: 555,
                },
                src: targeted.src,
            },
        ]);
    });

    it('forwards the command, note ID included, to a targeted local asbplayer', async () => {
        const asbplayer = asbplayerInstance('asbplayer-1', 3);
        const { handlers, asbplayerCommands, videoElementCommands } = harness({
            asbplayers: [asbplayer],
            activeTabId: 3,
        });
        const command = mineCommand({
            fields: { Word: 'ねこ' },
            postMineAction: PostMineAction.showAnkiDialog,
            mediaId: localMediaId(asbplayer.id),
            noteId: 555,
        });

        const published = await handlers.onMineSubtitle(command);

        expect(published).toBe(true);
        expect(videoElementCommands).toEqual([]);
        expect(asbplayerCommands).toEqual([{ asbplayerId: asbplayer.id, externalCommand: command }]);
    });

    it("reports the local asbplayer's answer as the published result", async () => {
        const asbplayer = asbplayerInstance('asbplayer-1', 3);
        const command = mineCommand({ fields: {}, postMineAction: 0, mediaId: localMediaId(asbplayer.id) });

        expect(
            await harness({ asbplayers: [asbplayer], asbplayerPublishes: false }).handlers.onMineSubtitle(command)
        ).toBe(false);
        expect(
            await harness({ asbplayers: [asbplayer], asbplayerResponds: false }).handlers.onMineSubtitle(command)
        ).toBe(false);
    });

    it('defaults to showing the Anki dialog when no post-mine action is given', async () => {
        const targeted = videoElement(1, 'https://example.com/a.mp4');
        const { handlers, videoElementCommands } = harness({ videoElements: [targeted], activeTabId: 1 });

        await handlers.onMineSubtitle(mineCommand({ fields: {}, postMineAction: undefined }));

        expect(videoElementCommands[0].message.postMineAction).toEqual(PostMineAction.showAnkiDialog);
    });

    it('publishes to every kind of media in the active tab when no media ID is given', async () => {
        const { handlers, videoElementCommands, asbplayerCommands } = harness({
            videoElements: [videoElement(3, 'https://example.com/a.mp4'), videoElement(9, 'https://example.com/b.mp4')],
            asbplayers: [asbplayerInstance('asbplayer-1', 3), asbplayerInstance('asbplayer-2', 9)],
            activeTabId: 3,
        });

        const published = await handlers.onMineSubtitle(mineCommand({ fields: {}, postMineAction: 0 }));

        expect(published).toBe(true);
        expect(videoElementCommands.map((command) => command.src)).toEqual(['https://example.com/a.mp4']);
        expect(asbplayerCommands.map((command) => command.asbplayerId)).toEqual(['asbplayer-1']);
    });

    it('reports not published when the targeted media has no loaded subtitles', async () => {
        const targeted = videoElement(1, 'https://example.com/a.mp4', { loadedSubtitles: false });
        const { handlers, videoElementCommands } = harness({ videoElements: [targeted], activeTabId: 1 });

        const published = await handlers.onMineSubtitle(mineCommand({ fields: {}, postMineAction: 0 }));

        expect(published).toBe(false);
        expect(videoElementCommands).toEqual([]);
    });

    it('reports not published when no media resolves', async () => {
        const { handlers } = harness({ videoElements: [videoElement(1, 'https://example.com/a.mp4')] });

        const published = await handlers.onMineSubtitle(mineCommand({ fields: {}, postMineAction: 0 }));

        expect(published).toBe(false);
    });
});

describe('get-bound-media', () => {
    it('reports streaming and local media with stable IDs', async () => {
        const streaming = videoElement(1, 'https://example.com/a.mp4', {
            title: 'Episode 1',
            faviconUrl: 'https://example.com/favicon.ico',
            subtitleTracks: [{ trackNumber: 0, fileName: 'a.srt' }],
        });
        const local = asbplayerInstance('asbplayer-1', 3, {
            subtitleTracks: [{ trackNumber: 0, fileName: 'movie.ass' }],
        });
        const { handlers } = harness({ videoElements: [streaming], asbplayers: [local], activeTabId: 1 });

        const media = await handlers.onGetBoundMedia();

        expect(media).toEqual([
            {
                id: streamingMediaId(1, streaming.src),
                type: 'streaming',
                title: 'Episode 1',
                faviconUrl: 'https://example.com/favicon.ico',
                loadedSubtitles: [{ trackNumber: 0, fileName: 'a.srt' }],
                active: true,
            },
            {
                id: localMediaId('asbplayer-1'),
                type: 'local',
                title: 'movie',
                loadedSubtitles: [{ trackNumber: 0, fileName: 'movie.ass' }],
                active: false,
            },
        ]);
    });

    it('excludes side panel, video player, and synced asbplayer instances', async () => {
        const { handlers } = harness({
            asbplayers: [
                asbplayerInstance('side-panel', 1, { sidePanel: true }),
                asbplayerInstance('synced', 2, {
                    syncedVideoElement: videoElement(2, 'https://example.com/a.mp4'),
                }),
                asbplayerInstance('no-subtitles', 3, { loadedSubtitles: false }),
            ],
            activeTabId: 1,
        });

        expect(await handlers.onGetBoundMedia()).toEqual([]);
    });

    it('reports IDs that resolve back to the same media', async () => {
        const streaming = videoElement(1, 'https://example.com/a.mp4');
        const { handlers, videoElementCommands } = harness({ videoElements: [streaming], activeTabId: 99 });

        const [media] = await handlers.onGetBoundMedia();
        await handlers.onSeekTimestamp(seekCommand({ timestamp: 3, mediaId: media.id }));

        expect(videoElementCommands.map((command) => command.src)).toEqual([streaming.src]);
    });
});

describe('get-subtitles', () => {
    it('returns cues from the media named by an explicit media ID', async () => {
        const targeted = videoElement(1, 'https://example.com/a.mp4');
        const { handlers } = harness({
            videoElements: [targeted, videoElement(2, 'https://example.com/b.mp4')],
            activeTabId: 2,
            videoElementSubtitles: {
                1: [subtitle('ねこ', 0, 0)],
                2: [subtitle('いぬ', 0, 0)],
            },
        });

        const subtitles = await handlers.onGetSubtitles(streamingMediaId(targeted.id, targeted.src), undefined);

        expect(subtitles).toEqual([{ text: 'ねこ', start: 0, end: 1000, track: 0 }]);
    });

    it('filters cues to the requested tracks', async () => {
        const { handlers } = harness({
            videoElements: [videoElement(1, 'https://example.com/a.mp4')],
            activeTabId: 1,
            videoElementSubtitles: { 1: [subtitle('ねこ', 0, 0), subtitle('いぬ', 1, 0), subtitle('とり', 2, 0)] },
        });

        const subtitles = await handlers.onGetSubtitles(undefined, [1, 2]);

        expect(subtitles.map((cue) => cue.text)).toEqual(['いぬ', 'とり']);
    });

    it('returns every cue when the requested track list is empty', async () => {
        const { handlers } = harness({
            videoElements: [videoElement(1, 'https://example.com/a.mp4')],
            activeTabId: 1,
            videoElementSubtitles: { 1: [subtitle('ねこ', 0, 0), subtitle('いぬ', 1, 0)] },
        });

        expect(await handlers.onGetSubtitles(undefined, [])).toHaveLength(2);
    });

    it('returns cues from a local asbplayer target', async () => {
        const asbplayer = asbplayerInstance('asbplayer-1', 3);
        const { handlers } = harness({
            asbplayers: [asbplayer],
            activeTabId: 3,
            asbplayerSubtitles: { 'asbplayer-1': [subtitle('ねこ', 0, 500)] },
        });

        expect(await handlers.onGetSubtitles(localMediaId(asbplayer.id), undefined)).toEqual([
            { text: 'ねこ', start: 500, end: 1500, track: 0 },
        ]);
    });

    it('falls back to a local asbplayer in the active tab when no media ID is given', async () => {
        const asbplayer = asbplayerInstance('asbplayer-1', 3);
        const { handlers } = harness({
            asbplayers: [asbplayer],
            activeTabId: 3,
            asbplayerSubtitles: { 'asbplayer-1': [subtitle('ねこ', 0, 0)] },
        });

        expect(await handlers.onGetSubtitles(undefined, undefined)).toEqual([
            { text: 'ねこ', start: 0, end: 1000, track: 0 },
        ]);
    });

    it('prefers the video element when the active tab has both kinds of media', async () => {
        const { handlers } = harness({
            videoElements: [videoElement(3, 'https://example.com/a.mp4')],
            asbplayers: [asbplayerInstance('asbplayer-1', 3)],
            activeTabId: 3,
            videoElementSubtitles: { 3: [subtitle('streaming', 0, 0)] },
            asbplayerSubtitles: { 'asbplayer-1': [subtitle('local', 0, 0)] },
        });

        expect((await handlers.onGetSubtitles(undefined, undefined)).map((cue) => cue.text)).toEqual(['streaming']);
    });

    it('ignores media outside the active tab when no media ID is given', async () => {
        const { handlers } = harness({
            videoElements: [videoElement(1, 'https://example.com/a.mp4')],
            activeTabId: 2,
            videoElementSubtitles: { 1: [subtitle('ねこ', 0, 0)] },
        });

        expect(await handlers.onGetSubtitles(undefined, undefined)).toEqual([]);
    });

    it('returns no cues when no media resolves', async () => {
        const { handlers } = harness({ videoElements: [videoElement(1, 'https://example.com/a.mp4')] });

        expect(await handlers.onGetSubtitles(undefined, undefined)).toEqual([]);
    });

    it('returns no cues when the target tab cannot be reached', async () => {
        const { handlers } = harness({
            videoElements: [videoElement(1, 'https://example.com/a.mp4')],
            activeTabId: 1,
            videoElementSubtitles: { 1: [subtitle('ねこ', 0, 0)] },
            unreachableTabIds: [1],
        });

        expect(await handlers.onGetSubtitles(undefined, undefined)).toEqual([]);
    });
});

describe('load-subtitles', () => {
    const files = [{ base64: 'AAA', name: 'a.srt' }];
    const loadCommand = (body: any) => ({ command: 'load-subtitles' as const, messageId: 'l', body });

    it('loads the files into the active tab as a whole when no media ID is given', async () => {
        const active = videoElement(1, 'https://example.com/a.mp4');
        const activeSecond = videoElement(1, 'https://example.com/a2.mp4');
        const background = videoElement(2, 'https://example.com/b.mp4');
        const { handlers, videoElementCommands, videoElementTabCommands } = harness({
            videoElements: [active, activeSecond, background],
            activeTabId: 1,
        });

        await handlers.onLoadSubtitles(loadCommand({ files }));

        expect(videoElementTabCommands).toEqual([
            {
                tabId: 1,
                sender: 'asbplayer-extension-to-video',
                message: { command: 'toggle-video-select', subtitleFiles: files },
            },
        ]);
        expect(videoElementCommands).toEqual([]);
    });

    it('loads the files into the local asbplayer in the active tab when no media ID is given', async () => {
        const active = asbplayerInstance('asbplayer-1', 3);
        const background = asbplayerInstance('asbplayer-2', 4);
        const { handlers, asbplayerCommands, videoElementTabCommands } = harness({
            videoElements: [videoElement(1, 'https://example.com/a.mp4')],
            asbplayers: [active, background],
            activeTabId: 3,
        });

        await handlers.onLoadSubtitles(loadCommand({ files }));

        expect(videoElementTabCommands).toEqual([]);
        expect(asbplayerCommands).toEqual([
            { asbplayerId: active.id, externalCommand: loadCommand({ files, mediaId: localMediaId(active.id) }) },
        ]);
    });

    it('loads the files directly into the video element named by an explicit media ID', async () => {
        const targeted = videoElement(1, 'https://example.com/a.mp4');
        const other = videoElement(2, 'https://example.com/b.mp4');
        const asbplayer = asbplayerInstance('asbplayer-1', 3);
        const { handlers, videoElementCommands, videoElementTabCommands, asbplayerCommands } = harness({
            videoElements: [targeted, other],
            asbplayers: [asbplayer],
            activeTabId: 2,
        });

        await handlers.onLoadSubtitles(loadCommand({ files, mediaId: streamingMediaId(targeted.id, targeted.src) }));

        expect(videoElementCommands).toEqual([
            {
                sender: 'asbplayer-extension-to-video',
                message: { command: 'toggle-video-select', subtitleFiles: files },
                src: targeted.src,
            },
        ]);
        expect(videoElementTabCommands).toEqual([]);
        expect(asbplayerCommands).toEqual([]);
    });

    it('publishes the files only to the local asbplayer named by an explicit media ID', async () => {
        const targeted = asbplayerInstance('asbplayer-1', 3);
        const other = asbplayerInstance('asbplayer-2', 4);
        const { handlers, videoElementCommands, videoElementTabCommands, asbplayerCommands } = harness({
            videoElements: [videoElement(1, 'https://example.com/a.mp4')],
            asbplayers: [targeted, other],
            activeTabId: 3,
        });

        await handlers.onLoadSubtitles(loadCommand({ files, mediaId: localMediaId(targeted.id) }));

        expect(videoElementCommands).toEqual([]);
        expect(videoElementTabCommands).toEqual([]);
        expect(asbplayerCommands.map((command) => command.asbplayerId)).toEqual([targeted.id]);
    });

    it('loads nothing when the media ID matches no media', async () => {
        const { handlers, videoElementCommands, videoElementTabCommands, asbplayerCommands } = harness({
            videoElements: [videoElement(1, 'https://example.com/a.mp4')],
            asbplayers: [asbplayerInstance('asbplayer-1', 3)],
            activeTabId: 1,
        });

        await handlers.onLoadSubtitles(loadCommand({ files, mediaId: 'not-a-media-id' }));

        expect(videoElementCommands).toEqual([]);
        expect(videoElementTabCommands).toEqual([]);
        expect(asbplayerCommands).toEqual([]);
    });

    it('publishes nothing to local asbplayers when no files are given', async () => {
        const { handlers, asbplayerCommands } = harness({
            asbplayers: [asbplayerInstance('asbplayer-1', 3)],
            activeTabId: 3,
        });

        await handlers.onLoadSubtitles(loadCommand({}));

        expect(asbplayerCommands).toEqual([]);
    });
});

describe('get-mining-history', () => {
    const card = (id: string, overrides: Record<string, unknown> = {}) => ({
        subtitle: subtitle('ねこ', 0, 1000),
        surroundingSubtitles: [],
        subtitleFileName: 'a.srt',
        mediaTimestamp: 1500,
        timestamp: 1234,
        id,
        ...overrides,
    });

    it('answers a JSON-RPC request with saved cards mapped to the result schema', async () => {
        const { handlers, copyHistoryRepository } = harness({
            asbplayers: [asbplayerInstance('asbplayer-1', 3)],
            activeTabId: 3,
        });
        await copyHistoryRepository.clear();
        await copyHistoryRepository.save(
            card('id-1', {
                url: 'https://example.com/watch',
                audio: { base64: 'QUJD', extension: 'mp3', paddingStart: 0, paddingEnd: 500, playbackRate: 1 },
            })
        );
        await copyHistoryRepository.save(card('id-2', { image: { base64: 'SUlJ', extension: 'jpeg' } }));

        const dispatcher = new ExternalCommandDispatcher();
        dispatcher.setHandlers(handlers);
        const response = (await dispatcher.dispatch(
            JSON.stringify({
                jsonrpc: '2.0',
                id: 'r1',
                method: 'get-mining-history',
                params: { filter: { cardIds: ['id-2'] }, limit: 10 },
            })
        )) as any;

        expect(response.error).toBeUndefined();
        expect(response.id).toBe('r1');
        expect(response.result).toEqual({
            cards: [
                {
                    id: 'id-2',
                    subtitle: { text: 'ねこ', start: 1000, end: 2000, track: 0 },
                    image: { base64: 'SUlJ', extension: 'jpeg' },
                },
            ],
        });
    });
});

describe('get-playback-state', () => {
    const playbackState = (currentTimeMs: number): RequestPlaybackStateResponse => ({
        currentTimeMs,
        paused: false,
        playbackRate: 1.25,
        subtitlesRevision: 7,
        sampledAt: 1700000000000,
    });

    it('queries the video named by an explicit media ID', async () => {
        const targeted = videoElement(1, 'https://example.com/a.mp4');
        const { handlers } = harness({
            videoElements: [targeted, videoElement(2, 'https://example.com/b.mp4')],
            activeTabId: 2,
            videoElementPlaybackStates: { 1: playbackState(1000), 2: playbackState(2000) },
        });

        expect(await handlers.onGetPlaybackState(streamingMediaId(targeted.id, targeted.src))).toEqual(
            playbackState(1000)
        );
    });

    it("defaults to the active tab's video", async () => {
        const { handlers } = harness({
            videoElements: [videoElement(1, 'https://example.com/a.mp4'), videoElement(2, 'https://example.com/b.mp4')],
            activeTabId: 2,
            videoElementPlaybackStates: { 1: playbackState(1000), 2: playbackState(2000) },
        });

        expect((await handlers.onGetPlaybackState(undefined))?.currentTimeMs).toBe(2000);
    });

    it('returns undefined when no media matches', async () => {
        const { handlers } = harness({
            videoElements: [videoElement(1, 'https://example.com/a.mp4')],
            activeTabId: 1,
            videoElementPlaybackStates: { 1: playbackState(1000) },
        });

        expect(await handlers.onGetPlaybackState('unknown')).toBeUndefined();
    });

    it('returns undefined for local media', async () => {
        const asbplayer = asbplayerInstance('app', 3);
        const { handlers } = harness({ asbplayers: [asbplayer], activeTabId: 3 });

        expect(await handlers.onGetPlaybackState(localMediaId(asbplayer.id))).toBeUndefined();
    });

    it('returns undefined when the tab is unreachable', async () => {
        const { handlers } = harness({
            videoElements: [videoElement(1, 'https://example.com/a.mp4')],
            activeTabId: 1,
            unreachableTabIds: [1],
        });

        expect(await handlers.onGetPlaybackState(undefined)).toBeUndefined();
    });
});

describe('shortcut', () => {
    const shortcutCommand = (body: ShortcutCommand['body']) => ({
        command: 'shortcut' as const,
        messageId: 'k',
        body,
    });
    const first = videoElement(1, 'https://example.com/a.mp4');
    const second = videoElement(1, 'https://example.com/b.mp4');
    const background = videoElement(2, 'https://example.com/c.mp4');
    const videoElements = [first, second, background];

    it('runs the shortcut on the media named by an explicit media ID', async () => {
        const { handlers, shortcutRequests } = harness({
            videoElements,
            activeTabId: 1,
            videoElementSrcsAcceptingShortcuts: [background.src],
        });
        const mediaId = streamingMediaId(background.id, background.src);

        expect(await handlers.onShortcut(shortcutCommand({ name: 'togglePlay', mediaId }))).toBe(true);
        expect(shortcutRequests).toEqual([{ src: background.src, shortcut: 'togglePlay' }]);
    });

    it('stops at the first video of the active tab that accepts the shortcut', async () => {
        const { handlers, shortcutRequests } = harness({
            videoElements,
            activeTabId: 1,
            videoElementSrcsAcceptingShortcuts: [first.src, second.src],
        });

        expect(await handlers.onShortcut(shortcutCommand({ name: 'toggleSubtitles' }))).toBe(true);
        expect(shortcutRequests.map(({ src }) => src)).toEqual([first.src]);
    });

    it('reports that nothing ran when no video accepts the shortcut', async () => {
        const { handlers, shortcutRequests } = harness({ videoElements, activeTabId: 1 });

        expect(await handlers.onShortcut(shortcutCommand({ name: 'toggleSubtitles' }))).toBe(false);
        expect(shortcutRequests.map(({ src }) => src)).toEqual([first.src, second.src]);
    });

    it('reports that nothing ran when the video is unreachable or the media ID matches nothing', async () => {
        const { handlers } = harness({ videoElements, activeTabId: 1, unreachableTabIds: [1] });

        expect(await handlers.onShortcut(shortcutCommand({ name: 'togglePlay' }))).toBe(false);
        expect(await handlers.onShortcut(shortcutCommand({ name: 'togglePlay', mediaId: 'gone' }))).toBe(false);
    });

    it.each([
        ['copySubtitle', { command: 'copy-subtitle', postMineAction: PostMineAction.none }],
        ['ankiExport', { command: 'copy-subtitle', postMineAction: PostMineAction.showAnkiDialog }],
        ['updateLastCard', { command: 'copy-subtitle', postMineAction: PostMineAction.updateLastCard }],
        ['exportCard', { command: 'copy-subtitle', postMineAction: PostMineAction.exportCard }],
        ['takeScreenshot', { command: 'take-screenshot' }],
        ['toggleRecording', { command: 'toggle-recording' }],
        ['selectSubtitleTrack', { command: 'toggle-video-select' }],
    ] as const)('sends the message behind the browser shortcut %s', async (name, message) => {
        const { handlers, videoElementCommands } = harness({ videoElements: [background], activeTabId: 2 });

        expect(await handlers.onShortcut(shortcutCommand({ name }))).toBe(true);
        expect(videoElementCommands).toEqual([
            { sender: 'asbplayer-extension-to-video', message, src: background.src },
        ]);
    });

    it('does not run a mining shortcut on a video that is not synced', async () => {
        const unsynced = { ...background, synced: false };
        const { handlers, videoElementCommands } = harness({ videoElements: [unsynced], activeTabId: 2 });

        expect(await handlers.onShortcut(shortcutCommand({ name: 'takeScreenshot' }))).toBe(false);
        expect(videoElementCommands).toEqual([]);
    });
});
