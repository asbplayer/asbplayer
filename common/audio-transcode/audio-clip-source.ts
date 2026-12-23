import type { AudioTranscodeHost } from '@project/common/audio-transcode/audio-transcoder';

export interface FfmpegAudioClipSource {
    readonly file: File;
    readonly trackIndex: number;
    readonly clipAudio: AudioTranscodeHost['clipAudio'];
}

const audioClipSourcesByKey = new Map<string, FfmpegAudioClipSource>();

/** Registers an on-demand FFmpeg audio clip source for this window session; returns an unregister callback. */
export const registerFfmpegAudioClipSource = (key: string, source: FfmpegAudioClipSource): (() => void) => {
    audioClipSourcesByKey.set(key, source);
    return () => {
        if (audioClipSourcesByKey.get(key) === source) audioClipSourcesByKey.delete(key);
    };
};

export const getFfmpegAudioClipSource = (key: string) => audioClipSourcesByKey.get(key);

export const hasFfmpegAudioClipSource = (key: string) => audioClipSourcesByKey.has(key);
