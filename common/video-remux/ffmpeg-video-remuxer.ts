import type { FfmpegSession } from '@project/ffmpeg/session';
import { openFfmpegMediaStream } from '@project/common/media-stream/ffmpeg-runtime';
import type {
    AcquiredFfmpegRuntime,
    OnDemandMediaStream,
    OnDemandMediaStreamOptions,
} from '@project/common/media-stream/ffmpeg-runtime';
import type { VideoRemuxGopOptions, VideoRemuxGopResult } from '@project/common/video-remux/video-remuxer';

/** Open a stateful, pull-based copy-only fMP4 video remux stream backed by FFmpeg WASM. */
export const openVideoRemuxTrack = ({
    acquireRuntime,
    ...options
}: OnDemandMediaStreamOptions & {
    readonly acquireRuntime: (signal: AbortSignal) => Promise<AcquiredFfmpegRuntime>;
}): Promise<OnDemandMediaStream> =>
    openFfmpegMediaStream({
        ...options,
        acquireRuntime,
        logCategory: 'video/remux',
        streamLabel: 'fMP4 video remux stream',
        open: (runtime, opts) => runtime.openVideoRemux(opts),
        read: (runtime, opts) => runtime.readVideoRemux(opts),
        seek: (runtime, opts) => runtime.seekVideoRemux(opts),
        close: (runtime, opts) => runtime.closeVideoRemux(opts),
    });

/**
 * Extract a standalone 1-GOP MP4 covering targetMs for screenshot capture.
 * Uses a short-lived FFmpeg session instead of the shared playback worker so screenshot extraction
 * never queues behind or disturbs the active playback stream's seek cursor.
 */
export const remuxVideoGopTrack = async ({
    file,
    trackIndex,
    targetMs,
    createSession,
    signal,
}: VideoRemuxGopOptions & {
    readonly createSession: (options: { readonly signal: AbortSignal }) => FfmpegSession;
}): Promise<VideoRemuxGopResult> => {
    signal.throwIfAborted();
    const session = createSession({ signal });
    const chunks: ArrayBuffer[] = [];
    try {
        const runtime = await session.load({ signal });
        signal.throwIfAborted();
        const info = await runtime.remuxVideoGop({
            input: file,
            trackIndex,
            targetSeconds: Math.max(0, targetMs) / 1000,
            signal,
            onChunk: (bytes) => {
                chunks.push(bytes);
            },
        });
        signal.throwIfAborted();
        return {
            blob: new Blob(chunks, { type: 'video/mp4' }),
            startMs: info.start * 1000,
        };
    } finally {
        session.dispose();
    }
};
