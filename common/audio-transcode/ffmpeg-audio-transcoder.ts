import type { FfmpegSession } from '@project/ffmpeg/session';
import { openFfmpegMediaStream } from '@project/common/media-stream/ffmpeg-runtime';
import type { OnDemandMediaStream, OnDemandMediaStreamOptions } from '@project/common/media-stream/ffmpeg-runtime';
import { finalizeWebmAudio, webmOpusMimeType } from '@project/common/audio-transcode/webm-audio';
import type { AudioClipOptions } from '@project/common/audio-transcode';

/** Only the website loads this implementation; shared UI imports the host interface instead. */
export const openAudioStreamTrack = ({
    createSession,
    ...options
}: OnDemandMediaStreamOptions & {
    readonly createSession: () => FfmpegSession;
}): Promise<OnDemandMediaStream> =>
    openFfmpegMediaStream({
        ...options,
        acquireRuntime: async (signal) => {
            const session = createSession();
            try {
                const runtime = await session.load({ signal });
                return { sessionId: session.id, runtime, release: () => session.dispose() };
            } catch (error) {
                session.dispose();
                throw error;
            }
        },
        logCategory: 'audio/transcode',
        streamLabel: 'audio stream',
        open: (runtime, opts) => runtime.openAudioStream(opts),
        read: (runtime, opts) => runtime.readAudioStream(opts),
        seek: (runtime, opts) => runtime.seekAudioStream(opts),
        close: (runtime, opts) => runtime.closeAudioStream(opts),
    });

/**
 * Extracts a standalone WebM/Opus clip in its own short-lived FFmpeg session rather than reusing the
 * playback worker, keeping mining independent of playback's cursor/queue and lazy-loading on demand.
 */
export const clipAudioTrack = async ({
    file,
    trackIndex,
    startMs,
    endMs,
    createSession,
    signal,
}: AudioClipOptions & {
    readonly createSession: (options: { readonly signal: AbortSignal }) => FfmpegSession;
}): Promise<Blob> => {
    signal.throwIfAborted();
    const session = createSession({ signal });
    const chunks: Blob[] = [];
    const clampedStartMs = Math.max(0, startMs);
    try {
        const runtime = await session.load({ signal });
        signal.throwIfAborted();
        const durationSeconds = await runtime.clipAudio({
            input: file,
            trackIndex,
            startSeconds: clampedStartMs / 1000,
            endSeconds: Math.max(clampedStartMs + 1, endMs) / 1000,
            signal,
            onChunk: (bytes) => chunks.push(new Blob([bytes], { type: webmOpusMimeType })),
        });
        signal.throwIfAborted();
        return await finalizeWebmAudio(chunks, durationSeconds);
    } finally {
        session.dispose();
    }
};
