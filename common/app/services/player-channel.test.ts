import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PlayMode, PostMineAction } from '@project/common/model';
import type { CardTextFieldValues, Message, SubtitleModel } from '@project/common';
import PlayerChannel from '@project/common/app/services/player-channel';
import { defaultSettings } from '@project/common/settings';
import type { MiscSettings } from '@project/common/settings';
import VideoChannel from '@project/common/app/services/video-channel';
import type { VideoProtocol } from '@project/common/app/services/video-protocol';
import { SubtitleStream } from '@project/common/subtitle-reader/subtitle-stream';

class TestBroadcastChannel {
    static instance?: TestBroadcastChannel;

    readonly sent: Message[] = [];
    onmessage: ((event: MessageEvent) => void) | null = null;
    closed = false;

    constructor(readonly name: string) {
        TestBroadcastChannel.instance = this;
    }

    postMessage(message: Message) {
        this.sent.push(message);
    }

    close() {
        this.closed = true;
    }
}

const originalBroadcastChannel = globalThis.BroadcastChannel;

beforeEach(() => {
    TestBroadcastChannel.instance = undefined;
    globalThis.BroadcastChannel = TestBroadcastChannel as unknown as typeof BroadcastChannel;
});

afterEach(() => {
    globalThis.BroadcastChannel = originalBroadcastChannel;
});

