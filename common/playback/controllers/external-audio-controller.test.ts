/** @vitest-environment node */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ExternalAudioController from '@project/common/playback/controllers/external-audio-controller';

const controllers: ExternalAudioController[] = [];
const flush = async () => {
    for (let index = 0; index < 4; index++) await Promise.resolve();
};
const harness = ({ positionMs = 0, active = true } = {}) => {
    const video = {
        currentTimeMs: positionMs,
        paused: false,
        ready: true,
        playbackRate: 1,
        preservesPitch: true,
        volume: 1,
        muted: false,
    };
    const audio = {
        attached: true,
        currentTimeMs: 0,
        durationMs: NaN,
        paused: true,
        seeking: false,
        ended: false,
        hasMetadata: false,
        ready: false,
        buffered: { startMs: 0, endMs: 0 },
    };
    const errors: unknown[] = [];
    const audioSeeks: number[] = [];
    const appliedAudioRates: number[] = [];
    const appliedVideoSyncFactors: number[] = [];
    let videoVisible = true;
    let playbackFailure: Error | undefined;
    const controller = new ExternalAudioController({
        videoState: () => video,
        videoIsVisible: () => videoVisible,
        audioState: () => audio,
        pause: () => {
            video.paused = true;
            controller.videoEvent('pause');
        },
        play: async () => {
            video.paused = false;
            controller.videoEvent('play');
        },
        pauseAudio: () => {
            audio.paused = true;
        },
        playAudio: async () => {
            if (playbackFailure) throw playbackFailure;
            audio.paused = false;
            return true;
        },
        seekAudio: (timestampMs) => {
            audioSeeks.push(timestampMs);
            audio.currentTimeMs = timestampMs;
        },
        audioSettingsChanged: (settings) => {
            appliedAudioRates.push(settings.playbackRate);
        },
        videoSyncRateChanged: (factor) => {
            appliedVideoSyncFactors.push(factor);
        },
        onError: (error) => errors.push(error),
    });
    controller.trackChanged(active);
    controller.bind();
    controllers.push(controller);
    const available = (endMs: number, startMs = 0) => {
        audio.hasMetadata = true;
        audio.ready = true;
        audio.buffered = { startMs, endMs };
        controller.audioEvent('canplay');
    };
    return {
        controller,
        video,
        audio,
        errors,
        audioSeeks,
        appliedAudioRates,
        appliedVideoSyncFactors,
        available,
        setVideoVisible: (visible: boolean) => {
            videoVisible = visible;
        },
        rejectPlayback: (error: Error) => {
            playbackFailure = error;
        },
    };
};

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    for (const controller of controllers.splice(0)) controller.unbind();
    vi.useRealTimers();
});

it('holds startup and audio stalls, then resumes both at the same position', () => {
    const h = harness({ positionMs: 5_000 });
    expect(h.video.paused).toBe(true);
    h.available(10_000);
    expect(h.video.paused).toBe(false);
    expect(h.audio.paused).toBe(false);
    expect(h.audio.currentTimeMs).toBe(5_000);
    h.audio.ready = false;
    h.controller.audioEvent('waiting');
    expect(h.video.paused).toBe(true);
    expect(h.audio.paused).toBe(true);
    h.available(20_000);
    expect(h.video.paused).toBe(false);
    expect(h.audio.paused).toBe(false);
});

it('cancels buffering recovery for a deliberate pause even without another pause event', () => {
    const h = harness();
    h.controller.pauseRequested();
    h.available(10_000);
    vi.advanceTimersByTime(1_000);
    expect(h.video.paused).toBe(true);
    expect(h.audio.paused).toBe(true);
});

it('waits for video readiness before recovering from an audio stall', () => {
    const h = harness();
    h.video.ready = false;
    h.controller.videoEvent('waiting');
    h.available(10_000);
    expect(h.video.paused).toBe(true);
    h.video.ready = true;
    h.controller.videoEvent('canplay');
    expect(h.video.paused).toBe(false);
});

it('seeks audio to unbuffered timestamps on demand and resumes once buffered', () => {
    const h = harness();
    h.available(10_000);
    h.video.currentTimeMs = 60_000;
    h.controller.videoEvent('seeking');
    h.controller.videoEvent('seeked');
    expect(h.audio.currentTimeMs).toBe(60_000);
    expect(h.video.paused).toBe(true);
    h.available(70_000, 58_000);
    expect(h.video.paused).toBe(false);
    expect(h.audio.currentTimeMs).toBe(60_000);
});

