import type { AudioTranscodeHost } from '@project/common/audio-transcode';
import type { VideoRemuxHost } from '@project/common/video-remux';

interface FfmpegMediaSource {
    readonly file: File;
    readonly clipAudio: AudioTranscodeHost['clipAudio'];
    readonly remuxVideoGop: VideoRemuxHost['remuxVideoGop'];
}

const sourcesById = new Map<string, FfmpegMediaSource>();

/** History cards retain only the file ID and track selection; sources are registered on mine for the tab lifetime. */
export const registerFfmpegMediaSource = (id: string, source: FfmpegMediaSource): void => {
    sourcesById.set(id, source);
};

export const getFfmpegMediaSource = (id: string) => sourcesById.get(id);
