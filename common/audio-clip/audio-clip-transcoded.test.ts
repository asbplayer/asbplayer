import { afterEach, expect, it, vi } from 'vitest';
import AudioClip, { audioModelFromCard, supportsNativeAudioRecording } from '@project/common/audio-clip/audio-clip';
import type { CardModel, FileModel } from '@project/common';
import { AudioErrorCode } from '@project/common/model';
import { addBlobUrl } from '@project/common/util/blob-url';
import { registerFfmpegMediaSource } from '@project/common/media-stream/ffmpeg-media-source';

vi.mock('@project/common/audio-clip/opus-loudness', () => ({
    normalizeOpusLoudness: async (blob: Blob) => new Blob(['normalized ', blob]),
}));

afterEach(() => {
    vi.restoreAllMocks();
});

it('extracts on-demand FFmpeg audio clips directly without captureStream and supports slicing', async () => {
    const clipAudio = vi.fn(async ({ startMs, endMs }: { startMs: number; endMs: number }) => {
        return new Blob([`clip:${startMs}-${endMs}`], { type: 'audio/webm; codecs="opus"' });
    });
    const id = 'audio-clip-test-episode';
    registerFfmpegMediaSource(id, {
        file: new File(['mkv'], 'episode.mkv'),
        clipAudio,
        remuxVideoGop: vi.fn(),
    });
    const file: FileModel = {
        id,
        name: 'episode.mkv',
        blobUrl: 'blob:episode',
        ffmpegAudioTrackIndex: 0,
    };
    const clip = AudioClip.fromFile(file, 10_000, 14_000, false);
    expect(clip.extension).toBe('webm');
    expect(clip.error).toBeUndefined();

    const blob = await clip.blob();
    expect(await blob.text()).toBe('clip:10000-14000');
    expect(clipAudio).toHaveBeenCalledTimes(1);

    const sliced = clip.slice(12_000, 15_500);
    expect(await (await sliced.blob()).text()).toBe('clip:12000-15500');
    expect(clipAudio).toHaveBeenCalledTimes(2);

    const lostClip = AudioClip.fromFile(
        { id: 'audio-clip-test-missing', name: 'episode.mkv', blobUrl: 'blob:episode', ffmpegAudioTrackIndex: 0 },
        0,
        1_000,
        false
    );
    expect(lostClip.error).toBe(AudioErrorCode.fileLinkLost);
});

it('extracts and trims history cards across tracks and previous media sessions in the same tab', async () => {
    const firstFile = new File(['mkv-1'], 'episode-1.mkv');
    const secondFile = new File(['mkv-2'], 'episode-2.mkv');
    const clipAudio = vi.fn(
        async ({ file, trackIndex }: { file: File; trackIndex: number }) => new Blob([`${file.name}:${trackIndex}`])
    );
    const firstId = 'audio-clip-test-session-1';
    const secondId = 'audio-clip-test-session-2';
    registerFfmpegMediaSource(firstId, { file: firstFile, clipAudio, remuxVideoGop: vi.fn() });
    registerFfmpegMediaSource(secondId, { file: secondFile, clipAudio, remuxVideoGop: vi.fn() });
    const card = (id: string, file: File, trackIndex: number): CardModel => ({
        subtitle: { text: 'line', start: 1000, end: 2000, originalStart: 1000, originalEnd: 2000, track: 0 },
        surroundingSubtitles: [],
        subtitleFileName: 'multi.srt',
        mediaTimestamp: 1000,
        file: { id, name: file.name, blobUrl: `blob:${id}`, ffmpegAudioTrackIndex: trackIndex },
    });
    const firstSessionTrack0 = card(firstId, firstFile, 0);
    const firstSessionTrack1 = card(firstId, firstFile, 1);
    const secondSession = card(secondId, secondFile, 0);

    expect(await (await AudioClip.fromCard(firstSessionTrack0, 0, 0, false)!.blob()).text()).toBe('episode-1.mkv:0');
    expect(await (await AudioClip.fromCard(firstSessionTrack1, 0, 0, false)!.blob()).text()).toBe('episode-1.mkv:1');
    const latest = AudioClip.fromCard(secondSession, 0, 0, false)!;
    expect(await (await latest.slice(1200, 1800).blob()).text()).toBe('episode-2.mkv:0');
});

