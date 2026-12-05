import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IndexedSubtitleModel } from '@project/common';
import AnimationFrameTimingDriver from '@project/common/playback/media/animation-frame-timing-driver';
import type { AnimationFrameTimingSource } from '@project/common/playback/media/animation-frame-timing-driver';
import Clock from '@project/common/playback/media/clock';
import { emptyTimingDriverCallbacks, makeTimeline } from '@project/common/playback/playback-test-utils';
import PlaybackPlanExecutor from '@project/common/playback/plan/playback-plan-executor';
import type { PlaybackPlan } from '@project/common/playback/plan/playback-plan';
import PlaybackTimelineCursor from '@project/common/playback/timeline/playback-timeline-cursor';
import type { TimingDriverCallbacks } from '@project/common/playback/media/timing-driver';
import { SubtitleVisibility } from '@project/common/settings';

class FakeAnimationFrames {
    private nextHandle = 1;
    private callbacks = new Map<number, FrameRequestCallback>();
    private timeUpdateListeners = new Set<() => void>();

    requestAnimationFrameCallback(callback: FrameRequestCallback): number {
        const handle = this.nextHandle++;
        this.callbacks.set(handle, callback);
        return handle;
    }

    cancelAnimationFrameCallback(handle: number): void {
        this.callbacks.delete(handle);
    }

    addTimeUpdateListener(listener: () => void): void {
        this.timeUpdateListeners.add(listener);
    }

    removeTimeUpdateListener(listener: () => void): void {
        this.timeUpdateListeners.delete(listener);
    }

    timeUpdate(): void {
        for (const listener of this.timeUpdateListeners) listener();
    }

    present(): void {
        const callbacks = [...this.callbacks.values()];
        this.callbacks.clear();
        for (const callback of callbacks) callback(0);
    }
}

const setDocumentHidden = (hidden: boolean) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
};

beforeEach(() => setDocumentHidden(false));
afterEach(() => setDocumentHidden(false));

const flush = async () => {
    for (let i = 0; i < 10; ++i) await Promise.resolve();
};

const timingDriver = (
    clock: Clock,
    callbacks: Partial<TimingDriverCallbacks>,
    animationFrames: FakeAnimationFrames
): AnimationFrameTimingDriver => {
    const source: AnimationFrameTimingSource = {
        paused: () => !clock.running,
        durationMs: () => 6000,
        currentTimeMs: () => clock.time({ maxMs: Number.POSITIVE_INFINITY }),
        playbackRate: () => clock.rate,
        requestAnimationFrameCallback: (callback) => animationFrames.requestAnimationFrameCallback(callback),
        cancelAnimationFrameCallback: (handle) => animationFrames.cancelAnimationFrameCallback(handle),
        addEventListener: (type, listener) => {
            if (type === 'play') clock.onEvent('start', listener);
            if (type === 'pause') clock.onEvent('stop', listener);
            if (type === 'seeked') clock.onEvent('settime', listener);
            if (type === 'timeupdate') animationFrames.addTimeUpdateListener(listener);
        },
        removeEventListener: (type, listener) => {
            if (type === 'play') clock.removeEvent('start', listener);
            if (type === 'pause') clock.removeEvent('stop', listener);
            if (type === 'seeked') clock.removeEvent('settime', listener);
            if (type === 'timeupdate') animationFrames.removeTimeUpdateListener(listener);
        },
    };
    const driver = new AnimationFrameTimingDriver(source);
    driver.setCallbacks({ ...emptyTimingDriverCallbacks, ...callbacks });
    return driver;
};

