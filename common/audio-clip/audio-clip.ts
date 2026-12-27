import { asbError } from '@project/common/log';
import { download } from '@project/common/util';
import Mp3Encoder from '@project/common/audio-clip/mp3-encoder';
import { normalizeOpusLoudness } from '@project/common/audio-clip/opus-loudness';

import type { AudioModel, CardModel, FileModel } from '@project/common/model';
import { AudioErrorCode } from '@project/common/model';
import { getFfmpegMediaSource } from '@project/common/media-stream/ffmpeg-media-source';
import { isActiveBlobUrl } from '@project/common/util/blob-url';
import { base64ToBlob, blobToBase64 } from '@project/common/util/base64';
import { isFirefox } from '@project/common/environment';

const maxPrefixLength = 24;

/** Recording input after format-specific source and track selection have been resolved. */
interface AudioSource {
    readonly name: string;
    readonly blobUrl: string;
    readonly trackId?: string;
}

const makeFileName = (prefix: string, start: number) => {
    return `${prefix.replaceAll(' ', '_').substring(0, Math.min(prefix.length, maxPrefixLength))}_${Math.floor(start)}`;
};

interface ExperimentalAudioElement extends HTMLAudioElement {
    audioTracks: any;
    captureStream?: () => MediaStream;
    mozCaptureStream?: () => MediaStream;
}

export type AudioClipEvent = 'play' | 'pause' | 'error';
type AudioClipEventCallbacks = { [name in AudioClipEvent]: (() => void)[] };

interface AudioData {
    name: string;
    extension: AudioModel['extension'];
    start: number;
    play: () => Promise<void>;
    stop: () => void;
    blob: () => Promise<Blob>;
    base64: () => Promise<string>;
    slice: (start: number, end: number) => AudioData;
    isSliceable: () => boolean;
    error?: AudioErrorCode;
    playing: boolean;
    onEvent: (name: AudioClipEvent, callback: () => void) => () => void;
}

const removeCallback = (callbacks: (() => void)[], callback: () => void) => {
    for (let i = callbacks.length - 1; i >= 0; --i) {
        if (callback === callbacks[i]) {
            callbacks.splice(i, 1);
            break;
        }
    }
};

const invokeCallbacks = (eventName: AudioClipEvent, callbacks: AudioClipEventCallbacks) => {
    for (const callback of callbacks[eventName]) {
        callback();
    }
};

const supportsCaptureStream = (): boolean => {
    if (typeof HTMLMediaElement === 'undefined') return false;
    const proto = HTMLMediaElement.prototype as ExperimentalAudioElement;
    return typeof proto.captureStream === 'function' || typeof proto.mozCaptureStream === 'function';
};

const findNativeRecorderFormat = (): { mimeType: string; extension: 'ogg' | 'webm' } | undefined => {
    if (!supportsCaptureStream()) return;
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return;
    const audioTypes: { [key: string]: 'ogg' | 'webm' } = {
        'audio/ogg;codecs=opus': 'ogg',
        'audio/webm;codecs=opus': 'webm',
    };
    const mimeType = Object.keys(audioTypes).find((type) => MediaRecorder.isTypeSupported(type));
    return mimeType ? { mimeType, extension: audioTypes[mimeType] } : undefined;
};

/**
 * Whether this browser can record audio from a local `<audio>` element via `captureStream` and
 * `MediaRecorder` Opus (true on Chrome/Firefox; false on Safari/iOS).
 */
export const supportsNativeAudioRecording = (): boolean => Boolean(findNativeRecorderFormat());

class Base64AudioData implements AudioData {
    private readonly _name: string;
    private readonly _start: number;
    private readonly _end: number;
    private readonly playbackRate: number;
    private readonly _base64: string;
    private readonly _extension: AudioModel['extension'];
    private readonly _error?: AudioErrorCode;
    private readonly _normalize: boolean;
    private readonly _callbacks: AudioClipEventCallbacks = { play: [], pause: [], error: [] };
    private playingAudio?: HTMLAudioElement;
    private stopAudioTimeout?: ReturnType<typeof setTimeout>;
    private cachedBlob?: Blob;
    private playRequest = 0;