it('falls back to serialized card.audio or fileLinkLost for legacy cards with dead blob URLs', () => {
    const legacyCard = {
        subtitle: { text: 'line', start: 1_000, end: 2_000, originalStart: 1_000, originalEnd: 2_000, track: 0 },
        surroundingSubtitles: [],
        subtitleFileName: 'episode.srt',
        mediaTimestamp: 1_000,
        file: { name: 'episode.mkv', blobUrl: 'blob:dead-v125-url' },
    } as CardModel;

    expect(AudioClip.fromCard(legacyCard, 0, 0, false)?.error).toBe(AudioErrorCode.fileLinkLost);

    const legacyCardWithAudio: CardModel = {
        ...legacyCard,
        audio: { base64: 'AAAA', extension: 'mp3', paddingStart: 0, paddingEnd: 0, playbackRate: 1 },
    };
    const clip = AudioClip.fromCard(legacyCardWithAudio, 0, 0, false);
    expect(clip?.error).toBeUndefined();
    expect(clip?.extension).toBe('mp3');
});

it('falls back to serialized card.audio when blobUrl is alive but the FFmpeg source is not registered', () => {
    const blobUrl = 'blob:alive-but-clip-gone';
    addBlobUrl(blobUrl);
    const card: CardModel = {
        subtitle: { text: 'line', start: 1_000, end: 2_000, originalStart: 1_000, originalEnd: 2_000, track: 0 },
        surroundingSubtitles: [],
        subtitleFileName: 'episode.srt',
        mediaTimestamp: 1_000,
        file: { id: 'audio-clip-test-unregistered', name: 'episode.mkv', blobUrl, ffmpegAudioTrackIndex: 0 },
        audio: { base64: 'AAAA', extension: 'mp3', paddingStart: 0, paddingEnd: 0, playbackRate: 1 },
    };

    const clip = AudioClip.fromCard(card, 0, 0, false);
    expect(clip?.error).toBeUndefined();
    expect(clip?.extension).toBe('mp3');
});

it('omits audio without recording the original blob when audioUnavailable is set', async () => {
    const blobUrl = 'blob:alive-unplayable-ac3';
    addBlobUrl(blobUrl);
    const card: CardModel = {
        subtitle: { text: 'line', start: 1_000, end: 2_000, originalStart: 1_000, originalEnd: 2_000, track: 0 },
        surroundingSubtitles: [],
        subtitleFileName: 'episode.srt',
        mediaTimestamp: 1_000,
        file: { id: 'audio-clip-test-unavailable', name: 'episode.mkv', blobUrl, audioUnavailable: true },
    };

    expect(AudioClip.fromCard(card, 0, 0, false)).toBeUndefined();
    expect(await audioModelFromCard(card, { paddingStart: 0, paddingEnd: 0, recordAudibly: false })).toBeUndefined();

    const withSerializedAudio: CardModel = {
        ...card,
        audio: { base64: 'AAAA', extension: 'mp3', paddingStart: 0, paddingEnd: 0, playbackRate: 1 },
    };
    const clip = AudioClip.fromCard(withSerializedAudio, 0, 0, false);
    expect(clip?.error).toBeUndefined();
    expect(clip?.extension).toBe('mp3');
});

