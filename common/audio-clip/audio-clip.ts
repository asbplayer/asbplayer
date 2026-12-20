import { asbError, asbWarn } from '@project/common/util/log';
import { download } from '@project/common/util';
import Mp3Encoder from '@project/common/audio-clip/mp3-encoder';

import type { AudioModel, CardModel, FileModel, TranscodedAudioModel, TranscodedAudioState } from '@project/common';
import { AudioErrorCode } from '@project/common/model';
import { snapshotMiningAudio } from '@project/common/audio-transcode/mining-audio';
import { createBlobUrl, isActiveBlobUrl } from '@project/common/util/blob-url';
import { base64ToBlob, blobToBase64 } from '@project/common/util/base64';
import { isFirefox } from '@project/common/environment';
import { probeAudioTracks } from '@project/common/media-probe';
import type { AudioClipHost } from '@project/common/audio-clip/audio-clip-host';

const maxPrefixLength = 24;

/** Recording input after format-specific source and track selection have been resolved. */
interface AudioSource {
    readonly name: string;
    readonly audio: string | Blob;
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
    sourceDurationMs?: () => Promise<number | undefined>;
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

function recorderConfiguration() {
    const AUDIO_TYPES: { [key: string]: 'ogg' | 'webm' } = {
        'audio/ogg;codecs=opus': 'ogg',
        'audio/webm;codecs=opus': 'webm',
    };
    const mimeType = Object.keys(AUDIO_TYPES).find((type) => MediaRecorder.isTypeSupported(type));
    if (mimeType === undefined) throw new Error('No supported audio recording format');
    return { mimeType, extension: AUDIO_TYPES[mimeType] };
}

class Base64AudioData implements AudioData {
    private readonly _name: string;
    private readonly _start: number;
    private readonly _end: number;
    private readonly playbackRate: number;
    private readonly _base64: string;
    private readonly _extension: AudioModel['extension'];
    private readonly _error?: AudioErrorCode;
    private readonly _callbacks: AudioClipEventCallbacks = { play: [], pause: [], error: [] };
    private playingAudio?: HTMLAudioElement;
    private stopAudioTimeout?: ReturnType<typeof setTimeout>;
    private cachedBlob?: Blob;

    constructor(
        baseName: string,
        start: number,
        end: number,
        playbackRate: number,
        base64: string,
        extension: AudioModel['extension'],
        error: AudioErrorCode | undefined
    ) {
        this._name = makeFileName(baseName, start);
        this._start = start;
        this._end = end;
        this.playbackRate = playbackRate;
        this._base64 = base64;
        this._extension = extension;
        this._error = error;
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
        return this._base64;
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

        const blob = await this._blob();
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
            this.cachedBlob = base64ToBlob(this._base64, `audio/${this.extension}`);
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
    private readonly _source: string | Blob;
    private readonly _start: number;
    private readonly _end: number;
    private readonly _playbackRate: number;
    private readonly _recorderMimeType: string;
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
        source: string | Blob,
        start: number,
        end: number,
        playbackRate: number,
        recorderMimeType: string,
        callbacks: AudioClipEventCallbacks,
        trackId?: string
    ) {
        this._source = source;
        this._start = start;
        this._end = end;
        this._playbackRate = playbackRate;
        this._recorderMimeType = recorderMimeType;
        this._callbacks = callbacks;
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
        if (this._end <= this._start) throw new Error('Requested audio is outside the converted portion');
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
            const audio = await this._audioElement(
                typeof this._source === 'string' ? this._source : URL.createObjectURL(this._source),
                this._trackId
            );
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
            (this._end - this._start) / this._playbackRate + 100
        );
    }