it('continues video after audio EOF and restarts audio on a backward seek', () => {
    const h = harness();
    h.audio.durationMs = 3_000;
    h.available(3_000);
    h.video.currentTimeMs = 4_000;
    h.audio.currentTimeMs = 3_000;
    h.audio.ready = false;
    h.controller.audioEvent('waiting');
    h.controller.audioEvent('ended');
    expect(h.video.paused).toBe(false);
    expect(h.audio.paused).toBe(true);
    h.audio.ready = true;
    h.video.currentTimeMs = 1_000;
    h.controller.videoEvent('seeked');
    expect(h.audio.currentTimeMs).toBe(1_000);
    expect(h.audio.paused).toBe(false);
});

it('corrects drift and restarts stopped audio on the explicit polling interval', () => {
    const h = harness();
    h.available(20_000);
    h.video.currentTimeMs = 5_000;
    h.audio.paused = true;
    vi.advanceTimersByTime(249);
    expect(h.audio.currentTimeMs).toBe(0);
    vi.advanceTimersByTime(1);
    expect(h.audio.currentTimeMs).toBe(5_000);
    expect(h.audio.paused).toBe(false);
});

it('reports playback rejection once and does not resume silent video', async () => {
    const h = harness();
    const error = new Error('Playback denied');
    h.rejectPlayback(error);
    h.available(10_000);
    await flush();
    h.available(20_000);
    vi.advanceTimersByTime(1_000);
    await flush();
    expect(h.errors).toEqual([error]);
    expect(h.video.paused).toBe(true);
    expect(h.audio.paused).toBe(true);
});

it('stops recovery on fatal audio errors and unbind', () => {
    const h = harness();
    h.available(10_000);
    const error = new Error('Decode failed');
    h.controller.audioError(error);
    expect(h.errors).toEqual([error]);
    expect(h.video.paused).toBe(true);
    expect(h.audio.paused).toBe(true);
    h.available(20_000);
    expect(h.video.paused).toBe(true);
    h.controller.unbind();
    h.video.currentTimeMs = 1_000;
    h.controller.videoEvent('seeked');
    expect(h.audio.currentTimeMs).toBe(0);
});

it('syncs muted video rate instead of touching audio rate and pre-aligns audio on pause', () => {
    const h = harness();
    h.available(20_000);
    h.audioSeeks.length = 0;

    // A playing/seeked event arriving while audio is already playing with moderate startup lag does not hard-seek.
    h.video.currentTimeMs = 280;
    h.audio.currentTimeMs = 0;
    h.controller.videoEvent('playing');
    h.controller.videoEvent('seeked');
    expect(h.audioSeeks).toEqual([]);

    // Startup lag (>200ms) after settle (500ms) slows down muted video (0.9x) while keeping audio playbackRate untouched at 1.0x.
    vi.advanceTimersByTime(250);
    h.video.currentTimeMs = 530;
    h.audio.currentTimeMs = 250;
    vi.advanceTimersByTime(250);
    expect(h.audioSeeks).toEqual([]);
    expect(h.appliedVideoSyncFactors[h.appliedVideoSyncFactors.length - 1]).toBeCloseTo(0.9);
    expect(h.appliedAudioRates.every((rate) => rate === 1)).toBe(true);

    // Once audio catches up within 50ms, video sync rate returns to 1.0x with zero audio seeks.
    h.video.currentTimeMs = 2_000;
    h.audio.currentTimeMs = 1_970;
    vi.advanceTimersByTime(250);
    expect(h.audioSeeks).toEqual([]);
    expect(h.appliedVideoSyncFactors[h.appliedVideoSyncFactors.length - 1]).toBe(1);

    // Pausing pre-aligns audio in the background so resuming from pause does not need to seek right before play(),
    // even when the browser advances video.currentTime slightly (<250ms) before delivering the play event.
    h.video.currentTimeMs = 3_000;
    h.audio.currentTimeMs = 2_800;
    h.video.paused = true;
    h.controller.videoEvent('pause');
    expect(h.audioSeeks).toEqual([3_000]);
    expect(h.audio.currentTimeMs).toBe(3_000);

    h.video.currentTimeMs = 3_150;
    h.video.paused = false;
    h.controller.videoEvent('play');
    expect(h.audioSeeks).toEqual([3_000]);

    // Large drift (>750ms) while audio is actively seeking is ignored until seeking finishes.
    h.audio.seeking = true;
    for (let step = 1; step <= 6; step++) {
        h.video.currentTimeMs = 3_150 + step * 250;
        h.audio.currentTimeMs = 3_000;
        vi.advanceTimersByTime(250);
    }
    expect(h.audioSeeks).toEqual([3_000]);

    // Once audio finishes seeking and cooldown has elapsed, large drift triggers one hard seek, then cools down.
    h.audio.seeking = false;
    h.video.currentTimeMs = 6_000;
    vi.advanceTimersByTime(250);
    expect(h.audioSeeks).toEqual([3_000, 6_000]);

    h.video.currentTimeMs = 7_500;
    h.audio.currentTimeMs = 6_000;
    vi.advanceTimersByTime(250);
    h.video.currentTimeMs = 7_750;
    vi.advanceTimersByTime(250);
    expect(h.audioSeeks).toEqual([3_000, 6_000]);
});

