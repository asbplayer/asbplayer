/** @vitest-environment node */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bufferedRangeContainingMs } from '@project/common/playback/media/time-ranges';
import { combinedBufferedRange } from '@project/common/playback/media/media';
import type { MediaTimeRange } from '@project/common/playback/media/media';
import {
    createMediaSourceWindow,
    preferredMediaSource,
    supportsMediaSourceType,
} from '@project/common/media-stream/media-source-window';
import { webmOpusMimeType } from '@project/common/audio-transcode/webm-audio';

class FakeTimeRanges {
    constructor(private readonly ranges: [number, number][] = []) {}
    get length() {
        return this.ranges.length;
    }
    start(index: number) {
        return this.ranges[index][0];
    }
    end(index: number) {
        return this.ranges[index][1];
    }
}

class FakeSourceBuffer extends EventTarget {
    updating = false;
    ranges: [number, number][] = [];
    appended: ArrayBuffer[] = [];
    removed: [number, number][] = [];
    aborted = 0;
    nextAppendThrowsQuota = false;

    constructor(private readonly mediaSource: FakeMediaSource) {
        super();
    }

    get buffered(): TimeRanges {
        return new FakeTimeRanges(this.ranges);
    }

    appendBuffer(data: ArrayBuffer) {
        if (this.mediaSource.readyState === 'ended') this.mediaSource.readyState = 'open';
        if (this.nextAppendThrowsQuota) {
            this.nextAppendThrowsQuota = false;
            throw new DOMException('Quota exceeded', 'QuotaExceededError');
        }
        this.appended.push(data);
        const view = new DataView(data);
        // Test chunks encode [startSec, endSec] as two Float64s; init segment has byteLength 4.
        if (data.byteLength === 16) {
            const start = view.getFloat64(0);
            const end = view.getFloat64(8);
            this.mergeRange(start, end);
        }
        queueMicrotask(() => this.dispatchEvent(new Event('updateend')));
    }

    remove(start: number, end: number) {
        if (this.mediaSource.readyState === 'ended') this.mediaSource.readyState = 'open';
        this.removed.push([start, end]);
        this.ranges = this.ranges.flatMap(([s, e]): [number, number][] => {
            if (e <= start || s >= end) return [[s, e]];
            const kept: [number, number][] = [];
            if (s < start) kept.push([s, start]);
            if (e > end) kept.push([end, e]);
            return kept;
        });
        queueMicrotask(() => this.dispatchEvent(new Event('updateend')));
    }

    abort() {
        this.aborted++;
    }

    private mergeRange(start: number, end: number) {
        this.ranges.push([start, end]);
        this.ranges.sort((a, b) => a[0] - b[0]);
        const merged: [number, number][] = [];
        for (const [s, e] of this.ranges) {
            const last = merged.at(-1);
            if (last && s <= last[1] + 0.15) last[1] = Math.max(last[1], e);
            else merged.push([s, e]);
        }
        this.ranges = merged;
    }
}

class FakeMediaSource extends EventTarget {
    static supportedTypes = new Set<string>(['audio/webm; codecs="opus"', 'audio/mp4; codecs="mp4a.40.2"']);
    static isTypeSupported(mimeType: string) {
        return this.supportedTypes.has(mimeType);
    }
    static instances: FakeMediaSource[] = [];

    readyState: ReadyState = 'closed';
    duration = NaN;
    streaming = true;
    ended = false;
    sourceBuffer?: FakeSourceBuffer;

    constructor() {
        super();
        FakeMediaSource.instances.push(this);
    }

    addSourceBuffer() {
        this.sourceBuffer = new FakeSourceBuffer(this);
        return this.sourceBuffer as unknown as SourceBuffer;
    }

    endOfStream() {
        this.ended = true;
        this.readyState = 'ended';
    }

    open() {
        this.readyState = 'open';
        this.dispatchEvent(new Event('sourceopen'));
    }
}

class FakeMediaElement extends EventTarget {
    currentTime = 0;
    disableRemotePlayback?: boolean;
}

const makeChunk = (startSec: number, endSec: number) => {
    const buffer = new ArrayBuffer(16);
    const view = new DataView(buffer);
    view.setFloat64(0, startSec);
    view.setFloat64(8, endSec);
    return buffer;
};

