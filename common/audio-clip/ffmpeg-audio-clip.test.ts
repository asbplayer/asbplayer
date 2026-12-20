/** @vitest-environment node */
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import AudioClip from '@project/common/audio-clip/audio-clip';
import type { CardModel, FileModel } from '@project/common';
import { AudioErrorCode } from '@project/common/model';
import { createBlobUrl, revokeBlobUrl } from '@project/common/util/blob-url';
import type { AudioClipCaptureOptions, AudioClipHost } from '@project/common/audio-clip/audio-clip-host';
import { webmHeader } from '@project/common/audio-transcode/test-host';

// Track discovery is the only probe dependency here; the remaining media bytes stay real.
vi.mock('@project/common/media-probe/audio-codec-probe', () => ({
    probeAudioTracks: vi.fn(),
}));
import { probeAudioTracks } from '@project/common/media-probe/audio-codec-probe';

const sources: string[] = [];
const sourceFile = (overrides: Partial<FileModel> = {}): FileModel => {
    const blobUrl = createBlobUrl(new Blob(['media'], { type: 'video/x-matroska' }));
    sources.push(blobUrl);
    return { name: 'video.mkv', blobUrl, ...overrides };
};
const cardFor = (file: FileModel): CardModel => ({
    file,
    subtitle: { text: 'line', start: 500, end: 1000, originalStart: 500, originalEnd: 1000, track: 0 },
    surroundingSubtitles: [],
    subtitleFileName: 'video.srt',
    mediaTimestamp: 500,
});

const captures: AudioClipCaptureOptions[] = [];
const capturedAudio = () => new Blob([webmHeader, new Uint8Array([1, 2, 3])], { type: 'audio/webm; codecs="opus"' });
const hostFor = (failure?: Error): AudioClipHost => ({
    captureAudio: async (options) => {
        captures.push(options);
        if (failure) throw failure;
        return capturedAudio();
    },
});

// Metadata is real WebM; only browser recording APIs are replaced in these Node tests.
const originalGlobals = Object.getOwnPropertyDescriptors(globalThis);
afterAll(() => {
    for (const name of ['Audio', 'HTMLMediaElement', 'MediaStream', 'MediaRecorder']) {
        const original = originalGlobals[name];
        if (original) Object.defineProperty(globalThis, name, original);
        else Reflect.deleteProperty(globalThis, name);
    }
});

let createdAudio: Promise<TestAudio>;
let audioCreated: (audio: TestAudio) => void;
const createdAudios: TestAudio[] = [];
class TestAudio {
    src = '';
    currentTime = 0;
    playbackRate = 1;
    audioTracks = [
        { id: 'default', enabled: true },
        { id: 'selected', enabled: false },
    ];
    seeking = false;
    readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
    duration = 10;
    seekable = { length: 1, end: () => this.duration };
    onended: (() => void) | null = null;
    play = vi.fn(async () => {});
    pause() {}
    load() {}
    removeAttribute(name: string) {
        if (name === 'src') this.src = '';
    }
    captureStream() {
        return new TestStream();
    }
    constructor() {
        createdAudios.push(this);
        audioCreated(this);
    }
}
class TestStream {
    addTrack() {}
    getAudioTracks() {
        return [{ enabled: true, stop() {} }];
    }
    getVideoTracks() {
        return [];
    }
}
class TestRecorder {
    static isTypeSupported() {
        return true;
    }
    state = 'inactive';
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    start() {
        this.state = 'recording';
    }
    stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['recorded audio']) });
        this.onstop?.();
    }
}

beforeEach(() => {
    vi.useFakeTimers();
    // Node's fetch of a blob URL performs real I/O that fake timers do not advance; serve the bytes directly.
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ blob: async () => new Blob(['media'], { type: 'video/x-matroska' }) }))
    );
    captures.splice(0);
    createdAudios.splice(0);
    vi.mocked(probeAudioTracks).mockReset();
    createdAudio = new Promise((resolve) => (audioCreated = resolve));
    Object.assign(globalThis, {
        Audio: TestAudio,
        HTMLMediaElement: { HAVE_FUTURE_DATA: 3, HAVE_ENOUGH_DATA: 4 },
        MediaStream: TestStream,
        MediaRecorder: TestRecorder,
    });
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    for (const source of sources.splice(0)) revokeBlobUrl(source);
});

/** Records a 0-1000ms clip through the seek poll and the audible recording timer. */
const expectBrowserRecording = async (recorded: Promise<Blob>) => {
    const media = await createdAudio;
    await vi.advanceTimersByTimeAsync(100);
    expect(media.currentTime).toBe(0);
    expect(media.play).toHaveBeenCalled();
    let finished = false;
    void recorded.then(() => (finished = true));
    await vi.advanceTimersByTimeAsync(1099);
    expect(finished).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await (await recorded).text()).toBe('recorded audio');
};

