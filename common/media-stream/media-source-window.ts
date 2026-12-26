import { asbError, asbTrace } from '@project/common/util/log';
import { bufferedRangeContainingMs, bufferedSpanMs } from '@project/common/playback/media/time-ranges';
import { mediaBufferedStartToleranceMs } from '@project/common/playback/media/media';
import type { MediaBufferPlan, MediaBufferPlanQuery, MediaTimeRange } from '@project/common/playback/media/media';
import type { OnDemandMediaStreamChunk } from '@project/common/media-stream/ffmpeg-runtime';

interface StandardMediaSourceConstructor {
    new (): MediaSource;
    isTypeSupported(mimeType: string): boolean;
}

interface ManagedMediaSourceLike extends MediaSource {
    readonly streaming?: boolean;
}

interface ManagedMediaSourceConstructor {
    new (): ManagedMediaSourceLike;
    isTypeSupported(mimeType: string): boolean;
}

type PreferredMediaSource =
    | { readonly ctor: StandardMediaSourceConstructor; readonly isManaged: false }
    | { readonly ctor: ManagedMediaSourceConstructor; readonly isManaged: true };

export interface MediaSourceWindowOptions {
    readonly element: HTMLMediaElement;
    readonly mimeType: string;
    readonly durationMs: number;
    readonly initSegment: ArrayBuffer;
    readonly behindMs?: number;
    readonly aheadMs?: number;
    readonly minGapSkipMs?: number;
    readonly logCategory: string;
    readonly readChunk: () => Promise<OnDemandMediaStreamChunk>;
    readonly seek: (targetMs: number) => Promise<void>;
    readonly getBufferPlan: (currentTimeMs: number, query: MediaBufferPlanQuery) => MediaBufferPlan | undefined;
    readonly onBuffered: (range: MediaTimeRange) => void;
    readonly onError: (error: unknown) => void;
}

export interface MediaSourceWindow {
    readonly url: string;
    dispose(): void;
}

type GlobalWithManagedMediaSource = typeof globalThis & {
    ManagedMediaSource?: ManagedMediaSourceConstructor;
};

/** Prefer standard MediaSource when available and compatible with `mimeType`, falling back to ManagedMediaSource. */
export const preferredMediaSource = (mimeType?: string): PreferredMediaSource | undefined => {
    const standard = typeof MediaSource !== 'undefined' ? MediaSource : undefined;
    const managed = (globalThis as GlobalWithManagedMediaSource).ManagedMediaSource;
    if (standard && (!mimeType || standard.isTypeSupported(mimeType) || !managed?.isTypeSupported(mimeType))) {
        return { ctor: standard, isManaged: false };
    }
    if (managed) return { ctor: managed, isManaged: true };
};

/** True when MediaSource or ManagedMediaSource supports streaming `mimeType`. */
export const supportsMediaSourceType = (mimeType: string): boolean => {
    const selected = preferredMediaSource(mimeType);
    const supported = Boolean(selected?.ctor.isTypeSupported(mimeType));
    asbTrace('media/stream', 'Browser MediaSource capability check', {
        mimeType,
        mediaSourceAvailable: typeof MediaSource !== 'undefined',
        managedMediaSourceAvailable: Boolean((globalThis as GlobalWithManagedMediaSource).ManagedMediaSource),
        isManaged: selected?.isManaged ?? false,
        supported,
    });
    return supported;
};

const pumpIntervalMs = 250;
const defaultWindowBehindMs = 10_000;
const defaultWindowAheadMs = 30_000;
const minimumBehindMs = 2_000;
const minimumAheadMs = 8_000;
const evictionHysteresisMs = 5_000;
const keepAheadMarginMs = 5_000;
const defaultMinGapSkipMs = 3_000; // Seeking, flushing, prerolling, and fragmenting MSE ranges costs more than decoding straight through short gaps.
const spanTailToleranceMs = 100;
const eofTailToleranceMs = 500;
const streamCursorDriftToleranceMs = 1_500;
const evictionResumeLeadMs = 100;

/**
 * Manages a MediaSource / ManagedMediaSource sliding window over an on-demand FFmpeg stream.
 * This window owns the memory budgets (`behindMs`/`aheadMs`, halved on QuotaExceededError), while
 * `getBufferPlan` owns which timestamps to retain and buffer ahead (repeat pins, condensed skips).
 * Already-buffered spans are reused across mode changes rather than re-transcoded.
 */
