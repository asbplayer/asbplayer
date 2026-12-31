import { createFfmpegSession } from '@project/ffmpeg/session';
import type { FfmpegWorker } from '@project/ffmpeg/session';
import { ffmpegMetadata } from '@project/ffmpeg/metadata';
import type { WorkerReply, WorkerRequest } from '@project/ffmpeg/protocol';
import type { AudioClipOptions, AudioTranscodeHost } from '@project/common/audio-transcode';
import type { OnDemandMediaStreamOptions } from '@project/common/media-stream/ffmpeg-runtime';
import { clipAudioTrack, openAudioStreamTrack } from '@project/common/audio-transcode/ffmpeg-audio-transcoder';

export const webmHeader = new Uint8Array([
    0x1a, 0x45, 0xdf, 0xa3, 0x80, 0x18, 0x53, 0x80, 0x67, 0xff, 0x15, 0x49, 0xa9, 0x66, 0x92, 0x2a, 0xd7, 0xb1, 0x83,
    0x0f, 0x42, 0x40, 0x44, 0x89, 0x88, 0x40, 0x69, 0x00, 0, 0, 0, 0, 0,
]);

// A worker is the native execution boundary. Sessions and feature orchestration remain real.
class TestWorker implements FfmpegWorker {
    readonly target = new EventTarget();
    active = true;
    input?: Blob;
    readonly operations: WorkerRequest['operation'][] = [];

    constructor(private readonly host: TestHost) {}

    postMessage(request: WorkerRequest) {
        this.operations.push(request.operation);
        if (request.operation === 'openAudioStream' || request.operation === 'clipAudio') this.input = request.input;
        queueMicrotask(() => this.complete(request));
    }

    complete(request: WorkerRequest) {
        if (!this.active) return;
        const diagnostics = { messages: [], omittedMessages: 0 };
        let reply: WorkerReply;
        if (request.operation === 'openAudioStream') {
            const error = this.host.error;
            if (!error) this.chunk(request, webmHeader.slice().buffer);
            reply = error
                ? { ...request, ok: false, error: { code: 'native', message: error }, diagnostics }
                : { ...request, ok: true, result: { handle: 1, duration: 5 }, diagnostics };
        } else if (request.operation === 'readAudioStream') {
            this.chunk(request, new Uint8Array([1, 2, 3]).buffer);
            reply = { ...request, ok: true, result: { start: 0, end: 2, eof: true }, diagnostics };
        } else if (request.operation === 'seekAudioStream' || request.operation === 'closeAudioStream') {
            reply = { ...request, ok: true, result: null, diagnostics };
        } else if (request.operation === 'clipAudio') {
            const error = this.host.error;
            if (!error) {
                this.chunk(request, webmHeader.slice().buffer);
                this.chunk(request, new Uint8Array([1, 2, 3]).buffer);
            }
            reply = error
                ? { ...request, ok: false, error: { code: 'native', message: error }, diagnostics }
                : { ...request, ok: true, result: 2, diagnostics };
        } else {
            reply = {
                ...request,
                ok: true,
                diagnostics,
                result: {
                    ...ffmpegMetadata,
                    ffmpegConfiguration: '',
                    ffmpegLicense: '',
                    libraries: [],
                    linkedLibraries: [],
                    operations: ['inspect', 'streamAudio', 'clipAudio', 'remuxVideo'],
                },
            };
        }
        this.target.dispatchEvent(new MessageEvent('message', { data: reply }));
    }

    chunk(request: WorkerRequest, chunk: ArrayBuffer) {
        this.target.dispatchEvent(
            new MessageEvent('message', {
                data: { sessionId: request.sessionId, requestId: request.requestId, type: 'chunk', chunk },
            })
        );
    }

    terminate() {
        this.active = false;
    }
    addEventListener(type: 'message' | 'error' | 'messageerror', listener: EventListener) {
        this.target.addEventListener(type, listener);
    }
    removeEventListener(type: 'message' | 'error' | 'messageerror', listener: EventListener) {
        this.target.removeEventListener(type, listener);
    }
}

export class TestHost implements AudioTranscodeHost {
    supportsAudioPlayback = () => true;
    error?: string;
    readonly workers: TestWorker[] = [];
    acquireRuntime = async (signal: AbortSignal) => {
        const session = this.createSession();
        try {
            const runtime = await session.load({ signal });
            return { sessionId: session.id, runtime, release: () => session.dispose() };
        } catch (error) {
            session.dispose();
            throw error;
        }
    };
    openAudioStream = (options: OnDemandMediaStreamOptions) =>
        openAudioStreamTrack({ ...options, acquireRuntime: this.acquireRuntime });
    clipAudio = (options: AudioClipOptions) => clipAudioTrack({ ...options, createSession: this.createSession });
    createSession = ({ signal }: { signal?: AbortSignal } = {}) =>
        createFfmpegSession({
            signal,
            onDiagnostics: () => {},
            workerFactory: () => {
                const worker = new TestWorker(this);
                this.workers.push(worker);
                return worker;
            },
            prepareAssets: async () => ({
                workerURL: 'blob:worker',
                coreURL: 'blob:core',
                wasmURL: 'blob:wasm',
                dispose() {},
            }),
        });
}
