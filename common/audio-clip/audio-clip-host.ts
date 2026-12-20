export interface AudioClipCaptureOptions {
    /** The original media file the clip is captured from. */
    readonly file: Blob;
    readonly fileName: string;
    /** Zero-based position among the file's audio tracks. */
    readonly trackIndex: number;
    /** Inclusive clip start on the media timeline, in milliseconds. */
    readonly startMs: number;
    /** Exclusive clip end on the media timeline, in milliseconds. */
    readonly endMs: number;
    readonly signal?: AbortSignal;
}

/** Shared UI depends on this interface; the website supplies the FFmpeg implementation. */
export interface AudioClipHost {
    /** Resolves one bounded [startMs, endMs) clip as a WebM/Opus Blob. */
    captureAudio(options: AudioClipCaptureOptions): Promise<Blob>;
}