it('pauses audio and resets sync rate while the video clock is stalled, then resumes when video advances', () => {
    const h = harness();
    h.available(20_000);
    h.audioSeeks.length = 0;

    // Establish a non-1 video sync rate first.
    h.video.currentTimeMs = 500;
    h.audio.currentTimeMs = 200;
    vi.advanceTimersByTime(250);
    h.video.currentTimeMs = 750;
    h.audio.currentTimeMs = 450;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([0.9]);

    // Video clock freezes silently without firing `waiting` while audio keeps running ahead past the hard-seek threshold.
    h.audio.currentTimeMs = 1_600;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([0.9, 1]);
    expect(h.audio.paused).toBe(true);
    expect(h.video.paused).toBe(false);
    expect(h.audioSeeks).toEqual([]);

    // Staying frozen on subsequent ticks does not flip video rate or seek audio.
    vi.advanceTimersByTime(500);
    expect(h.appliedVideoSyncFactors).toEqual([0.9, 1]);
    expect(h.audio.paused).toBe(true);
    expect(h.audioSeeks).toEqual([]);

    // Once the video clock moves again, audio aligns and resumes playback.
    h.video.currentTimeMs = 950;
    vi.advanceTimersByTime(250);
    expect(h.audio.paused).toBe(false);
    expect(h.audioSeeks).toEqual([950]);
    expect(h.audio.currentTimeMs).toBe(950);
});

it('leaves drift and video clock stalls alone while the video is hidden but follows seeks', () => {
    const h = harness();
    h.available(20_000);
    h.audioSeeks.length = 0;

    // A hidden video's clock can stand still or jump while playback is healthy, so neither pauses or seeks audio.
    h.setVideoVisible(false);
    for (let step = 1; step <= 6; step++) {
        h.video.currentTimeMs = step <= 3 ? 0 : 2_000;
        h.audio.currentTimeMs = step * 250;
        vi.advanceTimersByTime(250);
    }
    expect(h.audio.paused).toBe(false);
    expect(h.audioSeeks).toEqual([]);
    expect(h.appliedVideoSyncFactors).toEqual([]);

    h.video.currentTimeMs = 10_000;
    h.controller.videoEvent('seeked');
    expect(h.audioSeeks).toEqual([10_000]);

    for (let step = 1; step <= 6; step++) {
        h.video.currentTimeMs = 10_000 + step * 250;
        h.audio.currentTimeMs = h.video.currentTimeMs - 1_000;
        vi.advanceTimersByTime(250);
    }
    expect(h.audioSeeks).toEqual([10_000]);

    h.setVideoVisible(true);
    h.video.currentTimeMs = 11_750;
    h.audio.currentTimeMs = 10_750;
    vi.advanceTimersByTime(250);
    expect(h.audioSeeks).toEqual([10_000, 11_750]);
    expect(h.audio.paused).toBe(false);
});

it('holds the video while the audio clock stands still and resumes it once the audio starts', () => {
    const h = harness({ positionMs: 5_000 });
    h.available(20_000);
    expect(h.video.paused).toBe(false);
    expect(h.audio.paused).toBe(false);

    for (let step = 1; step <= 4; step++) {
        h.video.currentTimeMs = 5_000 + step * 250;
        vi.advanceTimersByTime(250);
    }
    expect(h.video.paused).toBe(false);
    h.video.currentTimeMs = 6_250;
    vi.advanceTimersByTime(250);
    expect(h.video.paused).toBe(true);
    expect(h.audio.paused).toBe(false);

    // A seek during the hold is followed, but is not the audio clock starting.
    h.video.currentTimeMs = 8_000;
    h.controller.videoEvent('seeked');
    vi.advanceTimersByTime(1_000);
    expect(h.audio.currentTimeMs).toBe(8_000);
    expect(h.video.paused).toBe(true);

    h.audio.currentTimeMs = 8_100;
    vi.advanceTimersByTime(250);
    expect(h.video.paused).toBe(false);
});