export const createMediaSourceWindow = ({
    element,
    mimeType,
    durationMs,
    initSegment,
    behindMs = defaultWindowBehindMs,
    aheadMs = defaultWindowAheadMs,
    minGapSkipMs = defaultMinGapSkipMs,
    logCategory,
    readChunk,
    seek,
    getBufferPlan,
    onBuffered,
    onError,
}: MediaSourceWindowOptions): MediaSourceWindow => {
    const selected = preferredMediaSource(mimeType);
    if (!selected) throw new Error('MediaSource is not supported in this browser');
    const { ctor, isManaged } = selected;
    if (isManaged) element.disableRemotePlayback = true; // Required on iOS Safari ManagedMediaSource so sourceopen fires without an AirPlay source.
    const mediaSource: ManagedMediaSourceLike = new ctor();
    const url = URL.createObjectURL(mediaSource);

    let sourceBuffer: SourceBuffer | undefined;
    let disposed = false;
    let initialized = false;
    let hasAppendedData = false;
    let pumping = false;
    let repumpRequested = false;
    let seekGeneration = 0;
    let streamPositionMs = 0;
    let eofReached = false;
    let activeBehindMs = behindMs;
    let activeAheadMs = aheadMs;
    let pendingChunk: OnDemandMediaStreamChunk | undefined;
    // Guard against repeat seek loops when lead-in PTS exceeds buffered start tolerance or EOF arrives
    // before covering the sought target (unbuffered seek or backward gap fill).
    let lastUnbufferedSeekTargetMs: number | undefined;
    let lastBackwardSeekTargetMs: number | undefined;

    const isAttached = () => !disposed && mediaSource.readyState !== 'closed';

    const fail = (error: unknown) => {
        if (disposed) return;
        asbError(logCategory, 'On-demand media stream failed', { error });
        dispose();
        onError(error);
    };

    const waitForUpdateEnd = (buffer: SourceBuffer): Promise<void> =>
        new Promise((resolve, reject) => {
            if (!buffer.updating) {
                resolve();
                return;
            }
            const onEnd = () => {
                cleanup();
                resolve();
            };
            const onErr = () => {
                cleanup();
                reject(new Error('SourceBuffer update failed'));
            };
            const cleanup = () => {
                buffer.removeEventListener('updateend', onEnd);
                buffer.removeEventListener('error', onErr);
            };
            buffer.addEventListener('updateend', onEnd);
            buffer.addEventListener('error', onErr);
        });

    const appendBytes = async (
        buffer: SourceBuffer,
        bytes: ArrayBuffer
    ): Promise<'appended' | 'tightened' | 'deferred'> => {
        if (!isAttached()) return 'deferred';
        await waitForUpdateEnd(buffer);
        if (!isAttached()) return 'deferred';
        try {
            buffer.appendBuffer(bytes);
        } catch (error) {
            if (error instanceof DOMException && error.name === 'QuotaExceededError') {
                const nextBehindMs = Math.max(minimumBehindMs, Math.floor(activeBehindMs / 2));
                const nextAheadMs = Math.max(minimumAheadMs, Math.floor(activeAheadMs / 2));
                const tightened = nextBehindMs < activeBehindMs || nextAheadMs < activeAheadMs;
                activeBehindMs = nextBehindMs;
                activeAheadMs = nextAheadMs;
                asbTrace(logCategory, 'Buffer quota exceeded; tightening sliding window', {
                    activeBehindMs,
                    activeAheadMs,
                    tightened,
                });
                return tightened ? 'tightened' : 'deferred';
            }
            throw error;
        }
        await waitForUpdateEnd(buffer);
        if (isAttached()) onBuffered(bufferedSpanMs(buffer.buffered));
        return 'appended';
    };

    const removeRangeMs = async (buffer: SourceBuffer, startMs: number, endMs: number) => {
        if (!isAttached() || endMs <= startMs) return;
        await waitForUpdateEnd(buffer);
        if (!isAttached()) return;
        buffer.remove(startMs / 1000, Number.isFinite(endMs) ? endMs / 1000 : Infinity);
        await waitForUpdateEnd(buffer);
        if (isAttached()) onBuffered(bufferedSpanMs(buffer.buffered));
    };

    const currentMediaTimeMs = () =>
        Number.isFinite(element.currentTime) && element.currentTime >= 0 ? element.currentTime * 1000 : 0;

    const resolveBufferPlan = (currentTimeMs: number): MediaBufferPlan =>
        getBufferPlan(currentTimeMs, {
            behindMs: activeBehindMs,
            aheadMs: activeAheadMs,
            durationMs,
            minGapSkipMs,
        }) ?? {
            keepBehindMs: Math.max(0, currentTimeMs - activeBehindMs),
            aheadSpans: [
                {
                    startMs: currentTimeMs,
                    endMs:
                        durationMs > 0
                            ? Math.min(durationMs, currentTimeMs + activeAheadMs)
                            : currentTimeMs + activeAheadMs,
                },
            ],
        };

    const nextNeededAheadMs = (buffered: TimeRanges, spans: readonly MediaTimeRange[]) => {
        for (const span of spans) {
            if (span.endMs <= span.startMs + spanTailToleranceMs) continue;
            const covering = bufferedRangeContainingMs(buffered, span.startMs, mediaBufferedStartToleranceMs);
            if (!covering) return span.startMs;
            if (covering.endMs < span.endMs - spanTailToleranceMs) return covering.endMs;
        }
    };

    const planFurthestAheadMs = (plan: MediaBufferPlan, currentTimeMs: number) =>
        plan.aheadSpans.length ? plan.aheadSpans[plan.aheadSpans.length - 1].endMs : currentTimeMs;

    const evictOutsideWindow = async (buffer: SourceBuffer, currentTimeMs: number, plan: MediaBufferPlan) => {
        const keepStartMs = Math.max(0, plan.keepBehindMs);
        const furthestAheadMs = planFurthestAheadMs(plan, currentTimeMs);
        // Extend keepEndMs to cover jumped-ahead condensed spans so eviction does not discard them.
        const keepEndMs = Math.max(currentTimeMs + activeAheadMs, furthestAheadMs) + keepAheadMarginMs;
        const buffered = buffer.buffered;
        const toRemove: [number, number][] = [];
        for (let index = 0; index < buffered.length; ++index) {
            const startMs = buffered.start(index) * 1000;
            const endMs = buffered.end(index) * 1000;
            if (endMs <= keepStartMs) toRemove.push([startMs, endMs]);
            else if (startMs < keepStartMs - evictionHysteresisMs) toRemove.push([startMs, keepStartMs]);
            if (startMs >= keepEndMs) toRemove.push([startMs, endMs]);
            else if (endMs > keepEndMs + evictionHysteresisMs) toRemove.push([keepEndMs, endMs]);
        }
        for (const [startMs, endMs] of toRemove) {
            if (!isAttached()) return;
            await removeRangeMs(buffer, startMs, endMs);
        }
    };

    const canStream = () => !isManaged || mediaSource.streaming !== false;

    const alreadyTriedSeek = (lastTargetMs: number | undefined, targetMs: number) =>
        lastTargetMs !== undefined && Math.abs(targetMs - lastTargetMs) <= mediaBufferedStartToleranceMs;

    const unbufferedWindowExhausted = (currentTimeMs: number, plan: MediaBufferPlan) =>
        alreadyTriedSeek(lastUnbufferedSeekTargetMs, Math.max(0, currentTimeMs)) &&
        (eofReached || streamPositionMs >= planFurthestAheadMs(plan, currentTimeMs) - spanTailToleranceMs);

    /** Reposition the producer stream when playback jumped unbuffered or the next planned span is away from the cursor. */
    const seekIfNeeded = async (
        buffer: SourceBuffer,
        currentTimeMs: number,
        plan: MediaBufferPlan,
        generation: number
    ): Promise<'proceed' | 'stop'> => {
        const currentRange = bufferedRangeContainingMs(buffer.buffered, currentTimeMs, mediaBufferedStartToleranceMs);
        if (currentRange) lastUnbufferedSeekTargetMs = undefined;

        // Always prioritize current playback time if unbuffered (e.g. user seek or eviction around currentTime).
        if (!currentRange) {
            const seekTargetMs = Math.max(0, currentTimeMs);
            const alreadyTriedTarget = alreadyTriedSeek(lastUnbufferedSeekTargetMs, seekTargetMs);
            if ((hasAppendedData || currentTimeMs > mediaBufferedStartToleranceMs) && !alreadyTriedTarget) {
                pendingChunk = undefined;
                if (isAttached()) {
                    await waitForUpdateEnd(buffer);
                    if (!isAttached() || generation !== seekGeneration) return 'stop';
                }
                // Clear stale distant ranges before appending post-seek fragments.
                if (isAttached() && buffer.buffered.length) {
                    await removeRangeMs(buffer, 0, Infinity);
                    if (!isAttached() || generation !== seekGeneration) return 'stop';
                }
                asbTrace(logCategory, 'Seeking on-demand stream to unbuffered timestamp', { seekTargetMs });
                await seek(seekTargetMs);
                if (!isAttached() || generation !== seekGeneration) return 'stop';
                streamPositionMs = seekTargetMs;
                lastUnbufferedSeekTargetMs = seekTargetMs;
                lastBackwardSeekTargetMs = undefined;
                eofReached = false;
            } else if (unbufferedWindowExhausted(currentTimeMs, plan)) {
                return 'stop';
            }
            return 'proceed';
        }

        const neededMs = nextNeededAheadMs(buffer.buffered, plan.aheadSpans);
        if (neededMs === undefined) {
            lastBackwardSeekTargetMs = undefined;
            return 'stop';
        }
        if (eofReached && neededMs >= streamPositionMs - eofTailToleranceMs) return 'stop';

        if (neededMs > streamPositionMs + streamCursorDriftToleranceMs) {
            // Jump forward across a skipped condensed gap without clearing earlier buffered spans.
            pendingChunk = undefined;
            asbTrace(logCategory, 'Skipping condensed gap in on-demand stream', {
                fromMs: streamPositionMs,
                toMs: neededMs,
            });
            await seek(neededMs);
            if (!isAttached() || generation !== seekGeneration) return 'stop';
            streamPositionMs = neededMs;
            lastBackwardSeekTargetMs = undefined;
            eofReached = false;
        } else if (neededMs < streamPositionMs - streamCursorDriftToleranceMs) {
            // Producer cursor is ahead of the next needed timestamp (after eviction, condensed-mode toggle, or post-EOF backward seek).
            const resumeAtMs = Math.max(0, neededMs - evictionResumeLeadMs);
            if (!alreadyTriedSeek(lastBackwardSeekTargetMs, resumeAtMs)) {
                pendingChunk = undefined;
                await seek(resumeAtMs);
                if (!isAttached() || generation !== seekGeneration) return 'stop';
                streamPositionMs = resumeAtMs;
                lastBackwardSeekTargetMs = resumeAtMs;
                eofReached = false;
            } else if (eofReached) {
                return 'stop';
            }
        } else {
            lastBackwardSeekTargetMs = undefined;
        }
        return 'proceed';
    };

    const runPump = async () => {
        if (!isAttached() || !sourceBuffer) return;
        const buffer = sourceBuffer;

        if (!initialized) {
            const result = await appendBytes(buffer, initSegment);
            if (result !== 'appended' || !isAttached()) return;
            initialized = true;
        }

        const generation = seekGeneration;
        const currentTimeMs = currentMediaTimeMs();
        const plan = resolveBufferPlan(currentTimeMs);

        await evictOutsideWindow(buffer, currentTimeMs, plan);
        if (!isAttached() || generation !== seekGeneration) return;
        if (!canStream()) return;

        if ((await seekIfNeeded(buffer, currentTimeMs, plan, generation)) === 'stop') return;

        const chunk = pendingChunk ?? (await readChunk());
        if (!isAttached() || generation !== seekGeneration) return;
        pendingChunk = undefined;

        if (chunk.data.byteLength) {
            const appendResult = await appendBytes(buffer, chunk.data);
            if (appendResult !== 'appended') {
                if (isAttached() && generation === seekGeneration) {
                    pendingChunk = chunk;
                    if (appendResult === 'tightened') repumpRequested = true;
                }
                return;
            }
            if (!isAttached() || generation !== seekGeneration) return;
            hasAppendedData = true;
            streamPositionMs = chunk.endMs;
        }
        if (chunk.eof) {
            eofReached = true;
            if (mediaSource.readyState === 'open' && !buffer.updating) {
                try {
                    mediaSource.endOfStream();
                } catch {
                    // Ignore if a seek reopened or closed the MediaSource concurrently.
                }
            }
            return;
        }

        // Continue filling remaining planned spans on the next turn so seeking can preempt cleanly.
        const updatedTimeMs = currentMediaTimeMs();
        const updatedPlan = resolveBufferPlan(updatedTimeMs);
        const updatedRange = bufferedRangeContainingMs(buffer.buffered, updatedTimeMs, mediaBufferedStartToleranceMs);
        if (
            updatedRange
                ? nextNeededAheadMs(buffer.buffered, updatedPlan.aheadSpans) !== undefined
                : !unbufferedWindowExhausted(updatedTimeMs, updatedPlan)
        ) {
            repumpRequested = true;
        }
    };

    const pump = () => {
        if (!isAttached() || !sourceBuffer) return;
        if (pumping) {
            repumpRequested = true;
            return;
        }
        pumping = true;
        repumpRequested = false;
        void runPump()
            .catch(fail)
            .finally(() => {
                pumping = false;
                if (repumpRequested && isAttached()) {
                    repumpRequested = false;
                    queueMicrotask(pump);
                }
            });
    };

    const onSeeking = () => {
        if (!isAttached() || !sourceBuffer) return;
        const currentTimeMs = currentMediaTimeMs();
        lastUnbufferedSeekTargetMs = undefined;
        lastBackwardSeekTargetMs = undefined;
        if (bufferedRangeContainingMs(sourceBuffer.buffered, currentTimeMs, mediaBufferedStartToleranceMs)) {
            pump();
            return;
        }
        ++seekGeneration;
        pendingChunk = undefined;
        eofReached = false;
        pump();
    };

    const onTimeUpdate = () => pump();
    const onStartStreaming = () => {
        asbTrace(logCategory, 'ManagedMediaSource startstreaming');
        pump();
    };
    const onEndStreaming = () => {
        asbTrace(logCategory, 'ManagedMediaSource endstreaming');
    };
    const onBufferedChange = () => {
        if (!isAttached() || !sourceBuffer) return;
        lastBackwardSeekTargetMs = undefined;
        onBuffered(bufferedSpanMs(sourceBuffer.buffered));
        pump();
    };
    const onSourceOpen = () => {
        if (disposed || mediaSource.readyState !== 'open' || sourceBuffer) return;
        try {
            if (Number.isFinite(durationMs) && durationMs > 0) mediaSource.duration = durationMs / 1000;
            sourceBuffer = mediaSource.addSourceBuffer(mimeType);
            sourceBuffer.addEventListener('bufferedchange', onBufferedChange);
            asbTrace(logCategory, 'Opened sliding media buffer', { mimeType, durationMs, isManaged });
            pump();
        } catch (error) {
            fail(error);
        }
    };

    const dispose = () => {
        if (disposed) return;
        disposed = true;
        ++seekGeneration;
        pendingChunk = undefined;
        clearInterval(interval);
        mediaSource.removeEventListener('sourceopen', onSourceOpen);
        mediaSource.removeEventListener('startstreaming', onStartStreaming);
        mediaSource.removeEventListener('endstreaming', onEndStreaming);
        sourceBuffer?.removeEventListener('bufferedchange', onBufferedChange);
        element.removeEventListener('seeking', onSeeking);
        element.removeEventListener('timeupdate', onTimeUpdate);
        if (mediaSource.readyState === 'open' && sourceBuffer?.updating) {
            try {
                sourceBuffer.abort();
            } catch {
                // Ignore abort failures during teardown.
            }
        }
        URL.revokeObjectURL(url);
    };

    mediaSource.addEventListener('sourceopen', onSourceOpen);
    if (isManaged) {
        mediaSource.addEventListener('startstreaming', onStartStreaming);
        mediaSource.addEventListener('endstreaming', onEndStreaming);
    }
    element.addEventListener('seeking', onSeeking);
    element.addEventListener('timeupdate', onTimeUpdate);
    const interval = setInterval(pump, pumpIntervalMs);

    return { url, dispose };
};
