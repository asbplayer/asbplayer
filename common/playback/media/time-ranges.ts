import type { MediaTimeRange } from '@project/common/playback/media/media';

/**
 * Find the buffered range covering `timeMs` (in milliseconds), preferring strict containment over a
 * tolerance match so adjacent ranges separated by less than `toleranceMs` resolve to the right span.
 */
export const bufferedRangeContainingMs = (
    buffered: TimeRanges,
    timeMs: number,
    toleranceMs: number
): MediaTimeRange | undefined => {
    let toleranceMatch: MediaTimeRange | undefined;
    for (let index = 0; index < buffered.length; ++index) {
        const startMs = buffered.start(index) * 1000;
        const endMs = buffered.end(index) * 1000;
        if (timeMs >= startMs && timeMs <= endMs) return { startMs, endMs };
        if (timeMs >= startMs - toleranceMs && timeMs <= endMs + toleranceMs) {
            if (!toleranceMatch || endMs > toleranceMatch.endMs) toleranceMatch = { startMs, endMs };
        }
    }
    return toleranceMatch;
};

/** Span from earliest buffered start to latest buffered end in milliseconds, or `{ 0, 0 }` when empty. */
export const bufferedSpanMs = (buffered: TimeRanges): MediaTimeRange =>
    !buffered.length
        ? { startMs: 0, endMs: 0 }
        : { startMs: buffered.start(0) * 1000, endMs: buffered.end(buffered.length - 1) * 1000 };
