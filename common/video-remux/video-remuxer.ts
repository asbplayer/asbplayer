import type { OnDemandMediaStream, OnDemandMediaStreamOptions } from '@project/common/media-stream/ffmpeg-runtime';

export interface VideoRemuxGopOptions {
    readonly file: File;
    readonly trackIndex: number;
    readonly targetMs: number;
    readonly signal: AbortSignal;
}

export interface VideoRemuxGopResult {
    readonly blob: Blob;
    readonly startMs: number;
}

/** Shared UI depends on this interface; the website supplies the FFmpeg implementation. */
export interface VideoRemuxHost {
    openVideoRemux(options: OnDemandMediaStreamOptions): Promise<OnDemandMediaStream>;
    remuxVideoGop(options: VideoRemuxGopOptions): Promise<VideoRemuxGopResult>;
}
