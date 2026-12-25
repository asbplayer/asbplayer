import { useEffect, useMemo } from 'react';
import { v4 as uuidv4 } from 'uuid';
import type { AudioTranscodeHost } from '@project/common/audio-transcode';
import { registerFfmpegMediaSource } from '@project/common/media-stream/ffmpeg-media-source';
import type { FfmpegSourcePayload } from '@project/common/protocol/message';

/** The player and its playback frame share a key, but each document supplies its own FFmpeg host. */
export const useRegisterFfmpegMediaSource = (
    source: FfmpegSourcePayload | undefined,
    host: AudioTranscodeHost | undefined
) => {
    useEffect(() => {
        if (!source || !host) return;
        return registerFfmpegMediaSource(source.key, { file: source.file, clipAudio: host.clipAudio });
    }, [source, host]);
};

export const useFfmpegMediaSource = (file: File | undefined, host: AudioTranscodeHost | undefined) => {
    const source = useMemo(() => (file && host ? { key: uuidv4(), file } : undefined), [file, host]);
    useRegisterFfmpegMediaSource(source, host);
    return source;
};
