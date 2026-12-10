import { AutoPauseResumeMode, SubtitleVisibility } from '@project/common/settings';
import { emptyTimingDriverCallbacks, makeTimeline } from '@project/common/playback/playback-test-utils';
import { buildPlaybackPlan } from '@project/common/playback/plan/playback-plan';
import PlaybackPlanExecutor from '@project/common/playback/plan/playback-plan-executor';
import PlaybackTimelineCursor from '@project/common/playback/timeline/playback-timeline-cursor';
import VideoFrameTimingDriver from '@project/common/playback/media/video-frame-timing-driver';
import type { VideoFrameTimingSource } from '@project/common/playback/media/video-frame-timing-driver';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoPausePreference, PlayMode } from '@project/common/model';
import type { IndexedSubtitleModel } from '@project/common';
import type { TimingDriverCallbacks, TimingDriverEventCallbacks } from '@project/common/playback/media/timing-driver';

class FakeVideo extends EventTarget {
    currentTime = 0;
    playbackRate = 1;
    paused = true;
    ready = true;
    preservesPitch = true;
    volume = 1;
    muted = false;
    hasVideoTrack = true;
    requestVideoFrameCallbackCalls = 0;
    private nextHandle = 1;
    private callbacks = new Map<number, VideoFrameRequestCallback>();
    private presentedFrameCount = 0;

    requestVideoFrameCallback(callback: VideoFrameRequestCallback): number {
        this.requestVideoFrameCallbackCalls++;
        const handle = this.nextHandle++;
        this.callbacks.set(handle, callback);
        return handle;
    }

    cancelVideoFrameCallback(handle: number): void {
        this.callbacks.delete(handle);
    }

    play(): void {
        this.paused = false;
        this.dispatchEvent(new Event('play'));
    }

    pause(): void {
        this.paused = true;
        this.dispatchEvent(new Event('pause'));
    }

    seek(timestampMs: number): void {
        this.dispatchEvent(new Event('seeking'));
        this.currentTime = timestampMs;
        this.dispatchEvent(new Event('seeked'));
    }

    present(
        timestampMs: number,
        mediaTimeSeconds = timestampMs / 1000,
        expectedDisplayTimeMs = timestampMs,
        presentedFrames = this.presentedFrameCount + 1
    ): void {
        this.currentTime = timestampMs / 1000;
        this.presentedFrameCount = presentedFrames;
        const callbacks = [...this.callbacks.values()];
        this.callbacks.clear();
        for (const callback of callbacks) {
            callback(expectedDisplayTimeMs, {
                presentationTime: 0,
                expectedDisplayTime: expectedDisplayTimeMs,
                width: 0,
                height: 0,
                mediaTime: mediaTimeSeconds,
                presentedFrames,
                processingDuration: 0,
            });
        }
    }
}

const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
};

const flushAll = async () => {
    for (let i = 0; i < 10; ++i) await Promise.resolve();
};

const setDocumentHidden = (hidden: boolean) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
};

beforeEach(() => setDocumentHidden(false));
afterEach(() => setDocumentHidden(false));

const videoSource = (video: FakeVideo, currentTimeMs = () => video.currentTime * 1000): VideoFrameTimingSource => ({
    paused: () => video.paused,
    playbackRate: () => video.playbackRate,
    durationMs: () => 120_000,
    currentTimeMs,
    ready: () => video.ready,
    preservesPitch: () => video.preservesPitch,
    volume: () => video.volume,
    muted: () => video.muted,
    subscribePlaybackRequests: () => () => {},
    hasVideoTrack: () => video.hasVideoTrack,
    frameTimestampMs: () => undefined,
    externalSeekEvents: false,
    requestVideoFrameCallback: (callback) => video.requestVideoFrameCallback(callback),
    cancelVideoFrameCallback: (handle) => video.cancelVideoFrameCallback(handle),
    addEventListener: (type, listener) => video.addEventListener(type, listener),
    removeEventListener: (type, listener) => video.removeEventListener(type, listener),
});

const timingDriver = (
    source: VideoFrameTimingSource,
    callbacks: Partial<TimingDriverCallbacks>
): VideoFrameTimingDriver => {
    const eventCallbacks: TimingDriverEventCallbacks = {
        onPlay: () => {},
        onPause: () => {},
        onEnded: () => {},
        onSeeked: () => {},
        onPlaybackRateChanged: () => {},
        onDurationChanged: () => {},
        onError: () => {},
    };
    const driver = new VideoFrameTimingDriver(source, eventCallbacks);
    driver.setCallbacks({ ...emptyTimingDriverCallbacks, ...callbacks });
    return driver;
};

