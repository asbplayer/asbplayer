import type { FfmpegSession } from '@project/ffmpeg';
import { FfmpegError } from '@project/ffmpeg/session';
import { ffmpegMetadata } from '@project/ffmpeg/metadata';
import { finalizeWebmAudio, webmOpusMimeType } from '@project/common/audio-transcode/webm-audio';
import { asbTrace } from '@project/common/util/log';
import type { AudioClipCaptureOptions } from '@project/common/audio-clip/audio-clip-host';

/** Only the website loads this implementation; shared UI imports the host interface instead. */
export const captureAudioClip = async ({
    file,
    fileName,
    trackIndex,
    startMs,
    endMs,
    createSession,
    signal,
}: AudioClipCaptureOptions & {
    createSession: (options: { signal: AbortSignal }) => FfmpegSession;
    signal: AbortSignal;
}): Promise<Blob> => {
    signal.throwIfAborted();
    const chunks: Blob[] = [];
    const startedAt = performance.now();
    const context: {
        sessionId?: string;
        fileName: string;
        inputBytes: number;
        trackIndex: number;
        startMs: number;
        endMs: number;
    } = {
        fileName,
        inputBytes: file.size,
        trackIndex,
        startMs,
        endMs,
    };
    let stage: 'creatingSession' | 'loadingDecoder' | 'capturing' | 'finalizing' = 'creatingSession';
    let outputBytes = 0;
    let session: FfmpegSession | undefined;
    try {
        session = createSession({ signal });
        context.sessionId = session.id;
        stage = 'loadingDecoder';
        asbTrace('audio/capture', 'Loading audio decoder', { ...context });
        const runtime = await session.load({ signal });
        signal.throwIfAborted();
        stage = 'capturing';
        asbTrace('audio/capture', 'Decoder ready; capturing audio clip', {
            ...context,
            runtimeVersion: ffmpegMetadata.runtimeVersion,
            ffmpegVersion: ffmpegMetadata.ffmpegVersion,
            runtimeArchiveSha256: ffmpegMetadata.runtimeArchive.sha256,
            elapsedMs: performance.now() - startedAt,
        });
        const duration = await runtime.captureAudio({
            input: file,
            trackIndex,
            startMs,
            endMs,
            signal,
            onChunk: (bytes) => {
                signal.throwIfAborted();
                chunks.push(new Blob([bytes], { type: webmOpusMimeType }));
                outputBytes += bytes.byteLength;
            },
        });
        signal.throwIfAborted();
        stage = 'finalizing';
        const blob = await finalizeWebmAudio(chunks, duration);
        signal.throwIfAborted();
        asbTrace('audio/capture', 'Audio capture completed', {
            ...context,
            outputBytes: blob.size,
            chunks: chunks.length,
            durationMs: duration * 1000,
            elapsedMs: performance.now() - startedAt,
        });
        return blob;
    } catch (error) {
        asbTrace('audio/capture', signal.aborted ? 'Audio capture cancelled' : 'Audio capture failed', {
            ...context,
            stage,
            outputBytes,
            chunks: chunks.length,
            errorCode: error instanceof FfmpegError ? error.code : undefined,
            elapsedMs: performance.now() - startedAt,
            ...(signal.aborted ? {} : { error }),
        });
        throw error;
    } finally {
        session?.dispose();
    }
};
