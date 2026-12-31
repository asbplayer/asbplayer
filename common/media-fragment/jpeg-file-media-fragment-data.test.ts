import { JpegFileMediaFragmentData } from '@project/common/media-fragment/jpeg-file-media-fragment-data';
import {
    CancelledMediaFragmentDataRenderingError,
    createVideoElement,
    disposeVideoElement,
} from '@project/common/media-fragment/media-fragment-base';
import { MediaFragmentErrorCode } from '@project/common/model';
import type { FileModel } from '@project/common/model';
import { registerFfmpegMediaSource } from '@project/common/media-stream/ffmpeg-media-source';
import { afterEach, expect, it, vi } from 'vitest';
import type { MockedFunction } from 'vitest';

vi.mock('@project/common/media-fragment/media-fragment-base', async () => {
    const actual: object = await vi.importActual('@project/common/media-fragment/media-fragment-base');
    return {
        ...actual,
        createVideoElement: vi.fn(),
        disposeVideoElement: vi.fn(),
    };
});

type Listener = (event: Event) => void;

class MockVideoElement {
    duration = 30;
    videoWidth = 320;
    videoHeight = 180;
    error?: { message?: string };
    seekedListenersWhenCurrentTimeSet = 0;
    errorListenersWhenCurrentTimeSet = 0;

    private _currentTime = 0;
    private _listeners = new Map<string, Set<Listener>>();

    get currentTime() {
        return this._currentTime;
    }

    set currentTime(value: number) {
        this.seekedListenersWhenCurrentTimeSet = this.listenerCount('seeked');
        this.errorListenersWhenCurrentTimeSet = this.listenerCount('error');
        this._currentTime = value;
    }

    addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        if (!this._listeners.has(type)) {
            this._listeners.set(type, new Set());
        }

        this._listeners.get(type)!.add(toListener(listener));
    }

    removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
        this._listeners.get(type)?.delete(toListener(listener));
    }

    dispatch(type: string) {
        const event = new Event(type);
        for (const listener of [...(this._listeners.get(type) ?? [])]) {
            listener(event);
        }
    }

    listenerCount(type: string) {
        return this._listeners.get(type)?.size ?? 0;
    }
}

const toListener = (listener: EventListenerOrEventListenerObject): Listener => {
    if (typeof listener === 'function') {
        return listener;
    }

    return (event) => listener.handleEvent(event);
};

const flushAsync = async () =>
    new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
    });

const file: FileModel = {
    name: 'sample.mp4',
    blobUrl: 'blob:sample',
};

const mediaFragmentDataUrl = 'data:image/jpeg;base64,dGVzdA==';

const mockCanvasCreation = () => {
    const ctx = {
        drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    const canvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => ctx),
        toDataURL: vi.fn(() => mediaFragmentDataUrl),
        toBlob: vi.fn(),
        remove: vi.fn(),
    } as unknown as HTMLCanvasElement;

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
        if (tagName.toLowerCase() === 'canvas') {
            return canvas;
        }

        return originalCreateElement(tagName);
    });
};

afterEach(() => {
    vi.restoreAllMocks();
});

it('retries rendering after createVideoElement failure', async () => {
    const createVideoElementMock = createVideoElement as MockedFunction<typeof createVideoElement>;
    const video = new MockVideoElement();

    createVideoElementMock.mockRejectedValueOnce(new Error('create video failed'));
    createVideoElementMock.mockResolvedValue(video as unknown as HTMLVideoElement);
    mockCanvasCreation();

    const data = new JpegFileMediaFragmentData(file, 2_000, 0, 0, false);

    await expect(data.dataUrl()).rejects.toThrow('create video failed');

    const retryPromise = data.dataUrl();
    await flushAsync();
    video.dispatch('seeked');

    await expect(retryPromise).resolves.toEqual(mediaFragmentDataUrl);
    expect(createVideoElementMock).toHaveBeenCalledTimes(2);
});