describe('VideoFrameTimingDriver', () => {
    it('classifies internal and user seek starts', async () => {
        const video = new FakeVideo();
        const seekStarts: string[] = [];
        const driver = timingDriver(videoSource(video), {
            onSeekStarted: (cause) => seekStarts.push(cause),
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        const internalSeeked = driver.beginInternalSeek();
        video.seek(3);
        await internalSeeked;
        video.dispatchEvent(new Event('seeking'));

        expect(seekStarts).toEqual(['internal-seek', 'user-seek']);
        driver.unbind();
    });

    it('resolves internal seek completion from the native seeked event', async () => {
        const video = new FakeVideo();
        const driver = timingDriver(videoSource(video), {});
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        const seeked = driver.beginInternalSeek();
        video.seek(3);
        await expect(seeked).resolves.toBe('completed');

        expect(video.currentTime).toBe(3);
        driver.unbind();
    });

    it('rejects a pending seek when the media owner reports an error', async () => {
        const video = new FakeVideo();
        const driver = timingDriver(videoSource(video), {});
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        const seeked = driver.beginInternalSeek();
        video.dispatchEvent(new Event('error'));

        await expect(seeked).rejects.toThrow('Media seek failed');
        driver.unbind();
    });

    it('settles a pending seek when unbound before the owner finishes loading', async () => {
        const video = new FakeVideo();
        const driver = timingDriver(videoSource(video), {});
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        const seeked = driver.beginInternalSeek();
        driver.unbind();

        await expect(seeked).resolves.toBe('cancelled');
    });

    it('uses owner-supplied seek events without also listening to native seek events', async () => {
        const video = new FakeVideo();
        const timestamps: number[] = [];
        const driver = timingDriver(
            { ...videoSource(video), externalSeekEvents: true },
            { onDiscontinuity: (timestampMs) => timestamps.push(timestampMs) }
        );
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        const seeked = driver.beginInternalSeek();
        video.dispatchEvent(new Event('seeking'));
        driver.externalSeekStarted();
        driver.externalSeeked(3000);
        await expect(seeked).resolves.toBe('completed');
        await flush();

        expect(timestamps).toContain(3000);
        driver.unbind();
    });

    it('reports a cancelled owner-supplied seek distinctly from a completed seek', async () => {
        const video = new FakeVideo();
        const driver = timingDriver({ ...videoSource(video), externalSeekEvents: true }, {});
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        const seeked = driver.beginInternalSeek();
        driver.externalSeekStarted();
        driver.externalSeekCanceled();

        await expect(seeked).resolves.toBe('cancelled');
        driver.unbind();
    });

    it('preserves an internal marker across duplicate seeking events', () => {
        const video = new FakeVideo();
        const cancellations: boolean[] = [];
        const driver = timingDriver(videoSource(video), {
            onCancel: ({ preserveExpectedDiscontinuity }) => cancellations.push(preserveExpectedDiscontinuity),
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        void driver.beginInternalSeek();
        video.dispatchEvent(new Event('seeking'));
        video.dispatchEvent(new Event('seeking'));

        expect(cancellations).toEqual([true, true]);
        driver.unbind();
    });

    it('forwards media events through callbacks and detaches them on unbind', async () => {
        const video = new FakeVideo();
        const events: string[] = [];
        const driver = new VideoFrameTimingDriver(videoSource(video), {
            onPlay: () => events.push('play'),
            onPause: () => events.push('pause'),
            onEnded: () => events.push('ended'),
            onSeeked: (timestampMs) => events.push(`seeked:${timestampMs}`),
            onPlaybackRateChanged: (rate) => events.push(`rate:${rate}`),
            onDurationChanged: () => events.push('duration'),
            onError: () => events.push('error'),
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        video.play();
        await flush();
        video.playbackRate = 1.5;
        video.dispatchEvent(new Event('ratechange'));
        video.dispatchEvent(new Event('durationchange'));
        video.currentTime = 2;
        video.dispatchEvent(new Event('timeupdate'));
        video.seek(3);
        video.pause();
        video.dispatchEvent(new Event('ended'));
        video.dispatchEvent(new Event('error'));

        expect(events).toEqual(['play', 'rate:1.5', 'duration', 'seeked:3000', 'pause', 'ended', 'error']);
        driver.unbind();

        video.play();
        video.pause();
        video.dispatchEvent(new Event('ended'));
        expect(events).toEqual(['play', 'rate:1.5', 'duration', 'seeked:3000', 'pause', 'ended', 'error']);
    });

    it('ignores playback-rate changes to 0 while seeking', () => {
        const video = new FakeVideo();
        const playbackRates: number[] = [];
        const driver = new VideoFrameTimingDriver(videoSource(video), {
            onPlay: () => {},
            onPause: () => {},
            onEnded: () => {},
            onSeeked: () => {},
            onPlaybackRateChanged: (playbackRate) => playbackRates.push(playbackRate),
            onDurationChanged: () => {},
            onError: () => {},
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        video.dispatchEvent(new Event('seeking'));
        video.playbackRate = 0;
        video.dispatchEvent(new Event('ratechange'));

        video.playbackRate = 1;
        video.dispatchEvent(new Event('ratechange'));
        expect(playbackRates).toEqual([1]);

        video.dispatchEvent(new Event('seeked'));
        video.playbackRate = 2;
        video.dispatchEvent(new Event('ratechange'));

        expect(playbackRates).toEqual([1, 2]);
        driver.unbind();
    });

    it('samples presented frames while playing and stops updating when paused', async () => {
        const video = new FakeVideo();
        const updates: number[] = [];
        const driver = timingDriver(videoSource(video), {
            onTime: async (timestampMs) => {
                updates.push(timestampMs);
            },
            onDiscontinuity: () => {},
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        video.play();
        video.present(100);
        await flush();
        expect(updates).toEqual([100]);

        video.pause();
        video.present(200);
        await flush();
        expect(updates).toEqual([100]);
        driver.unbind();
    });

    it('discards a queued frame when playback pauses during an update', async () => {
        const video = new FakeVideo();
        const updates: number[] = [];
        let finishFirstUpdate!: () => void;
        const firstUpdate = new Promise<void>((resolve) => {
            finishFirstUpdate = resolve;
        });
        const driver = timingDriver(videoSource(video), {
            onTime: async (timestampMs) => {
                updates.push(timestampMs);
                if (updates.length === 1) await firstUpdate;
            },
            onDiscontinuity: () => {},
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();
        await flush();

        video.present(100);
        video.present(200);
        video.pause();
        finishFirstUpdate();
        await flush();

        expect(updates).toEqual([100]);
        driver.unbind();
    });

    it('serializes a seek discontinuity after the active frame update', async () => {
        const video = new FakeVideo();
        const events: string[] = [];
        let finishFirstUpdate!: () => void;
        const firstUpdate = new Promise<void>((resolve) => {
            finishFirstUpdate = resolve;
        });
        const driver = timingDriver(videoSource(video), {
            onTime: async (timestampMs) => {
                events.push(`start:${timestampMs}`);
                if (timestampMs === 100) {
                    await firstUpdate;
                    events.push('finish:100');
                }
            },
            onDiscontinuity: (timestampMs) => events.push(`discontinuity:${timestampMs}`),
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();
        await flush();

        video.present(100);
        video.seek(0.5);
        video.present(600);

        expect(events).toEqual(['discontinuity:0', 'start:100']);
        finishFirstUpdate();
        await flush();

        expect(events).toEqual(['discontinuity:0', 'start:100', 'finish:100', 'discontinuity:500', 'start:600']);
        driver.unbind();
    });

    it('forwards the presented frame media time instead of sampling currentTime', async () => {
        const video = new FakeVideo();
        const updates: number[] = [];
        const driver = timingDriver(videoSource(video), {
            onTime: async (timestampMs) => {
                updates.push(timestampMs);
            },
            onDiscontinuity: () => {},
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();

        video.present(9000, 0.25);
        await flush();

        expect(video.currentTime).toBe(9);
        expect(updates).toEqual([250]);
        driver.unbind();
    });

    it('uses an adapter-provided frame timestamp when frame metadata is not content time', async () => {
        const video = new FakeVideo();
        let contentTimeMs = 4321;
        const updates: number[] = [];
        const driver = timingDriver(
            {
                ...videoSource(video, () => contentTimeMs),
                frameTimestampMs: () => contentTimeMs,
            },
            {
                onTime: async (timestampMs) => {
                    updates.push(timestampMs);
                },
                onDiscontinuity: () => {},
            }
        );
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();

        video.present(9000, 0.25);
        await flush();

        expect(driver.currentTimeMs()).toBe(4321);
        expect(updates).toEqual([4321]);
        contentTimeMs = 4500;
        expect(driver.currentTimeMs()).toBe(4500);
        driver.unbind();
    });

    it('uses a media-time default frame duration before sampling display cadence', () => {
        const video = new FakeVideo();
        video.playbackRate = 1.5;
        const driver = timingDriver(videoSource(video), {});
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        expect(driver.frameTimeMs()).toBeCloseTo(1000 / 60);
        driver.unbind();
    });

    it('estimates the next frame media time from display cadence and playback rate', async () => {
        const video = new FakeVideo();
        video.playbackRate = 1.5;
        const updates: [number, number | undefined][] = [];
        const driver = timingDriver(videoSource(video), {
            onTime: async (timestampMs, { lookaheadTimestampMs }) => {
                updates.push([timestampMs, lookaheadTimestampMs]);
            },
            onDiscontinuity: () => {},
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();
        await flush();

        video.present(1000, 1, 1000);
        video.present(1016.667, 1.016667, 1016.667);
        await flush();

        expect(updates[0]).toEqual([1000, undefined]);
        expect(updates[1][0]).toBeCloseTo(1016.667);
        expect(updates[1][1]).toBeCloseTo(1041.667);
        expect(driver.frameTimeMs()).toBeCloseTo((1000 / 60) * 1.5);
        driver.unbind();
    });

    it('processes audio-only timeupdate events without lookahead prediction', async () => {
        const video = new FakeVideo();
        video.hasVideoTrack = false;
        video.playbackRate = 1.5;
        const updates: [number, number | undefined][] = [];
        const driver = timingDriver(videoSource(video), {
            onTime: async (timestampMs, { lookaheadTimestampMs }) => {
                updates.push([timestampMs, lookaheadTimestampMs]);
            },
            onDiscontinuity: () => {},
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();

        video.currentTime = 0.25;
        video.dispatchEvent(new Event('timeupdate'));
        await flush();

        video.currentTime = 0.5;
        video.dispatchEvent(new Event('timeupdate'));
        await flush();

        expect(updates).toEqual([
            [250, undefined],
            [500, undefined],
        ]);
        driver.unbind();
    });

    it('polls time updates every 50 ms without prediction', async () => {
        vi.useFakeTimers();
        try {
            const video = new FakeVideo();
            video.hasVideoTrack = false;
            const updates: [number, number | undefined][] = [];
            const driver = timingDriver(videoSource(video), {
                onTime: async (timestampMs, { lookaheadTimestampMs }) => {
                    updates.push([timestampMs, lookaheadTimestampMs]);
                },
                onDiscontinuity: () => {},
            });

            driver.bind(() => {});
            driver.setFrameTimingEnabled(true);
            video.play();

            video.currentTime = 0.05;
            vi.advanceTimersByTime(50);
            await flush();

            video.currentTime = 0.075;
            video.dispatchEvent(new Event('timeupdate'));
            await flush();

            expect(updates).toEqual([
                [50, undefined],
                [75, undefined],
            ]);

            video.currentTime = 0.1;
            vi.advanceTimersByTime(50);
            await flush();
            expect(updates).toEqual([
                [50, undefined],
                [75, undefined],
                [100, undefined],
            ]);

            video.pause();
            const updateCountWhilePaused = updates.length;
            video.currentTime = 0.2;
            vi.advanceTimersByTime(100);
            await flush();
            expect(updates).toHaveLength(updateCountWhilePaused);

            driver.unbind();
        } finally {
            vi.useRealTimers();
        }
    });

    it('falls back to polling while an unresponsive video frame callback remains pending', async () => {
        vi.useFakeTimers();
        try {
            const video = new FakeVideo();
            const updates: number[] = [];
            const driver = timingDriver(videoSource(video), {
                onTime: async (timestampMs) => {
                    updates.push(timestampMs);
                },
                onDiscontinuity: () => {},
            });

            driver.bind(() => {});
            driver.setFrameTimingEnabled(true);
            video.play();
            expect(video.requestVideoFrameCallbackCalls).toBe(1);

            video.currentTime = 1;
            vi.advanceTimersByTime(1000);
            vi.advanceTimersByTime(50);
            await flush();

            expect(updates).toEqual([1000]);
            expect(video.requestVideoFrameCallbackCalls).toBe(1);

            driver.unbind();
        } finally {
            vi.useRealTimers();
        }
    });

    it('stops fallback polling when frame callbacks recover and restarts it after an unhealthy check window', async () => {
        vi.useFakeTimers();
        try {
            const video = new FakeVideo();
            const updates: number[] = [];
            const driver = timingDriver(videoSource(video), {
                onTime: async (timestampMs) => {
                    updates.push(timestampMs);
                },
                onDiscontinuity: () => {},
            });

            driver.bind(() => {});
            driver.setFrameTimingEnabled(true);
            video.play();
            vi.advanceTimersByTime(1000);
            video.currentTime = 1;
            vi.advanceTimersByTime(50);
            await flush();
            expect(updates).toEqual([1000]);

            video.present(1100);
            await flush();
            expect(updates).toEqual([1000, 1100]);
            expect(video.requestVideoFrameCallbackCalls).toBe(2);

            video.currentTime = 1.2;
            vi.advanceTimersByTime(1949);
            await flush();
            expect(updates).toEqual([1000, 1100]);

            vi.advanceTimersByTime(1);
            video.currentTime = 3;
            vi.advanceTimersByTime(50);
            await flush();
            expect(updates).toEqual([1000, 1100, 3000]);

            driver.unbind();
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not activate the frame callback watchdog while paused', async () => {
        vi.useFakeTimers();
        try {
            const video = new FakeVideo();
            const updates: number[] = [];
            const driver = timingDriver(videoSource(video), {
                onTime: async (timestampMs) => {
                    updates.push(timestampMs);
                },
                onDiscontinuity: () => {},
            });

            driver.bind(() => {});
            driver.setFrameTimingEnabled(true);
            video.play();
            video.pause();
            video.currentTime = 1;
            vi.advanceTimersByTime(2000);
            await flush();

            expect(updates).toEqual([]);
            driver.unbind();
        } finally {
            vi.useRealTimers();
        }
    });

    it('accounts for submitted frames missed between callbacks', () => {
        const video = new FakeVideo();
        video.playbackRate = 2;
        const driver = timingDriver(videoSource(video), {});
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();

        video.present(1000, 1, 1000, 1);
        video.present(1016.667, 1.016667, 1016.667, 3);

        expect(driver.frameTimeMs()).toBeCloseTo(1000 / 60);
        driver.unbind();
    });

    it('refreshes persistent state when high-rate playback skips several frames', async () => {
        const video = new FakeVideo();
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
        const cursor = new PlaybackTimelineCursor(timeline, 500);
        const crossed: number[] = [];
        const driver = timingDriver(videoSource(video), {
            onTime: async (timestampMs) => {
                crossed.push(...cursor.advance(timestampMs).map((group) => group.timestampMs));
            },
            onDiscontinuity: (timestampMs) => cursor.reset(timestampMs, { includeAtTimestamp: true }),
        });
        video.currentTime = 0.5;
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();

        video.present(4500);
        await flush();

        expect(crossed).toEqual([4500]);
        driver.unbind();
    });

    it('resets on a seek instead of replaying crossed boundaries', async () => {
        const video = new FakeVideo();
        const updates: number[] = [];
        const discontinuities: number[] = [];
        const driver = timingDriver(videoSource(video), {
            onTime: async (timestampMs) => {
                updates.push(timestampMs);
            },
            onDiscontinuity: (timestampMs) => discontinuities.push(timestampMs),
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();
        video.dispatchEvent(new Event('seeking'));
        video.currentTime = 5;
        video.dispatchEvent(new Event('seeked'));
        await flush();

        expect(updates).toEqual([]);
        expect(discontinuities).toEqual([0, 5000]);
        driver.unbind();
    });

    it('publishes a paused seek discontinuity without waiting for a frame callback', async () => {
        const video = new FakeVideo();
        const discontinuities: number[] = [];
        const driver = timingDriver(videoSource(video), {
            onTime: async () => {},
            onDiscontinuity: (timestampMs) => discontinuities.push(timestampMs),
        });
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        video.seek(5);
        await flush();

        expect(discontinuities).toEqual([0, 5000]);
        driver.unbind();
    });

    it('preserves a bounded repeat count when end auto-pause resumes into a repeat seek', async () => {
        const video = new FakeVideo();
        const subtitle: IndexedSubtitleModel = {
            text: 'one',
            start: 1000,
            end: 2000,
            originalStart: 1000,
            originalEnd: 2000,
            track: 0,
            index: 0,
        };
        const plan = buildPlaybackPlan({
            sources: [],
            subtitles: [subtitle],
            durationMs: 3000,
            playModes: new Set([PlayMode.autoPause, PlayMode.repeat]),
            autoPausePreference: AutoPausePreference.atEnd,
            subtitleTriggerStartOffset: 0,
            subtitleTriggerEndOffset: 0,
            subtitleTriggerGapEndOffset: 0,
            subtitleTriggerGapStartOffset: 0,
            repeatCountPreference: 1,
            repeatsBeforeShowingSubtitles: 0,
            condensedPlaybackMinimumSkipIntervalMs: 500,
            playbackRate: 1,
            fastForwardModePlaybackRate: 2.5,
            fastForwardPlaybackMinimumSkipIntervalMs: 500,
            autoPauseResumeMode: AutoPauseResumeMode.manual,
            autoPauseResumeDelayMs: 300,
            autoPauseFixedDurationMs: 2000,
            autoPauseMinimumDurationMs: 500,
            autoPauseMaximumDurationMs: 2000,
            autoPauseTimePerCharacterMs: 100,
            subtitleVisibility: SubtitleVisibility.whenDue,
        });
        const repeatSeeks: number[] = [];
        const driverRef: { current?: VideoFrameTimingDriver } = {};
        const executor = new PlaybackPlanExecutor(plan, video.currentTime * 1000, {
            play: async () => {},
            paused: () => video.paused,
            pause: () => video.pause(),
            seek: async (timestampMs) => {
                repeatSeeks.push(timestampMs);
                void driverRef.current!.beginInternalSeek();
                video.seek(timestampMs / 1000);
            },
            setPlaybackRate: () => {},
            correctAutoPause: async (timestampMs) => {
                void driverRef.current!.beginInternalSeek();
                video.seek(timestampMs / 1000);
                return { seekIssued: true };
            },
        });
        const driver = timingDriver(videoSource(video), {
            onTime: (timestampMs) => executor.update(timestampMs, { lookaheadTimestampMs: undefined }),
            onDiscontinuity: (timestampMs) => executor.handleDiscontinuity(timestampMs),
            onCancel: (options) => executor.cancelPendingOperations(options),
            onPlaybackStarted: () => executor.playbackStarted(),
        });
        driverRef.current = driver;
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        video.play();
        video.present(2100);
        await flush();
        video.play();
        await flush();
        video.present(2100);
        await flush();
        video.play();
        await flush();

        expect(repeatSeeks).toEqual([1000]);

        driver.unbind();
    });

    it('does not re-enter a negative-offset start after correcting it with auto-pause', async () => {
        const video = new FakeVideo();
        video.currentTime = 3.5;
        video.paused = false;
        video.pause = () => {
            video.paused = true;
        };
        const subtitle: IndexedSubtitleModel = {
            text: 'one',
            start: 4000,
            end: 5000,
            originalStart: 4000,
            originalEnd: 5000,
            track: 0,
            index: 0,
        };
        const plan = buildPlaybackPlan({
            sources: [],
            subtitles: [subtitle],
            durationMs: 6000,
            playModes: new Set([PlayMode.autoPause]),
            autoPausePreference: AutoPausePreference.atStart,
            subtitleTriggerStartOffset: -250,
            subtitleTriggerEndOffset: 0,
            subtitleTriggerGapEndOffset: 0,
            subtitleTriggerGapStartOffset: 0,
            repeatCountPreference: 0,
            repeatsBeforeShowingSubtitles: 0,
            condensedPlaybackMinimumSkipIntervalMs: 500,
            playbackRate: 1,
            fastForwardModePlaybackRate: 2.5,
            fastForwardPlaybackMinimumSkipIntervalMs: 500,
            autoPauseResumeMode: AutoPauseResumeMode.manual,
            autoPauseResumeDelayMs: 300,
            autoPauseFixedDurationMs: 2000,
            autoPauseMinimumDurationMs: 500,
            autoPauseMaximumDurationMs: 2000,
            autoPauseTimePerCharacterMs: 100,
            subtitleVisibility: SubtitleVisibility.whenDue,
        });
        const seeks: number[] = [];
        const pauses: number[] = [];
        const driverRef: { current?: VideoFrameTimingDriver } = {};
        const executor = new PlaybackPlanExecutor(plan, 3500, {
            play: async () => video.play(),
            paused: () => video.paused,
            pause: () => {
                pauses.push(video.currentTime * 1000);
                video.pause();
            },
            seek: async (timestampMs) => {
                seeks.push(timestampMs);
                void driverRef.current!.beginInternalSeek();
                video.seek(timestampMs / 1000);
            },
            setPlaybackRate: () => {},
            correctAutoPause: async (timestampMs) => {
                seeks.push(timestampMs);
                void driverRef.current!.beginInternalSeek();
                video.seek(timestampMs / 1000);
                return { seekIssued: true };
            },
        });
        const driver = timingDriver(videoSource(video), {
            onTime: (timestampMs) => executor.update(timestampMs, { lookaheadTimestampMs: undefined }),
            onDiscontinuity: (timestampMs) => executor.handleDiscontinuity(timestampMs),
            onCancel: (options) => executor.cancelPendingOperations(options),
            onPlaybackStarted: () => executor.playbackStarted(),
        });
        driverRef.current = driver;
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        video.play();
        video.present(4000);
        await flushAll();

        expect(pauses).toEqual([4000]);
        expect(seeks).toEqual([3750]);

        video.play();
        video.present(3800);
        await flushAll();

        expect(pauses).toEqual([4000]);
        expect(seeks).toEqual([3750]);
        driver.unbind();
    });

    it('does not repeat a condensed seek after a late pause at a negative-offset start', async () => {
        const video = new FakeVideo();
        video.currentTime = 1.5;
        video.paused = false;
        video.pause = () => {
            video.paused = true;
        };
        const subtitles: IndexedSubtitleModel[] = [
            {
                text: 'one',
                start: 1000,
                end: 2000,
                originalStart: 1000,
                originalEnd: 2000,
                track: 0,
                index: 0,
            },
            {
                text: 'two',
                start: 4000,
                end: 5000,
                originalStart: 4000,
                originalEnd: 5000,
                track: 0,
                index: 1,
            },
        ];
        const plan = buildPlaybackPlan({
            sources: [],
            subtitles,
            durationMs: 6000,
            playModes: new Set([PlayMode.autoPause, PlayMode.condensed]),
            autoPausePreference: AutoPausePreference.atStart,
            subtitleTriggerStartOffset: -250,
            subtitleTriggerEndOffset: 0,
            subtitleTriggerGapEndOffset: 0,
            subtitleTriggerGapStartOffset: 0,
            repeatCountPreference: 0,
            repeatsBeforeShowingSubtitles: 0,
            condensedPlaybackMinimumSkipIntervalMs: 500,
            playbackRate: 1,
            fastForwardModePlaybackRate: 2.5,
            fastForwardPlaybackMinimumSkipIntervalMs: 500,
            autoPauseResumeMode: AutoPauseResumeMode.manual,
            autoPauseResumeDelayMs: 300,
            autoPauseFixedDurationMs: 2000,
            autoPauseMinimumDurationMs: 500,
            autoPauseMaximumDurationMs: 2000,
            autoPauseTimePerCharacterMs: 100,
            subtitleVisibility: SubtitleVisibility.whenDue,
        });
        const seeks: number[] = [];
        const pauses: number[] = [];
        const discontinuities: number[] = [];
        const driverRef: { current?: VideoFrameTimingDriver } = {};
        const executor = new PlaybackPlanExecutor(plan, 1500, {
            play: async () => video.play(),
            paused: () => video.paused,
            pause: () => {
                pauses.push(video.currentTime * 1000);
                video.pause();
            },
            seek: async (timestampMs) => {
                seeks.push(timestampMs);
                void driverRef.current!.beginInternalSeek();
                video.seek(timestampMs / 1000);
                video.dispatchEvent(new Event('pause'));
            },
            setPlaybackRate: () => {},
            correctAutoPause: async () => ({ seekIssued: false }),
        });
        const driver = timingDriver(videoSource(video), {
            onTime: (timestampMs) => executor.update(timestampMs, { lookaheadTimestampMs: undefined }),
            onDiscontinuity: (timestampMs) => {
                discontinuities.push(timestampMs);
                executor.handleDiscontinuity(timestampMs);
            },
            onCancel: (options) => executor.cancelPendingOperations(options),
            onPlaybackStarted: () => executor.playbackStarted(),
        });
        driverRef.current = driver;
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        video.play();
        await flushAll();
        await executor.update(2100, { lookaheadTimestampMs: undefined });
        await flushAll();

        expect(pauses).toEqual([3750]);
        expect(seeks).toEqual([3750]);
        expect(discontinuities).toEqual([1500, 3750]);

        video.play();
        video.present(3800);
        await flushAll();

        expect(pauses).toEqual([3750]);
        expect(seeks).toEqual([3750]);
        driver.unbind();
    });

    it('preserves internal repeat counts but resets them after an external native seek', async () => {
        const video = new FakeVideo();
        const subtitle: IndexedSubtitleModel = {
            text: 'one',
            start: 1000,
            end: 2000,
            originalStart: 1000,
            originalEnd: 2000,
            track: 0,
            index: 0,
        };
        const plan = buildPlaybackPlan({
            sources: [],
            subtitles: [subtitle],
            durationMs: 3000,
            playModes: new Set([PlayMode.repeat]),
            autoPausePreference: AutoPausePreference.atEnd,
            subtitleTriggerStartOffset: 0,
            subtitleTriggerEndOffset: 0,
            subtitleTriggerGapEndOffset: 0,
            subtitleTriggerGapStartOffset: 0,
            repeatCountPreference: 1,
            repeatsBeforeShowingSubtitles: 0,
            condensedPlaybackMinimumSkipIntervalMs: 500,
            playbackRate: 1,
            fastForwardModePlaybackRate: 2.5,
            fastForwardPlaybackMinimumSkipIntervalMs: 500,
            autoPauseResumeMode: AutoPauseResumeMode.manual,
            autoPauseResumeDelayMs: 300,
            autoPauseFixedDurationMs: 2000,
            autoPauseMinimumDurationMs: 500,
            autoPauseMaximumDurationMs: 2000,
            autoPauseTimePerCharacterMs: 100,
            subtitleVisibility: SubtitleVisibility.whenDue,
        });
        const repeatSeeks: number[] = [];
        const discontinuities: number[] = [];
        const driverRef: { current?: VideoFrameTimingDriver } = {};
        const executor = new PlaybackPlanExecutor(plan, video.currentTime * 1000, {
            play: async () => {},
            paused: () => video.paused,
            pause: () => video.pause(),
            seek: async (timestampMs) => {
                repeatSeeks.push(timestampMs);
                void driverRef.current!.beginInternalSeek();
                video.seek(timestampMs / 1000);
            },
            setPlaybackRate: () => {},
            correctAutoPause: async (timestampMs) => {
                void driverRef.current!.beginInternalSeek();
                video.seek(timestampMs / 1000);
                return { seekIssued: true };
            },
        });
        const driver = timingDriver(videoSource(video), {
            onTime: (timestampMs) => executor.update(timestampMs, { lookaheadTimestampMs: undefined }),
            onDiscontinuity: (timestampMs) => {
                discontinuities.push(timestampMs);
                executor.handleDiscontinuity(timestampMs);
            },
            onCancel: (options) => executor.cancelPendingOperations(options),
            onPlaybackStarted: () => executor.playbackStarted(),
        });
        driverRef.current = driver;
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        video.play();
        video.present(2100);
        await flushAll();
        video.present(2100);
        await flushAll();

        expect(repeatSeeks).toEqual([1000]);

        video.seek(1.5);
        await flushAll();
        expect(discontinuities).toContain(1500);
        video.present(2100);
        await flushAll();

        expect(repeatSeeks).toEqual([1000, 1000]);

        driver.unbind();
    });

    it('does not skip the bounded repeat before condensed playback resumes', async () => {
        const video = new FakeVideo();
        const subtitles: IndexedSubtitleModel[] = [
            {
                text: 'one',
                start: 1000,
                end: 2000,
                originalStart: 1000,
                originalEnd: 2000,
                track: 0,
                index: 0,
            },
            {
                text: 'two',
                start: 4000,
                end: 5000,
                originalStart: 4000,
                originalEnd: 5000,
                track: 0,
                index: 1,
            },
        ];
        const plan = buildPlaybackPlan({
            sources: [],
            subtitles,
            durationMs: 6000,
            playModes: new Set([PlayMode.condensed, PlayMode.repeat]),
            autoPausePreference: AutoPausePreference.atEnd,
            subtitleTriggerStartOffset: 0,
            subtitleTriggerEndOffset: 0,
            subtitleTriggerGapEndOffset: 0,
            subtitleTriggerGapStartOffset: 0,
            repeatCountPreference: 1,
            repeatsBeforeShowingSubtitles: 0,
            condensedPlaybackMinimumSkipIntervalMs: 500,
            playbackRate: 1,
            fastForwardModePlaybackRate: 2.5,
            fastForwardPlaybackMinimumSkipIntervalMs: 500,
            autoPauseResumeMode: AutoPauseResumeMode.manual,
            autoPauseResumeDelayMs: 300,
            autoPauseFixedDurationMs: 2000,
            autoPauseMinimumDurationMs: 500,
            autoPauseMaximumDurationMs: 2000,
            autoPauseTimePerCharacterMs: 100,
            subtitleVisibility: SubtitleVisibility.whenDue,
        });
        const seeks: number[] = [];
        const driverRef: { current?: VideoFrameTimingDriver } = {};
        const executor = new PlaybackPlanExecutor(plan, video.currentTime * 1000, {
            play: async () => {},
            paused: () => video.paused,
            pause: () => video.pause(),
            seek: async (timestampMs) => {
                seeks.push(timestampMs);
                void driverRef.current!.beginInternalSeek();
                video.seek(timestampMs / 1000);
            },
            setPlaybackRate: () => {},
            correctAutoPause: async (timestampMs) => {
                void driverRef.current!.beginInternalSeek();
                video.seek(timestampMs / 1000);
                return { seekIssued: true };
            },
        });
        const driver = timingDriver(videoSource(video), {
            onTime: (timestampMs) => executor.update(timestampMs, { lookaheadTimestampMs: undefined }),
            onDiscontinuity: (timestampMs) => executor.handleDiscontinuity(timestampMs),
            onCancel: (options) => executor.cancelPendingOperations(options),
            onPlaybackStarted: () => executor.playbackStarted(),
        });
        driverRef.current = driver;
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);

        video.play();
        video.present(2100);
        await flushAll();
        video.present(2100);
        await flushAll();

        expect(seeks).toEqual([1000, 3999]);

        driver.unbind();
    });

    it('uses timeupdate while hidden and resumes video frame callbacks when visible', async () => {
        const video = new FakeVideo();
        const source = videoSource(video);
        let timeupdateAdds = 0;
        let timeupdateRemoves = 0;
        const updates: number[] = [];
        const driver = timingDriver(
            {
                ...source,
                addEventListener: (type, listener) => {
                    if (type === 'timeupdate') timeupdateAdds++;
                    source.addEventListener(type, listener);
                },
                removeEventListener: (type, listener) => {
                    if (type === 'timeupdate') timeupdateRemoves++;
                    source.removeEventListener(type, listener);
                },
            },
            {
                onTime: async (timestampMs) => {
                    updates.push(timestampMs);
                },
                onDiscontinuity: () => {},
            }
        );
        setDocumentHidden(true);
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        document.dispatchEvent(new Event('visibilitychange'));
        document.dispatchEvent(new Event('visibilitychange'));
        expect(timeupdateAdds).toBe(1);
        video.play();
        video.currentTime = 0.25;
        video.dispatchEvent(new Event('timeupdate'));
        await flush();

        expect(updates).toEqual([250]);

        setDocumentHidden(false);
        document.dispatchEvent(new Event('visibilitychange'));
        expect(timeupdateRemoves).toBe(0);
        video.currentTime = 0.5;
        video.dispatchEvent(new Event('timeupdate'));
        await flush();

        expect(updates).toEqual([250, 500]);
        video.present(750);
        await flush();

        expect(updates).toEqual([250, 500, 750]);
        expect(timeupdateRemoves).toBe(1);
        driver.unbind();
    });

    it('keeps timeupdate active while probing for video frames after metadata changes', async () => {
        const video = new FakeVideo();
        video.hasVideoTrack = false;
        const updates: number[] = [];
        const driver = timingDriver(videoSource(video), {
            onTime: async (timestampMs) => {
                updates.push(timestampMs);
            },
            onDiscontinuity: () => {},
        });

        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();
        video.currentTime = 0.25;
        video.dispatchEvent(new Event('timeupdate'));
        await flush();

        expect(updates).toEqual([250]);
        expect(video.requestVideoFrameCallbackCalls).toBe(0);

        video.hasVideoTrack = true;
        video.dispatchEvent(new Event('loadedmetadata'));
        video.currentTime = 0.5;
        video.dispatchEvent(new Event('timeupdate'));
        await flush();

        expect(updates).toEqual([250, 500]);
        video.present(500);
        await flush();

        expect(updates).toEqual([250, 500, 500]);
        expect(video.requestVideoFrameCallbackCalls).toBeGreaterThan(0);
        video.currentTime = 0.75;
        video.dispatchEvent(new Event('timeupdate'));
        await flush();
        expect(updates).toEqual([250, 500, 500]);
        driver.unbind();
    });

    it('reevaluates the video track after binding, visibility, and media metadata changes', () => {
        const video = new FakeVideo();
        let hasVideoTrackCalls = 0;
        const source = {
            ...videoSource(video),
            hasVideoTrack: () => {
                hasVideoTrackCalls++;
                return video.hasVideoTrack;
            },
        };
        const driver = timingDriver(source, {});

        expect(hasVideoTrackCalls).toBe(0);
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        expect(hasVideoTrackCalls).toBe(1);

        document.dispatchEvent(new Event('visibilitychange'));
        video.dispatchEvent(new Event('timeupdate'));
        expect(hasVideoTrackCalls).toBe(2);

        video.dispatchEvent(new Event('loadedmetadata'));
        video.dispatchEvent(new Event('resize'));
        video.dispatchEvent(new Event('emptied'));
        expect(hasVideoTrackCalls).toBe(5);

        driver.unbind();
        video.dispatchEvent(new Event('loadedmetadata'));
        expect(hasVideoTrackCalls).toBe(5);
    });

    it('cancels a pending video frame callback when the video track disappears', async () => {
        const video = new FakeVideo();
        const updates: number[] = [];
        const driver = timingDriver(videoSource(video), {
            onTime: async (timestampMs) => {
                updates.push(timestampMs);
            },
            onDiscontinuity: () => {},
        });

        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();
        expect(video.requestVideoFrameCallbackCalls).toBe(1);

        video.hasVideoTrack = false;
        video.dispatchEvent(new Event('resize'));
        video.currentTime = 0.25;
        video.dispatchEvent(new Event('timeupdate'));
        await flush();

        expect(updates).toEqual([250]);
        video.present(500);
        await flush();
        expect(updates).toEqual([250]);
        driver.unbind();
    });

    it('binds timing from the current timestamp', async () => {
        const video = new FakeVideo();
        const discontinuities: number[] = [];
        const currentTimeMs = 2345;
        const driver = timingDriver(
            videoSource(video, () => currentTimeMs),
            {
                onTime: async () => {},
                onDiscontinuity: (timestampMs) => discontinuities.push(timestampMs),
            }
        );
        driver.bind(() => {});
        driver.setFrameTimingEnabled(true);
        video.play();

        expect(discontinuities).toEqual([2345]);

        driver.unbind();
    });
});

describe('video media observation', () => {
    it('exposes media state independently of subtitle timing', () => {
        const video = new FakeVideo();
        const driver = timingDriver(videoSource(video), {});
        video.currentTime = 5;
        video.ready = false;
        video.volume = 0.4;
        video.muted = true;
        video.playbackRate = 1.5;
        video.preservesPitch = false;
        expect(driver.mediaState()).toEqual({
            currentTimeMs: 5_000,
            paused: true,
            ready: false,
            playbackRate: 1.5,
            preservesPitch: false,
            volume: 0.4,
            muted: true,
        });
    });

    it('observes media and playback requests with frame timing disabled, until unbound', () => {
        const video = new FakeVideo();
        let request: ((paused: boolean) => void) | undefined;
        const driver = timingDriver(
            {
                ...videoSource(video),
                subscribePlaybackRequests: (onRequest) => {
                    request = onRequest;
                    return () => {
                        request = undefined;
                    };
                },
            },
            {}
        );
        const observed: string[] = [];
        driver.bind((event) => observed.push(event));
        video.play();
        expect(video.requestVideoFrameCallbackCalls).toBe(0);
        video.dispatchEvent(new Event('waiting'));
        driver.setFrameTimingEnabled(true);
        expect(video.requestVideoFrameCallbackCalls).toBe(1);
        driver.setFrameTimingEnabled(false);
        video.present(3000);
        expect(video.requestVideoFrameCallbackCalls).toBe(1);
        video.dispatchEvent(new Event('canplay'));
        video.dispatchEvent(new Event('volumechange'));
        request!(true);
        request!(false);
        expect(observed).toEqual(['play', 'waiting', 'canplay', 'volumechange', 'pause-requested', 'play-requested']);
        driver.unbind();
        video.dispatchEvent(new Event('waiting'));
        expect(observed).toHaveLength(6);
        expect(request).toBeUndefined();
    });
});