    async clip(audible: boolean): Promise<Blob> {
        if (this._end <= this._start) throw new Error('Requested audio is outside the converted portion');
        this._stopClippingAudio();
        this._clippingAudibly = audible;
        this._blobPromise = new Promise((resolve, reject) => {
            void (async () => {
                const audio = await this._audioElement(
                    typeof this._source === 'string' ? this._source : URL.createObjectURL(this._source),
                    this._trackId
                );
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
                        recorder.onstop = () => {
                            if (cancelled) return;
                            // A snapshot may reach EOF before our padded recording timer expires.
                            // Natural recorder completion is just as valid as a timed stop.
                            clearTimeout(this._stopClippingTimeout);
                            audio.onended = null;
                            this._stopAudio(audio);
                            void this._clippingAudioContext?.close();
                            this._clippingAudioContext = undefined;
                            this._clippingAudioElement = undefined;
                            this._stopClippingTimeout = undefined;
                            this._clippingAudioReject = undefined;
                            for (const track of stream.getAudioTracks()) track.stop();
                            this._blob = new Blob(chunks, { type: this._recorderMimeType });
                            resolve(this._blob);
                        };

                        recorder.start();

                        this._clippingAudioReject = (error) => {
                            cancelled = true;
                            stopRecorder();
                            reject(error);
                        };
                        this._clippingAudioElement = audio;
                        audio.onended = stopRecorder;
                        this._stopClippingTimeout = setTimeout(
                            stopRecorder,
                            (this._end - this._start) / this._playbackRate + 100
                        );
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
                    audio.playbackRate = this._playbackRate;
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
        if (src !== this._source) {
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
    private readonly _playbackRate: number;
    private readonly _recordAudibly: boolean;
    private readonly _extension: 'ogg' | 'webm';
    private readonly _recorderMimeType: string;
    private _callbacks: AudioClipEventCallbacks;

    private _blobClipper: FileAudioClipper;
    private _playClipper?: FileAudioClipper;

    constructor(
        source: AudioSource,
        start: number,
        end: number,
        playbackRate: number,
        recordAudibly: boolean,
        callbacks?: AudioClipEventCallbacks
    ) {
        start = Math.max(0, start);
        end = Math.max(start, end);
        const { mimeType: recorderMimeType, extension: recorderExtension } = recorderConfiguration();
        this._recorderMimeType = recorderMimeType;
        this._source = source;
        this._name = makeFileName(source.name, start);
        this._start = start;
        this._end = end;
        this._playbackRate = playbackRate;
        this._recordAudibly = recordAudibly;
        this._callbacks = callbacks ?? { play: [], pause: [], error: [] };
        this._extension = recorderExtension;
        this._blobClipper = new FileAudioClipper(
            source.audio,
            start,
            end,
            playbackRate,
            recorderMimeType,
            this._callbacks,
            source.trackId
        );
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
        return this._blobClipper.isPlayingAudibly || (this._playClipper?.isPlayingAudibly ?? false);
    }

    onEvent(event: AudioClipEvent, callback: () => void) {
        this._callbacks[event].push(callback);
        return () => {
            removeCallback(this._callbacks[event], callback);
        };
    }

    async play() {
        if (this._end <= this._start) throw new Error('Requested audio is outside the converted portion');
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
                    this._source.audio,
                    this._start,
                    this._end,
                    this._playbackRate,
                    this._recorderMimeType,
                    this._callbacks,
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
        this._blobClipper.stop();
        this._playClipper?.stop();
        invokeCallbacks('pause', this._callbacks);
    }

    async blob() {
        return this._blobClipper.latestBlobPromise() ?? this._blobClipper.clip(this._recordAudibly);
    }

    slice(start: number, end: number) {
        return new FileAudioData(this._source, start, end, this._playbackRate, this._recordAudibly);
    }

    isSliceable() {
        return true;
    }

    get error() {
        const audio = this._source.audio;
        if (typeof audio === 'string' && audio) {
            return isActiveBlobUrl(audio) ? undefined : AudioErrorCode.fileLinkLost;
        }

        return undefined;
    }
}

/**
 * Captures clips sample-accurately through the FFmpeg host when the runtime is available.
 * Preview playback hears the captured clip itself; browser recording remains the fallback
 * whenever a capture cannot produce audio.
 */
class FfmpegAudioData implements AudioData {
    private readonly _name: string;
    private readonly _start: number;
    private readonly _end: number;
    private readonly _file: FileModel;
    private readonly _host: AudioClipHost;
    private readonly _recordAudibly: boolean;
    private readonly _callbacks: AudioClipEventCallbacks;
    private _fallback?: FileAudioData;
    private _blobPromise?: Promise<Blob>;
    private _playAudio?: HTMLAudioElement;
    private _stopAudioTimeout?: ReturnType<typeof setTimeout>;

    constructor(
        file: FileModel,
        start: number,
        end: number,
        host: AudioClipHost,
        recordAudibly: boolean,
        callbacks?: AudioClipEventCallbacks
    ) {
        this._file = file;
        this._start = Math.max(0, start);
        this._end = Math.max(this._start, end);
        this._host = host;
        this._recordAudibly = recordAudibly;
        this._name = makeFileName(file.name, this._start);
        this._callbacks = callbacks ?? { play: [], pause: [], error: [] };
    }

    get name(): string {
        return this._name;
    }

    get extension(): AudioModel['extension'] {
        return 'webm';
    }

    get start() {
        return this._start;
    }

    get playing() {
        return this._playAudio !== undefined || (this._fallback?.playing ?? false);
    }

    onEvent(event: AudioClipEvent, callback: () => void) {
        this._callbacks[event].push(callback);
        return () => {
            removeCallback(this._callbacks[event], callback);
        };
    }

    async play() {
        if (this._playAudio) {
            this.stop();
            return;
        }
        const audio = new Audio();
        this._playAudio = audio;
        invokeCallbacks('play', this._callbacks);
        try {
            const blob = await this.blob();
            if (this._playAudio !== audio) return;
            audio.src = URL.createObjectURL(blob);
            await audio.play();
            if (this._playAudio !== audio) return;
            this._stopAudioTimeout = setTimeout(() => this.stop(), this._end - this._start + 100);
        } catch (error) {
            if (this._playAudio !== audio) return;
            this.stop();
            throw error;
        }
    }

    stop() {
        if (this._playAudio) {
            const audio = this._playAudio;
            this._playAudio = undefined;
            clearTimeout(this._stopAudioTimeout);
            this._stopAudioTimeout = undefined;
            audio.pause();
            const src = audio.src;
            audio.removeAttribute('src');
            audio.load();
            if (src) URL.revokeObjectURL(src);
            invokeCallbacks('pause', this._callbacks);
        }
        if (this._fallback?.playing) this._fallback.stop();
    }

    async blob(): Promise<Blob> {
        if (this._blobPromise === undefined) {
            this._blobPromise = this._capture()
                .catch(async (error) => {
                    asbWarn('audio-clip', 'FFmpeg audio capture failed; recording in the browser instead', error);
                    return this._fallbackData().blob();
                })
                .catch((error) => {
                    this._blobPromise = undefined;
                    throw error;
                });
        }
        return this._blobPromise;
    }

    async base64() {
        return audioDataToBase64(this);
    }

    slice(start: number, end: number) {
        return new FfmpegAudioData(this._file, start, end, this._host, this._recordAudibly);
    }

    isSliceable() {
        return true;
    }

    get error() {
        return isActiveBlobUrl(this._file.blobUrl) ? undefined : AudioErrorCode.fileLinkLost;
    }

    private async _capture(): Promise<Blob> {
        if (this._end <= this._start) throw new Error('Requested audio is outside the media timeline');
        const file = await (await fetch(this._file.blobUrl)).blob();
        const trackIndex = this._file.audioTrackIndex ?? (await this._resolveTrackIndex(file));
        return this._host.captureAudio({
            file,
            fileName: this._file.name,
            trackIndex,
            startMs: this._start,
            endMs: this._end,
        });
    }

    private async _resolveTrackIndex(file: Blob): Promise<number> {
        const tracks = await probeAudioTracks(file);
        if (tracks.length > 1) throw new Error('The audio track selection is ambiguous for FFmpeg capture');
        return 0;
    }

    private _fallbackData(): FileAudioData {
        return (this._fallback ??= new FileAudioData(
            { name: this._file.name, audio: this._file.blobUrl, trackId: this._file.audioTrack },
            this._start,
            this._end,
            1,
            this._recordAudibly,
            this._callbacks
        ));
    }
}

class TranscodedAudioData implements AudioData {
    private readonly _callbacks: AudioClipEventCallbacks = { play: [], pause: [], error: [] };
    private readonly _snapshot: () => ReturnType<typeof snapshotMiningAudio>;
    private _dataPromise?: Promise<FileAudioData>;
    private _data?: FileAudioData;
    private _playRequest = 0;
    private _preparationError?: AudioErrorCode;

    constructor(
        private readonly _name: string,
        private readonly _source: TranscodedAudioModel,
        readonly start: number,
        private readonly _end: number,
        private readonly _playbackRate: number,
        private readonly _recordAudibly: boolean,
        snapshot?: () => ReturnType<typeof snapshotMiningAudio>
    ) {
        let promise: ReturnType<typeof snapshotMiningAudio> | undefined;
        this._snapshot = snapshot ?? (() => (promise ??= this._readSnapshot()));
    }

    get name() {
        return makeFileName(this._name, this.start);
    }

    get extension() {
        return recorderConfiguration().extension;
    }

    get playing() {
        return this._data?.playing ?? false;
    }

    get error() {
        const source = this._source.blobUrl;
        if (this._preparationError !== undefined) return this._preparationError;
        if (source === undefined) return AudioErrorCode.captureFailed;
        return isActiveBlobUrl(source) ? undefined : AudioErrorCode.fileLinkLost;
    }

    onEvent(event: AudioClipEvent, callback: () => void) {
        this._callbacks[event].push(callback);
        return () => removeCallback(this._callbacks[event], callback);
    }

    async play() {
        const request = ++this._playRequest;
        const data = await this._audioData();
        if (request === this._playRequest) await data.play();
    }

    stop() {
        ++this._playRequest;
        this._data?.stop();
    }

    async blob() {
        return (await this._audioData()).blob();
    }

    async base64() {
        return audioDataToBase64(this);
    }

    slice(start: number, end: number) {
        return new TranscodedAudioData(
            this._name,
            this._source,
            Math.max(0, start),
            end,
            this._playbackRate,
            this._recordAudibly,
            this._snapshot
        );
    }

    isSliceable() {
        return true;
    }

    async sourceDurationMs() {
        return (await this._snapshot()).durationMs;
    }

    private async _readSnapshot() {
        const source = this._source;
        if (source.blobUrl === undefined) return { durationMs: 0 };
        const audio = await (await fetch(source.blobUrl)).blob();
        return snapshotMiningAudio({ audio, required: true, complete: source.complete });
    }

    private _audioData() {
        return (this._dataPromise ??= this._snapshot()
            .then(({ audio, durationMs }) => {
                const start = Math.min(durationMs, Math.max(0, this.start));
                const end = Math.max(start, Math.min(durationMs, this._end));
                if (audio === undefined || end <= start) {
                    throw new AudioUnavailableError('Requested audio is outside the converted portion');
                }
                return (this._data = new FileAudioData(
                    { name: this._name, audio },
                    start,
                    end,
                    this._playbackRate,
                    this._recordAudibly,
                    this._callbacks
                ));
            })
            .catch((error) => {
                this._preparationError = this.error ?? AudioErrorCode.captureFailed;
                invokeCallbacks('error', this._callbacks);
                throw error;
            }));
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

    async sourceDurationMs() {
        return this.data.sourceDurationMs?.();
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

    async sourceDurationMs() {
        return this._data.sourceDurationMs?.();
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

    /** Capture the immutable prefix now; parse and seal it only when an audio clip is used. */
    static createTranscodedAudioSource({
        audio,
        required,
        complete,
    }: TranscodedAudioState): FileModel['transcodedAudio'] {
        if (!required) return undefined;
        return { blobUrl: audio === undefined ? undefined : createBlobUrl(audio), complete };
    }

    static fromCard(
        card: CardModel,
        paddingStart: number,
        paddingEnd: number,
        recordAudibly: boolean,
        audioClipHost?: AudioClipHost
    ) {
        const preferFile =
            !card.audio || // No serialized audio - file is the only choice
            (card.file?.blobUrl && isActiveBlobUrl(card.file.blobUrl)); // File pointer is alive

        if (card.file && preferFile) {
            if (card.file.transcodedAudio !== undefined && card.file.transcodedAudio.blobUrl === undefined) return;
            return AudioClip.fromFile(
                card.file,
                Math.max(0, card.subtitle.start - paddingStart),
                card.subtitle.end + paddingEnd,
                card.file?.playbackRate ?? 1,
                recordAudibly,
                card.file?.audioTrack,
                audioClipHost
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
                card.audio.error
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
        error: AudioErrorCode | undefined
    ) {
        return new AudioClip(
            new Base64AudioData(
                subtitleFileName.substring(0, subtitleFileName.lastIndexOf('.')),
                start,
                end,
                playbackRate,
                base64,
                extension,
                error
            )
        );
    }

    static fromFile(
        file: FileModel,
        start: number,
        end: number,
        playbackRate: number,
        recordAudibly: boolean,
        trackId?: string,
        audioClipHost?: AudioClipHost
    ) {
        // Native capture needs the original file at normal speed; converted audio keeps its own path.
        if (
            audioClipHost !== undefined &&
            file.transcodedAudio === undefined &&
            playbackRate === 1 &&
            isActiveBlobUrl(file.blobUrl)
        ) {
            return new AudioClip(new FfmpegAudioData(file, start, end, audioClipHost, recordAudibly));
        }
        return new AudioClip(
            file.transcodedAudio === undefined
                ? new FileAudioData(
                      { name: file.name, audio: file.blobUrl, trackId },
                      start,
                      end,
                      playbackRate,
                      recordAudibly
                  )
                : new TranscodedAudioData(
                      file.name,
                      file.transcodedAudio,
                      Math.max(0, start),
                      end,
                      playbackRate,
                      recordAudibly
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

    async sourceDurationMs() {
        return this.data.sourceDurationMs?.();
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
        mp3WorkerFactory,
        audioClipHost,
    }: {
        paddingStart: number;
        paddingEnd: number;
        recordAudibly: boolean;
        mp3WorkerFactory?: () => Worker;
        audioClipHost?: AudioClipHost;
    }
): Promise<AudioModel | undefined> => {
    if (card.audio !== undefined) {
        return card.audio;
    }

    const clip = AudioClip.fromCard(card, paddingStart, paddingEnd, recordAudibly, audioClipHost);

    if (clip === undefined) {
        return undefined;
    }

    if (clip.error !== undefined) {
        return { base64: '', extension: 'webm', paddingStart, paddingEnd, error: clip.error };
    }

    const encoded = mp3WorkerFactory === undefined ? clip : clip.toMp3(mp3WorkerFactory);

    try {
        return {
            base64: await encoded.base64(),
            extension: encoded.extension,
            paddingStart,
            paddingEnd,
            playbackRate: card.file?.playbackRate ?? 1,
        };
    } catch {
        return { base64: '', extension: 'webm', paddingStart, paddingEnd, error: AudioErrorCode.captureFailed };
    }
};