it('keeps browser recording without an audio clip host', () => {
    const clip = AudioClip.fromFile(sourceFile(), 500, 2500, 1, false);
    expect(clip.extension).toBe('ogg');
    expect(clip.name).toBe('video.mkv_500.ogg');
    expect(captures).toHaveLength(0);
});

it('keeps browser recording for slowed playback even with a host', () => {
    const clip = AudioClip.fromFile(sourceFile(), 0, 1000, 1.5, false, undefined, hostFor());
    expect(clip.extension).toBe('ogg');
    expect(captures).toHaveLength(0);
});

it('keeps the converted-audio path when transcoded audio exists', () => {
    const file = sourceFile();
    const transcodedAudio = AudioClip.createTranscodedAudioSource({
        audio: capturedAudio(),
        required: true,
        complete: true,
    })!;
    sources.push(transcodedAudio.blobUrl!);
    const clip = AudioClip.fromFile({ ...file, transcodedAudio }, 0, 1000, 1, false, undefined, hostFor());
    expect(clip.extension).toBe('ogg');
    expect(captures).toHaveLength(0);
});

it('reports a lost file link instead of capturing', () => {
    const clip = AudioClip.fromFile(
        { name: 'video.mkv', blobUrl: 'blob:revoked' },
        0,
        1000,
        1,
        false,
        undefined,
        hostFor()
    );
    expect(clip.error).toBe(AudioErrorCode.fileLinkLost);
    expect(clip.extension).toBe('ogg');
    expect(captures).toHaveLength(0);
});

it('captures from the original file with an explicit audio track selection', async () => {
    const clip = AudioClip.fromFile(sourceFile({ audioTrackIndex: 2 }), 500, 2500, 1, false, undefined, hostFor());
    expect(clip.extension).toBe('webm');
    expect(clip.name).toBe('video.mkv_500.webm');
    expect(clip.start).toBe(500);
    expect(clip.error).toBeUndefined();
    const blob = await clip.blob();
    expect(new Uint8Array(await blob.arrayBuffer()).slice(webmHeader.length)).toEqual(new Uint8Array([1, 2, 3]));
    expect(probeAudioTracks).not.toHaveBeenCalled();
    expect(captures).toHaveLength(1);
    expect(captures[0]).toMatchObject({ fileName: 'video.mkv', trackIndex: 2, startMs: 500, endMs: 2500 });
    expect(captures[0].file).toBeInstanceOf(Blob);
    expect(await clip.blob()).toBe(blob);
    expect(captures).toHaveLength(1);
});

it('captures through the host from a card with a live file pointer', async () => {
    const clip = AudioClip.fromCard(cardFor(sourceFile({ audioTrackIndex: 1 })), 100, 200, false, hostFor())!;
    expect(clip.extension).toBe('webm');
    await clip.blob();
    expect(captures[0]).toMatchObject({ trackIndex: 1, startMs: 400, endMs: 1200 });
});

it('selects track zero when the file has a single audio track', async () => {
    vi.mocked(probeAudioTracks).mockResolvedValue([{ trackIndex: 0, codec: 'aac' }]);
    await AudioClip.fromFile(sourceFile(), 0, 1000, 1, false, undefined, hostFor()).blob();
    expect(captures[0].trackIndex).toBe(0);
});

it('falls back to browser recording when the track selection is ambiguous', async () => {
    vi.mocked(probeAudioTracks).mockResolvedValue([
        { trackIndex: 0, codec: 'aac' },
        { trackIndex: 1, codec: 'eac3' },
    ]);
    const clip = AudioClip.fromFile(sourceFile(), 0, 1000, 1, true, undefined, hostFor());
    await expectBrowserRecording(clip.blob());
    expect(captures).toHaveLength(0);
});

it('falls back to browser recording when track discovery fails', async () => {
    vi.mocked(probeAudioTracks).mockRejectedValue(new Error('Could not read captured source'));
    const clip = AudioClip.fromFile(sourceFile(), 0, 1000, 1, true, undefined, hostFor());
    await expectBrowserRecording(clip.blob());
    expect(captures).toHaveLength(0);
});

it('falls back to browser recording when the host capture fails', async () => {
    vi.mocked(probeAudioTracks).mockResolvedValue([{ trackIndex: 0, codec: 'aac' }]);
    const clip = AudioClip.fromFile(sourceFile(), 0, 1000, 1, true, undefined, hostFor(new Error('runtime failed')));
    await expectBrowserRecording(clip.blob());
    expect(captures).toHaveLength(1);
});

