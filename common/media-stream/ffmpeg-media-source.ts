import type { AudioTranscodeHost } from '@project/common/audio-transcode';

interface FfmpegMediaSource {
    readonly file: File;
    readonly clipAudio: AudioTranscodeHost['clipAudio'];
}

const sourcesById = new Map<string, FfmpegMediaSource>();

/** History cards retain only the file ID and track selection; sources are registered on mine for the tab lifetime. */
export const registerFfmpegMediaSource = (id: string, source: FfmpegMediaSource): void => {
    sourcesById.set(id, source);
};

export const getFfmpegMediaSource = (id: string) => sourcesById.get(id);