describe('PlayerChannel playback state', () => {
    it('transports progressive source updates through the video and player channels', () => {
        const player = new PlayerChannel('subtitles');
        const broadcast = TestBroadcastChannel.instance!;
        const video = new VideoChannel({
            postMessage: (message) => broadcast.onmessage?.(new MessageEvent('message', { data: message })),
            close() {},
        });
        const received = new SubtitleStream();
        const remove = player.onSubtitleSource((update) => received.update(update));
        video.subtitleSource({
            type: 'snapshot',
            tracks: [{ track: 0, loadId: 'stream', name: 'progressive.srt', status: 'loading', cues: [] }],
        });
        video.subtitleSource({
            type: 'cues',
            track: 0,
            loadId: 'stream',
            cues: [{ cueId: 0, text: 'First', start: 1000, end: 2000 }],
        });
        expect(received.snapshot().subtitles).toMatchObject([
            { text: 'First', source: { loadId: 'stream', cueId: 0 } },
        ]);
        expect(received.sourceStates()[0].status).toBe('loading');
        video.subtitleSource({ type: 'complete', track: 0, loadId: 'stream' });
        expect(received.sourceStates()[0].status).toBe('complete');
        remove();
        video.subtitleSource({ type: 'start', track: 0, loadId: 'new', name: 'new.srt' });
        expect(received.sourceStates()[0].loadId).toBe('stream');
        player.close();
    });

    it('receives the latest conversion status before video readiness even when initial messages were missed', () => {
        const player = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;
        const protocol: VideoProtocol = {
            postMessage: (message) => broadcastChannel.onmessage?.(new MessageEvent('message', { data: message })),
            close() {},
        };
        const owner = new VideoChannel(protocol);
        const received: unknown[] = [];
        const audio = new Blob(['converted audio']);

        // Conversion can start and finish before the playback frame attaches its listener.
        owner.transcodedAudio({ state: 'transcoding', conversionId: 1, required: true, codecName: 'E-AC-3' });
        owner.transcodedAudio({ audio, state: 'ready', conversionId: 1, required: true, codecName: 'E-AC-3' });
        player.onTranscodedAudio((message) => received.push(message));
        player.requestTranscodedAudio();
        protocol.onMessage?.({ data: broadcastChannel.sent[0] });

        expect(received).toEqual([{ required: true, audio, state: 'ready', conversionId: 1, codecName: 'E-AC-3' }]);

        owner.transcodedAudio({ state: 'failed', required: true, codecName: 'E-AC-3' });
        expect(received.at(-1)).toEqual({ required: true, state: 'failed', codecName: 'E-AC-3' });

        owner.transcodedAudio({ state: 'idle', required: false });
        player.requestTranscodedAudio();
        protocol.onMessage?.({ data: broadcastChannel.sent[1] });
        expect(received.slice(2)).toEqual([
            { required: false, state: 'idle' },
            { required: false, state: 'idle' },
        ]);
        player.close();
        owner.close();
    });

    it('delivers recipe and playback setting changes until the subscription is removed', () => {
        const channel = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;
        const received: MiscSettings[] = [];
        const unsubscribe = channel.onMiscSettings((settings) => received.push(settings));
        const settings: MiscSettings = {
            ...defaultSettings,
            recipes: [{ name: 'Reading', playbackModes: [PlayMode.autoPause], settings: { playbackRate: 0.8 } }],
            activeRecipeId: 0,
            playbackRate: 1.2,
        };
        const receive = (value: MiscSettings) =>
            broadcastChannel.onmessage?.(new MessageEvent('message', { data: { command: 'miscSettings', value } }));

        receive(settings);
        receive({ ...settings, activeRecipeId: null });
        unsubscribe();
        receive({ ...settings, playbackRate: 1.5 });

        expect(received).toEqual([settings, { ...settings, activeRecipeId: null }]);
        channel.close();
    });

    it('delivers the mined subtitle, custom field overrides, and timestamp through the player channel', () => {
        const player = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;
        const protocol: VideoProtocol = { postMessage() {}, close() {} };
        const video = new VideoChannel(protocol);
        const received: {
            subtitle: SubtitleModel;
            fields: CardTextFieldValues | undefined;
            timestamp: number | undefined;
        }[] = [];
        video.onCopy((subtitle, _surrounding, fields, _audio, _image, _url, _action, _id, timestamp) => {
            received.push({ subtitle, fields, timestamp });
        });
        const subtitle: SubtitleModel = {
            text: '',
            start: 0,
            end: 1000,
            originalStart: 0,
            originalEnd: 1000,
            track: 0,
        };
        const fields: CardTextFieldValues = {
            text: 'line',
            word: 'word',
            definition: 'definition',
            customFieldValues: { Extra: 'manual' },
            customFieldOverrides: { Hint: 'override' },
        };
        player.copy(subtitle, [], fields, 'video.mp4', 1000, PostMineAction.none);
        protocol.onMessage?.({ data: broadcastChannel.sent[0] });
        expect(received).toEqual([{ subtitle, fields, timestamp: 1000 }]);
        player.close();
        video.close();
    });

    it('preserves custom field overrides when receiving a copy message', () => {
        const channel = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;
        const received: (CardTextFieldValues | undefined)[] = [];
        channel.onCopy((_action, _subtitle, _surrounding, fields) => received.push(fields));

        broadcastChannel.onmessage?.(
            new MessageEvent('message', {
                data: {
                    command: 'copy',
                    postMineAction: PostMineAction.showAnkiDialog,
                    subtitle: {
                        text: '',
                        start: 0,
                        end: 1000,
                        originalStart: 0,
                        originalEnd: 1000,
                        track: 0,
                    },
                    surroundingSubtitles: [],
                    subtitleFileName: 'video.mp4',
                    mediaTimestamp: 0,
                    text: 'line',
                    word: 'word',
                    definition: 'definition',
                    customFieldValues: { Extra: 'manual' },
                    customFieldOverrides: { Hint: 'override' },
                },
            })
        );

        expect(received).toEqual([
            {
                text: 'line',
                word: 'word',
                definition: 'definition',
                customFieldValues: { Extra: 'manual' },
                customFieldOverrides: { Hint: 'override' },
            },
        ]);
        channel.close();
    });

    it('sends the timestamp, showing indexes, and paused state together', () => {
        const channel = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;

        channel.playbackState({
            timestampMs: 1234,
            showingSubtitleIndexes: [2, 5],
            hiddenSubtitleIndexes: [5],
            paused: true,
        });

        expect(broadcastChannel.sent).toEqual([
            {
                command: 'playbackState',
                timestampMs: 1234,
                showingSubtitleIndexes: [2, 5],
                hiddenSubtitleIndexes: [5],
                paused: true,
            },
        ]);

        channel.close();
    });

    it('sends optional invisible subtitle indexes', () => {
        const channel = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;

        channel.playbackState({
            timestampMs: 1234,
            showingSubtitleIndexes: [2],
            invisibleSubtitleIndexes: [5],
            paused: false,
        });

        expect(broadcastChannel.sent).toEqual([
            {
                command: 'playbackState',
                timestampMs: 1234,
                showingSubtitleIndexes: [2],
                invisibleSubtitleIndexes: [5],
                paused: false,
            },
        ]);

        channel.close();
    });

    it('delivers playback states in transport order', () => {
        const channel = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;
        const received: number[] = [];
        channel.onPlaybackState((state) => received.push(state.timestampMs));

        broadcastChannel.onmessage?.(
            new MessageEvent('message', {
                data: {
                    command: 'playbackState',
                    timestampMs: 1000,
                    showingSubtitleIndexes: [],
                    paused: false,
                },
            })
        );
        broadcastChannel.onmessage?.(
            new MessageEvent('message', {
                data: {
                    command: 'playbackState',
                    timestampMs: 900,
                    showingSubtitleIndexes: [],
                    paused: false,
                },
            })
        );

        expect(received).toEqual([1000, 900]);
        channel.close();
    });

    it('sends authoritative mode state from the media owner', () => {
        const channel = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;

        channel.playModes(new Set([PlayMode.autoPause, PlayMode.repeat]));

        expect(broadcastChannel.sent).toEqual([
            { command: 'playModes', playModes: [PlayMode.autoPause, PlayMode.repeat] },
        ]);

        channel.close();
        expect(broadcastChannel.closed).toBe(true);
    });

    it('reports whether current-time synchronization should echo', () => {
        const channel = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;

        channel.currentTime(3);
        channel.currentTime(4, false);

        expect(broadcastChannel.sent).toEqual([
            { command: 'currentTime', value: 3, echo: true },
            { command: 'currentTime', value: 4, echo: false },
        ]);

        channel.close();
    });

    it('sends duration changes from the media owner', () => {
        const channel = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;

        channel.duration(12);

        expect(broadcastChannel.sent).toEqual([{ command: 'duration', value: 12 }]);
        channel.close();
    });

    it('receives mode intents without making playback decisions', () => {
        const channel = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;
        const received: PlayMode[] = [];
        channel.onPlayMode((mode) => received.push(mode));

        broadcastChannel.onmessage?.(
            new MessageEvent('message', {
                data: { command: 'playMode', playMode: PlayMode.autoPause },
            })
        );
        broadcastChannel.onmessage?.(
            new MessageEvent('message', {
                data: { command: 'playMode', playMode: PlayMode.repeat },
            })
        );

        expect(received).toEqual([PlayMode.autoPause, PlayMode.repeat]);
        channel.close();
    });

    it('receives mode intents without origin metadata', () => {
        const channel = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;
        const received: PlayMode[] = [];
        channel.onPlayMode((mode) => received.push(mode));

        broadcastChannel.onmessage?.(
            new MessageEvent('message', {
                data: { command: 'playMode', playMode: PlayMode.fastForward },
            })
        );

        expect(received).toEqual([PlayMode.fastForward]);
        channel.close();
    });

    it('receives the encoded prefix, completion state, and supports clearing it', () => {
        const channel = new PlayerChannel('test-channel');
        const broadcastChannel = TestBroadcastChannel.instance!;
        const received: unknown[] = [];
        const audio = new Blob(['audio']);
        channel.onTranscodedAudio((value) => received.push(value));

        broadcastChannel.onmessage?.(
            new MessageEvent('message', {
                data: {
                    command: 'transcodedAudio',
                    required: true,
                    audio,
                    state: 'transcoding',
                    codecName: 'E-AC-3',
                },
            })
        );
        broadcastChannel.onmessage?.(
            new MessageEvent('message', {
                data: {
                    command: 'transcodedAudio',
                    required: false,
                    state: 'idle',
                },
            })
        );

        expect(received).toEqual([
            { required: true, audio, state: 'transcoding', codecName: 'E-AC-3' },
            { required: false, state: 'idle' },
        ]);
        channel.close();
    });

    it('delivers batched alerts in order through the video and player channels', () => {
        const player = new PlayerChannel('alerts');
        const broadcast = TestBroadcastChannel.instance!;
        const video = new VideoChannel({
            postMessage: (message) => broadcast.onmessage?.(new MessageEvent('message', { data: message })),
            close() {},
        });
        const received: unknown[] = [];
        player.onAlert((message, severity, notifications) => received.push({ message, severity, notifications }));

        video.alerts([
            { message: 'Exported card', severity: 'success' },
            { message: 'Context: Requires: word', severity: 'warning' },
        ]);

        expect(received).toEqual([
            {
                message: 'Exported card',
                severity: 'success',
                notifications: [
                    { message: 'Exported card', severity: 'success' },
                    { message: 'Context: Requires: word', severity: 'warning' },
                ],
            },
        ]);
        player.close();
        video.close();
    });
});