it('stops the pending audio when a deliberate pause ends the hold', () => {
    const h = harness({ positionMs: 5_000 });
    h.available(20_000);
    for (let step = 1; step <= 5; step++) {
        h.video.currentTimeMs = 5_000 + step * 250;
        vi.advanceTimersByTime(250);
    }
    expect(h.video.paused).toBe(true);

    h.controller.pauseRequested();
    expect(h.audio.paused).toBe(true);
    h.audio.currentTimeMs = 5_100;
    vi.advanceTimersByTime(1_000);
    expect(h.video.paused).toBe(true);
});

it('ignores moderate startup drift, resets immediately on overshoot, and enforces rate-change cooldown', () => {
    const h = harness();
    h.available(20_000);
    h.audioSeeks.length = 0;

    // Moderate cold-start lag (<200ms) never nudges video playbackRate.
    h.video.currentTimeMs = 400;
    h.audio.currentTimeMs = 250;
    vi.advanceTimersByTime(250);
    h.video.currentTimeMs = 650;
    h.audio.currentTimeMs = 500;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([]);

    // Larger lag (>200ms) after settle slows video to 0.9x.
    h.video.currentTimeMs = 900;
    h.audio.currentTimeMs = 640;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([0.9]);

    // Overshooting to the opposite sign resets immediately to 1.0x instead of flipping directly to 1.1x.
    h.video.currentTimeMs = 1_150;
    h.audio.currentTimeMs = 1_410;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([0.9, 1]);

    // Cooldown prevents re-adjusting video rate for 1.5s after the reset to 1.0x.
    for (let step = 1; step <= 5; step++) {
        h.video.currentTimeMs = 1_150 + step * 250;
        h.audio.currentTimeMs = h.video.currentTimeMs + 260;
        vi.advanceTimersByTime(250);
    }
    expect(h.appliedVideoSyncFactors).toEqual([0.9, 1]);

    // Once 1.5s has elapsed since the reset, persistent >200ms drift applies 1.1x.
    h.video.currentTimeMs = 2_650;
    h.audio.currentTimeMs = 2_910;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([0.9, 1, 1.1]);
    expect(h.audioSeeks).toEqual([]);
});

it('disables video rate sync after a stall near a rate change, waits for video catch-up, and re-enables on track change', () => {
    const h = harness();
    h.available(20_000);
    h.audioSeeks.length = 0;

    // Apply 0.9x sync rate once settled.
    h.video.currentTimeMs = 500;
    h.audio.currentTimeMs = 200;
    vi.advanceTimersByTime(250);
    h.video.currentTimeMs = 750;
    h.audio.currentTimeMs = 450;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([0.9]);

    // Video stalls 250ms after the rate change while audio runs modestly ahead (+300ms).
    h.audio.currentTimeMs = 1_050;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([0.9, 1]);
    expect(h.audio.paused).toBe(true);

    // Video resumes 250ms behind parked audio; controller waits instead of seeking audio backwards.
    h.video.currentTimeMs = 800;
    vi.advanceTimersByTime(250);
    expect(h.audio.paused).toBe(true);
    expect(h.audioSeeks).toEqual([]);

    // Once video catches up within 150ms, audio resumes in place with zero seeks.
    h.video.currentTimeMs = 950;
    vi.advanceTimersByTime(250);
    expect(h.audio.paused).toBe(false);
    expect(h.audioSeeks).toEqual([]);

    // Rate sync remains disabled for the rest of this track even when persistent >200ms drift occurs past cooldown.
    for (let step = 1; step <= 8; step++) {
        h.video.currentTimeMs = 950 + step * 250;
        h.audio.currentTimeMs = h.video.currentTimeMs - 350;
        vi.advanceTimersByTime(250);
    }
    expect(h.appliedVideoSyncFactors).toEqual([0.9, 1]);

    // A new track re-enables video rate sync.
    h.controller.trackChanged(true);
    h.available(20_000);
    h.video.currentTimeMs = 4_000;
    h.audio.currentTimeMs = 3_650;
    vi.advanceTimersByTime(250);
    h.video.currentTimeMs = 4_250;
    h.audio.currentTimeMs = 3_900;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([0.9, 1, 0.9]);
});