describe('AnimationFrameTimingDriver', () => {
    it('uses timeupdate while hidden and resumes animation frames when visible', async () => {
        let nowMs = 0;
        const clock = new Clock(() => nowMs);
        const animationFrames = new FakeAnimationFrames();
        const updates: number[] = [];
        const driver = timingDriver(
            clock,
            {
                onTime: async (timestampMs) => {
                    updates.push(timestampMs);
                },
                onDiscontinuity: () => {},
            },
            animationFrames
        );
        setDocumentHidden(true);
        driver.bind();
        driver.setFrameTimingEnabled(true);
        clock.start();

        nowMs = 250;
        animationFrames.timeUpdate();
        await flush();
        expect(updates).toEqual([250]);

        setDocumentHidden(false);
        document.dispatchEvent(new Event('visibilitychange'));
        nowMs = 500;
        animationFrames.timeUpdate();
        await flush();
        expect(updates).toEqual([250]);

        animationFrames.present();
        await flush();
        expect(updates).toEqual([250, 500]);
        driver.unbind();
    });

    it('samples the millisecond clock while running and stops after the clock stops', async () => {
        let nowMs = 0;
        const clock = new Clock(() => nowMs);
        const animationFrames = new FakeAnimationFrames();
        const updates: number[] = [];
        const driver = timingDriver(
            clock,
            {
                onTime: async (timestampMs) => {
                    updates.push(timestampMs);
                },
                onDiscontinuity: () => {},
            },
            animationFrames
        );
        driver.bind();
        driver.setFrameTimingEnabled(true);

        clock.start();

        nowMs = 250;
        animationFrames.present();
        await flush();

        expect(updates).toEqual([250]);

        clock.stop();
        nowMs = 500;
        animationFrames.present();
        await flush();
        expect(updates).toEqual([250]);
        driver.unbind();
    });

    it('discards a queued frame when the clock stops during an update', async () => {
        let nowMs = 0;
        const clock = new Clock(() => nowMs);
        const animationFrames = new FakeAnimationFrames();
        const updates: number[] = [];
        let finishFirstUpdate!: () => void;
        const firstUpdate = new Promise<void>((resolve) => {
            finishFirstUpdate = resolve;
        });
        const driver = timingDriver(
            clock,
            {
                onTime: async (timestampMs) => {
                    updates.push(timestampMs);
                    if (updates.length === 1) await firstUpdate;
                },
                onDiscontinuity: () => {},
            },
            animationFrames
        );
        driver.bind();
        driver.setFrameTimingEnabled(true);
        clock.start();
        await flush();

        nowMs = 100;
        animationFrames.present();
        nowMs = 200;
        animationFrames.present();
        clock.stop();
        finishFirstUpdate();
        await flush();

        expect(updates).toEqual([100]);
        driver.unbind();
    });

    it('binds timing from the current clock timestamp', () => {
        const clock = new Clock(() => 0);
        const animationFrames = new FakeAnimationFrames();
        const discontinuities: number[] = [];
        const driver = timingDriver(
            clock,
            {
                onTime: async () => {},
                onDiscontinuity: (timestampMs) => discontinuities.push(timestampMs),
            },
            animationFrames
        );
        clock.setTime(2000, { paused: !clock.running });
        clock.start();
        driver.bind();
        driver.setFrameTimingEnabled(true);

        expect(discontinuities).toEqual([2000]);
        driver.unbind();
    });

    it('refreshes persistent state after dropped animation frames', async () => {
        let nowMs = 500;
        const clock = new Clock(() => nowMs);
        clock.setTime(nowMs, { paused: !clock.running });
        const animationFrames = new FakeAnimationFrames();
        const timeline = makeTimeline(
            [
                { text: 'one', start: 1000, end: 2000, originalStart: 1000, originalEnd: 2000, track: 0, index: 0 },
                { text: 'two', start: 3000, end: 4000, originalStart: 3000, originalEnd: 4000, track: 0, index: 1 },
            ],
            {
                durationMs: 5000,
                subtitleTriggerStartOffset: 0,
                subtitleTriggerEndOffset: 0,
                subtitleTriggerGapEndOffset: 0,
                subtitleTriggerGapStartOffset: 0,
            }
        );
        const cursor = new PlaybackTimelineCursor(timeline, clock.time({ maxMs: Number.POSITIVE_INFINITY }));
        const crossed: number[] = [];
        const driver = timingDriver(
            clock,
            {
                onTime: async (timestampMs) => {
                    crossed.push(...cursor.advance(timestampMs).map((group) => group.timestampMs));
                },
                onDiscontinuity: (timestampMs) => cursor.reset(timestampMs, { includeAtTimestamp: true }),
            },
            animationFrames
        );
        driver.bind();
        driver.setFrameTimingEnabled(true);
        clock.start();

        nowMs = 4500;
        animationFrames.present();
        await flush();

        expect(crossed).toEqual([4500]);
        driver.unbind();
    });

    it('reports a seek as a discontinuity without advancing across the skipped interval', async () => {
        const nowMs = 0;
        const clock = new Clock(() => nowMs);
        const animationFrames = new FakeAnimationFrames();
        const updates: number[] = [];
        const discontinuities: number[] = [];
        const driver = timingDriver(
            clock,
            {
                onTime: async (timestampMs) => {
                    updates.push(timestampMs);
                },
                onDiscontinuity: (timestampMs) => discontinuities.push(timestampMs),
            },
            animationFrames
        );
        driver.bind();
        driver.setFrameTimingEnabled(true);
        clock.start();
        await flush();
        clock.setTime(5000, { paused: !clock.running });
        animationFrames.present();
        await flush();

        expect(updates).toEqual([]);
        expect(discontinuities).toEqual([0, 0, 5000]);
        driver.unbind();
    });

    it('processes a seek while paused and remains idle afterward', () => {
        const clock = new Clock(() => 0);
        const animationFrames = new FakeAnimationFrames();
        const discontinuities: number[] = [];
        const driver = timingDriver(
            clock,
            {
                onTime: async () => {},
                onDiscontinuity: (timestampMs) => discontinuities.push(timestampMs),
            },
            animationFrames
        );
        driver.bind();
        driver.setFrameTimingEnabled(true);

        clock.setTime(3000, { paused: !clock.running });
        animationFrames.present();

        expect(discontinuities).toEqual([0, 3000]);
        driver.unbind();
    });

    it('processes a paused seek while hidden', async () => {
        const clock = new Clock(() => 0);
        const animationFrames = new FakeAnimationFrames();
        const discontinuities: number[] = [];
        const driver = timingDriver(
            clock,
            {
                onTime: async () => {},
                onDiscontinuity: (timestampMs) => discontinuities.push(timestampMs),
            },
            animationFrames
        );
        setDocumentHidden(true);
        driver.bind();
        driver.setFrameTimingEnabled(true);

        clock.setTime(3000, { paused: true });
        animationFrames.timeUpdate();
        await flush();

        expect(discontinuities).toEqual([0, 3000]);
        driver.unbind();
    });

    it('drives subtitle visibility without executing playback-mode actions', async () => {
        let nowMs = 0;
        const clock = new Clock(() => nowMs);
        clock.setTime(500, { paused: !clock.running });
        const animationFrames = new FakeAnimationFrames();
        const subtitle: IndexedSubtitleModel = {
            text: 'one',
            start: 1000,
            end: 2000,
            originalStart: 1000,
            originalEnd: 2000,
            track: 0,
            index: 0,
        };
        const plan: PlaybackPlan<IndexedSubtitleModel> = {
            tokenSelection: { onPause: new Map() },
            subtitleVisibility: SubtitleVisibility.whenDue,
            timelineSubtitles: {
                actionBlocks: [],
                hiddenSubtitleIndexes: [],
                durationMs: 3000,
                gapActionEndMs: 3000,
                blocks: [],
                displaySubtitles: [subtitle],
            },
            playbackRate: 1,
        };
        const playbackActions: string[] = [];
        const executor = new PlaybackPlanExecutor(plan, clock.time({ maxMs: Number.POSITIVE_INFINITY }), {
            play: async () => {},
            paused: () => !clock.running,
            pause: () => playbackActions.push('pause'),
            seek: async () => {
                playbackActions.push('seek');
            },
            setPlaybackRate: () => playbackActions.push('playback-rate'),
            correctAutoPause: async () => {
                playbackActions.push('correct-auto-pause');
                return { seekIssued: true };
            },
        });
        playbackActions.length = 0;
        const driver = timingDriver(
            clock,
            {
                onTime: (timestampMs) => executor.update(timestampMs, { lookaheadTimestampMs: undefined }),
                onDiscontinuity: (timestampMs) => {
                    executor.handleDiscontinuity(timestampMs);
                },
            },
            animationFrames
        );
        driver.bind();
        driver.setFrameTimingEnabled(true);
        clock.start();

        nowMs = 1000;
        animationFrames.present();
        await flush();

        nowMs = 2000;
        animationFrames.present();
        await flush();

        expect([
            executor.showingSubtitlesAt(1000).map(({ text }) => text),
            executor.showingSubtitlesAt(2000).map(({ text }) => text),
        ]).toEqual([['one'], []]);
        expect(playbackActions).toEqual([]);
        driver.unbind();
    });
});
