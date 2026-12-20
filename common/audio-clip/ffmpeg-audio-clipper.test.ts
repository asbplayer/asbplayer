/** @vitest-environment node */
import { expect, it, vi } from 'vitest';
import { captureAudioClip } from '@project/common/audio-clip/ffmpeg-audio-clipper';
import type { AudioClipCaptureOptions } from '@project/common/audio-clip/audio-clip-host';
import { createFfmpegSession } from '@project/ffmpeg/session';
import type { FfmpegWorker } from '@project/ffmpeg/session';
import { ffmpegMetadata } from '@project/ffmpeg/metadata';
import type { WorkerReply, WorkerRequest } from '@project/ffmpeg/protocol';
import { webmHeader } from '@project/common/audio-transcode/test-host';
import { readWebmAudioDuration } from '@project/common/audio-transcode/webm-audio';

// The worker is the native execution boundary; sessions and clip finalization remain real.
type CaptureHarness = { error?: string; autoComplete: boolean };

class CaptureTestWorker implements FfmpegWorker {
    readonly target = new EventTarget();
    active = true;
    input?: Blob;
    readonly requests: WorkerRequest[] = [];
    private pending?: WorkerRequest;
    readonly started: Promise<void>;
    private start!: () => void;

    constructor(private readonly harness: CaptureHarness) {
        this.started = new Promise((resolve) => {
            this.start = resolve;
        });
    }

    postMessage(request: WorkerRequest) {
        this.requests.push(request);
        this.pending = request;
        if (request.operation === 'captureAudio') {
            this.input = request.input;
            this.start();
            if (!this.harness.autoComplete) return;
        }
        queueMicrotask(() => this.complete());
    }

    complete() {
        const request = this.pending!;
        const diagnostics = { messages: [], omittedMessages: 0 };
        let reply: WorkerReply;
        if (request.operation === 'captureAudio') {
            const error = this.harness.error;
            if (!error) {
                this.chunk(webmHeader.slice().buffer);
                this.chunk(new Uint8Array([1, 2, 3]).buffer);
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
                    operations: ['inspect', 'transcodeAudio', 'captureAudio', 'extractSubtitles'],
                },
            };
        }
        this.target.dispatchEvent(new MessageEvent('message', { data: reply }));
    }

    chunk(chunk: ArrayBuffer) {
        const request = this.pending!;
        this.target.dispatchEvent(
            new MessageEvent('message', {
                data: { sessionId: request.sessionId, requestId: request.requestId, type: 'chunk', chunk },
            })
        );
    }

    terminate() {
        this.active = false;
    }
    addEventListener(type: 'message' | 'error' | 'messageerror', listener: (event: any) => void) {
        this.target.addEventListener(type, listener);
    }
    removeEventListener(type: 'message' | 'error' | 'messageerror', listener: (event: any) => void) {
        this.target.removeEventListener(type, listener);
    }
}

class CaptureTestHost {
    readonly workers: CaptureTestWorker[] = [];
    private readonly harness: CaptureHarness = { autoComplete: true };
    get autoComplete() {
        return this.harness.autoComplete;
    }
    set autoComplete(value: boolean) {
        this.harness.autoComplete = value;
    }
    get error() {
        return this.harness.error;
    }
    set error(value: string | undefined) {
        this.harness.error = value;
    }
    createSession = ({ signal }: { signal: AbortSignal }) =>
        createFfmpegSession({
            signal,
            onDiagnostics: () => {},
            workerFactory: () => {
                const worker = new CaptureTestWorker(this.harness);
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
    captureAudio = (options: AudioClipCaptureOptions) =>
        captureAudioClip({
            ...options,
            createSession: this.createSession,
            signal: options.signal ?? new AbortController().signal,
        });
}

const file = new File(['media'], 'video.mkv');
const capture = (host: CaptureTestHost, overrides: Partial<AudioClipCaptureOptions> = {}) =>
    host.captureAudio({
        file,
        fileName: 'video.mkv',
        trackIndex: 1,
        startMs: 500,
        endMs: 2500,
        ...overrides,
    });

it('captures the requested clip bounds and releases the worker', async () => {
    const host = new CaptureTestHost();
    const arrayBuffer = vi.spyOn(file, 'arrayBuffer');
    const result = await capture(host);
    expect(new Uint8Array(await result.arrayBuffer()).slice(webmHeader.length)).toEqual(new Uint8Array([1, 2, 3]));
    expect(result.type).toBe('audio/webm; codecs="opus"');
    expect(await readWebmAudioDuration(result)).toBe(2);
    expect(host.workers).toHaveLength(1);
    const request = host.workers[0].requests.find(({ operation }) => operation === 'captureAudio')!;
    expect(request).toMatchObject({ operation: 'captureAudio', trackIndex: 1, startMs: 500, endMs: 2500 });
    expect(host.workers[0].input).toBe(file);
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(host.workers[0].active).toBe(false);
    arrayBuffer.mockRestore();
});

it('does not create a session for an already cancelled capture', async () => {
    const host = new CaptureTestHost();
    const owner = new AbortController();
    owner.abort();
    await expect(capture(host, { signal: owner.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(host.workers).toHaveLength(0);
});

it('terminates a running capture on cancellation and permits a fresh capture', async () => {
    const host = new CaptureTestHost();
    host.autoComplete = false;
    const owner = new AbortController();
    const pending = capture(host, { signal: owner.signal });
    // The preparation boundary is async; wait for the worker to receive its first request.
    while (host.workers.length === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    await host.workers[0].started;
    owner.abort();
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });
    expect(host.workers).toHaveLength(1);
    expect(host.workers[0].active).toBe(false);
    host.autoComplete = true;
    expect((await capture(host)).size).toBe(webmHeader.length + 3);
    expect(host.workers).toHaveLength(2);
    expect(host.workers[1].active).toBe(false);
});

it('releases a failed capture and retries with a fresh session', async () => {
    const host = new CaptureTestHost();
    host.error = 'Unable to decode media';
    await expect(capture(host)).rejects.toThrow('Unable to decode media');
    expect(host.workers[0].active).toBe(false);
    host.error = undefined;
    expect((await capture(host)).size).toBe(webmHeader.length + 3);
    expect(host.workers).toHaveLength(2);
});