it('aborts in-flight FFmpeg clip extraction on stop() without marking a capture error and allows retry', async () => {
    let attempts = 0;
    const abortedSignals: boolean[] = [];
    const clipAudio = vi.fn(({ signal }: { signal: AbortSignal }) => {
        if (++attempts === 1) {
            return new Promise<Blob>((_resolve, reject) => {
                signal.addEventListener('abort', () => {
                    abortedSignals.push(signal.aborted);
                    reject(new DOMException('Aborted', 'AbortError'));
                });
            });
        }
        return Promise.resolve(new Blob(['after-cancel'], { type: 'audio/webm; codecs="opus"' }));
    });
    const id = 'audio-clip-test-cancel';
    registerFfmpegMediaSource(id, {
        file: new File(['mkv'], 'episode.mkv'),
        clipAudio,
        remuxVideoGop: vi.fn(),
    });
    const clip = AudioClip.fromFile(
        { id, name: 'episode.mkv', blobUrl: 'blob:ep', ffmpegAudioTrackIndex: 0 },
        1_000,
        3_000,
        false
    );
    const onError = vi.fn();
    clip.onEvent('error', onError);

    const playPromise = clip.play();
    clip.stop();
    await expect(playPromise).resolves.toBeUndefined();
    expect(abortedSignals).toEqual([true]);
    expect(clip.error).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();

    expect(await (await clip.blob()).text()).toBe('after-cancel');
});

it('clears failed extraction cache so transient FFmpeg failures can be retried', async () => {
    let attempts = 0;
    const clipAudio = vi.fn(async () => {
        if (++attempts === 1) throw new Error('Transient worker error');
        return new Blob(['recovered'], { type: 'audio/webm; codecs="opus"' });
    });
    const id = 'audio-clip-test-retry';
    registerFfmpegMediaSource(id, {
        file: new File(['mkv'], 'episode.mkv'),
        clipAudio,
        remuxVideoGop: vi.fn(),
    });
    const clip = AudioClip.fromFile(
        { id, name: 'episode.mkv', blobUrl: 'blob:ep', ffmpegAudioTrackIndex: 0 },
        1_000,
        3_000,
        false
    );
    await expect(clip.blob()).rejects.toThrow('Transient worker error');
    expect(clip.error).toBe(AudioErrorCode.captureFailed);

    const blob = await clip.blob();
    expect(await blob.text()).toBe('recovered');
    expect(clip.error).toBeUndefined();
});

it('surfaces fileLinkLost in audioModelFromCard when the FFmpeg source is not registered', async () => {
    const blobUrl = 'blob:unregistered-ep';
    addBlobUrl(blobUrl);
    const card: CardModel = {
        subtitle: { text: 'line', start: 1_000, end: 2_000, originalStart: 1_000, originalEnd: 2_000, track: 0 },
        surroundingSubtitles: [],
        subtitleFileName: 'episode.srt',
        mediaTimestamp: 1_000,
        file: { id: 'audio-clip-test-not-registered', name: 'episode.mkv', blobUrl, ffmpegAudioTrackIndex: 0 },
    };

    const model = await audioModelFromCard(card, { paddingStart: 0, paddingEnd: 0, recordAudibly: false });
    expect(model).toMatchObject({ base64: '', error: AudioErrorCode.fileLinkLost });
});

