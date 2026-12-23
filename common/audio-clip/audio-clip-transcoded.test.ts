import { afterEach, expect, it, vi } from 'vitest';
import AudioClip, { audioModelFromCard, supportsNativeAudioRecording } from '@project/common/audio-clip/audio-clip';
import type { CardModel, FileModel } from '@project/common';
import { AudioErrorCode } from '@project/common/model';
import { addBlobUrl } from '@project/common/util/blob-url';
import { registerFfmpegAudioClipSource } from '@project/common/audio-transcode';

afterEach(() => {
    vi.restoreAllMocks();
});

it('extracts on-demand FFmpeg audio clips directly without captureStream and supports slicing', async () => {
    const clipAudio = vi.fn(async ({ startMs, endMs }: { startMs: number; endMs: number }) => {
        return new Blob([`clip:${startMs}-${endMs}`], { type: 'audio/webm; codecs="opus"' });
    });
    const key = 'ffmpeg-audio:test:1';
    const unregister = registerFfmpegAudioClipSource(key, {
        file: new File(['mkv'], 'episode.mkv'),
        trackIndex: 0,
        clipAudio,
    });
    try {
        const file: FileModel = { name: 'episode.mkv', blobUrl: 'blob:episode', audioClipKey: key };
        const clip = AudioClip.fromFile(file, 10_000, 14_000, 1, false);
        expect(clip.extension).toBe('webm');
        expect(clip.error).toBeUndefined();

        const blob = await clip.blob();
        expect(await blob.text()).toBe('clip:10000-14000');
        expect(clipAudio).toHaveBeenCalledTimes(1);

        const sliced = clip.slice(12_000, 15_500);
        expect(await (await sliced.blob()).text()).toBe('clip:12000-15500');
        expect(clipAudio).toHaveBeenCalledTimes(2);
    } finally {
        unregister();
    }

    const lostClip = AudioClip.fromFile(
        { name: 'episode.mkv', blobUrl: 'blob:episode', audioClipKey: key },
        0,
        1_000,
        1,
        false
    );
    expect(lostClip.error).toBe(AudioErrorCode.fileLinkLost);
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

it('falls back to serialized card.audio when blobUrl is alive but audioClipKey has been unregistered', () => {
    const blobUrl = 'blob:alive-but-clip-gone';
    addBlobUrl(blobUrl);
    const card: CardModel = {
        subtitle: { text: 'line', start: 1_000, end: 2_000, originalStart: 1_000, originalEnd: 2_000, track: 0 },
        surroundingSubtitles: [],
        subtitleFileName: 'episode.srt',
        mediaTimestamp: 1_000,
        file: { name: 'episode.mkv', blobUrl, audioClipKey: 'unregistered-key' },
        audio: { base64: 'AAAA', extension: 'mp3', paddingStart: 0, paddingEnd: 0, playbackRate: 1 },
    };

    const clip = AudioClip.fromCard(card, 0, 0, false);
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
    const key = 'ffmpeg-audio:cancel:1';
    const unregister = registerFfmpegAudioClipSource(key, {
        file: new File(['mkv'], 'episode.mkv'),
        trackIndex: 0,
        clipAudio,
    });
    try {
        const clip = AudioClip.fromFile(
            { name: 'episode.mkv', blobUrl: 'blob:ep', audioClipKey: key },
            1_000,
            3_000,
            1,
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
    } finally {
        unregister();
    }
});

it('clears failed extraction cache so transient FFmpeg failures can be retried', async () => {
    let attempts = 0;
    const clipAudio = vi.fn(async () => {
        if (++attempts === 1) throw new Error('Transient worker error');
        return new Blob(['recovered'], { type: 'audio/webm; codecs="opus"' });
    });
    const key = 'ffmpeg-audio:retry:1';
    const unregister = registerFfmpegAudioClipSource(key, {
        file: new File(['mkv'], 'episode.mkv'),
        trackIndex: 0,
        clipAudio,
    });
    try {
        const clip = AudioClip.fromFile(
            { name: 'episode.mkv', blobUrl: 'blob:ep', audioClipKey: key },
            1_000,
            3_000,
            1,
            false
        );
        await expect(clip.blob()).rejects.toThrow('Transient worker error');
        expect(clip.error).toBe(AudioErrorCode.captureFailed);

        const blob = await clip.blob();
        expect(await blob.text()).toBe('recovered');
        expect(clip.error).toBeUndefined();
    } finally {
        unregister();
    }
});

it('surfaces fileLinkLost in audioModelFromCard when the clip source vanishes right before extraction', async () => {
    const key = 'ffmpeg-audio:vanish:1';
    const unregister = registerFfmpegAudioClipSource(key, {
        file: new File(['mkv'], 'episode.mkv'),
        trackIndex: 0,
        clipAudio: async () => new Blob(['unused']),
    });
    const blobUrl = 'blob:vanishing-ep';
    addBlobUrl(blobUrl);
    const card: CardModel = {
        subtitle: { text: 'line', start: 1_000, end: 2_000, originalStart: 1_000, originalEnd: 2_000, track: 0 },
        surroundingSubtitles: [],
        subtitleFileName: 'episode.srt',
        mediaTimestamp: 1_000,
        file: { name: 'episode.mkv', blobUrl, audioClipKey: key },
    };
    const originalFromCard = AudioClip.fromCard;
    vi.spyOn(AudioClip, 'fromCard').mockImplementationOnce((...args) => {
        const clip = originalFromCard(...args)!;
        // Unregister right after clip.error passes the pre-check inside audioModelFromCard.
        const origBase64 = clip.base64.bind(clip);
        vi.spyOn(clip, 'base64').mockImplementationOnce(async () => {
            unregister();
            return origBase64();
        });
        return clip;
    });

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

    const key = 'ffmpeg-audio:concurrent-play:1';
    const unregister = registerFfmpegAudioClipSource(key, {
        file: new File(['mkv'], 'episode.mkv'),
        trackIndex: 0,
        clipAudio: async () => new Blob(['audio'], { type: 'audio/webm; codecs="opus"' }),
    });
    try {
        const clip = AudioClip.fromFile(
            { name: 'episode.mkv', blobUrl: 'blob:ep', audioClipKey: key },
            0,
            1_000,
            1,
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
        unregister();
        (globalThis as unknown as { Audio: unknown }).Audio = OriginalAudio;
    }
});

it('supports fallback FFmpeg clip keys when required=false and degrades gracefully when MediaRecorder is absent', async () => {
    const previousMediaRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    delete (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    const clipAudio = vi.fn(async ({ startMs, endMs }: { startMs: number; endMs: number }) => {
        return new Blob([`ios:${startMs}-${endMs}`], { type: 'audio/webm; codecs="opus"' });
    });
    const key = 'ffmpeg-audio-clip:ios-mp4:0:1';
    const unregister = registerFfmpegAudioClipSource(key, {
        file: new File(['mp4'], 'episode.mp4'),
        trackIndex: 0,
        clipAudio,
    });
    try {
        const ffmpegClip = AudioClip.fromFile(
            { name: 'episode.mp4', blobUrl: 'blob:episode', audioClipKey: key },
            1_000,
            4_000,
            1,
            false
        );
        expect(ffmpegClip.error).toBeUndefined();
        expect(await (await ffmpegClip.blob()).text()).toBe('ios:1000-4000');

        // Without an FFmpeg clip key and without MediaRecorder Opus, FileAudioData must not throw synchronously.
        expect(supportsNativeAudioRecording()).toBe(false);
        addBlobUrl('blob:live-song');
        const unrecordable = AudioClip.fromFile({ name: 'song.mp3', blobUrl: 'blob:live-song' }, 0, 1_000, 1, false);
        expect(unrecordable.error).toBe(AudioErrorCode.captureFailed);
        await expect(unrecordable.blob()).rejects.toThrow();
    } finally {
        unregister();
        if (previousMediaRecorder !== undefined) {
            (globalThis as { MediaRecorder?: unknown }).MediaRecorder = previousMediaRecorder;
        }
    }
});