    constructor(
        baseName: string,
        start: number,
        end: number,
        playbackRate: number,
        base64: string,
        extension: AudioModel['extension'],
        error: AudioErrorCode | undefined,
        normalize: boolean
    ) {
        this._name = makeFileName(baseName, start);
        this._start = start;
        this._end = end;
        this.playbackRate = playbackRate;
        this._base64 = base64;
        this._extension = extension;
        this._error = error;
        this._normalize = normalize && extension !== 'mp3' && error === undefined;
    }

    get name(): string {
        return this._name;
    }

    get extension(): AudioModel['extension'] {
        return this._extension;
    }

    get start(): number {
        return this._start;
    }

    async base64() {
        return this._normalize ? audioDataToBase64(this) : this._base64;
    }

    async blob() {
        return this._blob();
    }

    get playing() {
        return this.playingAudio !== undefined;
    }

    onEvent(event: AudioClipEvent, callback: () => void) {
        this._callbacks[event].push(callback);
        return () => {
            removeCallback(this._callbacks[event], callback);
        };
    }

    async play(): Promise<void> {
        if (this.playingAudio) {
            this.stop();
            invokeCallbacks('pause', this._callbacks);
            return;
        }

        const request = ++this.playRequest;
        const blob = await this._blob();
        if (request !== this.playRequest) return;
        const audio = new Audio();
        audio.src = URL.createObjectURL(blob);
        audio.preload = 'metadata';
        this.playingAudio = audio;

        await audio.play();
        invokeCallbacks('play', this._callbacks);

        this.stopAudioTimeout = setTimeout(
            () => {
                this.stopAudio(audio);
                this.playingAudio = undefined;
                this.stopAudioTimeout = undefined;
                invokeCallbacks('pause', this._callbacks);
            },
            (this._end - this._start) / this.playbackRate + 100
        );
    }

    stop() {
        ++this.playRequest;

        if (!this.playingAudio) {
            return;
        }

        this.stopAudio(this.playingAudio);
        clearTimeout(this.stopAudioTimeout);
        this.playingAudio = undefined;
        this.stopAudioTimeout = undefined;
        invokeCallbacks('pause', this._callbacks);
    }

    private stopAudio(audio: HTMLAudioElement) {
        audio.pause();
        const src = audio.src;
        audio.removeAttribute('src');
        audio.load();
        URL.revokeObjectURL(src);
    }

    async _blob() {
        if (!this.cachedBlob) {
            const blob = base64ToBlob(this._base64, `audio/${this.extension}`);
            this.cachedBlob = this._normalize ? await normalizeOpusLoudness(blob) : blob;
        }

        return this.cachedBlob;
    }

    slice(): AudioData {
        // Not supported
        return this;
    }

    isSliceable() {
        return false;
    }

    get error() {
        return this._error;
    }
}

class ClippingCancelledError extends Error {}

class AudioUnavailableError extends Error {}

/** Empty audio is omitted by exporters; other media failures still reject. */
const audioDataToBase64 = async (data: AudioData) => {
    try {
        return await blobToBase64(await data.blob());
    } catch (error) {
        if (error instanceof AudioUnavailableError) return '';
        throw error;
    }
};

class FileAudioClipper {
    private readonly _blobUrl: string;
    private readonly _start: number;
    private readonly _end: number;
    private readonly _recorderMimeType: string;
    private readonly _normalize: boolean;
    private readonly _trackId?: string;
    private _clippingAudioElement?: HTMLAudioElement;
    private _clippingAudioContext?: AudioContext;
    private _clippingAudibly?: boolean;
    private _clippingAudioReject?: (error: Error) => void;
    private _stopClippingTimeout?: ReturnType<typeof setTimeout>;
    private _playingAudioElement?: HTMLAudioElement;
    private _stopAudioTimeout?: ReturnType<typeof setTimeout>;
    private _blob?: Blob;
    private _blobPromise?: Promise<Blob>;
    private _callbacks: AudioClipEventCallbacks;

    constructor(
        blobUrl: string,
        start: number,
        end: number,
        recorderMimeType: string,
        callbacks: AudioClipEventCallbacks,
        normalize: boolean,
        trackId?: string
    ) {
        this._blobUrl = blobUrl;
        this._start = start;
        this._end = end;
        this._recorderMimeType = recorderMimeType;
        this._callbacks = callbacks;
        this._normalize = normalize;
        this._trackId = trackId;
    }