it('cancels in-flight rendering on timestamp change and allows old instance retry', async () => {
    const createVideoElementMock = createVideoElement as MockedFunction<typeof createVideoElement>;
    const video = new MockVideoElement();

    createVideoElementMock.mockResolvedValue(video as unknown as HTMLVideoElement);
    mockCanvasCreation();

    const data = new JpegFileMediaFragmentData(file, 1_000, 0, 0, false);

    const inFlightPromise = data.dataUrl();
    await flushAsync();
    const updated = data.atTimestamp(2_000);

    expect(updated.timestamp).toEqual(2_000);
    await expect(inFlightPromise).rejects.toBeInstanceOf(CancelledMediaFragmentDataRenderingError);
    expect(video.listenerCount('seeked')).toEqual(0);
    expect(video.listenerCount('error')).toEqual(0);

    const retryPromise = data.dataUrl();
    await flushAsync();
    video.dispatch('seeked');

    await expect(retryPromise).resolves.toEqual(mediaFragmentDataUrl);
});

it('registers seek listeners before seeking and clears listeners after render settles', async () => {
    const createVideoElementMock = createVideoElement as MockedFunction<typeof createVideoElement>;
    const video = new MockVideoElement();

    createVideoElementMock.mockResolvedValue(video as unknown as HTMLVideoElement);
    mockCanvasCreation();

    const data = new JpegFileMediaFragmentData(file, 1_500, 0, 0, false);

    const renderPromise = data.dataUrl();
    await flushAsync();

    expect(video.seekedListenersWhenCurrentTimeSet).toBeGreaterThan(0);
    expect(video.errorListenersWhenCurrentTimeSet).toBeGreaterThan(0);

    video.dispatch('seeked');
    await expect(renderPromise).resolves.toEqual(mediaFragmentDataUrl);

    expect(video.listenerCount('seeked')).toEqual(0);
    expect(video.listenerCount('error')).toEqual(0);
    expect(video.listenerCount('loadedmetadata')).toEqual(0);
});

it('captures remuxed video screenshots via 1-GOP MP4 remux', async () => {
    const createVideoElementMock = createVideoElement as MockedFunction<typeof createVideoElement>;
    const tempVideo = new MockVideoElement();
    tempVideo.duration = 4;
    createVideoElementMock.mockResolvedValue(tempVideo as unknown as HTMLVideoElement);
    mockCanvasCreation();

    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:remux-gop');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const remuxVideoGop = vi.fn(async () => ({
        blob: new Blob(['mp4'], { type: 'video/mp4' }),
        startMs: 60_000,
    }));

    const sourceId = 'jpeg-remux-episode';
    const file = new File(['mkv'], 'episode.mkv');
    const remuxedFile: FileModel = {
        id: sourceId,
        name: file.name,
        blobUrl: 'blob:episode',
        ffmpegAudioTrackIndex: 0,
        ffmpegVideoTrackIndex: 2,
    };
    registerFfmpegMediaSource(sourceId, {
        file,
        clipAudio: vi.fn(),
        remuxVideoGop,
    });
    // 62.5s -> GOP starts at 60s -> seek tempVideo to 2.5s
    const shot = new JpegFileMediaFragmentData(remuxedFile, 12_000, 0, 0, false).atTimestamp(62_500);
    expect(shot.error).toBeUndefined();
    const renderPromise = shot.dataUrl();
    await flushAsync();
    await flushAsync();
    expect(remuxVideoGop).toHaveBeenCalledWith(expect.objectContaining({ file, trackIndex: 2, targetMs: 62_500 }));
    expect(tempVideo.currentTime).toBeCloseTo(2.5, 4);
    tempVideo.dispatch('seeked');
    await expect(renderPromise).resolves.toEqual(mediaFragmentDataUrl);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:remux-gop');

    const lostShot = new JpegFileMediaFragmentData({ ...remuxedFile, id: 'jpeg-remux-missing' }, 12_000, 0, 0, false);
    expect(lostShot.error).toBe(MediaFragmentErrorCode.fileLinkLost);
});