it('does not kill a newer play() when an earlier play() promise settles late', async () => {
    const created: {
        play: ReturnType<typeof vi.fn>;
        pause: ReturnType<typeof vi.fn>;
        removeAttribute: ReturnType<typeof vi.fn>;
        load: ReturnType<typeof vi.fn>;
        src: string;
    }[] = [];
    const OriginalAudio = globalThis.Audio;
    let resolveFirstPlay!: () => void;
    let markFirstPlayStarted!: () => void;
    const firstPlayStarted = new Promise<void>((resolve) => {
        markFirstPlayStarted = resolve;
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    (globalThis as unknown as { Audio: unknown }).Audio = vi.fn(function () {
        const index = created.length;
        const audio = {
            src: '',
            preload: '',
            playbackRate: 1,
            onended: null,
            onerror: null,
            play: vi.fn(() => {
                if (index === 0) {
                    markFirstPlayStarted();
                    return new Promise<void>((resolve) => {
                        resolveFirstPlay = resolve;
                    });
                }
                return Promise.resolve();
            }),
            pause: vi.fn(),
            removeAttribute: vi.fn(),
            load: vi.fn(),
        };
        created.push(audio);
        return audio;
    });

    const id = 'audio-clip-test-concurrent-play';
    registerFfmpegMediaSource(id, {
        file: new File(['mkv'], 'episode.mkv'),
        clipAudio: async () => new Blob(['audio'], { type: 'audio/webm; codecs="opus"' }),
        remuxVideoGop: vi.fn(),
    });
    try {
        const clip = AudioClip.fromFile(
            { id, name: 'episode.mkv', blobUrl: 'blob:ep', ffmpegAudioTrackIndex: 0 },
            0,
            1_000,
            false
        );
        const firstPlay = clip.play();
        await firstPlayStarted;
        clip.stop();
        await clip.play();
        expect(clip.playing).toBe(true);

        resolveFirstPlay();
        await firstPlay;
        expect(clip.playing).toBe(true);
        expect(created[1].pause).not.toHaveBeenCalled();
        clip.stop();
    } finally {
        (globalThis as unknown as { Audio: unknown }).Audio = OriginalAudio;
    }
});

it('supports FFmpeg audio capture for native playback and degrades gracefully when MediaRecorder is absent', async () => {
    const previousMediaRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    delete (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    const clipAudio = vi.fn(async ({ startMs, endMs }: { startMs: number; endMs: number }) => {
        return new Blob([`ios:${startMs}-${endMs}`], { type: 'audio/webm; codecs="opus"' });
    });
    const id = 'audio-clip-test-ios-mp4';
    registerFfmpegMediaSource(id, {
        file: new File(['mp4'], 'episode.mp4'),
        clipAudio,
        remuxVideoGop: vi.fn(),
    });
    try {
        const ffmpegClip = AudioClip.fromFile(
            { id, name: 'episode.mp4', blobUrl: 'blob:episode', ffmpegAudioTrackIndex: 0 },
            1_000,
            4_000,
            false
        );
        expect(ffmpegClip.error).toBeUndefined();
        expect(await (await ffmpegClip.blob()).text()).toBe('ios:1000-4000');

        // Without an FFmpeg audio track and without MediaRecorder Opus, FileAudioData must not throw synchronously.
        expect(supportsNativeAudioRecording()).toBe(false);
        addBlobUrl('blob:live-song');
        const unrecordable = AudioClip.fromFile({ name: 'song.mp3', blobUrl: 'blob:live-song' }, 0, 1_000, false);
        expect(unrecordable.error).toBe(AudioErrorCode.captureFailed);
        await expect(unrecordable.blob()).rejects.toThrow();
    } finally {
        if (previousMediaRecorder !== undefined) {
            (globalThis as { MediaRecorder?: unknown }).MediaRecorder = previousMediaRecorder;
        }
    }
});

it('normalizes FFmpeg audio clips, including slices', async () => {
    const id = 'audio-clip-test-normalized';
    registerFfmpegMediaSource(id, {
        file: new File(['mkv'], 'episode.mkv'),
        clipAudio: async ({ startMs, endMs }) => new Blob([`${startMs}-${endMs}`]),
        remuxVideoGop: vi.fn(),
    });
    const file = { id, name: 'episode.mkv', blobUrl: 'blob:episode', ffmpegAudioTrackIndex: 0 };
    const clip = AudioClip.fromFile(file, 0, 1_000, false, true);
    expect(await (await clip.blob()).text()).toBe('normalized 0-1000');
    expect(await (await clip.slice(200, 800).blob()).text()).toBe('normalized 200-800');
});

it('normalizes serialized audio unless it was already encoded as mp3', async () => {
    const base64 = btoa('recording');
    const clipFor = (extension: 'webm' | 'mp3') =>
        AudioClip.fromBase64('episode.srt', 0, 1_000, 1, base64, extension, undefined, true);
    expect(await (await clipFor('webm').blob()).text()).toBe('normalized recording');
    expect(atob(await clipFor('webm').base64())).toBe('normalized recording');
    expect(await clipFor('mp3').base64()).toBe(base64);
});