    latestBlobPromise(): Promise<Blob> | undefined {
        return this._blobPromise;
    }

    get isPlayingAudibly(): boolean {
        return (
            (this._clippingAudioElement !== undefined && this._clippingAudibly === true) ||
            this._playingAudioElement !== undefined
        );
    }

    get isRecordingSilently(): boolean {
        return this._clippingAudioElement !== undefined && this._clippingAudibly === false;
    }

    get finishedRecording(): boolean {
        return this._blob !== undefined;
    }

    async play() {
        if (this._end <= this._start) throw new Error('Requested audio clip has an empty range');
        if (this._playingAudioElement) {
            this._stopPlayingAudio();
            invokeCallbacks('pause', this._callbacks);
            return;
        }

        if (this._blob) {
            const audio = await this._audioElement(URL.createObjectURL(this._blob));
            audio.currentTime = 0;
            await audio.play();
            invokeCallbacks('play', this._callbacks);
            this._playingAudioElement = audio;
        } else {
            const audio = await this._audioElement(this._blobUrl, this._trackId);
            const ready = () => {
                audio.oncanplay = null;
                void audio.play();
                invokeCallbacks('play', this._callbacks);
            };
            audio.oncanplay = ready;
            this._playingAudioElement = audio;
            if (!audio.seeking && audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) ready();
        }

        this._stopAudioTimeout = setTimeout(
            () => {
                if (this._playingAudioElement !== undefined) {
                    this._stopAudio(this._playingAudioElement);
                    invokeCallbacks('pause', this._callbacks);
                    this._playingAudioElement = undefined;
                }

                this._stopAudioTimeout = undefined;
            },
            this._end - this._start + 100
        );
    }

    async clip(audible: boolean): Promise<Blob> {
        if (this._end <= this._start) throw new Error('Requested audio clip has an empty range');
        this._stopClippingAudio();
        this._clippingAudibly = audible;
        this._blobPromise = new Promise((resolve, reject) => {
            void (async () => {
                const audio = await this._audioElement(this._blobUrl, this._trackId);
                const ready = () => {
                    audio.oncanplay = null;

                    void (async () => {
                        if (!audible) {
                            // Direct audio to destination other than speakers
                            const audioContext = new AudioContext();
                            this._clippingAudioContext = audioContext;
                            const destination = audioContext.createMediaStreamDestination();
                            const source = audioContext.createMediaElementSource(audio);
                            source.connect(destination);
                        } else if (isFirefox) {
                            // In Firefox, captureStream() mutes the media element audio to speakers unless connected to AudioContext destination
                            const audioContext = new AudioContext();
                            this._clippingAudioContext = audioContext;
                            const source = audioContext.createMediaElementSource(audio);
                            source.connect(audioContext.destination);
                        }

                        await audio.play();

                        if (audible) {
                            invokeCallbacks('play', this._callbacks);
                        }

                        const stream = this._captureStream(audio);
                        const recorder = new MediaRecorder(stream, { mimeType: this._recorderMimeType });
                        const chunks: BlobPart[] = [];

                        recorder.ondataavailable = (e) => {
                            chunks.push(e.data);
                        };

                        let cancelled = false;
                        const stopRecorder = () => {
                            if (recorder.state !== 'inactive') recorder.stop();
                        };
                        recorder.onstop = async () => {
                            if (cancelled) return;
                            let blob = new Blob(chunks, { type: this._recorderMimeType });
                            // The local media file may reach EOF before the padded recording timer expires.
                            // Natural recorder completion is just as valid as a timed stop.
                            clearTimeout(this._stopClippingTimeout);
                            audio.onended = null;

                            if (this._normalize) {
                                // Still counts as recording, so that the original volume is never replayed
                                audio.pause();
                                blob = await normalizeOpusLoudness(blob);
                                if (cancelled) return;
                            }

                            this._stopAudio(audio);
                            void this._clippingAudioContext?.close();
                            this._clippingAudioContext = undefined;
                            this._clippingAudioElement = undefined;
                            this._stopClippingTimeout = undefined;
                            this._clippingAudioReject = undefined;
                            for (const track of stream.getAudioTracks()) track.stop();
                            this._blob = blob;
                            resolve(blob);
                        };

                        recorder.start();

                        this._clippingAudioReject = (error) => {
                            cancelled = true;
                            stopRecorder();
                            reject(error);
                        };
                        this._clippingAudioElement = audio;
                        audio.onended = stopRecorder;
                        this._stopClippingTimeout = setTimeout(stopRecorder, this._end - this._start + 100);
                    })().catch(reject);
                };
                audio.oncanplay = ready;
                if (!audio.seeking && audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) ready();
            })().catch(reject);
        });
        return this._blobPromise;
    }

