import type { PreparedFfmpegAssets } from '@project/ffmpeg/assets';
import { ffmpegMetadata } from '@project/ffmpeg/metadata';
import {
    isMediaStreamChunkInfo,
    isMediaStreamInfo,
    isVideoRemuxGopInfo,
    isWorkerReply,
    mimeTypeForSubtitleFormat,
} from '@project/ffmpeg/protocol';
import type {
    ExtractedSubtitle,
    FfmpegErrorCode,
    FfmpegDiagnostics,
    FfmpegRuntimeInfo,
    MediaStreamChunkInfo,
    MediaStreamInfo,
    VideoRemuxGopInfo,
    WorkerReply,
    WorkerRequest,
    WorkerRequestBody,
} from '@project/ffmpeg/protocol';
import { v4 as uuidv4 } from 'uuid';

export type FfmpegWorker = {
    postMessage(message: WorkerRequest): void;
    terminate(): void;
    addEventListener(type: 'message' | 'error' | 'messageerror', listener: (event: any) => void): void;
    removeEventListener(type: 'message' | 'error' | 'messageerror', listener: (event: any) => void): void;
};

export class FfmpegError extends Error {
    constructor(
        readonly code: FfmpegErrorCode,
        message: string
    ) {
        super(message);
        this.name = 'FfmpegError';
    }
}

export type FfmpegRuntime = {
    /** Selects MP4 track IDs, MPEG-TS/M2TS elementary stream PIDs, or zero-based Matroska subtitle positions. */
    extractSubtitles(options: {
        input: Blob;
        trackKeys: readonly number[];
        signal?: AbortSignal;
        onChunk: (trackKey: number, chunk: ArrayBuffer) => void;
    }): Promise<ExtractedSubtitle[]>;
    /** Aborting inspection cancels only that inspection; use session.dispose() to stop the shared worker. */
    inspect(options?: { signal?: AbortSignal }): Promise<FfmpegRuntimeInfo>;
    /** Opens a pull-based WebM/Opus stream for `trackIndex` (zero-based position among audio tracks). */
    openAudioStream(options: {
        input: Blob;
        trackIndex: number;
        signal?: AbortSignal;
        onChunk: (chunk: ArrayBuffer) => void;
    }): Promise<MediaStreamInfo>;
    readAudioStream(options: {
        handle: number;
        signal?: AbortSignal;
        onChunk: (chunk: ArrayBuffer) => void;
    }): Promise<MediaStreamChunkInfo>;
    seekAudioStream(options: { handle: number; targetSeconds: number; signal?: AbortSignal }): Promise<void>;
    closeAudioStream(options: { handle: number }): Promise<void>;
    /** Extracts `[startSeconds, endSeconds]` from `trackIndex` (zero-based audio track) and returns duration in seconds. */
    clipAudio(options: {
        input: Blob;
        trackIndex: number;
        startSeconds: number;
        endSeconds: number;
        signal?: AbortSignal;
        onChunk: (chunk: ArrayBuffer) => void;
    }): Promise<number>;
    /** Opens a pull-based copy-only fMP4 video remux stream for `trackIndex` (zero-based playback video track). */
    openVideoRemux(options: {
        input: Blob;
        trackIndex: number;
        signal?: AbortSignal;
        onChunk: (chunk: ArrayBuffer) => void;
    }): Promise<MediaStreamInfo>;
    readVideoRemux(options: {
        handle: number;
        signal?: AbortSignal;
        onChunk: (chunk: ArrayBuffer) => void;
    }): Promise<MediaStreamChunkInfo>;
    seekVideoRemux(options: { handle: number; targetSeconds: number; signal?: AbortSignal }): Promise<void>;
    closeVideoRemux(options: { handle: number }): Promise<void>;
    /** Extracts a standalone zero-based 1-GOP MP4 covering `targetSeconds` and returns its source bounds in seconds. */
    remuxVideoGop(options: {
        input: Blob;
        trackIndex: number;
        targetSeconds: number;
        signal?: AbortSignal;
        onChunk: (chunk: ArrayBuffer) => void;
    }): Promise<VideoRemuxGopInfo>;
};