const flushMicrotasks = async (turns = 12) => {
    for (let i = 0; i < turns; ++i) await Promise.resolve();
};

const originalGlobals = Object.getOwnPropertyDescriptors(globalThis);
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

beforeEach(() => {
    FakeMediaSource.instances = [];
    vi.useFakeTimers();
    URL.createObjectURL = vi.fn(() => 'blob:ms-test');
    URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
    vi.useRealTimers();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    for (const name of ['MediaSource', 'ManagedMediaSource']) {
        const original = originalGlobals[name];
        if (original) Object.defineProperty(globalThis, name, original);
        else Reflect.deleteProperty(globalThis, name);
    }
});

describe('preferredMediaSource and supportsMediaSourceType', () => {
    it('prefers MediaSource over ManagedMediaSource when both exist', () => {
        class FakeMms extends FakeMediaSource {}
        Object.assign(globalThis, { MediaSource: FakeMediaSource, ManagedMediaSource: FakeMms });
        expect(preferredMediaSource()).toEqual({ ctor: FakeMediaSource, isManaged: false });
    });

    it('falls back to ManagedMediaSource on iPhone when MediaSource is absent', () => {
        Reflect.deleteProperty(globalThis, 'MediaSource');
        Object.assign(globalThis, { ManagedMediaSource: FakeMediaSource });
        expect(preferredMediaSource()).toEqual({ ctor: FakeMediaSource, isManaged: true });
    });

    it('checks MIME support across MediaSource and ManagedMediaSource', () => {
        Reflect.deleteProperty(globalThis, 'MediaSource');
        Reflect.deleteProperty(globalThis, 'ManagedMediaSource');
        expect(supportsMediaSourceType(webmOpusMimeType)).toBe(false);

        const managed = { isTypeSupported: (mime: string) => mime === webmOpusMimeType };
        const standardUnsupported = { isTypeSupported: () => false };
        Object.assign(globalThis, { ManagedMediaSource: managed });
        expect(supportsMediaSourceType(webmOpusMimeType)).toBe(true);

        // Falls back to ManagedMediaSource when standard MediaSource rejects the MIME type.
        Object.assign(globalThis, { MediaSource: standardUnsupported });
        expect(preferredMediaSource(webmOpusMimeType)).toEqual({ ctor: managed, isManaged: true });
        expect(supportsMediaSourceType(webmOpusMimeType)).toBe(true);
        expect(supportsMediaSourceType('video/unsupported')).toBe(false);
        // Keeps MediaSource when both reject the MIME type.
        expect(preferredMediaSource('video/unsupported')).toEqual({ ctor: standardUnsupported, isManaged: false });
    });
});

describe('bufferedRangeContainingMs', () => {
    it('finds the range covering a timestamp in ms, preferring strict containment over tolerance matches', () => {
        const ranges = new FakeTimeRanges([
            [0, 5],
            [5.2, 20],
            [600, 630],
        ]) as unknown as TimeRanges;
        expect(bufferedRangeContainingMs(ranges, 5_200, 350)).toEqual({ startMs: 5_200, endMs: 20_000 });
        expect(bufferedRangeContainingMs(ranges, 610_000, 250)).toEqual({ startMs: 600_000, endMs: 630_000 });
        expect(bufferedRangeContainingMs(ranges, 300_000, 250)).toBeUndefined();
    });
});