it('disables video rate sync for the track when nudging playbackRate makes drift materially worse', () => {
    const h = harness();
    h.available(20_000);
    h.audioSeeks.length = 0;

    // Wait past hard-seek settle so a jump past 750ms can hard-seek immediately, then trigger 0.9x on -400ms drift.
    for (let step = 1; step <= 6; step++) {
        h.video.currentTimeMs = step * 250;
        h.audio.currentTimeMs = step * 250;
        vi.advanceTimersByTime(250);
    }
    h.video.currentTimeMs = 1_750;
    h.audio.currentTimeMs = 1_350;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([0.9]);

    // Instead of slowing down, the video jumps ahead and worsens drift from -400ms to -850ms (> 150ms worse).
    h.video.currentTimeMs = 2_450;
    h.audio.currentTimeMs = 1_600;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([0.9, 1]);
    expect(h.audioSeeks).toEqual([2_450]);

    // Subsequent >200ms drift past cooldown does not re-enable video rate nudging.
    for (let step = 1; step <= 8; step++) {
        h.video.currentTimeMs = 2_450 + step * 250;
        h.audio.currentTimeMs = h.video.currentTimeMs - 350;
        vi.advanceTimersByTime(250);
    }
    expect(h.appliedVideoSyncFactors).toEqual([0.9, 1]);
});

it('clears the audio clock stillness timer on pause so resuming before the play event does not falsely hold video', () => {
    const h = harness({ positionMs: 5_000 });
    h.available(20_000);

    // Record audioClock while playing, then pause before reaching the 1s hold timeout.
    h.video.currentTimeMs = 5_250;
    vi.advanceTimersByTime(250);
    h.video.paused = true;
    h.controller.videoEvent('pause');

    // Stay paused longer than audioStartTimeoutMs.
    vi.advanceTimersByTime(5_000);

    // Simulate foreground return where video/audio unpause and a polling tick runs before videoEvent('play').
    h.video.paused = false;
    h.audio.paused = false;
    h.video.currentTimeMs = 5_300;
    vi.advanceTimersByTime(250);
    expect(h.video.paused).toBe(false);

    // If the audio clock genuinely stays stuck for a full 1s after resuming, the hold still triggers.
    for (let step = 1; step <= 4; step++) {
        h.video.currentTimeMs = 5_300 + step * 250;
        vi.advanceTimersByTime(250);
    }
    expect(h.video.paused).toBe(true);
});

it('treats Opus framing start offsets up to mediaBufferedStartToleranceMs as playable and holds larger leading gaps', () => {
    const h = harness({ positionMs: 10_000 });
    expect(h.video.paused).toBe(true);
    h.available(20_000, 10_200);
    expect(h.video.paused).toBe(true);
    h.available(20_000, 10_040);
    expect(h.video.paused).toBe(false);
    expect(h.audio.paused).toBe(false);
});

it('does not disable rate sync when resetting to 1x on pause/waiting precedes a brief stall', () => {
    const h = harness();
    h.available(20_000);
    // Advance past soft-sync settle with moving video, then trigger 0.9x on -350ms drift.
    for (let step = 1; step <= 4; step++) {
        h.video.currentTimeMs = step * 250;
        h.audio.currentTimeMs = step * 250;
        vi.advanceTimersByTime(250);
    }
    h.video.currentTimeMs = 1_250;
    h.audio.currentTimeMs = 900;
    vi.advanceTimersByTime(250);
    expect(h.appliedVideoSyncFactors).toEqual([0.9]);

    // Pause resets factor back to 1 (must not arm the stall-disables-rate-sync window).
    h.video.paused = true;
    h.controller.videoEvent('pause');
    expect(h.appliedVideoSyncFactors).toEqual([0.9, 1]);

    // Resume and immediately experience a 1-tick stall: rate sync must stay enabled.
    h.video.paused = false;
    h.controller.videoEvent('play');
    vi.advanceTimersByTime(250);
    vi.advanceTimersByTime(250); // video.currentTimeMs unchanged -> stall

    // Later drift > 200ms after cooldown can still nudge to 0.9x.
    for (let step = 1; step <= 8; step++) {
        h.video.currentTimeMs = 1_250 + step * 250;
        h.audio.currentTimeMs = h.video.currentTimeMs - 350;
        vi.advanceTimersByTime(250);
    }
    expect(h.appliedVideoSyncFactors.at(-1)).toBe(0.9);
});