export type CreateFfmpegSessionOptions = {
    workerFactory: (workerURL: string) => FfmpegWorker;
    /** Aborting the owner's signal disposes the entire session, including downloads and running work. */
    signal?: AbortSignal;
    /** Provide verified executable URLs before starting the worker. The signal ends shared initialization. */
    prepareAssets: (signal: AbortSignal) => Promise<PreparedFfmpegAssets>;
    /** Delivered once with a completed request; exceptions do not affect its result. */
    onDiagnostics: (
        diagnostics: FfmpegDiagnostics,
        context: { sessionId: string; requestId: number; operation: WorkerRequest['operation']; failed: boolean }
    ) => void;
};

export type FfmpegSessionState = 'new' | 'loading' | 'ready' | 'failed' | 'disposed';

export type FfmpegSession = {
    readonly id: string;
    /** Aborting a load call cancels only that caller's wait; use dispose() to stop shared initialization. */
    load(options?: { signal?: AbortSignal }): Promise<FfmpegRuntime>;
    dispose(): void;
    readonly state: FfmpegSessionState;
};

type Pending = {
    resolve(value: unknown): void;
    reject(error: unknown): void;
    cleanup(): void;
    operation: WorkerRequestBody['operation'];
    onChunk?: (chunk: ArrayBuffer, trackKey?: number) => void;
};
type ChunkReply = Extract<WorkerReply, { type: 'chunk' }>;
type SessionRequest = WorkerRequestBody & { onChunk?: (chunk: ArrayBuffer, trackKey?: number) => void };
const abortError = () => new FfmpegError('aborted', 'The FFmpeg session was aborted');

type CloseStreamOperation = 'closeAudioStream' | 'closeVideoRemux';

const closeOpForOpenOperation = (operation: WorkerRequestBody['operation']): CloseStreamOperation | undefined => {
    if (operation === 'openAudioStream') return 'closeAudioStream';
    if (operation === 'openVideoRemux') return 'closeVideoRemux';
};

