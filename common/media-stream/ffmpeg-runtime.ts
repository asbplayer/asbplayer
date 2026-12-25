import { FfmpegError } from '@project/ffmpeg/session';
import type { FfmpegRuntime, FfmpegSession } from '@project/ffmpeg/session';
import type { MediaStreamChunkInfo, MediaStreamInfo } from '@project/ffmpeg/protocol';
import { asbTrace } from '@project/common/util/log';

export interface AcquiredFfmpegRuntime {
    readonly sessionId: string;
    readonly runtime: FfmpegRuntime;
    release(): void;
}

export interface OnDemandMediaStreamOptions {
    readonly file: File;
    readonly trackIndex: number;
    readonly signal: AbortSignal;
}

export interface OnDemandMediaStreamChunk {
    readonly endMs: number;
    readonly eof: boolean;
    readonly data: ArrayBuffer;
}

export interface OnDemandMediaStream {
    readonly durationMs: number;
    readonly initSegment: ArrayBuffer;
    readChunk(): Promise<OnDemandMediaStreamChunk>;
    seek(targetMs: number): Promise<void>;
    dispose(): void;
}

const concatArrayBuffers = (buffers: readonly ArrayBuffer[]): ArrayBuffer => {
    if (!buffers.length) return new ArrayBuffer(0);
    if (buffers.length === 1) return buffers[0];
    const total = buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0);
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const buffer of buffers) {
        merged.set(new Uint8Array(buffer), offset);
        offset += buffer.byteLength;
    }
    return merged.buffer;
};

interface OpenFfmpegMediaStreamConfig extends OnDemandMediaStreamOptions {
    readonly acquireRuntime: (signal: AbortSignal) => Promise<AcquiredFfmpegRuntime>;
    readonly logCategory: string;
    readonly streamLabel: string;
    readonly open: (
        runtime: FfmpegRuntime,
        options: { input: File; trackIndex: number; signal: AbortSignal; onChunk: (chunk: ArrayBuffer) => void }
    ) => Promise<MediaStreamInfo>;
    readonly read: (
        runtime: FfmpegRuntime,
        options: { handle: number; signal: AbortSignal; onChunk: (chunk: ArrayBuffer) => void }
    ) => Promise<MediaStreamChunkInfo>;
    readonly seek: (
        runtime: FfmpegRuntime,
        options: { handle: number; targetSeconds: number; signal: AbortSignal }
    ) => Promise<void>;
    readonly close: (runtime: FfmpegRuntime, options: { handle: number }) => Promise<void>;
}

/** Shared lifecycle wrapper for stateful, pull-based FFmpeg WASM media streams (audio transcoding and video remuxing). */
export const openFfmpegMediaStream = async ({
    file,
    trackIndex,
    signal,
    acquireRuntime,
    logCategory,
    streamLabel,
    open,
    read,
    seek,
    close,
}: OpenFfmpegMediaStreamConfig): Promise<OnDemandMediaStream> => {
    signal.throwIfAborted();
    let acquired: AcquiredFfmpegRuntime | undefined;
    let openedHandle: number | undefined;
    try {
        acquired = await acquireRuntime(signal);
        signal.throwIfAborted();
        const initChunks: ArrayBuffer[] = [];
        const info = await open(acquired.runtime, {
            input: file,
            trackIndex,
            signal,
            onChunk: (chunk) => initChunks.push(chunk),
        });
        const { handle } = info;
        openedHandle = handle;
        signal.throwIfAborted();
        const durationMs = info.duration * 1000;
        asbTrace(logCategory, `Opened on-demand ${streamLabel}`, {
            sessionId: acquired.sessionId,
            fileName: file.name,
            trackIndex,
            durationMs,
        });

        const owner = new AbortController();
        let disposed = false;
        const { runtime, release } = acquired;
        const dispose = () => {
            if (disposed) return;
            disposed = true;
            owner.abort();
            void close(runtime, { handle })
                .catch(() => {})
                .finally(release);
        };
        return {
            durationMs,
            initSegment: concatArrayBuffers(initChunks),
            readChunk: async () => {
                if (disposed) throw new FfmpegError('disposed', `The ${streamLabel} was closed`);
                const chunks: ArrayBuffer[] = [];
                const chunkInfo = await read(runtime, {
                    handle,
                    signal: owner.signal,
                    onChunk: (chunk) => chunks.push(chunk),
                });
                return {
                    endMs: chunkInfo.end * 1000,
                    eof: chunkInfo.eof,
                    data: concatArrayBuffers(chunks),
                };
            },
            seek: async (targetMs: number) => {
                if (disposed) throw new FfmpegError('disposed', `The ${streamLabel} was closed`);
                await seek(runtime, { handle, targetSeconds: targetMs / 1000, signal: owner.signal });
            },
            dispose,
        };
    } catch (error) {
        if (acquired && openedHandle !== undefined) {
            void close(acquired.runtime, { handle: openedHandle })
                .catch(() => {})
                .finally(acquired.release);
        } else {
            acquired?.release();
        }
        throw error;
    }
};

/**
 * Creates a reference-counted runtime acquirer that shares one FFmpeg worker across
 * concurrent playback streams (video remux and audio transcode) and disposes it when all release.
 */
export const createSharedPlaybackRuntimeAcquirer = (createPlaybackSession: () => FfmpegSession) => {
    let sharedPlaybackSession: FfmpegSession | undefined;
    let sharedPlaybackRefs = 0;

    return async (signal: AbortSignal): Promise<AcquiredFfmpegRuntime> => {
        signal.throwIfAborted();
        if (
            !sharedPlaybackSession ||
            sharedPlaybackSession.state === 'failed' ||
            sharedPlaybackSession.state === 'disposed'
        ) {
            sharedPlaybackSession = createPlaybackSession();
            sharedPlaybackRefs = 0;
        }
        const session = sharedPlaybackSession;
        ++sharedPlaybackRefs;
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            if (sharedPlaybackSession !== session) return;
            --sharedPlaybackRefs;
            if (sharedPlaybackRefs <= 0) {
                sharedPlaybackRefs = 0;
                sharedPlaybackSession = undefined;
                session.dispose();
            }
        };
        try {
            const runtime = await session.load({ signal });
            return { sessionId: session.id, runtime, release };
        } catch (error) {
            release();
            throw error;
        }
    };
};
