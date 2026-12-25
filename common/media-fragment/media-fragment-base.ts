import { asbWarn } from '@project/common/util/log';
import type { FileModel } from '@project/common/model';
import { MediaFragmentErrorCode } from '@project/common/model';
import { isActiveBlobUrl } from '@project/common/util/blob-url';
import { getFfmpegMediaSource } from '@project/common/media-stream/ffmpeg-media-source';

const maxPrefixLength = 24;
const videoReadyTimeoutMs = 5_000;
const webmMimeTypeCandidates = [
    // Preferred codec order for short fragments: AV1, VP8, VP9, then generic WebM fallback.
    'video/webm;codecs=av1',
    'video/webm;codecs=vp8',
    'video/webm;codecs=vp9', // can cause artifacts
    'video/webm',
] as const;

export const minWebmMediaFragmentDurationMs = 300;

export const makeMediaFragmentFileName = (prefix: string, timestamp: number) => {
    return `${prefix.replaceAll(' ', '_').substring(0, Math.min(prefix.length, maxPrefixLength))}_${Math.floor(
        timestamp
    )}`;
};

type FfmpegVideoFile = FileModel & { readonly id: string; readonly ffmpegVideoTrackIndex: number };

export const usesFfmpegVideo = (file: FileModel): file is FfmpegVideoFile =>
    file.ffmpegVideoTrackIndex !== undefined && file.id !== undefined;

export const isMediaFragmentFileAvailable = (file: FileModel) =>
    usesFfmpegVideo(file)
        ? Boolean(getFfmpegMediaSource(file.id))
        : Boolean(file.blobUrl && isActiveBlobUrl(file.blobUrl));

export const mediaFragmentErrorForFile = (file: FileModel): MediaFragmentErrorCode | undefined => {
    if (!file.blobUrl && !usesFfmpegVideo(file)) return;
    return isMediaFragmentFileAvailable(file) ? undefined : MediaFragmentErrorCode.fileLinkLost;
};

export const preferredWebmMediaFragmentMimeType = () => {
    if (typeof MediaRecorder === 'undefined') {
        return undefined;
    }

    if (typeof MediaRecorder.isTypeSupported !== 'function') {
        return webmMimeTypeCandidates[webmMimeTypeCandidates.length - 1];
    }

    for (const mimeType of webmMimeTypeCandidates) {
        if (MediaRecorder.isTypeSupported(mimeType)) {
            return mimeType;
        }
    }

    return undefined;
};

export const createVideoElement = async (blobUrl: string): Promise<HTMLVideoElement> =>
    new Promise((resolve, reject) => {
        const video = document.createElement('video');
        let settled = false;
        const t0 = Date.now();
        const interval = setInterval(() => {
            if (settled) {
                return;
            }

            const isFullySeekable = video.seekable.length > 0 && video.seekable.end(0) === video.duration;
            const timedOut = Date.now() - t0 >= videoReadyTimeoutMs;

            if (!isFullySeekable && !timedOut) {
                return;
            }

            if (timedOut && !isFullySeekable) {
                asbWarn(
                    'media-fragment',
                    `Video did not become ready within ${videoReadyTimeoutMs}ms. Continuing with fallback initialization.`
                );
            }

            settled = true;
            cleanup();
            resolve(video);
        }, 100);
        const cleanup = () => {
            clearInterval(interval);
            video.onerror = null;
        };
        const fail = () => {
            if (!settled) {
                settled = true;
                cleanup();
                reject(video.error?.message ?? 'Could not initialize video for MediaFragment capture');
            }
        };

        video.onerror = fail;
        video.preload = 'auto';
        video.autoplay = false;
        video.volume = 0;
        video.controls = false;
        video.pause();
        video.src = blobUrl;
    });

export const disposeVideoElement = (video: HTMLVideoElement | undefined) => {
    if (!video) {
        return;
    }

    video.removeAttribute('src');
    video.load();
    video.remove();
};

export class CancelledMediaFragmentDataRenderingError extends Error {}

export interface MediaFragmentData {
    name: string;
    extension: string;
    timestamp: number;
    endTimestamp?: number;
    base64: () => Promise<string>;
    dataUrl: () => Promise<string>;
    blob: () => Promise<Blob>;
    atTimestamp: (timestamp: number) => MediaFragmentData;
    canChangeTimestamp: boolean;
    error?: MediaFragmentErrorCode;
    animated: boolean;
    dispose: () => void;
}
