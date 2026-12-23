import { describe, expect, it } from 'vitest';
import { AutoPausePreference, PlayMode } from '@project/common/model';
import type { IndexedSubtitleModel } from '@project/common';
import { makePlaybackPlanInput, makeSubtitle } from '@project/common/playback/playback-test-utils';
import { buildPlaybackPlan } from '@project/common/playback/plan/playback-plan';
import PlaybackPlanExecutor from '@project/common/playback/plan/playback-plan-executor';
import type { PlaybackPlanExecutorCallbacks } from '@project/common/playback/plan/playback-plan-executor';

const makePlan = (
    modes: PlayMode[],
    overrides: Partial<Parameters<typeof buildPlaybackPlan<IndexedSubtitleModel>>[0]> = {}
) =>
    buildPlaybackPlan(
        makePlaybackPlanInput([makeSubtitle()], {
            playModes: new Set(modes),
            ...overrides,
        })
    );

function executorHarness(
    modes: PlayMode[],
    timestampMs: number,
    overrides = {},
    callbackOverrides: Partial<PlaybackPlanExecutorCallbacks<IndexedSubtitleModel>> = {}
) {
    const plan = makePlan(modes, overrides);
    const pauses: number[] = [];
    const seeks: number[] = [];
    const corrections: number[] = [];
    const rates: number[] = [];
    const plays: number[] = [];
    let paused = false;
    const executor = new PlaybackPlanExecutor(plan, timestampMs, {
        play: async () => {
            plays.push(plays.length + 1);
        },
        paused: () => paused,
        pause: () => {
            paused = true;
            pauses.push(pauses.length + 1);
        },
        seek: async (targetTimestampMs) => {
            seeks.push(targetTimestampMs);
        },
        setPlaybackRate: (playbackRate) => rates.push(playbackRate),
        correctAutoPause: async (targetTimestampMs) => {
            corrections.push(targetTimestampMs);
            return { seekIssued: true };
        },
        ...callbackOverrides,
    });
    executor.initializePlaybackRate(timestampMs);
    return {
        executor,
        pauses,
        seeks,
        corrections,
        rates,
        plays,
        pauseMedia: () => {
            paused = true;
        },
        resume: () => {
            paused = false;
        },
        completeInternalSeek: (timestampMs: number) => executor.handleDiscontinuity(timestampMs),
        userSeek: (timestampMs: number) => {
            executor.cancelPendingOperations({ preserveExpectedDiscontinuity: false });
            executor.handleDiscontinuity(timestampMs);
        },
    };
}

interface PlaybackBehaviorCase {
    readonly name: string;
    readonly modes: PlayMode[];
    readonly autoPausePreference: AutoPausePreference;
    readonly corrections: number[];
    readonly seeks: number[];
    readonly fastForward: boolean;
}

const playbackBehaviorCases: PlaybackBehaviorCase[] = [
    {
        name: 'normal',
        modes: [PlayMode.normal],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [],
        seeks: [],
        fastForward: false,
    },
    {
        name: 'repeat',
        modes: [PlayMode.repeat],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [],
        seeks: [1000],
        fastForward: false,
    },
    {
        name: 'condensed',
        modes: [PlayMode.condensed],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [],
        seeks: [3999],
        fastForward: false,
    },
    {
        name: 'condensed + repeat',
        modes: [PlayMode.condensed, PlayMode.repeat],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [],
        seeks: [1000],
        fastForward: false,
    },
    {
        name: 'condensed + fast-forward',
        modes: [PlayMode.condensed, PlayMode.fastForward],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [],
        seeks: [3999],
        fastForward: true,
    },
    {
        name: 'fast-forward',
        modes: [PlayMode.fastForward],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [],
        seeks: [],
        fastForward: true,
    },
    {
        name: 'fast-forward + repeat',
        modes: [PlayMode.fastForward, PlayMode.repeat],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [],
        seeks: [1000],
        fastForward: true,
    },
    {
        name: 'auto-pause at start',
        modes: [PlayMode.autoPause],
        autoPausePreference: AutoPausePreference.atStart,
        corrections: [1000],
        seeks: [],
        fastForward: false,
    },
    {
        name: 'auto-pause at end',
        modes: [PlayMode.autoPause],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [1999],
        seeks: [],
        fastForward: false,
    },
    {
        name: 'auto-pause at start + repeat',
        modes: [PlayMode.autoPause, PlayMode.repeat],
        autoPausePreference: AutoPausePreference.atStart,
        corrections: [1000],
        seeks: [1000],
        fastForward: false,
    },
    {
        name: 'auto-pause at end + repeat',
        modes: [PlayMode.autoPause, PlayMode.repeat],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [1999],
        seeks: [1000],
        fastForward: false,
    },
    {
        name: 'condensed + auto-pause at start',
        modes: [PlayMode.condensed, PlayMode.autoPause],
        autoPausePreference: AutoPausePreference.atStart,
        corrections: [1000],
        seeks: [3999],
        fastForward: false,
    },
    {
        name: 'condensed + auto-pause at end',
        modes: [PlayMode.condensed, PlayMode.autoPause],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [1999],
        seeks: [3999],
        fastForward: false,
    },
    {
        name: 'condensed + auto-pause at start + repeat',
        modes: [PlayMode.condensed, PlayMode.autoPause, PlayMode.repeat],
        autoPausePreference: AutoPausePreference.atStart,
        corrections: [1000],
        seeks: [1000],
        fastForward: false,
    },
    {
        name: 'condensed + auto-pause at end + repeat',
        modes: [PlayMode.condensed, PlayMode.autoPause, PlayMode.repeat],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [1999],
        seeks: [1000],
        fastForward: false,
    },
    {
        name: 'fast-forward + auto-pause at start',
        modes: [PlayMode.fastForward, PlayMode.autoPause],
        autoPausePreference: AutoPausePreference.atStart,
        corrections: [1000],
        seeks: [],
        fastForward: true,
    },
    {
        name: 'fast-forward + auto-pause at end',
        modes: [PlayMode.fastForward, PlayMode.autoPause],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [1999],
        seeks: [],
        fastForward: true,
    },
    {
        name: 'fast-forward + auto-pause at start + repeat',
        modes: [PlayMode.fastForward, PlayMode.autoPause, PlayMode.repeat],
        autoPausePreference: AutoPausePreference.atStart,
        corrections: [1000],
        seeks: [1000],
        fastForward: true,
    },
    {
        name: 'fast-forward + auto-pause at end + repeat',
        modes: [PlayMode.fastForward, PlayMode.autoPause, PlayMode.repeat],
        autoPausePreference: AutoPausePreference.atEnd,
        corrections: [1999],
        seeks: [1000],
        fastForward: true,
    },
];