    stop() {
        if (this._playingAudioElement) {
            this._stopPlayingAudio();
            invokeCallbacks('pause', this._callbacks);
        }

        if (this._clippingAudioElement) {
            this._stopClippingAudio();
            invokeCallbacks('pause', this._callbacks);
        }
    }

    private _stopClippingAudio() {
        if (!this._clippingAudioElement) {
            return;
        }

        this._stopAudio(this._clippingAudioElement);
        void this._clippingAudioContext?.close();
        this._clippingAudioContext = undefined;
        clearTimeout(this._stopClippingTimeout);
        this._clippingAudioReject?.(new ClippingCancelledError());
        this._clippingAudioElement = undefined;
        this._stopClippingTimeout = undefined;
        this._clippingAudioReject = undefined;
        this._blobPromise = undefined;
    }

    private _stopPlayingAudio() {
        if (!this._playingAudioElement) {
            return;
        }

        this._stopAudio(this._playingAudioElement);
        clearTimeout(this._stopAudioTimeout);
        this._playingAudioElement = undefined;
        this._stopAudioTimeout = undefined;
    }

    private _audioElement(blobUrl: string, trackId?: string): Promise<ExperimentalAudioElement> {
        const audio = new Audio() as ExperimentalAudioElement;
        audio.preload = 'auto';
        audio.src = blobUrl;

        return new Promise((resolve, reject) => {
            const t0 = Date.now();
            const interval = setInterval(() => {
                if (
                    (audio.seekable.length > 0 && audio.seekable.end(0) === audio.duration) ||
                    Date.now() - t0 >= 5_000
                ) {
                    if (trackId && audio.audioTracks && audio.audioTracks.length > 0) {
                        for (const t of audio.audioTracks) {
                            t.enabled = trackId === t.id;
                        }
                    }
                    audio.onerror = () => {
                        reject(audio.error?.message ?? 'Could not load audio');
                    };
                    audio.currentTime = this._start / 1000;
                    clearInterval(interval);
                    resolve(audio);
                }
            }, 100);
        });
    }

    private _stopAudio(audio: HTMLAudioElement) {
        audio.pause();
        const src = audio.src;
        audio.removeAttribute('src');
        audio.load();

        // A card owns its source URL; only revoke temporary playback URLs created by this clipper.
        if (src !== this._blobUrl) {
            URL.revokeObjectURL(src);
        }
    }

    private _captureStream(audio: ExperimentalAudioElement) {
        let stream: MediaStream | undefined;

        if (typeof audio.captureStream === 'function') {
            stream = audio.captureStream();
        }

        if (typeof audio.mozCaptureStream === 'function') {
            stream = audio.mozCaptureStream();
        }

        if (stream === undefined) {
            throw new Error('Unable to capture stream from audio');
        }

        const audioStream = new MediaStream();

        for (const track of stream.getVideoTracks()) {
            track.stop();
        }

        for (const track of stream.getAudioTracks()) {
            if (track.enabled) {
                audioStream.addTrack(track);
            }
        }

        return audioStream;
    }
}
class FileAudioData implements AudioData {
    private readonly _source: AudioSource;
    private readonly _name: string;
    private readonly _start: number;
    private readonly _end: number;
    private readonly _recordAudibly: boolean;
    private readonly _normalize: boolean;
    private readonly _extension: 'ogg' | 'webm';
    private readonly _recorderMimeType?: string;
    private _callbacks: AudioClipEventCallbacks;

    private _blobClipper?: FileAudioClipper;
    private _playClipper?: FileAudioClipper;