describe('createMediaSourceWindow', () => {
    it('sets disableRemotePlayback on ManagedMediaSource, fills ahead window, evicts behind, and seeks on jump', async () => {
        Reflect.deleteProperty(globalThis, 'MediaSource');
        Object.assign(globalThis, { ManagedMediaSource: FakeMediaSource });

        const element = new FakeMediaElement();
        let cursorMs = 0;
        const seeksMs: number[] = [];
        const onError = vi.fn();

        const windowController = createMediaSourceWindow({
            element: element as unknown as HTMLMediaElement,
            mimeType: 'audio/mp4; codecs="mp4a.40.2"',
            durationMs: 1_000_000,
            initSegment: new ArrayBuffer(4),
            behindMs: 10_000,
            aheadMs: 20_000,
            logCategory: 'test/ms',
            readChunk: async () => {
                const startMs = cursorMs;
                const endMs = Math.min(1_000_000, cursorMs + 10_000);
                cursorMs = endMs;
                return { endMs, eof: endMs >= 1_000_000, data: makeChunk(startMs / 1000, endMs / 1000) };
            },
            seek: async (targetMs) => {
                seeksMs.push(targetMs);
                cursorMs = targetMs;
            },
            getBufferPlan: () => undefined,
            onBuffered: () => {},
            onError,
        });

        expect(element.disableRemotePlayback).toBe(true);

        const ms = FakeMediaSource.instances[0];
        ms.open();
        await flushMicrotasks(25);

        expect(ms.duration).toBe(1000);
        // Should have buffered [0..20s] without reading all the way to 1000s.
        expect(ms.sourceBuffer!.ranges).toEqual([[0, 20]]);

        // Seek to an unbuffered timestamp 600s -> clears stale range, calls seek(600_000), buffers [600..620s].
        element.currentTime = 600;
        element.dispatchEvent(new Event('seeking'));
        await flushMicrotasks(30);

        expect(seeksMs).toContain(600_000);
        expect(ms.sourceBuffer!.ranges).toEqual([[600, 620]]);

        // Advance playback to 616s (past behindMs + 5s hysteresis) -> behind eviction trims < 606s, fills up to 636s.
        element.currentTime = 616;
        element.dispatchEvent(new Event('timeupdate'));
        await flushMicrotasks(30);

        expect(ms.sourceBuffer!.ranges[0][0]).toBeGreaterThanOrEqual(606);
        expect(ms.sourceBuffer!.ranges[0][1]).toBeGreaterThanOrEqual(636);
        expect(onError).not.toHaveBeenCalled();

        windowController.dispose();
    });

    it('follows PlaybackEngine buffer plans to skip condensed gaps, keep repeat ranges pinned, and report contiguous seek-bar bounds', async () => {
        Object.assign(globalThis, { MediaSource: FakeMediaSource });
        const element = new FakeMediaElement();
        let cursorMs = 0;
        const seeksMs: number[] = [];
        const bufferedReports: MediaTimeRange[] = [];
        let mode: 'condensed' | 'repeat' = 'condensed';

        const windowController = createMediaSourceWindow({
            element: element as unknown as HTMLMediaElement,
            mimeType: 'audio/webm; codecs="opus"',
            durationMs: 200_000,
            initSegment: new ArrayBuffer(4),
            behindMs: 10_000,
            aheadMs: 20_000,
            minGapSkipMs: 3_000,
            logCategory: 'test/ms',
            readChunk: async () => {
                const startMs = cursorMs;
                const endMs = Math.min(200_000, cursorMs + 5_000);
                cursorMs = endMs;
                return { endMs, eof: endMs >= 200_000, data: makeChunk(startMs / 1000, endMs / 1000) };
            },
            seek: async (targetMs) => {
                seeksMs.push(targetMs);
                cursorMs = targetMs;
            },
            getBufferPlan: () =>
                mode === 'condensed'
                    ? {
                          keepBehindMs: 0,
                          aheadSpans: [
                              { startMs: 0, endMs: 5_000 },
                              { startMs: 60_000, endMs: 70_000 },
                          ],
                      }
                    : {
                          keepBehindMs: 0,
                          aheadSpans: [{ startMs: 0, endMs: 5_000 }],
                      },
            onBuffered: (range) => bufferedReports.push(range),
            onError: vi.fn(),
        });

        const ms = FakeMediaSource.instances[0];
        ms.open();
        await flushMicrotasks(40);

        // Skipped [5s..60s] without clearing [0..5s], buffered [60..70s], and reported contiguous [0..70s] for the seek bar.
        expect(seeksMs).toContain(60_000);
        expect(ms.sourceBuffer!.ranges).toEqual([
            [0, 5],
            [60, 70],
        ]);
        expect(bufferedReports[bufferedReports.length - 1]).toEqual({ startMs: 0, endMs: 70_000 });

        // Switch to repeat mode pinned at keepBehindMs=0: even if currentTime advances, 0s is kept.
        mode = 'repeat';
        element.currentTime = 4;
        element.dispatchEvent(new Event('timeupdate'));
        await flushMicrotasks(20);
        expect(ms.sourceBuffer!.ranges[0][0]).toBe(0);

        windowController.dispose();
    });

    it('reopens after endOfStream when seeking back to an evicted timestamp', async () => {
        Object.assign(globalThis, { MediaSource: FakeMediaSource });
        const element = new FakeMediaElement();
        let cursorMs = 0;
        const seeksMs: number[] = [];

        const windowController = createMediaSourceWindow({
            element: element as unknown as HTMLMediaElement,
            mimeType: webmOpusMimeType,
            durationMs: 30_000,
            initSegment: new ArrayBuffer(4),
            behindMs: 5_000,
            aheadMs: 10_000,
            logCategory: 'test/ms',
            readChunk: async () => {
                const startMs = cursorMs;
                const endMs = Math.min(30_000, cursorMs + 10_000);
                cursorMs = endMs;
                return { endMs, eof: endMs >= 30_000, data: makeChunk(startMs / 1000, endMs / 1000) };
            },
            seek: async (targetMs) => {
                seeksMs.push(targetMs);
                cursorMs = targetMs;
            },
            getBufferPlan: () => undefined,
            onBuffered: () => {},
            onError: vi.fn(),
        });

        const ms = FakeMediaSource.instances[0];
        ms.open();
        await flushMicrotasks(20);

        // Jump to 25s -> hits EOF and transitions MediaSource to 'ended'.
        element.currentTime = 25;
        element.dispatchEvent(new Event('seeking'));
        await flushMicrotasks(25);
        expect(ms.readyState).toBe('ended');
        expect(ms.sourceBuffer!.ranges).toEqual([[25, 30]]);

        // Seek back to 2s -> must reopen and append [2..12s].
        element.currentTime = 2;
        element.dispatchEvent(new Event('seeking'));
        await flushMicrotasks(30);
        expect(seeksMs).toContain(2_000);
        expect(ms.readyState).toBe('open');
        expect(ms.sourceBuffer!.ranges).toEqual([[2, 12]]);

        windowController.dispose();
    });

    it('retains and retries a chunk after QuotaExceededError without leaving a hole', async () => {
        Object.assign(globalThis, { MediaSource: FakeMediaSource });
        const element = new FakeMediaElement();
        let cursorMs = 0;
        let readCount = 0;

        const windowController = createMediaSourceWindow({
            element: element as unknown as HTMLMediaElement,
            mimeType: webmOpusMimeType,
            durationMs: 100_000,
            initSegment: new ArrayBuffer(4),
            behindMs: 10_000,
            aheadMs: 20_000,
            logCategory: 'test/ms',
            readChunk: async () => {
                ++readCount;
                const startMs = cursorMs;
                const endMs = Math.min(100_000, cursorMs + 10_000);
                cursorMs = endMs;
                return { endMs, eof: endMs >= 100_000, data: makeChunk(startMs / 1000, endMs / 1000) };
            },
            seek: async (targetMs) => {
                cursorMs = targetMs;
            },
            getBufferPlan: () => undefined,
            onBuffered: () => {},
            onError: vi.fn(),
        });

        const ms = FakeMediaSource.instances[0];
        ms.open();
        await flushMicrotasks(3);
        ms.sourceBuffer!.nextAppendThrowsQuota = true;
        await flushMicrotasks(30);

        // Chunk [0..10s] hit quota on first append, tightened ahead window to 10s, and retried the same chunk once.
        expect(readCount).toBe(1);
        expect(ms.sourceBuffer!.ranges).toEqual([[0, 10]]);

        windowController.dispose();
    });

    it('does not wipe or seek while ManagedMediaSource streaming is paused', async () => {
        Reflect.deleteProperty(globalThis, 'MediaSource');
        Object.assign(globalThis, { ManagedMediaSource: FakeMediaSource });
        const element = new FakeMediaElement();
        const seek = vi.fn(async () => {});
        const readChunk = vi.fn(async () => ({ endMs: 10_000, eof: false, data: makeChunk(0, 10) }));

        const windowController = createMediaSourceWindow({
            element: element as unknown as HTMLMediaElement,
            mimeType: webmOpusMimeType,
            durationMs: 100_000,
            initSegment: new ArrayBuffer(4),
            logCategory: 'test/ms',
            readChunk,
            seek,
            getBufferPlan: () => undefined,
            onBuffered: () => {},
            onError: vi.fn(),
        });

        const ms = FakeMediaSource.instances[0];
        ms.open();
        await flushMicrotasks(20);
        seek.mockClear();
        readChunk.mockClear();

        ms.streaming = false;
        element.currentTime = 50;
        element.dispatchEvent(new Event('seeking'));
        await vi.advanceTimersByTimeAsync(1_000);

        expect(seek).not.toHaveBeenCalled();
        expect(readChunk).not.toHaveBeenCalled();

        windowController.dispose();
    });

    it('seeks backward when producer cursor is ahead of a needed gap without bufferedchange', async () => {
        Object.assign(globalThis, { MediaSource: FakeMediaSource });
        const element = new FakeMediaElement();
        let cursorMs = 0;
        const seeksMs: number[] = [];
        let condensed = true;

        const windowController = createMediaSourceWindow({
            element: element as unknown as HTMLMediaElement,
            mimeType: webmOpusMimeType,
            durationMs: 200_000,
            initSegment: new ArrayBuffer(4),
            behindMs: 10_000,
            aheadMs: 20_000,
            logCategory: 'test/ms',
            readChunk: async () => {
                const startMs = cursorMs;
                const endMs = Math.min(200_000, cursorMs + 5_000);
                cursorMs = endMs;
                return { endMs, eof: endMs >= 200_000, data: makeChunk(startMs / 1000, endMs / 1000) };
            },
            seek: async (targetMs) => {
                seeksMs.push(targetMs);
                cursorMs = targetMs;
            },
            getBufferPlan: () =>
                condensed
                    ? {
                          keepBehindMs: 0,
                          aheadSpans: [
                              { startMs: 0, endMs: 5_000 },
                              { startMs: 60_000, endMs: 70_000 },
                          ],
                      }
                    : {
                          keepBehindMs: 0,
                          aheadSpans: [{ startMs: 0, endMs: 20_000 }],
                      },
            onBuffered: () => {},
            onError: vi.fn(),
        });

        const ms = FakeMediaSource.instances[0];
        ms.open();
        await flushMicrotasks(40);
        expect(seeksMs).toContain(60_000);

        // Turn condensed mode off while cursor is at 70s: must seek backward to fill [5..20s].
        condensed = false;
        element.dispatchEvent(new Event('timeupdate'));
        await flushMicrotasks(40);

        expect(seeksMs.some((target) => target >= 4_500 && target <= 5_000)).toBe(true);
        expect(ms.sourceBuffer!.ranges[0][1]).toBeGreaterThanOrEqual(19.9);

        windowController.dispose();
    });

    it('re-seeks and fills when seeking ~200ms before an evicted buffered range start', async () => {
        Object.assign(globalThis, { MediaSource: FakeMediaSource });
        const element = new FakeMediaElement();
        let cursorMs = 0;
        const seeksMs: number[] = [];

        const windowController = createMediaSourceWindow({
            element: element as unknown as HTMLMediaElement,
            mimeType: webmOpusMimeType,
            durationMs: 120_000,
            initSegment: new ArrayBuffer(4),
            behindMs: 5_000,
            aheadMs: 10_000,
            logCategory: 'test/ms',
            readChunk: async () => {
                const startMs = cursorMs;
                const endMs = Math.min(120_000, cursorMs + 5_000);
                cursorMs = endMs;
                return { endMs, eof: endMs >= 120_000, data: makeChunk(startMs / 1000, endMs / 1000) };
            },
            seek: async (targetMs) => {
                seeksMs.push(targetMs);
                cursorMs = targetMs;
            },
            getBufferPlan: () => undefined,
            onBuffered: () => {},
            onError: vi.fn(),
        });

        const ms = FakeMediaSource.instances[0];
        ms.open();
        await flushMicrotasks(40);
        // Play forward smoothly to 25s so [0..15s] is evicted (behindMs=5s + hysteresis=5s), leaving [15..35s].
        for (const positionSec of [10, 20, 25]) {
            element.currentTime = positionSec;
            element.dispatchEvent(new Event('timeupdate'));
            await flushMicrotasks(40);
        }
        expect(ms.sourceBuffer!.ranges[0][0]).toBe(15);
        seeksMs.length = 0;

        // Seek 200ms before the buffered start (14.8s): must re-seek and cover 14.8s instead of stalling.
        element.currentTime = 14.8;
        element.dispatchEvent(new Event('seeking'));
        await flushMicrotasks(60);

        expect(seeksMs).toEqual([14_800]);
        expect(ms.sourceBuffer!.ranges[0][0]).toBeCloseTo(14.8, 2);
        expect(ms.sourceBuffer!.ranges[0][1]).toBeGreaterThanOrEqual(24.8);

        windowController.dispose();
    });

    it('does not loop wiping and re-seeking when the first fragment starts past mediaBufferedStartToleranceMs', async () => {
        Object.assign(globalThis, { MediaSource: FakeMediaSource });
        const element = new FakeMediaElement();
        const seek = vi.fn(async () => {});
        let reads = 0;

        const windowController = createMediaSourceWindow({
            element: element as unknown as HTMLMediaElement,
            mimeType: webmOpusMimeType,
            durationMs: 30_000,
            initSegment: new ArrayBuffer(4),
            behindMs: 5_000,
            aheadMs: 10_000,
            logCategory: 'test/ms',
            readChunk: async () => {
                ++reads;
                if (reads === 1) return { endMs: 15_000, eof: false, data: makeChunk(1, 15) };
                return { endMs: 30_000, eof: true, data: makeChunk(15, 30) };
            },
            seek,
            getBufferPlan: () => undefined,
            onBuffered: () => {},
            onError: vi.fn(),
        });

        const ms = FakeMediaSource.instances[0];
        ms.open();
        await flushMicrotasks(30);

        // First fragment starts at 1s (past mediaBufferedStartToleranceMs from currentTime=0); at most one unbuffered seek may occur, never a loop.
        expect(seek.mock.calls.length).toBeLessThanOrEqual(1);
        expect(reads).toBeLessThanOrEqual(2);

        windowController.dispose();
    });

    it('stops pumping at the sliding ahead window when post-seek fragments start after currentTime', async () => {
        Object.assign(globalThis, { MediaSource: FakeMediaSource });
        const element = new FakeMediaElement();
        let cursorMs = 0;
        const seeksMs: number[] = [];
        let reads = 0;

        const windowController = createMediaSourceWindow({
            element: element as unknown as HTMLMediaElement,
            mimeType: webmOpusMimeType,
            durationMs: 600_000,
            initSegment: new ArrayBuffer(4),
            behindMs: 10_000,
            aheadMs: 30_000,
            logCategory: 'test/ms',
            readChunk: async () => {
                ++reads;
                const startMs = cursorMs;
                const endMs = Math.min(600_000, cursorMs + 10_000);
                cursorMs = endMs;
                return { endMs, eof: endMs >= 600_000, data: makeChunk(startMs / 1000, endMs / 1000) };
            },
            seek: async (targetMs) => {
                seeksMs.push(targetMs);
                // Simulate a stream whose earliest post-seek fragment starts 8s after targetMs.
                cursorMs = targetMs + 8_000;
            },
            getBufferPlan: () => undefined,
            onBuffered: () => {},
            onError: vi.fn(),
        });

        const ms = FakeMediaSource.instances[0];
        ms.open();
        await flushMicrotasks(40);
        // Move forward to 100s first so [0..30s] is evicted, then seek backward to unbuffered 2s.
        element.currentTime = 100;
        element.dispatchEvent(new Event('seeking'));
        await flushMicrotasks(60);
        reads = 0;
        seeksMs.length = 0;

        element.currentTime = 2;
        element.dispatchEvent(new Event('seeking'));
        await flushMicrotasks(80);
        await vi.advanceTimersByTimeAsync(2_000);
        await flushMicrotasks(40);

        // Should seek once and stop once the sliding ahead window (~32s) is filled, never pumping/evicting to 600s EOF.
        expect(seeksMs).toEqual([2_000]);
        expect(reads).toBe(3);
        expect(ms.sourceBuffer!.ranges).toEqual([[10, 40]]);

        windowController.dispose();
    });

    it('stops repumping on microtasks once QuotaExceededError has already tightened to the minimum window', async () => {
        Object.assign(globalThis, { MediaSource: FakeMediaSource });
        const element = new FakeMediaElement();
        let reads = 0;

        const windowController = createMediaSourceWindow({
            element: element as unknown as HTMLMediaElement,
            mimeType: webmOpusMimeType,
            durationMs: 30_000,
            initSegment: new ArrayBuffer(4),
            behindMs: 2_000,
            aheadMs: 8_000,
            logCategory: 'test/ms',
            readChunk: async () => {
                ++reads;
                return { endMs: 5_000, eof: false, data: makeChunk(0, 5) };
            },
            seek: async () => {},
            getBufferPlan: () => undefined,
            onBuffered: () => {},
            onError: vi.fn(),
        });

        const ms = FakeMediaSource.instances[0];
        ms.open();
        const appendSpy = vi.spyOn(ms.sourceBuffer!, 'appendBuffer');
        // Let initSegment append, then force persistent QuotaExceededError on the first media chunk.
        let calls = 0;
        appendSpy.mockImplementation((bytes: ArrayBuffer) => {
            if (++calls >= 2) throw new DOMException('Quota exceeded', 'QuotaExceededError');
            return FakeSourceBuffer.prototype.appendBuffer.call(ms.sourceBuffer!, bytes);
        });

        await flushMicrotasks(20);
        // Should try the chunk once, see window cannot tighten further, and defer to interval/timeupdate without spinning.
        expect(reads).toBe(1);
        expect(calls).toBe(2);

        windowController.dispose();
    });

    it('does not touch sourceBuffer.buffered or fail when MediaSource closes while detached', async () => {
        Object.assign(globalThis, { MediaSource: FakeMediaSource });
        const element = new FakeMediaElement();
        const onError = vi.fn();

        const windowController = createMediaSourceWindow({
            element: element as unknown as HTMLMediaElement,
            mimeType: webmOpusMimeType,
            durationMs: 30_000,
            initSegment: new ArrayBuffer(4),
            behindMs: 5_000,
            aheadMs: 10_000,
            logCategory: 'test/ms',
            readChunk: async () => ({ endMs: 10_000, eof: true, data: makeChunk(0, 10) }),
            seek: async () => {},
            getBufferPlan: () => undefined,
            onBuffered: () => {},
            onError,
        });

        const ms = FakeMediaSource.instances[0];
        ms.open();
        await flushMicrotasks(20);
        const sb = ms.sourceBuffer!;
        ms.readyState = 'closed';
        Object.defineProperty(sb, 'buffered', {
            get() {
                throw new DOMException('Detached', 'InvalidStateError');
            },
        });

        element.dispatchEvent(new Event('seeking'));
        element.dispatchEvent(new Event('timeupdate'));
        sb.dispatchEvent(new Event('bufferedchange'));
        await flushMicrotasks(10);

        expect(onError).not.toHaveBeenCalled();
        windowController.dispose();
    });
});