it('slices independently without sharing capture state', async () => {
    const clip = AudioClip.fromFile(sourceFile({ audioTrackIndex: 0 }), 0, 1000, 1, false, undefined, hostFor());
    const slice = clip.slice(200, 600);
    expect(slice.start).toBe(200);
    expect(slice.name).toBe('video.mkv_200.webm');
    expect(slice.isSliceable()).toBe(true);
    await clip.blob();
    await slice.blob();
    expect(captures).toHaveLength(2);
    expect(captures[1]).toMatchObject({ startMs: 200, endMs: 600 });
});

it('plays the captured clip through shared callbacks', async () => {
    vi.mocked(probeAudioTracks).mockResolvedValue([{ trackIndex: 0, codec: 'aac' }]);
    const clip = AudioClip.fromFile(sourceFile(), 0, 1000, 1, false, undefined, hostFor());
    const events: string[] = [];
    clip.onEvent('play', () => events.push('play'));
    clip.onEvent('pause', () => events.push('pause'));
    await clip.play();
    expect(events).toEqual(['play']);
    expect(clip.playing).toBe(true);
    expect(createdAudios).toHaveLength(1);
    const media = createdAudios[0];
    expect(media.src.startsWith('blob:')).toBe(true);
    expect(media.play).toHaveBeenCalled();
    expect(captures).toHaveLength(1);
    clip.stop();
    expect(clip.playing).toBe(false);
    expect(events.at(-1)).toBe('pause');
});

it('stops the captured clip when its duration elapses', async () => {
    vi.mocked(probeAudioTracks).mockResolvedValue([{ trackIndex: 0, codec: 'aac' }]);
    const clip = AudioClip.fromFile(sourceFile(), 0, 1000, 1, false, undefined, hostFor());
    const events: string[] = [];
    clip.onEvent('pause', () => events.push('pause'));
    await clip.play();
    await vi.advanceTimersByTimeAsync(1099);
    expect(clip.playing).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(clip.playing).toBe(false);
    expect(events).toEqual(['pause']);
});

it('toggles playback off on a second play call', async () => {
    vi.mocked(probeAudioTracks).mockResolvedValue([{ trackIndex: 0, codec: 'aac' }]);
    const clip = AudioClip.fromFile(sourceFile(), 0, 1000, 1, false, undefined, hostFor());
    await clip.play();
    expect(clip.playing).toBe(true);
    await clip.play();
    expect(clip.playing).toBe(false);
    expect(createdAudios).toHaveLength(1);
});

it('ignores a capture completed after playback was stopped', async () => {
    let resolveCapture!: (blob: Blob) => void;
    const host: AudioClipHost = {
        captureAudio: () =>
            new Promise((resolve) => {
                resolveCapture = resolve;
            }),
    };
    const clip = AudioClip.fromFile(sourceFile({ audioTrackIndex: 0 }), 0, 1000, 1, false, undefined, host);
    const events: string[] = [];
    clip.onEvent('play', () => events.push('play'));
    clip.onEvent('pause', () => events.push('pause'));
    const playing = clip.play();
    expect(clip.playing).toBe(true);
    await vi.advanceTimersByTimeAsync(100); // reach the pending host capture
    expect(resolveCapture).toBeDefined();
    clip.stop();
    expect(clip.playing).toBe(false);
    expect(events).toEqual(['play', 'pause']);
    resolveCapture(capturedAudio());
    await playing;
    expect(createdAudios).toHaveLength(1);
    expect(createdAudios[0].play).not.toHaveBeenCalled();
    expect(clip.playing).toBe(false);
});

it('plays the recorded fallback clip when capture fails', async () => {
    vi.mocked(probeAudioTracks).mockResolvedValue([{ trackIndex: 0, codec: 'aac' }]);
    const clip = AudioClip.fromFile(sourceFile(), 0, 1000, 1, true, undefined, hostFor(new Error('runtime failed')));
    const playing = clip.play();
    await vi.advanceTimersByTimeAsync(100); // fetch, capture failure, and the recording element's seek poll
    expect(createdAudios).toHaveLength(2);
    const recording = createdAudios[1];
    expect(recording.play).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1100); // the recording timer finalizes the fallback blob
    await playing;
    expect(clip.playing).toBe(true);
    const playback = createdAudios[0]; // the reserved element plays the recorded blob
    expect(playback.src.startsWith('blob:')).toBe(true);
    expect(playback.play).toHaveBeenCalled();
    clip.stop();
    expect(clip.playing).toBe(false);
});