    constructor(source: AudioSource, start: number, end: number, recordAudibly: boolean, normalize: boolean) {
        start = Math.max(0, start);
        end = Math.max(start, end);
        const recorder = findNativeRecorderFormat();
        this._recorderMimeType = recorder?.mimeType;
        this._source = source;
        this._name = makeFileName(source.name, start);
        this._start = start;
        this._end = end;
        this._recordAudibly = recordAudibly;
        this._normalize = normalize;
        this._callbacks = { play: [], pause: [], error: [] };
        this._extension = recorder?.extension ?? 'webm';
        if (recorder) {
            this._blobClipper = new FileAudioClipper(
                source.blobUrl,
                start,
                end,
                recorder.mimeType,
                this._callbacks,
                normalize,
                source.trackId
            );
        }
    }

    get name(): string {
        return this._name;
    }

    get extension(): AudioModel['extension'] {
        return this._extension;
    }

    get start() {
        return this._start;
    }

    async base64() {
        return audioDataToBase64(this);
    }

    get playing() {
        return (this._blobClipper?.isPlayingAudibly ?? false) || (this._playClipper?.isPlayingAudibly ?? false);
    }

    onEvent(event: AudioClipEvent, callback: () => void) {
        this._callbacks[event].push(callback);
        return () => {
            removeCallback(this._callbacks[event], callback);
        };
    }

    async play() {
        if (this._end <= this._start) throw new Error('Requested audio clip has an empty range');
        if (!this._blobClipper || !this._recorderMimeType) {
            throw new AudioUnavailableError('Native audio recording is not supported in this browser');
        }
        if (this._blobClipper.isPlayingAudibly) {
            this._blobClipper.stop();
            invokeCallbacks('pause', this._callbacks);
        } else if (this._playClipper?.isPlayingAudibly) {
            this._playClipper.stop();
            invokeCallbacks('pause', this._callbacks);
        } else if (this._blobClipper.isRecordingSilently) {
            this._playClipper =
                this._playClipper ??
                new FileAudioClipper(
                    this._source.blobUrl,
                    this._start,
                    this._end,
                    this._recorderMimeType,
                    this._callbacks,
                    false,
                    this._source.trackId
                );
            void this._playClipper.play();
            invokeCallbacks('play', this._callbacks);
        } else if (this._blobClipper.finishedRecording) {
            void this._blobClipper.play();
            invokeCallbacks('play', this._callbacks);
            this._playClipper = undefined;
        } else {
            this._blobClipper
                .clip(true)
                .then(() => {
                    invokeCallbacks('pause', this._callbacks);
                })
                .catch((e) => {
                    if (!(e instanceof ClippingCancelledError)) {
                        asbError('audio-clip', e);
                    }
                });
            invokeCallbacks('play', this._callbacks);
        }
    }

    stop() {
        this._blobClipper?.stop();
        this._playClipper?.stop();
        invokeCallbacks('pause', this._callbacks);
    }

    async blob() {
        if (!this._blobClipper) {
            throw new AudioUnavailableError('Native audio recording is not supported in this browser');
        }
        return this._blobClipper.latestBlobPromise() ?? this._blobClipper.clip(this._recordAudibly);
    }

    slice(start: number, end: number) {
        return new FileAudioData(this._source, start, end, this._recordAudibly, this._normalize);
    }

    isSliceable() {
        return true;
    }

    get error() {
        if (this._source.blobUrl && !isActiveBlobUrl(this._source.blobUrl)) return AudioErrorCode.fileLinkLost;
        if (!this._recorderMimeType) return AudioErrorCode.captureFailed;
    }
}

type FfmpegAudioFile = FileModel & { readonly id: string; readonly ffmpegAudioTrackIndex: number };

const usesFfmpegAudio = (file: FileModel | undefined): file is FfmpegAudioFile =>
    file?.ffmpegAudioTrackIndex !== undefined && file.id !== undefined;

class FfmpegAudioClipData implements AudioData {
    private readonly _callbacks: AudioClipEventCallbacks = { play: [], pause: [], error: [] };
    private readonly _startMs: number;
    private readonly _endMs: number;
    private _clipBlobPromise?: Promise<Blob>;
    private _clipAbortController?: AbortController;
    private _playingClipAudio?: HTMLAudioElement;
    private _playRequest = 0;
    private _preparationError?: AudioErrorCode;

