import project from '@project/common/project';
import { supportsMediaSourceType } from '@project/common/media-stream/media-source-window';
import { webmOpusMimeType } from '@project/common/audio-transcode/webm-audio';
import type { AudioTranscodeHost } from '@project/common/audio-transcode';
import { clipAudioTrack, openAudioStreamTrack } from '@project/common/audio-transcode/ffmpeg-audio-transcoder';
import { createSharedPlaybackRuntimeAcquirer } from '@project/common/media-stream/ffmpeg-runtime';
import { extractSubtitleTracks } from '@project/common/embedded-subtitles/ffmpeg-subtitle-extractor';
import type { SubtitleHost } from '@project/common/embedded-subtitles/subtitle-source';
import type { VideoRemuxHost } from '@project/common/video-remux';
import { openVideoRemuxTrack, remuxVideoGopTrack } from '@project/common/video-remux/ffmpeg-video-remuxer';
import { createFfmpegObjectUrls, createFfmpegSession, ffmpegMetadata, unpackFfmpegRuntime } from '@project/ffmpeg';
import { prepareFfmpegRuntimeArchive } from '@project/client/src/services/ffmpeg-cache';
import { asbError, asbTrace, asbWarn } from '@project/common/util/log';

const createSession = ({ signal }: { signal?: AbortSignal } = {}) => {
    const runtimeArchive = {
        ...ffmpegMetadata.runtimeArchive,
        url: new URL(ffmpegMetadata.runtimeArchive.url, window.location.href).href,
    };
    const session = createFfmpegSession({
        signal,
        onDiagnostics: ({ messages, omittedMessages }, context) => {
            for (const { source, level, message, occurrences } of messages) {
                const logLevel = !context.failed && source === 'ffmpeg' ? 'trace' : level; // Individual packets can fail while conversion succeeds; retain that detail at trace.
                const log = logLevel === 'error' ? asbError : logLevel === 'warning' ? asbWarn : asbTrace;
                log('ffmpeg/native', message, { ...context, source, nativeLevel: level, occurrences });
            }
            if (omittedMessages > 0) {
                asbTrace('ffmpeg/native', 'Earlier native diagnostics omitted', { ...context, omittedMessages });
            }
        },
        workerFactory: (workerUrl) => {
            asbTrace('ffmpeg/session', 'Starting worker from verified runtime', {
                sessionId: session.id,
                runtimeVersion: ffmpegMetadata.runtimeVersion,
            });
            const worker = new Worker(workerUrl, { type: 'module', name: project.releases.ffmpeg.package });
            worker.addEventListener('error', (event) => {
                asbError('ffmpeg/session', 'Worker failed', {
                    sessionId: session.id,
                    message: event.message,
                    filename: event.filename,
                    lineno: event.lineno,
                    colno: event.colno,
                    error: event.error,
                });
            });
            worker.addEventListener('messageerror', () => {
                asbError('ffmpeg/session', 'Could not deserialize worker reply', { sessionId: session.id });
            });
            return worker;
        },
        prepareAssets: async (signal) => {
            const archive = await prepareFfmpegRuntimeArchive(
                runtimeArchive,
                typeof caches === 'undefined' ? undefined : caches,
                signal,
                fetch,
                session.id
            );
            const start = performance.now();
            const executables = await unpackFfmpegRuntime(archive, ffmpegMetadata.runtimeVersion);
            signal.throwIfAborted();
            asbTrace('ffmpeg/session', 'Unpacked runtime archive', {
                sessionId: session.id,
                elapsedMs: performance.now() - start,
            });
            // Execute the bytes we verified, including on uncontrolled pages or when storage is unavailable.
            return createFfmpegObjectUrls(executables);
        },
    });
    return session;
};

const acquireSharedPlaybackRuntime = createSharedPlaybackRuntimeAcquirer(() => createSession());

export const webAudioTranscodeHost: AudioTranscodeHost = {
    supportsAudioPlayback: () => supportsMediaSourceType(webmOpusMimeType),
    openAudioStream: (options) => openAudioStreamTrack({ ...options, acquireRuntime: acquireSharedPlaybackRuntime }),
    clipAudio: (options) => clipAudioTrack({ ...options, createSession }),
};

export const webVideoRemuxHost: VideoRemuxHost = {
    openVideoRemux: (options) => openVideoRemuxTrack({ ...options, acquireRuntime: acquireSharedPlaybackRuntime }),
    remuxVideoGop: (options) => remuxVideoGopTrack({ ...options, createSession }),
};

export const webSubtitleHost: SubtitleHost = {
    extractSubtitles: (options) => extractSubtitleTracks({ ...options, createSession }),
};