export const createFfmpegSession = ({
    workerFactory,
    signal: lifetimeSignal,
    prepareAssets,
    onDiagnostics,
}: CreateFfmpegSessionOptions): FfmpegSession => {
    const sessionId = uuidv4();
    const pending = new Map<number, Pending>();
    const abortedOpenCloseOpByRequestId = new Map<number, CloseStreamOperation>();
    const initializationController = new AbortController();
    let state: FfmpegSessionState = 'new';
    let worker: FfmpegWorker | undefined;
    let preparedAssets: PreparedFfmpegAssets | undefined;
    let loadPromise: Promise<FfmpegRuntime> | undefined;
    let requestId = 0;
    const isTerminal = () => state === 'disposed' || state === 'failed';

    const settleAll = (error: unknown) => {
        for (const request of pending.values()) {
            request.cleanup();
            request.reject(error);
        }
        pending.clear();
    };

    const removeListeners = () => {
        worker?.removeEventListener('message', onMessage);
        worker?.removeEventListener('error', onWorkerError);
        worker?.removeEventListener('messageerror', onWorkerError);
    };

    const terminate = (nextState: 'failed' | 'disposed', error: FfmpegError) => {
        if (isTerminal()) return;
        state = nextState;
        lifetimeSignal?.removeEventListener('abort', onLifetimeAbort);
        initializationController.abort(error);
        removeListeners();
        worker?.terminate();
        worker = undefined;
        abortedOpenCloseOpByRequestId.clear();
        settleAll(error);
        preparedAssets?.dispose();
        preparedAssets = undefined;
    };

    function onLifetimeAbort() {
        terminate('disposed', abortError());
    }

    function onWorkerError() {
        terminate(
            'failed',
            new FfmpegError(state === 'loading' ? 'initialization' : 'native', 'The FFmpeg worker failed')
        );
    }

    /** Delivers output chunks for a running conversion; a throwing callback rejects only that request. */
    function onChunkReply(reply: ChunkReply, pendingRequest: Pending) {
        if (!pendingRequest.onChunk) {
            terminate(
                'failed',
                new FfmpegError('protocol', `Unexpected FFmpeg ${reply.type} reply for a non-transcode request`)
            );
            return;
        }
        try {
            pendingRequest.onChunk(reply.chunk, reply.trackKey);
        } catch (error) {
            pending.delete(reply.requestId);
            const closeOp = closeOpForOpenOperation(pendingRequest.operation);
            if (closeOp) abortedOpenCloseOpByRequestId.set(reply.requestId, closeOp);
            pendingRequest.cleanup();
            pendingRequest.reject(error);
        }
    }

    function onMessage(event: MessageEvent<unknown>) {
        if (!isWorkerReply(event.data)) {
            terminate('failed', new FfmpegError('protocol', 'The FFmpeg worker sent a malformed reply'));
            return;
        }
        const reply = event.data;
        if (reply.sessionId !== sessionId || reply.requestId < 1 || reply.requestId > requestId) {
            terminate('failed', new FfmpegError('protocol', 'The FFmpeg worker sent an incompatible or stale reply'));
            return;
        }
        const pendingRequest = pending.get(reply.requestId);
        if (pendingRequest === undefined) {
            // If an open* request was aborted in flight and later succeeds, close the orphaned handle immediately.
            if (!('type' in reply)) {
                const closeOp = abortedOpenCloseOpByRequestId.get(reply.requestId);
                if (closeOp) {
                    abortedOpenCloseOpByRequestId.delete(reply.requestId);
                    if (reply.ok && isMediaStreamInfo(reply.result) && worker && !isTerminal()) {
                        try {
                            worker.postMessage({
                                sessionId,
                                requestId: ++requestId,
                                operation: closeOp,
                                handle: reply.result.handle,
                            });
                        } catch {
                            // Session teardown or worker failure will reclaim the handle.
                        }
                    }
                }
            }
            return;
        }

        if ('type' in reply) {
            onChunkReply(reply, pendingRequest);
            return;
        }
        pending.delete(reply.requestId);
        pendingRequest.cleanup();
        try {
            onDiagnostics(reply.diagnostics, {
                sessionId,
                requestId: reply.requestId,
                operation: pendingRequest.operation,
                failed: !reply.ok,
            });
        } catch {
            // Host logging must not change the operation's result.
        }
        if (reply.ok) pendingRequest.resolve(reply.result);
        else pendingRequest.reject(new FfmpegError(reply.error.code, reply.error.message));
    }

    const request = <T>(operation: SessionRequest, signal?: AbortSignal): Promise<T> => {
        if (worker === undefined || isTerminal()) {
            return Promise.reject(new FfmpegError('disposed', 'The FFmpeg session is not available'));
        }
        if (signal?.aborted) return Promise.reject(abortError());
        const id = ++requestId;
        // Chunk callbacks stay on the caller; only cloneable request data crosses the worker boundary.
        const message = { sessionId, requestId: id, ...operation };
        delete message.onChunk;
        return new Promise<T>((resolve, reject) => {
            const cancel = () => {
                if (!pending.has(id)) return;
                pending.delete(id);
                cleanup();
                const closeOp = closeOpForOpenOperation(operation.operation);
                if (closeOp) abortedOpenCloseOpByRequestId.set(id, closeOp);
                reject(abortError());
            };
            const cleanup = () => signal?.removeEventListener('abort', cancel);
            pending.set(id, {
                resolve: (value) => resolve(value as T),
                reject,
                cleanup,
                operation: operation.operation,
                onChunk: operation.onChunk,
            });
            signal?.addEventListener('abort', cancel, { once: true });
            if (signal?.aborted) cancel();
            if (!pending.has(id)) return;
            try {
                worker!.postMessage(message);
            } catch (error) {
                pending.delete(id);
                cleanup();
                reject(error);
            }
        });
    };

    const withSignal = <T>(
        signal: AbortSignal | undefined,
        operation: () => Promise<T>,
        errorOnAbort: () => unknown = abortError
    ): Promise<T> => {
        if (signal?.aborted) return Promise.reject(errorOnAbort());
        if (signal === undefined) return operation();
        return new Promise<T>((resolve, reject) => {
            const abort = () => {
                cleanup();
                const error = errorOnAbort();
                reject(error);
            };
            const cleanup = () => signal.removeEventListener('abort', abort);
            const settle = (callback: (value: T | PromiseLike<T>) => void, value: T) => {
                cleanup();
                callback(value);
            };
            const fail = (error: unknown) => {
                cleanup();
                reject(error);
            };
            signal.addEventListener('abort', abort, { once: true });
            try {
                operation().then((value) => settle(resolve, value), fail);
            } catch (error) {
                fail(error);
            }
        });
    };

    const requireReady = () => {
        if (state !== 'ready') throw new FfmpegError('disposed', 'The FFmpeg session is not ready');
    };

    const singleStreamChunkHandler =
        (label: string, onChunk: (chunk: ArrayBuffer) => void) => (chunk: ArrayBuffer, trackKey?: number) => {
            if (trackKey !== undefined) {
                throw new FfmpegError('protocol', `Unexpected subtitle chunk for ${label}`);
            }
            onChunk(chunk);
        };

    const runtime: FfmpegRuntime = {
        extractSubtitles: async ({ input, trackKeys, signal, onChunk }) => {
            requireReady();
            const uniqueTrackKeys = [...new Set(trackKeys)];
            if (uniqueTrackKeys.some((trackKey) => !Number.isSafeInteger(trackKey) || trackKey < 0)) {
                throw new FfmpegError('protocol', 'Invalid subtitle track index');
            }
            if (!uniqueTrackKeys.length) return [];
            const result = await request<ExtractedSubtitle[]>(
                {
                    operation: 'extractSubtitles',
                    input,
                    trackKeys: uniqueTrackKeys,
                    onChunk: (chunk, trackKey) => {
                        if (trackKey === undefined || !uniqueTrackKeys.includes(trackKey)) {
                            throw new FfmpegError('protocol', 'Unexpected subtitle output track');
                        }
                        onChunk(trackKey, chunk);
                    },
                },
                signal
            );
            if (
                !Array.isArray(result) ||
                result.length !== uniqueTrackKeys.length ||
                result.some((track) => {
                    if (!track || typeof track !== 'object' || !uniqueTrackKeys.includes(track.trackKey)) return true;
                    const expectedMimeType = mimeTypeForSubtitleFormat(track.extension);
                    return !expectedMimeType || track.mimeType !== expectedMimeType;
                }) ||
                new Set(result.map((track) => track.trackKey)).size !== uniqueTrackKeys.length
            ) {
                throw new FfmpegError('protocol', 'Incomplete subtitle extraction');
            }
            return result;
        },
        inspect: async ({ signal } = {}) => {
            requireReady();
            return request<FfmpegRuntimeInfo>({ operation: 'inspect' }, signal);
        },
        openAudioStream: async ({ input, trackIndex, signal, onChunk }) => {
            requireReady();
            const result = await request<unknown>(
                {
                    operation: 'openAudioStream',
                    input,
                    trackIndex,
                    onChunk: singleStreamChunkHandler('audio stream', onChunk),
                },
                signal
            );
            if (!isMediaStreamInfo(result)) throw new FfmpegError('protocol', 'Invalid audio stream open result');
            return result;
        },
        readAudioStream: async ({ handle, signal, onChunk }) => {
            requireReady();
            const result = await request<unknown>(
                {
                    operation: 'readAudioStream',
                    handle,
                    onChunk: singleStreamChunkHandler('audio stream', onChunk),
                },
                signal
            );
            if (!isMediaStreamChunkInfo(result)) throw new FfmpegError('protocol', 'Invalid audio stream chunk result');
            return result;
        },
        seekAudioStream: async ({ handle, targetSeconds, signal }) => {
            requireReady();
            await request<null>({ operation: 'seekAudioStream', handle, targetSeconds }, signal);
        },
        closeAudioStream: async ({ handle }) => {
            requireReady();
            await request<null>({ operation: 'closeAudioStream', handle });
        },
        clipAudio: async ({ input, trackIndex, startSeconds, endSeconds, signal, onChunk }) => {
            requireReady();
            const result = await request<unknown>(
                {
                    operation: 'clipAudio',
                    input,
                    trackIndex,
                    startSeconds,
                    endSeconds,
                    onChunk: singleStreamChunkHandler('audio clip', onChunk),
                },
                signal
            );
            if (typeof result !== 'number' || !Number.isFinite(result) || result <= 0) {
                throw new FfmpegError('protocol', 'Invalid audio clip result');
            }
            return result;
        },
        openVideoRemux: async ({ input, trackIndex, signal, onChunk }) => {
            requireReady();
            const result = await request<unknown>(
                {
                    operation: 'openVideoRemux',
                    input,
                    trackIndex,
                    onChunk: singleStreamChunkHandler('video remux', onChunk),
                },
                signal
            );
            if (!isMediaStreamInfo(result)) throw new FfmpegError('protocol', 'Invalid video remux open result');
            return result;
        },
        readVideoRemux: async ({ handle, signal, onChunk }) => {
            requireReady();
            const result = await request<unknown>(
                {
                    operation: 'readVideoRemux',
                    handle,
                    onChunk: singleStreamChunkHandler('video remux', onChunk),
                },
                signal
            );
            if (!isMediaStreamChunkInfo(result)) throw new FfmpegError('protocol', 'Invalid video remux chunk result');
            return result;
        },
        seekVideoRemux: async ({ handle, targetSeconds, signal }) => {
            requireReady();
            await request<null>({ operation: 'seekVideoRemux', handle, targetSeconds }, signal);
        },
        closeVideoRemux: async ({ handle }) => {
            requireReady();
            await request<null>({ operation: 'closeVideoRemux', handle });
        },
        remuxVideoGop: async ({ input, trackIndex, targetSeconds, signal, onChunk }) => {
            requireReady();
            const result = await request<unknown>(
                {
                    operation: 'remuxVideoGop',
                    input,
                    trackIndex,
                    targetSeconds,
                    onChunk: singleStreamChunkHandler('video GOP', onChunk),
                },
                signal
            );
            if (!isVideoRemuxGopInfo(result)) throw new FfmpegError('protocol', 'Invalid video GOP result');
            return result;
        },
    };

    const load = (options: { signal?: AbortSignal } = {}) => {
        if (isTerminal()) {
            return Promise.reject(new FfmpegError('disposed', 'The FFmpeg session is terminal; create a new session'));
        }
        if (loadPromise !== undefined) return withSignal(options.signal, () => loadPromise!);
        if (options.signal?.aborted) return Promise.reject(abortError());

        state = 'loading';
        loadPromise = (async () => {
            try {
                const assets = await withSignal(
                    initializationController.signal,
                    () =>
                        prepareAssets(initializationController.signal).then((prepared) => {
                            // Preparation may finish after disposal even if its host ignored the signal.
                            if (isTerminal()) {
                                prepared.dispose();
                                throw initializationController.signal.reason;
                            }
                            preparedAssets = prepared;
                            return prepared;
                        }),
                    () => initializationController.signal.reason
                );
                if (isTerminal()) {
                    throw new FfmpegError('disposed', 'The FFmpeg session ended during asset preparation');
                }

                worker = workerFactory(assets.workerURL);
                worker.addEventListener('message', onMessage);
                worker.addEventListener('error', onWorkerError);
                worker.addEventListener('messageerror', onWorkerError);
                const info = await request<FfmpegRuntimeInfo>({
                    operation: 'initialize',
                    coreURL: assets.coreURL,
                    wasmURL: assets.wasmURL,
                });
                if (isTerminal()) {
                    throw new FfmpegError('disposed', 'The FFmpeg session was disposed during initialization');
                }

                if (
                    info.runtimeVersion !== ffmpegMetadata.runtimeVersion ||
                    info.ffmpegVersion !== ffmpegMetadata.ffmpegVersion
                ) {
                    throw new FfmpegError('protocol', 'FFmpeg runtime identity does not match the selected build');
                }
                state = 'ready';
                return runtime;
            } catch (error) {
                if (isTerminal()) throw error;
                terminate(
                    'failed',
                    error instanceof FfmpegError
                        ? error
                        : new FfmpegError(
                              'initialization',
                              error instanceof Error ? error.message : 'Initialization failed'
                          )
                );
                throw error;
            }
        })();
        return withSignal(options.signal, () => loadPromise!);
    };

    lifetimeSignal?.addEventListener('abort', onLifetimeAbort, { once: true });
    if (lifetimeSignal?.aborted) onLifetimeAbort();

    return {
        id: sessionId,
        load,
        dispose: () => terminate('disposed', new FfmpegError('disposed', 'The FFmpeg session was disposed')),
        get state() {
            return state;
        },
    };
};