describe('combinedBufferedRange', () => {
    it('returns the single active stream range or the non-empty overlap across all active streams', () => {
        expect(combinedBufferedRange([])).toBeUndefined();
        expect(combinedBufferedRange([{ startMs: 0, endMs: 10_000 }])).toEqual({ startMs: 0, endMs: 10_000 });
        expect(combinedBufferedRange([{ startMs: 5_000, endMs: 5_000 }])).toBeUndefined();
        expect(combinedBufferedRange([undefined])).toBeUndefined();
        expect(combinedBufferedRange([undefined, undefined])).toBeUndefined();
        expect(
            combinedBufferedRange([
                { startMs: 0, endMs: 12_000 },
                { startMs: 0, endMs: 30_000 },
            ])
        ).toEqual({ startMs: 0, endMs: 12_000 });
        expect(
            combinedBufferedRange([
                { startMs: 2_000, endMs: 30_000 },
                { startMs: 0, endMs: 8_000 },
            ])
        ).toEqual({ startMs: 2_000, endMs: 8_000 });
        expect(combinedBufferedRange([{ startMs: 0, endMs: 30_000 }, undefined])).toBeUndefined();
        expect(
            combinedBufferedRange([
                { startMs: 0, endMs: 10_000 },
                { startMs: 60_000, endMs: 70_000 },
            ])
        ).toBeUndefined();
    });
});