it('cancels and disposes in-flight remux renders', async () => {
    const createVideoElementMock = createVideoElement as MockedFunction<typeof createVideoElement>;
    const disposeVideoElementMock = disposeVideoElement as MockedFunction<typeof disposeVideoElement>;
    mockCanvasCreation();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:remux-cancel');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    let resolveTempVideo!: (video: HTMLVideoElement) => void;
    createVideoElementMock.mockImplementation(
        () =>
            new Promise((resolve) => {
                resolveTempVideo = resolve;
            })
    );
    const signals: AbortSignal[] = [];
    const remuxVideoGop = vi.fn(async ({ signal }: { signal: AbortSignal }) => {
        signals.push(signal);
        return { blob: new Blob(['mp4'], { type: 'video/mp4' }), startMs: 10_000 };
    });

    const sourceId = 'jpeg-remux-cancel';
    const remuxedFile: FileModel = {
        id: sourceId,
        name: 'episode.mkv',
        blobUrl: 'blob:episode',
        ffmpegVideoTrackIndex: 0,
    };
    registerFfmpegMediaSource(sourceId, {
        file: new File(['mkv'], 'episode.mkv'),
        clipAudio: vi.fn(),
        remuxVideoGop,
    });
    const retimed = new JpegFileMediaFragmentData(remuxedFile, 12_050, 0, 0, false);
    const renderPromise = retimed.dataUrl();
    await flushAsync();
    expect(remuxVideoGop).toHaveBeenCalledTimes(1);

    // Cancel while createVideoElement is still pending -> rejects immediately and disposes late tempVideo.
    retimed.dispose();
    await expect(renderPromise).rejects.toBeInstanceOf(CancelledMediaFragmentDataRenderingError);
    expect(signals[0].aborted).toBe(true);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:remux-cancel');

    const lateTempVideo = new MockVideoElement() as unknown as HTMLVideoElement;
    resolveTempVideo(lateTempVideo);
    await flushAsync();
    expect(disposeVideoElementMock).toHaveBeenCalledWith(lateTempVideo);
});

it('cancels and cleans up temp video when remuxed screenshot is cancelled during seek', async () => {
    const createVideoElementMock = createVideoElement as MockedFunction<typeof createVideoElement>;
    const disposeVideoElementMock = disposeVideoElement as MockedFunction<typeof disposeVideoElement>;
    const tempVideo = new MockVideoElement();
    tempVideo.duration = 4;
    createVideoElementMock.mockResolvedValue(tempVideo as unknown as HTMLVideoElement);
    mockCanvasCreation();

    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:remux-seek-cancel');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const remuxVideoGop = vi.fn(async () => ({
        blob: new Blob(['mp4'], { type: 'video/mp4' }),
        startMs: 10_000,
    }));

    const sourceId = 'jpeg-remux-seek-cancel';
    const remuxedFile: FileModel = {
        id: sourceId,
        name: 'episode.mkv',
        blobUrl: 'blob:episode',
        ffmpegVideoTrackIndex: 0,
    };
    registerFfmpegMediaSource(sourceId, {
        file: new File(['mkv'], 'episode.mkv'),
        clipAudio: vi.fn(),
        remuxVideoGop,
    });

    const shot = new JpegFileMediaFragmentData(remuxedFile, 12_000, 0, 0, false);
    const renderPromise = shot.dataUrl();
    await flushAsync();
    await flushAsync();
    expect(tempVideo.currentTime).toBeCloseTo(2.0, 4);
    expect(tempVideo.listenerCount('seeked')).toBe(1);

    // Cancel while waiting for the temp video to finish seeking.
    shot.atTimestamp(14_000);
    await expect(renderPromise).rejects.toBeInstanceOf(CancelledMediaFragmentDataRenderingError);
    expect(tempVideo.listenerCount('seeked')).toBe(0);
    expect(tempVideo.listenerCount('error')).toBe(0);
    expect(disposeVideoElementMock).toHaveBeenCalledWith(tempVideo);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:remux-seek-cancel');
});