    constructor(
        private readonly _file: FfmpegAudioFile,
        startMs: number,
        endMs: number,
        private readonly _normalize: boolean
    ) {
        this._startMs = Math.max(0, startMs);
        this._endMs = Math.max(this._startMs, endMs);
    }

    get start() {
        return this._startMs;
    }

    get name() {
        return makeFileName(this._file.name, this._startMs);
    }

    get extension(): AudioModel['extension'] {
        return 'webm';
    }

    get playing() {
        return this._playingClipAudio !== undefined;
    }

    get error() {
        if (this._preparationError) return this._preparationError;
        return getFfmpegMediaSource(this._file.id) ? undefined : AudioErrorCode.fileLinkLost;
    }

    onEvent(event: AudioClipEvent, callback: () => void) {
        this._callbacks[event].push(callback);
        return () => removeCallback(this._callbacks[event], callback);
    }

    async play() {
        if (this._playingClipAudio) {
            this.stop();
            return;
        }
        const request = ++this._playRequest;
        let blob: Blob;
        try {
            blob = await this.blob();
        } catch (error) {
            if (error instanceof ClippingCancelledError && request !== this._playRequest) return;
            throw error;
        }
        if (request !== this._playRequest) return;
        const audio = new Audio();
        const url = URL.createObjectURL(blob);
        audio.src = url;
        audio.preload = 'auto';
        this._playingClipAudio = audio;
        const finish = () => {
            if (this._playingClipAudio !== audio) return;
            this._stopPlayingClip(audio);
            invokeCallbacks('pause', this._callbacks);
        };
        audio.onended = finish;
        audio.onerror = finish;
        try {
            await audio.play();
            if (request !== this._playRequest) {
                this._stopPlayingClip(audio);
                return;
            }
            invokeCallbacks('play', this._callbacks);
        } catch (error) {
            this._stopPlayingClip(audio);
            if (request !== this._playRequest) return;
            throw error;
        }
    }

    stop() {
        ++this._playRequest;
        this._clipAbortController?.abort();
        this._clipAbortController = undefined;
        if (this._playingClipAudio) {
            this._stopPlayingClip(this._playingClipAudio);
            invokeCallbacks('pause', this._callbacks);
        }
    }

    async blob() {
        if (!this._clipBlobPromise) {
            this._preparationError = undefined;
            const controller = new AbortController();
            this._clipAbortController = controller;
            const promise = this._extractOnDemandClip(controller.signal)
                .catch((error) => {
                    if (this._clipBlobPromise === promise) this._clipBlobPromise = undefined;
                    throw error;
                })
                .finally(() => {
                    if (this._clipAbortController === controller) this._clipAbortController = undefined;
                });
            this._clipBlobPromise = promise;
        }
        return this._clipBlobPromise;
    }

    async base64() {
        return audioDataToBase64(this);
    }

    slice(startMs: number, endMs: number) {
        return new FfmpegAudioClipData(this._file, startMs, endMs, this._normalize);
    }

    isSliceable() {
        return true;
    }

    private _stopPlayingClip(audio: HTMLAudioElement) {
        if (this._playingClipAudio === audio) this._playingClipAudio = undefined;
        audio.onended = null;
        audio.onerror = null;
        audio.pause();
        const src = audio.src;
        audio.removeAttribute('src');
        audio.load();
        if (src) URL.revokeObjectURL(src);
    }

    private async _extractOnDemandClip(signal: AbortSignal): Promise<Blob> {
        const source = getFfmpegMediaSource(this._file.id);
        if (!source) {
            this._preparationError = AudioErrorCode.fileLinkLost;
            invokeCallbacks('error', this._callbacks);
            throw new AudioUnavailableError('The source file is no longer available for audio clipping');
        }
        if (this._endMs <= this._startMs) throw new Error('Requested audio clip has an empty range');
        try {
            const clip = await source.clipAudio({
                file: source.file,
                trackIndex: this._file.ffmpegAudioTrackIndex,
                startMs: this._startMs,
                endMs: this._endMs,
                signal,
            });
            return this._normalize ? await normalizeOpusLoudness(clip) : clip;
        } catch (error) {
            if (signal.aborted) throw new ClippingCancelledError();
            this._preparationError = AudioErrorCode.captureFailed;
            invokeCallbacks('error', this._callbacks);
            throw error;
        }
    }
}

