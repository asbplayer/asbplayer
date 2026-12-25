import type { AudioTranscodeHost } from '@project/common/audio-transcode';

interface FfmpegMediaSource {
    readonly file: File;
    readonly clipAudio: AudioTranscodeHost['clipAudio'];
}

const sourcesByKey = new Map<string, FfmpegMediaSource>();

/** History cards retain only the key and their track selection. Each document owns its live file and callbacks. */
export const registerFfmpegMediaSource = (key: string, source: FfmpegMediaSource) => {
    sourcesByKey.set(key, source);
    return () => {
        if (sourcesByKey.get(key) === source) sourcesByKey.delete(key);
    };
};

export const getFfmpegMediaSource = (key: string) => sourcesByKey.get(key);