describe('PlaybackPlanExecutor', () => {
    it.each(playbackBehaviorCases)(
        'applies $name behavior at subtitle and gap boundaries',
        async ({ modes, autoPausePreference, corrections, seeks, fastForward }) => {
            const subtitles = [
                makeSubtitle(),
                makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
            ];
            const edgeHarness = executorHarness(modes, 0, {
                subtitles,
                autoPausePreference,
                condensedPlaybackMinimumSkipIntervalMs: 1000,
            });

            await edgeHarness.executor.update(1100, { lookaheadTimestampMs: undefined });
            edgeHarness.resume();
            await edgeHarness.executor.update(2100, { lookaheadTimestampMs: undefined });
            edgeHarness.resume();
            await edgeHarness.executor.playbackStarted();

            expect(edgeHarness.pauses).toHaveLength(corrections.length);
            expect(edgeHarness.corrections).toEqual(corrections);
            expect(edgeHarness.seeks).toEqual(seeks);

            const gapRateHarness = executorHarness(modes, 3000, { subtitles, autoPausePreference });
            const subtitleRateHarness = executorHarness(modes, 1500, { subtitles, autoPausePreference });

            expect(gapRateHarness.rates).toEqual(fastForward ? [2.5] : [1.25]);
            expect(subtitleRateHarness.rates).toEqual([1.25]);
        }
    );

    it('pauses and corrects to each crossed auto-pause edge in chronological order', async () => {
        const harness = executorHarness([PlayMode.autoPause], 0, {
            autoPausePreference: AutoPausePreference.atStartAndEnd,
        });

        await harness.executor.update(2500, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.update(2500, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(2);
        expect(harness.corrections).toEqual([1000, 1999]);
    });

    it('does not repeat an auto-pause when its correction lands microscopically before the boundary', async () => {
        const harness = executorHarness([PlayMode.autoPause], 1500);

        await harness.executor.update(2000, { lookaheadTimestampMs: undefined });
        harness.executor.handleDiscontinuity(1998.999);
        harness.resume();
        await harness.executor.playbackStarted();
        await harness.executor.update(2000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(1);
        expect(harness.corrections).toEqual([1999]);
    });

    it('does not repeat an auto-pause when an imprecise correction lands before the subtitle', async () => {
        const harness = executorHarness([PlayMode.autoPause], 1500);

        await harness.executor.update(2000, { lookaheadTimestampMs: undefined });
        harness.executor.handleDiscontinuity(500);
        harness.resume();
        await harness.executor.playbackStarted();
        await harness.executor.update(500, { lookaheadTimestampMs: undefined });
        await harness.executor.update(2000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(1);
        expect(harness.corrections).toEqual([1999]);
    });

    it('resets actions at the actual timestamp when an internal seek misses by more than three seconds', async () => {
        const first = makeSubtitle({ start: 12_000, end: 13_000, originalStart: 12_000, originalEnd: 13_000 });
        const second = makeSubtitle({
            start: 60_000,
            end: 61_000,
            originalStart: 60_000,
            originalEnd: 61_000,
            index: 1,
        });
        const harness = executorHarness([PlayMode.autoPause], 60_500, {
            subtitles: [first, second],
            durationMs: 70_000,
            autoPausePreference: AutoPausePreference.atEnd,
        });

        await harness.executor.update(61_000, { lookaheadTimestampMs: undefined });
        expect(harness.executor.handleDiscontinuity(0)).toEqual({ cause: 'failed-internal-seek' });
        harness.resume();
        await harness.executor.playbackStarted();
        await harness.executor.update(13_000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(2);
        expect(harness.corrections).toEqual([60_999, 12_999]);
    });

    it('treats overlapping subtitles as one auto-pause and repeat block', async () => {
        const first = makeSubtitle({ end: 3000, originalEnd: 3000 });
        const second = makeSubtitle({ start: 2000, end: 4000, originalStart: 2000, originalEnd: 4000, index: 1 });
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            subtitles: [first, second],
            autoPausePreference: AutoPausePreference.atStartAndEnd,
            repeatCountPreference: 1,
        });

        await harness.executor.update(4000, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        harness.completeInternalSeek(1000);
        await harness.executor.update(3999, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(2);
        expect(harness.corrections).toEqual([3999, 3999]);
        expect(harness.seeks).toEqual([1000]);
    });

    it('reports playback-mode subtitles and the timestamp for querying all display subtitles', async () => {
        const playbackSubtitle = makeSubtitle({ text: 'read me', track: 0, index: 0 });
        const displayOnlySubtitle = makeSubtitle({ text: 'translation', track: 1, index: 1 });
        const pausedWith: (readonly IndexedSubtitleModel[])[] = [];
        const pauseTimestamps: number[] = [];
        const harness = executorHarness(
            [PlayMode.autoPause],
            0,
            {
                subtitles: [playbackSubtitle],
                displaySubtitles: [playbackSubtitle, displayOnlySubtitle],
                autoPausePreference: AutoPausePreference.atStart,
            },
            {
                pause: ({ timestampMs, playbackModeSubtitlesAtPause }) => {
                    pausedWith.push(playbackModeSubtitlesAtPause);
                    pauseTimestamps.push(timestampMs);
                },
            }
        );

        await harness.executor.update(1000, {});

        expect(pausedWith).toEqual([[playbackSubtitle]]);
        expect(pauseTimestamps).toEqual([1000]);
        expect(harness.executor.showingSubtitlesAt(pauseTimestamps[0])).toEqual([
            playbackSubtitle,
            displayOnlySubtitle,
        ]);
    });

    it.each([
        {
            name: 'before a negatively offset start',
            autoPausePreference: AutoPausePreference.atStart,
            subtitleTriggerStartOffset: -250,
            initialTimestampMs: 500,
            updateTimestampMs: 1000,
        },
        {
            name: 'after a positively offset end',
            autoPausePreference: AutoPausePreference.atEnd,
            subtitleTriggerEndOffset: 500,
            initialTimestampMs: 1500,
            updateTimestampMs: 2500,
        },
    ])(
        'reports the triggering subtitle when pausing $name',
        async ({ autoPausePreference, initialTimestampMs, updateTimestampMs, ...offsets }) => {
            const playbackSubtitle = makeSubtitle({ text: 'read me' });
            const pausedWith: (readonly IndexedSubtitleModel[])[] = [];
            const harness = executorHarness(
                [PlayMode.autoPause],
                initialTimestampMs,
                {
                    subtitles: [playbackSubtitle],
                    autoPausePreference,
                    ...offsets,
                },
                { pause: ({ playbackModeSubtitlesAtPause }) => pausedWith.push(playbackModeSubtitlesAtPause) }
            );

            await harness.executor.update(updateTimestampMs, {});

            expect(pausedWith).toEqual([[playbackSubtitle]]);
        }
    );

    it('clamps playback offsets to the gap between neighboring subtitles', () => {
        const first = makeSubtitle();
        const second = makeSubtitle({ start: 3000, end: 4000, originalStart: 3000, originalEnd: 4000, index: 1 });
        const plan = makePlan([PlayMode.autoPause], {
            subtitles: [first, second],
            durationMs: 6000,
            autoPausePreference: AutoPausePreference.atStartAndEnd,
            subtitleTriggerStartOffset: 5000,
            subtitleTriggerEndOffset: 5000,
        });

        expect(plan.timelineSubtitles.blocks).toEqual([
            expect.objectContaining({ playbackModeStartMs: 2999, playbackModeEndMs: 2999 }),
            expect.objectContaining({ playbackModeStartMs: 5999, playbackModeEndMs: 5999 }),
        ]);
    });

    it('pauses only once when neighboring auto-pause offsets meet', async () => {
        const first = makeSubtitle();
        const second = makeSubtitle({ start: 3000, end: 4000, originalStart: 3000, originalEnd: 4000, index: 1 });
        const harness = executorHarness([PlayMode.autoPause], 1500, {
            subtitles: [first, second],
            autoPausePreference: AutoPausePreference.atStartAndEnd,
            subtitleTriggerStartOffset: -501,
            subtitleTriggerEndOffset: 500,
        });

        await harness.executor.update(2500, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(1);
        expect(harness.corrections).toEqual([2499]);
    });

    it('keeps the ending subtitle visible when auto-pausing with a zero end offset', async () => {
        const subtitle = makeSubtitle();
        const harness = executorHarness([PlayMode.autoPause], 1500, {
            subtitles: [subtitle],
            displaySubtitles: [subtitle],
            autoPausePreference: AutoPausePreference.atEnd,
            subtitleTriggerEndOffset: 0,
        });

        await harness.executor.update(2000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(1);
        expect(harness.corrections).toEqual([1999]);
        expect(harness.executor.showingSubtitlesAt(1999)).toEqual([subtitle]);
    });

    it('executes an auto-pause action when the next frame is predicted to cross it', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            repeatCountPreference: 1,
        });

        const update = harness.executor.update(1980, { lookaheadTimestampMs: 2000 });

        expect(harness.pauses).toHaveLength(1);
        await update;
        expect(harness.corrections).toEqual([1999]);
        expect(harness.seeks).toEqual([]);
    });

    it('executes an auto-pause start when the next frame is predicted to cross it', async () => {
        const harness = executorHarness([PlayMode.fastForward, PlayMode.autoPause, PlayMode.repeat], 500, {
            autoPausePreference: AutoPausePreference.atStart,
            repeatCountPreference: 1,
        });

        const update = harness.executor.update(980, { lookaheadTimestampMs: 1000 });

        expect(harness.pauses).toHaveLength(1);
        await update;
        expect(harness.corrections).toEqual([1000]);
        expect(harness.seeks).toEqual([]);
    });

    it('repeats without pausing when repeat is enabled by itself', async () => {
        const harness = executorHarness([PlayMode.repeat], 1500, { repeatCountPreference: 2 });

        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        harness.completeInternalSeek(1000);
        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toEqual([]);
        expect(harness.seeks).toEqual([1000, 1000]);
        expect(harness.corrections).toEqual([]);
    });

    it('hides a repeating block until its configured repeat pass and resets after a user seek', async () => {
        const harness = executorHarness([PlayMode.repeat], 1500, {
            repeatCountPreference: 2,
            repeatsBeforeShowingSubtitles: 2,
        });

        expect(harness.executor.hideSubtitlesForRepeatAt(1500)).toBe(true);
        expect(harness.executor.hideSubtitlesForRepeatAt(500)).toBe(false);
        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        harness.completeInternalSeek(1000);
        expect(harness.executor.hideSubtitlesForRepeatAt(1500)).toBe(true);
        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        harness.completeInternalSeek(1000);
        expect(harness.executor.hideSubtitlesForRepeatAt(1500)).toBe(false);

        harness.userSeek(1500);
        expect(harness.executor.hideSubtitlesForRepeatAt(1500)).toBe(true);
    });

    it.each([1, 2])('keeps subtitles hidden during end pauses until repeat %i starts', async (revealAfter) => {
        const overrides = {
            repeatCountPreference: 2,
            repeatsBeforeShowingSubtitles: revealAfter,
            autoPausePreference: AutoPausePreference.atEnd,
        };
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, overrides);

        for (let repeat = 1; repeat <= 2; repeat++) {
            await harness.executor.update(1999, {});
            expect(harness.executor.hideSubtitlesForRepeatAt(1999)).toBe(repeat <= revealAfter);
            harness.executor.replacePlan(makePlan([PlayMode.autoPause, PlayMode.repeat], overrides), 1999, {});
            expect(harness.executor.hideSubtitlesForRepeatAt(1999)).toBe(repeat <= revealAfter);

            harness.resume();
            await harness.executor.playbackStarted();
            harness.completeInternalSeek(1000);
            expect(harness.executor.hideSubtitlesForRepeatAt(1500)).toBe(repeat < revealAfter);
        }

        await harness.executor.update(1999, {});
        harness.resume();
        await harness.executor.playbackStarted();
        expect(harness.seeks).toEqual([1000, 1000]);
    });

    it('keeps subtitles hidden when the repeat seek fails', async () => {
        const harness = executorHarness(
            [PlayMode.autoPause, PlayMode.repeat],
            1500,
            { repeatCountPreference: 1, repeatsBeforeShowingSubtitles: 1 },
            {
                seek: async () => {
                    throw new Error('seek failed');
                },
            }
        );

        await harness.executor.update(1999, {});
        harness.resume();
        await expect(harness.executor.playbackStarted()).rejects.toThrow('seek failed');
        expect(harness.executor.hideSubtitlesForRepeatAt(1999)).toBe(true);
    });

    it('pauses at starts and immediately after each repeat when repeat and start pause are enabled', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 500, {
            autoPausePreference: AutoPausePreference.atStart,
            repeatCountPreference: 2,
        });

        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        harness.completeInternalSeek(1000);
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        harness.completeInternalSeek(1000);
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(3);
        expect(harness.seeks).toEqual([1000, 1000]);
        expect(harness.corrections).toEqual([1000, 1000, 1000]);
    });

    it('pauses at ends and before each repeat when repeat and end pause are enabled', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            autoPausePreference: AutoPausePreference.atEnd,
            repeatCountPreference: 2,
        });

        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        harness.completeInternalSeek(1000);
        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();

        expect(harness.pauses).toHaveLength(2);
        expect(harness.seeks).toEqual([1000, 1000]);
        expect(harness.corrections).toEqual([1999, 1999]);
    });

    it('does not pause at repeated starts when repeat has both start and end pause enabled', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 500, {
            autoPausePreference: AutoPausePreference.atStartAndEnd,
            repeatCountPreference: 2,
        });

        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        harness.completeInternalSeek(1000);
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        harness.completeInternalSeek(1000);
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(3);
        expect(harness.seeks).toEqual([1000, 1000]);
        expect(harness.corrections).toEqual([1000, 1999, 1999]);
    });

    it('finishes repeats before processing the next subtitle boundary', async () => {
        const first = makeSubtitle();
        const second = makeSubtitle({ start: 3000, end: 4000, originalStart: 3000, originalEnd: 4000, index: 1 });
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            subtitles: [first, second],
            autoPausePreference: AutoPausePreference.atStartAndEnd,
            repeatCountPreference: 1,
        });

        await harness.executor.update(3500, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        harness.completeInternalSeek(1000);
        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.update(3500, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(3);
        expect(harness.corrections).toEqual([1999, 1999, 3000]);
        expect(harness.seeks).toEqual([1000]);
    });

    it('stops showing overlapping subtitles independently at their different end timestamps', async () => {
        const longer = makeSubtitle({ end: 3000, originalEnd: 3000 });
        const shorter = makeSubtitle({ text: 'shorter', index: 1 });
        const harness = executorHarness([PlayMode.normal], 0, {
            subtitles: [longer, shorter],
            displaySubtitles: [longer, shorter],
        });

        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });
        await harness.executor.update(2000, { lookaheadTimestampMs: undefined });
        await harness.executor.update(3000, { lookaheadTimestampMs: undefined });

        expect([
            harness.executor.showingSubtitlesAt(1000),
            harness.executor.showingSubtitlesAt(2000),
            harness.executor.showingSubtitlesAt(3000),
        ]).toEqual([[longer, shorter], [longer], []]);
    });

    it.each([
        { name: 'immediately', modes: [PlayMode.repeat], queued: false },
        { name: 'after end auto-pause resumes', modes: [PlayMode.autoPause, PlayMode.repeat], queued: true },
    ])('repeats $name without exposing an empty frame', async ({ modes, queued }) => {
        const subtitle = makeSubtitle();
        const harness = executorHarness(modes, 1500, {
            subtitles: [subtitle],
            displaySubtitles: [subtitle],
            autoPausePreference: AutoPausePreference.atEnd,
            repeatCountPreference: 1,
            subtitleTriggerEndOffset: 0,
        });

        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual(queued ? [] : [1000]);
        expect(harness.executor.showingSubtitlesAt(1999)).toEqual([subtitle]);

        if (queued) {
            harness.resume();
            await harness.executor.playbackStarted();
            expect(harness.seeks).toEqual([1000]);
            expect(harness.executor.showingSubtitlesAt(1000)).toEqual([subtitle]);
        }
    });

    it('starts fast-forward on the first millisecond without a visible subtitle', async () => {
        const subtitle = makeSubtitle();
        const harness = executorHarness([PlayMode.fastForward], 1500, {
            subtitles: [subtitle],
            displaySubtitles: [subtitle],
            fastForwardPlaybackMinimumSkipIntervalMs: 0,
            subtitleTriggerEndOffset: 400,
        });

        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        expect(harness.rates).toEqual([1.25]);
        expect(harness.executor.showingSubtitlesAt(1999)).toEqual([subtitle]);

        await harness.executor.update(2000, { lookaheadTimestampMs: undefined });
        expect(harness.rates).toEqual([1.25, 2.5]);
        expect(harness.executor.showingSubtitlesAt(2000)).toEqual([]);
    });

    it('starts condensed playback on the first millisecond without a visible subtitle', async () => {
        const first = makeSubtitle();
        const second = makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 });
        const harness = executorHarness([PlayMode.condensed], 1500, {
            subtitles: [first, second],
            displaySubtitles: [first, second],
            condensedPlaybackMinimumSkipIntervalMs: 1000,
            subtitleTriggerStartOffset: -250,
            subtitleTriggerEndOffset: 400,
        });

        await harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        expect(harness.seeks).toEqual([]);
        expect(harness.executor.showingSubtitlesAt(1999)).toEqual([first]);

        await harness.executor.update(2000, { lookaheadTimestampMs: undefined });
        expect(harness.seeks).toEqual([3999]);
        expect(harness.executor.showingSubtitlesAt(2000)).toEqual([]);
    });

    it('executes a bounded repeat immediately when the end action does not pause', async () => {
        const harness = executorHarness([PlayMode.repeat], 0, {
            repeatCountPreference: 1,
            subtitleTriggerStartOffset: -200,
            subtitleTriggerEndOffset: 300,
        });

        await harness.executor.update(2298, { lookaheadTimestampMs: undefined });
        expect(harness.seeks).toEqual([]);
        await harness.executor.update(2299, { lookaheadTimestampMs: undefined });
        harness.completeInternalSeek(800);
        await harness.executor.update(2299, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([800]);
    });

    it('continues with condensed playback after a bounded repeat completes', async () => {
        const first = makeSubtitle();
        const second = makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 });
        const harness = executorHarness([PlayMode.condensed, PlayMode.repeat], 1500, {
            subtitles: [first, second],
            displaySubtitles: [first, second],
            repeatCountPreference: 1,
            condensedPlaybackMinimumSkipIntervalMs: 1000,
        });

        await harness.executor.update(2000, { lookaheadTimestampMs: undefined });
        expect(harness.seeks).toEqual([1000]);

        harness.completeInternalSeek(1000);
        await harness.executor.update(2000, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([1000, 3999]);
    });

    it('auto-pauses at the start after an immediate repeat that did not pause at the end', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            autoPausePreference: AutoPausePreference.atStart,
            repeatCountPreference: 1,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.executor.handleDiscontinuity(1000);
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([1000]);
        expect(harness.pauses).toHaveLength(1);
        expect(harness.corrections).toEqual([1000]);
    });

    it('treats a discontinuity after skipped timestamp correction as a user seek', async () => {
        const harness = executorHarness(
            [PlayMode.autoPause, PlayMode.repeat],
            1500,
            { autoPausePreference: AutoPausePreference.atEnd, repeatCountPreference: 1 },
            { correctAutoPause: async () => ({ seekIssued: false }) }
        );

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.executor.handleDiscontinuity(1999);
        harness.resume();
        await harness.executor.playbackStarted();

        expect(harness.seeks).toEqual([]);
    });

    it('treats a discontinuity at an imprecise internal seek target as an internal seek', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            autoPausePreference: AutoPausePreference.atEnd,
            repeatCountPreference: 1,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.executor.handleDiscontinuity(2500);
        harness.resume();
        await harness.executor.playbackStarted();

        expect(harness.seeks).toEqual([1000]);
    });

    it('treats a repeat count of zero as unlimited', async () => {
        const harness = executorHarness([PlayMode.repeat], 0, { repeatCountPreference: 0 });

        for (let repeat = 0; repeat < 3; repeat++) {
            await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
            harness.completeInternalSeek(1000);
        }

        expect(harness.seeks).toEqual([1000, 1000, 1000]);
    });

    it('keeps a bounded repeat count when an internal seek lands slightly short', async () => {
        const harness = executorHarness([PlayMode.repeat], 0, { repeatCountPreference: 1 });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.executor.handleDiscontinuity(1001);
        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([1000]);
    });

    it('starts a fresh bounded repeat count for each subtitle', async () => {
        const second = makeSubtitle({ start: 3000, end: 4000, originalStart: 3000, originalEnd: 4000, index: 1 });
        const harness = executorHarness([PlayMode.repeat], 0, {
            subtitles: [makeSubtitle(), second],
            repeatCountPreference: 1,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.completeInternalSeek(1000);
        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        await harness.executor.update(4100, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([1000, 3000]);
    });

    it('starts a fresh bounded repeat after repeat mode is disabled and re-enabled', async () => {
        const harness = executorHarness([PlayMode.repeat], 0, { repeatCountPreference: 1 });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.completeInternalSeek(1000);
        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.executor.replacePlan(makePlan([PlayMode.normal]), 1500, {});
        harness.executor.replacePlan(makePlan([PlayMode.repeat], { repeatCountPreference: 1 }), 1500, {});
        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([1000, 1000]);
    });

    it('preserves an exhausted repeat count across an equivalent replacement plan', async () => {
        const harness = executorHarness([PlayMode.repeat], 0, { repeatCountPreference: 1 });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.completeInternalSeek(1000);
        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.executor.replacePlan(
            makePlan([PlayMode.repeat], { repeatCountPreference: 1, playbackRate: 1.5 }),
            1500,
            {}
        );
        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([1000]);
    });

    it('defers repeat until resume and suppresses the duplicate start pause', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            autoPausePreference: AutoPausePreference.atStartAndEnd,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        expect(harness.seeks).toEqual([]);

        harness.resume();
        await harness.executor.playbackStarted();
        harness.completeInternalSeek(1000);
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([1000]);
        expect(harness.pauses).toHaveLength(1);
    });

    it('suppresses the repeated start pause even when the showing subtitles change', async () => {
        const earlier = makeSubtitle({ end: 3000, originalEnd: 3000 });
        const later = makeSubtitle({ start: 2000, end: 4000, originalStart: 2000, originalEnd: 4000, index: 1 });
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 2500, {
            subtitles: [earlier, later],
            displaySubtitles: [earlier, later],
            autoPausePreference: AutoPausePreference.atStartAndEnd,
            repeatCountPreference: 1,
        });

        await harness.executor.update(4100, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        harness.completeInternalSeek(1000);
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });

        expect(harness.executor.showingSubtitlesAt(2500)).toEqual([earlier, later]);
        expect(harness.pauses).toHaveLength(1);
        expect(harness.corrections).toEqual([3999]);
    });

    it('preserves pending repeat start-pause suppression across an equivalent replacement plan', async () => {
        const planOverrides = {
            autoPausePreference: AutoPausePreference.atStartAndEnd,
            repeatCountPreference: 1,
        };
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, planOverrides);

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        harness.executor.replacePlan(
            makePlan([PlayMode.autoPause, PlayMode.repeat], { ...planOverrides, playbackRate: 1.5 }),
            900,
            {}
        );
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(1);
        expect(harness.seeks).toEqual([1000]);
    });

    it('does not preserve repeat start-pause suppression after end auto-pause is disabled', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            autoPausePreference: AutoPausePreference.atStartAndEnd,
            repeatCountPreference: 1,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        harness.executor.replacePlan(
            makePlan([PlayMode.autoPause, PlayMode.repeat], {
                autoPausePreference: AutoPausePreference.atStart,
                repeatCountPreference: 1,
            }),
            900,
            {}
        );
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(2);
        expect(harness.corrections).toEqual([1999, 1000]);
    });

    it('does not install start-pause suppression when a queued repeat did not request it', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            autoPausePreference: AutoPausePreference.atEnd,
            repeatCountPreference: 1,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        harness.executor.replacePlan(
            makePlan([PlayMode.autoPause], { autoPausePreference: AutoPausePreference.atStart }),
            900,
            {}
        );
        harness.resume();
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(2);
        expect(harness.corrections).toEqual([1999, 1000]);
    });

    it('clears a queued repeat when repeat mode is disabled before resume', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            repeatCountPreference: 1,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.executor.replacePlan(makePlan([PlayMode.autoPause]), 2100, {});
        harness.resume();
        await harness.executor.playbackStarted();

        expect(harness.pauses).toHaveLength(1);
        expect(harness.seeks).toEqual([]);
    });

    it.each([
        { start: 1100, end: 2000 },
        { start: 1000, end: 2100 },
    ])('clears a queued repeat when its interval changes to $start–$end', async ({ start, end }) => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            repeatCountPreference: 1,
        });

        await harness.executor.update(2100, {});
        harness.executor.replacePlan(
            makePlan([PlayMode.autoPause, PlayMode.repeat], {
                subtitles: [makeSubtitle({ start, end, originalStart: start, originalEnd: end })],
                repeatCountPreference: 1,
            }),
            2100,
            {}
        );
        harness.resume();
        await harness.executor.playbackStarted();

        expect(harness.seeks).toEqual([]);
    });

    it('clears a queued repeat when a reduced repeat count no longer permits it', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            repeatCountPreference: 2,
        });

        await harness.executor.update(1999, {});
        harness.resume();
        await harness.executor.playbackStarted();
        harness.completeInternalSeek(1000);
        await harness.executor.update(1999, {});
        harness.executor.replacePlan(
            makePlan([PlayMode.autoPause, PlayMode.repeat], { repeatCountPreference: 1 }),
            1999,
            {}
        );
        harness.resume();
        await harness.executor.playbackStarted();

        expect(harness.seeks).toEqual([1000]);
    });

    it('clears repeat start-pause suppression when a resumed repeat seek fails', async () => {
        const harness = executorHarness(
            [PlayMode.autoPause, PlayMode.repeat],
            1500,
            {
                autoPausePreference: AutoPausePreference.atStartAndEnd,
                repeatCountPreference: 1,
            },
            {
                seek: () => {
                    throw new Error('seek failed');
                },
            }
        );

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.resume();
        await expect(harness.executor.playbackStarted()).rejects.toThrow('seek failed');
        harness.userSeek(999);
        harness.resume();
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(2);
        expect(harness.corrections).toEqual([1999, 1000]);
    });

    it('resets a bounded repeat after a user seek and auto-pauses at the next end', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 0, {
            repeatCountPreference: 1,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        harness.completeInternalSeek(1000);
        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });

        harness.userSeek(1500);
        harness.resume();
        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();

        expect(harness.pauses).toHaveLength(3);
        expect(harness.seeks).toEqual([1000, 1000]);
    });

    it('seeks across a qualifying condensed gap and fast-forwards for an entire qualifying gap', async () => {
        const subtitles = [
            makeSubtitle(),
            makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
        ];
        const condensed = executorHarness([PlayMode.condensed], 2100, { subtitles });
        const fastForward = executorHarness([PlayMode.fastForward], 2100, { subtitles });

        await condensed.executor.update(2100, { lookaheadTimestampMs: undefined });
        await fastForward.executor.update(3000, { lookaheadTimestampMs: undefined });
        fastForward.userSeek(4500);
        await fastForward.executor.update(4500, { lookaheadTimestampMs: undefined });

        expect(condensed.seeks).toEqual([3999]);
        expect(condensed.plays).toHaveLength(1);
        expect(fastForward.rates).toEqual([2.5, 1.25]);
    });

    it('stops fast-forwarding when the predicted next frame enters a subtitle', async () => {
        const second = makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 });
        const harness = executorHarness([PlayMode.fastForward], 3900, {
            subtitles: [makeSubtitle(), second],
        });

        await harness.executor.update(3900, { lookaheadTimestampMs: 4010 });

        expect(harness.rates).toEqual([2.5, 1.25]);
    });

    it('seeks to an auto-pause start when it is earlier than the next subtitle target', async () => {
        const events: string[] = [];
        let paused = false;
        const harness = executorHarness(
            [PlayMode.condensed, PlayMode.autoPause],
            1500,
            {
                subtitles: [
                    makeSubtitle(),
                    makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
                ],
                autoPausePreference: AutoPausePreference.atStart,
                subtitleTriggerStartOffset: -250,
                subtitleTriggerGapEndOffset: 0,
                condensedPlaybackMinimumSkipIntervalMs: 500,
            },
            {
                paused: () => paused,
                pause: () => {
                    paused = true;
                    events.push('pause');
                },
                seek: async (timestampMs) => {
                    events.push(`seek:${timestampMs}`);
                },
                play: async () => {
                    paused = false;
                    events.push('play');
                },
            }
        );

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        expect(events).toEqual(['seek:3750', 'pause']);

        harness.completeInternalSeek(3750);
        harness.resume();
        await harness.executor.update(3751, { lookaheadTimestampMs: undefined });

        expect(events).toEqual(['seek:3750', 'pause']);
    });

    it('pauses at a negative-offset auto-pause start when a frame jumps past it', async () => {
        const harness = executorHarness([PlayMode.autoPause], 3500, {
            subtitles: [
                makeSubtitle(),
                makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
            ],
            autoPausePreference: AutoPausePreference.atStart,
            subtitleTriggerStartOffset: -250,
        });

        await harness.executor.update(4000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(1);
        expect(harness.corrections).toEqual([3750]);
    });

    it('predicts a negative-offset auto-pause start before the next frame', async () => {
        const harness = executorHarness([PlayMode.fastForward, PlayMode.autoPause], 3500, {
            subtitles: [
                makeSubtitle(),
                makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
            ],
            autoPausePreference: AutoPausePreference.atStart,
            subtitleTriggerStartOffset: -250,
        });

        const update = harness.executor.update(3700, { lookaheadTimestampMs: 4000 });

        expect(harness.pauses).toHaveLength(1);
        await update;
        expect(harness.corrections).toEqual([3750]);
    });

    it('lets auto-pause start handle a condensed target immediately before the trigger', async () => {
        const events: string[] = [];
        const harness = executorHarness(
            [PlayMode.condensed, PlayMode.autoPause],
            1500,
            {
                subtitles: [
                    makeSubtitle(),
                    makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
                ],
                autoPausePreference: AutoPausePreference.atStart,
            },
            {
                pause: () => events.push('pause'),
                seek: async () => {
                    events.push('seek');
                },
                play: async () => {
                    events.push('play');
                },
            }
        );

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });

        expect(events).toEqual(['seek', 'play']);
    });

    it('does not use the condensed pause optimization when the gap can end before the start trigger', async () => {
        const events: string[] = [];
        let paused = false;
        const harness = executorHarness(
            [PlayMode.condensed, PlayMode.autoPause],
            1500,
            {
                subtitles: [
                    makeSubtitle(),
                    makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
                ],
                autoPausePreference: AutoPausePreference.atStart,
                subtitleTriggerStartOffset: -250,
                subtitleTriggerGapEndOffset: -500,
            },
            {
                paused: () => paused,
                pause: () => {
                    paused = true;
                    events.push('pause');
                },
                seek: async () => {
                    events.push('seek');
                },
                play: async () => {
                    paused = false;
                    events.push('play');
                },
            }
        );

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });

        expect(events).toEqual(['seek', 'play']);
    });

    it('does not pause an ordinary condensed seek', async () => {
        const events: string[] = [];
        const harness = executorHarness(
            [PlayMode.condensed],
            1500,
            {
                subtitles: [
                    makeSubtitle(),
                    makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
                ],
            },
            {
                pause: () => events.push('pause'),
                seek: async () => {
                    events.push('seek');
                },
                play: async () => {
                    events.push('play');
                },
            }
        );

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });

        expect(events).toEqual(['seek', 'play']);
    });

    it('does not pause before a repeat seek received on playback start', async () => {
        const events: string[] = [];
        let paused = false;
        const harness = executorHarness(
            [PlayMode.autoPause, PlayMode.repeat],
            1500,
            { autoPausePreference: AutoPausePreference.atEnd },
            {
                paused: () => paused,
                pause: () => {
                    paused = true;
                    events.push('pause');
                },
                seek: async () => {
                    events.push('seek');
                },
            }
        );

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        events.length = 0;
        paused = false;
        await harness.executor.playbackStarted();

        expect(events).toEqual(['seek']);
    });

    it('condenses a leading gap at the exact minimum, but not just below it or while paused', async () => {
        const overrides = {
            subtitles: [makeSubtitle()],
            durationMs: 3000,
            condensedPlaybackMinimumSkipIntervalMs: 1000,
        };
        const exact = executorHarness([PlayMode.condensed], 0, overrides);
        const below = executorHarness([PlayMode.condensed], 0.5, overrides);
        const paused = executorHarness([PlayMode.condensed], 0, overrides);
        paused.pauseMedia();

        await exact.executor.update(0, { lookaheadTimestampMs: undefined });
        await below.executor.update(0.5, { lookaheadTimestampMs: undefined });
        await paused.executor.update(0, { lookaheadTimestampMs: undefined });

        expect(exact.seeks).toEqual([999]);
        expect(below.seeks).toEqual([]);
        expect(paused.seeks).toEqual([]);
    });

    it('does not replay a paused condensed boundary when playback resumes', async () => {
        const second = makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 });
        const harness = executorHarness([PlayMode.condensed], 1500, {
            subtitles: [makeSubtitle(), second],
        });

        harness.pauseMedia();
        await harness.executor.update(2000, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([]);
    });

    it('queues a condensed target at auto-pause and seeks there once playback resumes', async () => {
        const second = makeSubtitle({ start: 3000, end: 4000, originalStart: 3000, originalEnd: 4000, index: 1 });
        const harness = executorHarness([PlayMode.autoPause, PlayMode.condensed], 1500, {
            subtitles: [makeSubtitle(), second],
            condensedPlaybackMinimumSkipIntervalMs: 1000,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        expect(harness.seeks).toEqual([]);
        harness.resume();
        await harness.executor.playbackStarted();
        await harness.executor.playbackStarted();

        expect(harness.pauses).toHaveLength(1);
        expect(harness.seeks).toEqual([2999]);
    });

    it('does not queue a condensed target when auto-paused before a subminimum gap', async () => {
        const second = makeSubtitle({ start: 2998, end: 4000, originalStart: 2998, originalEnd: 4000, index: 1 });
        const harness = executorHarness([PlayMode.autoPause, PlayMode.condensed], 1500, {
            subtitles: [makeSubtitle(), second],
            condensedPlaybackMinimumSkipIntervalMs: 1000,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();

        expect(harness.pauses).toHaveLength(1);
        expect(harness.seeks).toEqual([]);
    });

    it('clears a queued repeat when a user seek supersedes the paused boundary', async () => {
        const harness = executorHarness([PlayMode.autoPause, PlayMode.repeat], 1500, {
            repeatCountPreference: 1,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        harness.userSeek(3000);
        harness.resume();
        await harness.executor.playbackStarted();

        expect(harness.pauses).toHaveLength(1);
        expect(harness.seeks).toEqual([]);
    });

    it('does not start another condensed seek while the active transition is finishing', async () => {
        const subtitles = [
            makeSubtitle(),
            makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
            makeSubtitle({ start: 7000, end: 8000, originalStart: 7000, originalEnd: 8000, index: 2 }),
        ];
        let finishTransition!: () => void;
        let transitionStarted!: () => void;
        const transition = new Promise<void>((resolve) => (finishTransition = resolve));
        const started = new Promise<void>((resolve) => (transitionStarted = resolve));
        const harness = executorHarness(
            [PlayMode.condensed],
            2.1,
            { subtitles, durationMs: 9000 },
            {
                play: () => {
                    transitionStarted();
                    return transition;
                },
            }
        );

        const firstUpdate = harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        await started;
        const concurrentUpdate = harness.executor.update(5100, { lookaheadTimestampMs: undefined });
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(harness.seeks).toEqual([3999]);

        finishTransition();
        await Promise.all([firstUpdate, concurrentUpdate]);
    });

    it('uses configurable gap edges instead of playback mode offsets for condensed playback', async () => {
        const subtitles = [
            makeSubtitle(),
            makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
        ];
        const harness = executorHarness([PlayMode.condensed], 2100, {
            subtitles,
            subtitleTriggerStartOffset: -250,
            subtitleTriggerEndOffset: 400,
            subtitleTriggerGapEndOffset: -250,
            subtitleTriggerGapStartOffset: 400,
        });

        await harness.executor.update(2399, { lookaheadTimestampMs: undefined });
        expect(harness.seeks).toEqual([]);
        await harness.executor.update(2400, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([3749]);
    });

    it('waits for an auto-pause end with a positive offset before condensing the gap', async () => {
        const second = makeSubtitle({ start: 3000, end: 4000, originalStart: 3000, originalEnd: 4000, index: 1 });
        const harness = executorHarness([PlayMode.autoPause, PlayMode.condensed], 1500, {
            subtitles: [makeSubtitle(), second],
            autoPausePreference: AutoPausePreference.atEnd,
            subtitleTriggerEndOffset: 500,
            condensedPlaybackMinimumSkipIntervalMs: 400,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        expect(harness.seeks).toEqual([]);
        expect(harness.pauses).toEqual([]);

        await harness.executor.update(2500, { lookaheadTimestampMs: undefined });
        expect(harness.corrections).toEqual([2499]);
        harness.resume();
        await harness.executor.playbackStarted();

        expect(harness.seeks).toEqual([2999]);
    });

    it('waits for repeats to resolve before condensing after an auto-pause end', async () => {
        const second = makeSubtitle({ start: 3000, end: 4000, originalStart: 3000, originalEnd: 4000, index: 1 });
        const harness = executorHarness([PlayMode.autoPause, PlayMode.condensed, PlayMode.repeat], 1500, {
            subtitles: [makeSubtitle(), second],
            autoPausePreference: AutoPausePreference.atEnd,
            subtitleTriggerEndOffset: 500,
            condensedPlaybackMinimumSkipIntervalMs: 400,
            repeatCountPreference: 1,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        expect(harness.seeks).toEqual([]);

        await harness.executor.update(2500, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.playbackStarted();
        harness.completeInternalSeek(1000);
        await harness.executor.update(1000, { lookaheadTimestampMs: undefined });
        harness.resume();
        await harness.executor.update(2500, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([1000]);
        expect(harness.corrections).toEqual([2499, 2499]);
        harness.resume();
        await harness.executor.playbackStarted();

        expect(harness.seeks).toEqual([1000, 2999]);
    });

    it('waits for a repeat end before condensing the gap', async () => {
        const second = makeSubtitle({ start: 3000, end: 4000, originalStart: 3000, originalEnd: 4000, index: 1 });
        const harness = executorHarness([PlayMode.condensed, PlayMode.repeat], 1500, {
            subtitles: [makeSubtitle(), second],
            subtitleTriggerEndOffset: 500,
            condensedPlaybackMinimumSkipIntervalMs: 400,
            repeatCountPreference: 1,
        });

        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        expect(harness.seeks).toEqual([]);

        await harness.executor.update(2500, { lookaheadTimestampMs: undefined });
        expect(harness.seeks).toEqual([1000]);

        harness.completeInternalSeek(1000);
        await harness.executor.update(2500, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([1000, 2999]);
    });

    it('does not fire crossed playback actions after a user seek', async () => {
        const first = makeSubtitle();
        const second = makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 });
        const harness = executorHarness([PlayMode.autoPause], 0, {
            subtitles: [first, second],
            displaySubtitles: [first, second],
            autoPausePreference: AutoPausePreference.atStartAndEnd,
        });

        harness.userSeek(4000);
        await harness.executor.update(4100, { lookaheadTimestampMs: undefined });

        expect(harness.executor.showingSubtitlesAt(4100)).toEqual([second]);
        expect(harness.pauses).toEqual([]);
        expect(harness.corrections).toEqual([]);
    });

    it('reconciles playback mode and rate at a public timestamp', () => {
        const second = makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 });
        const harness = executorHarness([PlayMode.fastForward], 1500, {
            subtitles: [makeSubtitle(), second],
        });

        harness.executor.reconcileAt(3000, { forcePlaybackRate: false });
        expect(harness.executor.isFastForwarding).toBe(true);
        expect(harness.rates).toEqual([1.25, 2.5]);

        harness.executor.reconcileAt(4500, { forcePlaybackRate: false });
        expect(harness.executor.isFastForwarding).toBe(false);
        expect(harness.rates).toEqual([1.25, 2.5, 1.25]);
    });

    it('reapplies an unchanged playback rate when reconciliation is forced', () => {
        const harness = executorHarness([PlayMode.fastForward], 1500);

        harness.executor.reconcileAt(1500, { forcePlaybackRate: false });
        expect(harness.rates).toEqual([1.25]);

        harness.executor.reconcileAt(1500, { forcePlaybackRate: true });
        expect(harness.rates).toEqual([1.25, 1.25]);
    });

    it('keeps the same visible subtitles after an equivalent plan replacement', () => {
        const harness = executorHarness([PlayMode.normal], 1500);
        const initiallyShowing = harness.executor.showingSubtitlesAt(1500);

        harness.executor.replacePlan(makePlan([PlayMode.normal], { playbackRate: 1.5 }), 1500, {});

        expect(harness.executor.showingSubtitlesAt(1500)).toEqual(initiallyShowing);
    });

    it('updates visible subtitle records after a replacement plan', () => {
        const oldSubtitle = makeSubtitle({ text: 'old text', index: 12 });
        const newSubtitle = makeSubtitle({ text: 'new text', index: 12 });
        const harness = executorHarness([PlayMode.normal], 1500, {
            subtitles: [oldSubtitle],
            displaySubtitles: [oldSubtitle],
        });

        harness.executor.replacePlan(
            makePlan([PlayMode.normal], { subtitles: [newSubtitle], displaySubtitles: [newSubtitle] }),
            1500,
            {}
        );

        expect(harness.executor.showingSubtitlesAt(1500)).toEqual([newSubtitle]);
    });

    it('applies the fast-forward rate immediately after a user seek into a qualifying gap', () => {
        const second = makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 });
        const harness = executorHarness([PlayMode.fastForward], 1500, {
            subtitles: [makeSubtitle(), second],
        });

        harness.userSeek(3000);

        expect(harness.rates).toEqual([1.25, 2.5]);
        expect(harness.seeks).toEqual([]);
    });

    it('reports false while the normal playback state is active', () => {
        const harness = executorHarness([PlayMode.fastForward], 1500);

        expect(harness.executor.isFastForwarding).toBe(false);
    });

    it('reports true while the fast-forward playback state is active', () => {
        const harness = executorHarness([PlayMode.fastForward], 3000);

        expect(harness.executor.isFastForwarding).toBe(true);
    });

    it('updates fast-forward state when a paused seek changes the current timestamp', () => {
        const harness = executorHarness([PlayMode.fastForward], 1500);
        harness.pauseMedia();

        harness.userSeek(3000);

        expect(harness.executor.isFastForwarding).toBe(true);
    });

    it('reports true when normal and fast-forward rates are equal', () => {
        const harness = executorHarness([PlayMode.fastForward], 3000, {
            fastForwardModePlaybackRate: 1.25,
        });

        expect(harness.executor.isFastForwarding).toBe(true);
    });

    it('does not reapply an unchanged fast-forward rate while reconciling a seek', () => {
        const second = makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 });
        const harness = executorHarness([PlayMode.fastForward], 3000, {
            subtitles: [makeSubtitle(), second],
        });

        harness.userSeek(3100);

        expect(harness.rates).toEqual([2.5]);
    });

    it('restores the normal rate when fast-forward is removed from a replacement plan', () => {
        const second = makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 });
        const planOverrides = { subtitles: [makeSubtitle(), second] };
        const harness = executorHarness([PlayMode.fastForward], 3000, planOverrides);

        harness.executor.replacePlan(makePlan([PlayMode.normal], planOverrides), 3000, {});

        expect(harness.rates).toEqual([2.5, 1.25]);
    });

    it('applies condensed playback after enabling it inside a qualifying gap', async () => {
        const second = makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 });
        const planOverrides = { subtitles: [makeSubtitle(), second] };
        const harness = executorHarness([PlayMode.normal], 2100, planOverrides);

        harness.executor.replacePlan(makePlan([PlayMode.condensed], planOverrides), 2100, {});
        await harness.executor.update(2100, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([3999]);
    });

    it('does not resume after a condensed seek is cancelled', async () => {
        let resolveSeek!: () => void;
        const seekFinished = new Promise<void>((resolve) => {
            resolveSeek = resolve;
        });
        const harness = executorHarness(
            [PlayMode.condensed],
            1500,
            {
                subtitles: [
                    makeSubtitle(),
                    makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
                ],
            },
            {
                seek: async () => seekFinished,
            }
        );

        const update = harness.executor.update(2000, { lookaheadTimestampMs: undefined });
        harness.executor.cancelPendingOperations({ preserveExpectedDiscontinuity: false });
        resolveSeek();
        await update;

        expect(harness.plays).toEqual([]);
    });

    it('cancels an in-flight condensed seek when the plan changes', async () => {
        let resolveSeek!: () => void;
        let resolveSeekStarted!: () => void;
        const seekFinished = new Promise<void>((resolve) => {
            resolveSeek = resolve;
        });
        const seekStarted = new Promise<void>((resolve) => {
            resolveSeekStarted = resolve;
        });
        const seekCalls: number[] = [];
        const subtitles = [
            makeSubtitle(),
            makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
        ];
        const harness = executorHarness(
            [PlayMode.condensed],
            1500,
            { subtitles },
            {
                seek: async (timestampMs) => {
                    seekCalls.push(timestampMs);
                    resolveSeekStarted();
                    await seekFinished;
                },
            }
        );

        const update = harness.executor.update(2000, { lookaheadTimestampMs: undefined });
        await seekStarted;
        harness.executor.replacePlan(makePlan([PlayMode.normal], { subtitles }), 2000, {});
        resolveSeek();
        await update;

        expect(seekCalls).toEqual([3999]);
        expect(harness.plays).toEqual([]);
    });

    it('does not miss an auto-pause start reached by a condensed seek during a plan change', async () => {
        let resolveSeek!: () => void;
        let seekStarted!: () => void;
        const seekFinished = new Promise<void>((resolve) => {
            resolveSeek = resolve;
        });
        const started = new Promise<void>((resolve) => {
            seekStarted = resolve;
        });
        const subtitles = [
            makeSubtitle(),
            makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
        ];
        const harness = executorHarness(
            [PlayMode.condensed],
            1500,
            { subtitles },
            {
                seek: async () => {
                    seekStarted();
                    await seekFinished;
                },
            }
        );

        const update = harness.executor.update(2100, { lookaheadTimestampMs: undefined });
        await started;
        harness.executor.replacePlan(
            makePlan([PlayMode.condensed, PlayMode.autoPause], {
                subtitles,
                autoPausePreference: AutoPausePreference.atStart,
                subtitleTriggerStartOffset: -1,
            }),
            2100,
            {}
        );
        resolveSeek();
        await update;

        harness.executor.handleDiscontinuity(3999);
        harness.resume();
        await harness.executor.update(4000, { lookaheadTimestampMs: undefined });

        expect(harness.pauses).toHaveLength(1);
        expect(harness.corrections).toEqual([3999]);
    });

    it('cancels an in-flight repeat seek when the plan changes', async () => {
        let resolveSeek!: () => void;
        const seekFinished = new Promise<void>((resolve) => {
            resolveSeek = resolve;
        });
        const seekCalls: number[] = [];
        const harness = executorHarness(
            [PlayMode.repeat],
            1500,
            { repeatCountPreference: 1 },
            {
                seek: async (timestampMs) => {
                    seekCalls.push(timestampMs);
                    await seekFinished;
                },
            }
        );

        const update = harness.executor.update(1999, { lookaheadTimestampMs: undefined });
        await Promise.resolve();
        harness.executor.replacePlan(makePlan([PlayMode.normal]), 1999, {});
        resolveSeek();
        await update;

        expect(seekCalls).toEqual([1000]);
    });

    it('does not condense the gap selected by a user seek after playback resumes', async () => {
        const subtitles = [
            makeSubtitle(),
            makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
            makeSubtitle({ start: 7000, end: 8000, originalStart: 7000, originalEnd: 8000, index: 2 }),
        ];
        const harness = executorHarness([PlayMode.condensed], 1500, { subtitles, durationMs: 9000 });

        harness.pauseMedia();
        harness.userSeek(2500);
        harness.resume();
        await harness.executor.playbackStarted();
        await harness.executor.update(2600, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([]);

        await harness.executor.update(4100, { lookaheadTimestampMs: undefined });
        await harness.executor.update(5100, { lookaheadTimestampMs: undefined });

        expect(harness.seeks).toEqual([6999]);
    });

    it('builds repeat-pinned and condensed-gap-skipping buffer plans', async () => {
        const repeatSubtitles = [
            makeSubtitle({ start: 10_000, end: 28_000, originalStart: 10_000, originalEnd: 28_000, index: 0 }),
        ];
        const repeatHarness = executorHarness([PlayMode.repeat], 25_000, {
            subtitles: repeatSubtitles,
            durationMs: 120_000,
            repeatCountPreference: 1,
        });
        const duringRepeat = repeatHarness.executor.bufferPlan(25_000, {
            behindMs: 10_000,
            aheadMs: 30_000,
            durationMs: 120_000,
            minGapSkipMs: 3_000,
        });
        // Keeps the repeat block start (10s - 1s pad = 9s) instead of evicting at 25s - 10s = 15s, and caps ahead buffering.
        expect(duringRepeat.keepBehindMs).toBeLessThanOrEqual(9_000);
        expect(duringRepeat.aheadSpans).toEqual([{ startMs: 25_000, endMs: 30_000 }]);

        // Once the finite repeat has fired once, the final pass resumes full 30s ahead buffering.
        await repeatHarness.executor.update(28_000, { lookaheadTimestampMs: undefined });
        const finalPass = repeatHarness.executor.bufferPlan(25_000, {
            behindMs: 10_000,
            aheadMs: 30_000,
            durationMs: 120_000,
            minGapSkipMs: 3_000,
        });
        expect(finalPass.aheadSpans).toEqual([{ startMs: 25_000, endMs: 55_000 }]);

        // Condensed mode skips large gaps (>= minGapSkipMs) while filling up to aheadMs of playable non-gap content.
        const condensedSubtitles = [
            makeSubtitle({ start: 0, end: 5_000, originalStart: 0, originalEnd: 5_000, index: 0 }),
            makeSubtitle({ start: 60_000, end: 70_000, originalStart: 60_000, originalEnd: 70_000, index: 1 }),
            makeSubtitle({ start: 120_000, end: 135_000, originalStart: 120_000, originalEnd: 135_000, index: 2 }),
        ];
        const condensedHarness = executorHarness([PlayMode.condensed], 1_000, {
            subtitles: condensedSubtitles,
            durationMs: 200_000,
        });
        const condensedPlan = condensedHarness.executor.bufferPlan(1_000, {
            behindMs: 10_000,
            aheadMs: 20_000,
            durationMs: 200_000,
            minGapSkipMs: 3_000,
        });
        expect(condensedPlan.aheadSpans.length).toBe(3);
        expect(condensedPlan.aheadSpans[0]).toEqual({ startMs: 1_000, endMs: 5_000 });
        expect(condensedPlan.aheadSpans[1].startMs).toBeCloseTo(60_000, -2);
        expect(condensedPlan.aheadSpans[1].endMs).toBeCloseTo(70_000, -2);
        expect(condensedPlan.aheadSpans[2].startMs).toBeCloseTo(120_000, -2);
        expect(condensedPlan.aheadSpans[2].endMs).toBeCloseTo(126_000, -3);

        // Auto-pause + repeat keeps the repeat start pinned even when paused slightly past the block end.
        const autoPauseRepeat = executorHarness([PlayMode.autoPause, PlayMode.repeat], 15_000, {
            subtitles: repeatSubtitles,
            durationMs: 120_000,
            autoPausePreference: AutoPausePreference.atEnd,
            repeatCountPreference: 1,
        });
        await autoPauseRepeat.executor.update(28_050, { lookaheadTimestampMs: undefined });
        const pausedAtEndPlan = autoPauseRepeat.executor.bufferPlan(28_050, {
            behindMs: 10_000,
            aheadMs: 30_000,
            durationMs: 120_000,
            minGapSkipMs: 3_000,
        });
        expect(pausedAtEndPlan.keepBehindMs).toBeLessThanOrEqual(9_000);

        // Fractional remainder below 1ms never produces a span extending past durationMs.
        const nearEndPlan = condensedHarness.executor.bufferPlan(199_999.6, {
            behindMs: 10_000,
            aheadMs: 20_000,
            durationMs: 200_000,
            minGapSkipMs: 3_000,
        });
        for (const span of nearEndPlan.aheadSpans) expect(span.endMs).toBeLessThanOrEqual(200_000);
    });
});
