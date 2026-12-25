import type { TranscodedAudioPayload } from '@project/common/protocol/message';
import type { OnDemandMediaStream, OnDemandMediaStreamOptions } from '@project/common/media-stream/ffmpeg-runtime';

export interface AudioClipOptions {
    readonly file: File;
    readonly trackIndex: number;
    readonly startMs: number;
    readonly endMs: number;
    readonly signal: AbortSignal;
}

/** Shared UI depends on this interface; the website supplies the FFmpeg implementation. */
export interface AudioTranscodeHost {
    supportsAudioPlayback(): boolean;
    openAudioStream(options: OnDemandMediaStreamOptions): Promise<OnDemandMediaStream>;
    clipAudio(options: AudioClipOptions): Promise<Blob>;
}

/** Conversion data is carried only by the state that can use it. */
export type AudioConversion =
    | { readonly state: 'idle'; readonly conversionId?: never; readonly file?: never; readonly trackIndex?: never }
    /** Probing or opening an explicit audio track choice before streaming begins. */
    | { readonly state: 'pending'; readonly conversionId?: never; readonly file?: never; readonly trackIndex?: never }
    | {
          readonly state: 'on-demand';
          readonly conversionId: number;
          readonly file: File;
          readonly trackIndex: number;
      }
    | { readonly state: 'failed'; readonly conversionId?: never; readonly file?: never; readonly trackIndex?: never };

/** True while playback must use converted audio instead of the video element's own audio track. */
export const usesConvertedAudio = (state: AudioConversion['state']): boolean => {
    switch (state) {
        case 'pending':
        case 'on-demand':
            return true;
        case 'idle':
        case 'failed':
            return false;
    }
};

/** Block mining only while a required conversion is still starting; failed or unsupported states allow text-only mining. */
export const canMineWithAudio = (source: TranscodedAudioPayload): boolean => {
    if (!source.required) return true;
    switch (source.state) {
        case 'idle':
        case 'failed':
            return true;
        case 'pending':
            return false;
        case 'on-demand':
            return Boolean(source.ffmpegClip);
    }
};