class Mp3AudioData implements AudioData {
    private readonly data: AudioData;
    private readonly workerFactory: () => Worker;
    private _blob?: Blob;

    constructor(data: AudioData, workerFactory: () => Worker) {
        this.data = data;
        this.workerFactory = workerFactory;
    }

    get name() {
        return this.data.name;
    }

    get extension(): AudioModel['extension'] {
        return 'mp3';
    }

    get start() {
        return this.data.start;
    }

    async base64() {
        return audioDataToBase64(this);
    }

    async play() {
        await this.data.play();
    }

    get playing() {
        return this.data.playing;
    }

    onEvent(name: AudioClipEvent, callback: () => void): () => void {
        return this.data.onEvent(name, callback);
    }

    stop() {
        this.data.stop();
    }

    async blob() {
        if (!this._blob) {
            this._blob = await Mp3Encoder.encode(await this.data.blob(), this.workerFactory);
        }

        return this._blob;
    }

    slice(start: number, end: number) {
        return new Mp3AudioData(this.data.slice(start, end), this.workerFactory);
    }

    isSliceable() {
        return this.data.isSliceable();
    }

    get error() {
        return this.data.error;
    }
}

class EncodedAudioData implements AudioData {
    private readonly _data: AudioData;
    private readonly _encoder: (blob: Blob, extension: string) => Promise<Blob>;
    private readonly _extension: string;
    private _blob?: Blob;

    constructor(data: AudioData, encoder: (blob: Blob, extension: string) => Promise<Blob>, extension: string) {
        this._data = data;
        this._encoder = encoder;
        this._extension = extension;
    }

    get name() {
        return this._data.name;
    }

    get extension(): AudioModel['extension'] {
        return 'mp3';
    }

    get start() {
        return this._data.start;
    }

    async base64() {
        return audioDataToBase64(this);
    }

    async play() {
        await this._data.play();
    }

    get playing() {
        return this._data.playing;
    }

    onEvent(name: AudioClipEvent, callback: () => void): () => void {
        return this._data.onEvent(name, callback);
    }

    stop() {
        this._data.stop();
    }

    async blob() {
        if (this._blob === undefined) {
            this._blob = await this._encoder(await this._data.blob(), this._data.extension);
        }

        return this._blob;
    }

    slice(start: number, end: number) {
        return new EncodedAudioData(this._data.slice(start, end), this._encoder, this._extension);
    }

    isSliceable() {
        return this._data.isSliceable();
    }

    get error() {
        return this._data.error;
    }
}

export default class AudioClip {
    private readonly data: AudioData;

    constructor(data: AudioData) {
        this.data = data;
    }

    static fromCard(
        card: CardModel,
        paddingStart: number,
        paddingEnd: number,
        recordAudibly: boolean,
        normalizeAudio = false
    ) {
        const fileSourceAlive =
            !card.file?.audioUnavailable &&
            (usesFfmpegAudio(card.file)
                ? Boolean(getFfmpegMediaSource(card.file.id))
                : Boolean(card.file?.blobUrl && isActiveBlobUrl(card.file.blobUrl)));
        const preferFile = !card.audio || fileSourceAlive;

        if (card.file && preferFile) {
            if (card.file.audioUnavailable) return;
            return AudioClip.fromFile(
                card.file,
                Math.max(0, card.subtitle.start - paddingStart),
                card.subtitle.end + paddingEnd,
                recordAudibly,
                normalizeAudio
            );
        }

        if (card.audio) {
            const start = card.audio.start ?? card.subtitle.start;
            const end = card.audio.end ?? card.subtitle.end;

            return AudioClip.fromBase64(
                card.subtitleFileName,
                Math.max(0, start - (card.audio.paddingStart ?? 0)),
                end + (card.audio.paddingEnd ?? 0),
                card.audio.playbackRate ?? 1,
                card.audio.base64,
                card.audio.extension,
                card.audio.error,
                normalizeAudio
            );
        }

        return undefined;
    }

