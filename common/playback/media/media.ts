/** Shared tolerance for aligning playback start against the start of a buffered range (Opus framing / codec delay). */
export const mediaBufferedStartToleranceMs = 50;

/** Browser-independent media state; all positions and durations are milliseconds. */
export interface MediaTimeRange {
    readonly startMs: number;
    readonly endMs: number;
}

/** Combine active on-demand buffered ranges, returning the overlapping minimum when multiple streams are active. */
export const combinedBufferedRange = (
    activeRanges: readonly (MediaTimeRange | undefined)[]
): MediaTimeRange | undefined => {
    if (!activeRanges.length || activeRanges.every((range) => !range)) return;
    if (activeRanges.length === 1) return activeRanges[0];
    let startMs = 0;
    let endMs = Infinity;
    for (const range of activeRanges) {
        if (!range) return { startMs: 0, endMs: 0 };
        startMs = Math.max(startMs, range.startMs);
        endMs = Math.min(endMs, range.endMs);
    }
    return { startMs, endMs: Math.max(startMs, endMs) };
};

export interface MediaBufferPlan {
    /** Earliest timestamp in ms that must not be evicted behind playback (e.g. pinned to an active repeat block). */
    readonly keepBehindMs: number;
    /** Ordered playable spans ahead of currentTimeMs to buffer (skipping large condensed gaps). */
    readonly aheadSpans: readonly MediaTimeRange[];
}

export interface MediaBufferPlanQuery {
    readonly behindMs: number;
    readonly aheadMs: number;
    readonly durationMs: number;
    /** Condensed gaps shorter than this are buffered contiguously instead of issuing an FFmpeg seek. */
    readonly minGapSkipMs: number;
}

export interface VideoPlaybackState {
    readonly currentTimeMs: number;
    readonly paused: boolean;
    readonly ready: boolean;
    readonly playbackRate: number;
    readonly preservesPitch: boolean;
    readonly volume: number;
    readonly muted: boolean;
}

export type AudioPlaybackSettings = Pick<VideoPlaybackState, 'playbackRate' | 'preservesPitch' | 'volume' | 'muted'>;

export interface AudioPlaybackState {
    readonly attached: boolean;
    readonly currentTimeMs: number;
    readonly durationMs: number;
    readonly paused: boolean;
    readonly seeking: boolean;
    readonly ended: boolean;
    readonly hasMetadata: boolean;
    readonly ready: boolean;
    readonly buffered: MediaTimeRange;
}

export type VideoPlaybackEvent =
    | 'play'
    | 'playing'
    | 'pause'
    | 'seeking'
    | 'seeked'
    | 'waiting'
    | 'canplay'
    | 'ended'
    | 'ratechange'
    | 'volumechange'
    | 'play-requested'
    | 'pause-requested';

export type AudioPlaybackEvent = 'waiting' | 'ended' | 'canplay' | 'progress';
