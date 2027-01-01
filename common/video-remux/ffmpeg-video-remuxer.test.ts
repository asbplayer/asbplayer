/** @vitest-environment node */
import { expect, it, vi } from 'vitest';
import { createFfmpegSession } from '@project/ffmpeg/session';
import type { FfmpegWorker } from '@project/ffmpeg/session';
import { ffmpegMetadata } from '@project/ffmpeg/metadata';
import type { WorkerReply, WorkerRequest } from '@project/ffmpeg/protocol';
import { openVideoRemuxTrack, remuxVideoGopTrack } from '@project/common/video-remux/ffmpeg-video-remuxer';

const file = new File(['video-bytes'], 'sample.mkv');
const initBytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]);

class VideoTestWorker implements FfmpegWorker {
    readonly target = new EventTarget();
    active = true;
    input?: Blob;
    lastGopTargetSeconds?: number;
    readonly operations: WorkerRequest['operation'][] = [];

    constructor(private readonly state: { error?: string }) {}

    postMessage(request: WorkerRequest) {
        this.operations.push(request.operation);
        if (request.operation === 'openVideoRemux' || request.operation === 'remuxVideoGop') this.input = request.input;
        if (request.operation === 'remuxVideoGop') this.lastGopTargetSeconds = request.targetSeconds;
        queueMicrotask(() => this.complete(request));
    }

    complete(request: WorkerRequest) {
        if (!this.active) return;
        const diagnostics = { messages: [], omittedMessages: 0 };
        let reply: WorkerReply;
        if (request.operation === 'openVideoRemux') {
            const error = this.state.error;
            if (!error) this.chunk(request, initBytes.slice().buffer);
            reply = error
                ? { ...request, ok: false, error: { code: 'native', message: error }, diagnostics }
                : { ...request, ok: true, result: { handle: 2, duration: 12 }, diagnostics };
        } else if (request.operation === 'readVideoRemux') {
            this.chunk(request, new Uint8Array([9, 8, 7]).buffer);
            reply = { ...request, ok: true, result: { start: 0, end: 2, eof: true }, diagnostics };
        } else if (request.operation === 'seekVideoRemux' || request.operation === 'closeVideoRemux') {
            reply = { ...request, ok: true, result: null, diagnostics };
        } else if (request.operation === 'remuxVideoGop') {
            const error = this.state.error;
            if (!error) {
                this.chunk(request, initBytes.slice().buffer);
                this.chunk(request, new Uint8Array([4, 5]).buffer);
            }
            reply = error
                ? { ...request, ok: false, error: { code: 'native', message: error }, diagnostics }
                : { ...request, ok: true, result: { start: 4.0, end: 6.0 }, diagnostics };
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
                    operations: ['inspect', 'streamAudio', 'clipAudio', 'remuxVideo', 'extractSubtitles'],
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

const createTestHost = () => {
    const state: { error?: string } = {};
    const workers: VideoTestWorker[] = [];
    const createSession = ({ signal }: { signal?: AbortSignal } = {}) =>
        createFfmpegSession({
            signal,
            onDiagnostics: () => {},
            workerFactory: () => {
                const worker = new VideoTestWorker(state);
                workers.push(worker);
                return worker;
            },
            prepareAssets: async () => ({
                workerURL: 'blob:worker',
                coreURL: 'blob:core',
                wasmURL: 'blob:wasm',
                dispose() {},
            }),
        });
    const acquireRuntime = async (signal: AbortSignal) => {
        const session = createSession();
        try {
            const runtime = await session.load({ signal });
            return { sessionId: session.id, runtime, release: () => session.dispose() };
        } catch (error) {
            session.dispose();
            throw error;
        }
    };
    return { state, workers, createSession, acquireRuntime };
};

const flushMicrotasks = async (turns = 6) => {
    for (let i = 0; i < turns; ++i) await Promise.resolve();
};

it('opens an on-demand video remux stream, reads chunks, seeks, and closes before terminating', async () => {
    const host = createTestHost();
    const arrayBuffer = vi.spyOn(file, 'arrayBuffer');
    const stream = await openVideoRemuxTrack({
        file,
        trackIndex: 0,
        acquireRuntime: host.acquireRuntime,
        signal: new AbortController().signal,
    });
    expect(stream.durationMs).toBe(12_000);
    expect(new Uint8Array(stream.initSegment)).toEqual(initBytes);
    expect(host.workers[0].input).toBe(file);
    expect(arrayBuffer).not.toHaveBeenCalled();

    const chunk = await stream.readChunk();
    expect(chunk.endMs).toBe(2_000);
    expect(chunk.eof).toBe(true);
    expect(new Uint8Array(chunk.data)).toEqual(new Uint8Array([9, 8, 7]));

    await expect(stream.seek(4_000)).resolves.toBeUndefined();
    stream.dispose();
    await flushMicrotasks();
    expect(host.workers[0].operations).toContain('closeVideoRemux');
    expect(host.workers[0].active).toBe(false);
    arrayBuffer.mockRestore();
});

it('extracts a standalone 1-GOP MP4, clamps negative targetMs, and disposes its session', async () => {
    const host = createTestHost();
    const result = await remuxVideoGopTrack({
        file,
        trackIndex: 0,
        targetMs: -250,
        createSession: host.createSession,
        signal: new AbortController().signal,
    });
    expect(result.startMs).toBe(4_000);
    expect(result.blob.type).toBe('video/mp4');
    expect(new Uint8Array(await result.blob.arrayBuffer())).toEqual(new Uint8Array([...initBytes, 4, 5]));
    expect(host.workers[0].lastGopTargetSeconds).toBe(0);
    expect(host.workers[0].active).toBe(false);
});

it('does not create a session when remuxVideoGopTrack is already aborted', async () => {
    const host = createTestHost();
    const controller = new AbortController();
    controller.abort();
    await expect(
        remuxVideoGopTrack({
            file,
            trackIndex: 0,
            targetMs: 4_500,
            createSession: host.createSession,
            signal: controller.signal,
        })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(host.workers).toHaveLength(0);
});