    static fromBase64(
        subtitleFileName: string,
        start: number,
        end: number,
        playbackRate: number,
        base64: string,
        extension: AudioModel['extension'],
        error: AudioErrorCode | undefined,
        normalizeAudio = false
    ) {
        return new AudioClip(
            new Base64AudioData(
                subtitleFileName.substring(0, subtitleFileName.lastIndexOf('.')),
                start,
                end,
                playbackRate,
                base64,
                extension,
                error,
                normalizeAudio
            )
        );
    }

    static fromFile(file: FileModel, start: number, end: number, recordAudibly: boolean, normalizeAudio = false) {
        return new AudioClip(
            usesFfmpegAudio(file)
                ? new FfmpegAudioClipData(file, start, end, normalizeAudio)
                : new FileAudioData(
                      { name: file.name, blobUrl: file.blobUrl, trackId: file.audioTrack },
                      start,
                      end,
                      recordAudibly,
                      normalizeAudio
                  )
        );
    }

    get start() {
        return this.data.start;
    }

    get name() {
        return this.data.name + '.' + this.data.extension;
    }

    get extension() {
        return this.data.extension;
    }

    async play() {
        await this.data.play();
    }

    get playing() {
        return this.data.playing;
    }

    onEvent(name: AudioClipEvent, callback: () => void) {
        return this.data.onEvent(name, callback);
    }

    stop() {
        this.data.stop();
    }

    async base64() {
        return this.data.base64();
    }

    async blob() {
        return this.data.blob();
    }

    async download() {
        const blob = await this.data.blob();
        download(blob, this.name);
    }

    toMp3(mp3WorkerFactory: () => Worker) {
        if (this.data instanceof Mp3AudioData) {
            return this;
        }

        if (this.data.extension === 'mp3') {
            return this;
        }

        return new AudioClip(new Mp3AudioData(this.data, mp3WorkerFactory));
    }

    toEncoded(encoder: (blob: Blob, extension: string) => Promise<Blob>, extension: string) {
        return new AudioClip(new EncodedAudioData(this.data, encoder, extension));
    }

    slice(start: number, end: number) {
        return new AudioClip(this.data.slice(start, end));
    }

    isSliceable() {
        return this.data.isSliceable();
    }

    get error() {
        return this.data.error;
    }

    get errorLocKey() {
        if (this.data.error === undefined) {
            return undefined;
        }

        switch (this.data.error) {
            case AudioErrorCode.drmProtected:
                return 'audioCaptureFailed.message';
            case AudioErrorCode.fileLinkLost:
                return 'ankiDialog.audioFileLinkLost';
            case AudioErrorCode.captureFailed:
                return 'ankiDialog.audioCaptureFailed';
        }
    }
}

/**
 * The card's serialized audio model. Returns the already-serialized model if it exists, otherwise
 * extracts a new one. Extraction failures return empty base64 with the error set.
 */
export const audioModelFromCard = async (
    card: CardModel,
    {
        paddingStart,
        paddingEnd,
        recordAudibly,
        normalizeAudio,
        mp3WorkerFactory,
    }: {
        paddingStart: number;
        paddingEnd: number;
        recordAudibly: boolean;
        normalizeAudio?: boolean;
        mp3WorkerFactory?: () => Worker;
    }
): Promise<AudioModel | undefined> => {
    if (card.audio !== undefined) {
        return card.audio;
    }

    const clip = AudioClip.fromCard(card, paddingStart, paddingEnd, recordAudibly, normalizeAudio);

    if (clip === undefined) {
        return undefined;
    }

    if (clip.error !== undefined) {
        return { base64: '', extension: 'webm', paddingStart, paddingEnd, error: clip.error };
    }

    const encoded = mp3WorkerFactory === undefined ? clip : clip.toMp3(mp3WorkerFactory);

    try {
        const base64 = await encoded.base64();
        if (clip.error !== undefined) {
            return { base64: '', extension: 'webm', paddingStart, paddingEnd, error: clip.error };
        }
        return {
            base64,
            extension: encoded.extension,
            paddingStart,
            paddingEnd,
            playbackRate: 1,
        };
    } catch {
        return {
            base64: '',
            extension: 'webm',
            paddingStart,
            paddingEnd,
            error: clip.error ?? AudioErrorCode.captureFailed,
        };
    }
};
