/** @vitest-environment node */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ExternalAudioController from '@project/common/playback/controllers/external-audio-controller';

const controllers: ExternalAudioController[] = [];
const flush = async () => {
    for (let index = 0; index < 4; index++) await Promise.resolve();
};
const harness = ({ positionMs = 0, streaming = true, active = true } = {}) => {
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
        ended: false,
        hasMetadata: false,
        ready: false,
        buffered: { start: 0, end: 0 },
    };
    const errors: unknown[] = [];
    const seeks: number[] = [];
    const audioSeeks: number[] = [];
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
        seek: async (timestampMs) => {
            seeks.push(timestampMs);
            video.currentTimeMs = timestampMs;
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
        audioSettingsChanged: () => {},
        onError: (error) => errors.push(error),
    });
    controller.trackChanged({ active, streaming });
    controller.bind();
    controllers.push(controller);
    const available = (endMs: number) => {
        audio.hasMetadata = true;
        audio.ready = true;
        audio.buffered.end = endMs;
        controller.audioEvent('canplay');
    };
    return {
        controller,
        video,
        audio,
        errors,
        seeks,
        audioSeeks,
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

it('clamps deliberate seeks but lets a restored position wait for conversion', () => {
    const h = harness();
    h.available(10_000);
    expect(h.controller.clampSeekMs(500_000)).toBe(9_980);
    expect(h.controller.clampSeekMs(60_000, { restorePlaybackPosition: true })).toBe(60_000);
    h.video.currentTimeMs = 60_000;
    h.controller.videoEvent('seeking');
    h.controller.videoEvent('seeked');
    expect(h.seeks).toEqual([]);
    expect(h.video.paused).toBe(true);
    h.available(30_000);
    expect(h.video.paused).toBe(true);
    h.available(70_000);
    expect(h.video.paused).toBe(false);
    expect(h.audio.currentTimeMs).toBe(60_000);
    h.video.currentTimeMs = 500_000;
    h.controller.videoEvent('seeking');
    expect(h.seeks).toEqual([69_980]);
});

it('retains the current position while a reconstructed stream catches up', () => {
    const h = harness({ positionMs: 60_000 });
    h.available(5_000);
    expect(h.video.currentTimeMs).toBe(60_000);
    expect(h.video.paused).toBe(true);
    h.available(70_000);
    expect(h.audio.currentTimeMs).toBe(60_000);
    expect(h.video.paused).toBe(false);
});

it.each([0, 10])('retains a restored position with media clock rounding and a %i ms seek nudge', (nudgeMs) => {
    const h = harness();
    h.available(10_000);
    const restoredMs = 64_001;
    h.controller.clampSeekMs(restoredMs, { restorePlaybackPosition: true });
    h.video.currentTimeMs = (restoredMs / 1000) * 1000 + nudgeMs;
    h.controller.videoEvent('seeking');
    h.controller.videoEvent('seeked');
    expect(h.seeks).toEqual([]);
    expect(h.video.paused).toBe(true);
    h.available(70_000);
    expect(h.audio.currentTimeMs).toBeCloseTo(restoredMs + nudgeMs);
    expect(h.video.paused).toBe(false);
});

it('continues video after completed audio EOF and restarts audio on a backward seek', () => {
    const h = harness({ streaming: false });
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

it('initializes completed audio with one seek after playback advances even when the clocks are close', () => {
    const h = harness({ streaming: false });
    h.available(20_000);
    vi.advanceTimersByTime(250);
    expect(h.audioSeeks).toEqual([]); // Wait for an advancing clock instead of seeking zero during startup.

    h.video.currentTimeMs = 200;
    h.audio.currentTimeMs = 220;
    vi.advanceTimersByTime(250);
    expect(h.audio.currentTimeMs).toBe(200);
    expect(h.audioSeeks).toEqual([200]);
    expect(h.video.paused).toBe(false);
    expect(h.audio.paused).toBe(false);

    h.video.currentTimeMs = 450;
    h.audio.currentTimeMs = 470;
    vi.advanceTimersByTime(250);
    expect(h.audioSeeks).toEqual([200]);
    expect(h.audio.currentTimeMs).toBe(470);
});

it('leaves completed audio drift alone while the video is hidden but follows seeks', () => {
    const h = harness({ streaming: false });
    h.available(20_000);
    h.video.currentTimeMs = 200;
    h.audio.currentTimeMs = 200;
    vi.advanceTimersByTime(250);
    expect(h.audioSeeks).toEqual([200]);

    h.setVideoVisible(false);
    h.video.currentTimeMs = 1_000;
    h.audio.currentTimeMs = 800;
    vi.advanceTimersByTime(1_000);
    h.controller.audioEvent('progress');
    expect(h.audioSeeks).toEqual([200]);

    h.video.currentTimeMs = 10_000;
    h.controller.videoEvent('seeked');
    expect(h.audioSeeks).toEqual([200, 10_000]);

    h.audio.currentTimeMs = 9_800;
    h.setVideoVisible(true);
    vi.advanceTimersByTime(250);
    expect(h.audioSeeks).toEqual([200, 10_000, 10_000]);
    expect(h.audio.paused).toBe(false);
});

it('holds the video while the audio clock stands still and resumes it once the audio starts', () => {
    const h = harness({ positionMs: 5_000, streaming: false });
    h.available(20_000);
    expect(h.video.paused).toBe(false);

    h.video.currentTimeMs = 5_200;
    vi.advanceTimersByTime(1_000);
    expect(h.video.paused).toBe(false);
    vi.advanceTimersByTime(250);
    expect(h.video.paused).toBe(true);
    expect(h.audio.paused).toBe(false);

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
    const h = harness({ positionMs: 5_000, streaming: false });
    h.available(20_000);
    vi.advanceTimersByTime(1_250);
    expect(h.video.paused).toBe(true);

    h.controller.pauseRequested();
    expect(h.audio.paused).toBe(true);
    h.audio.currentTimeMs = 5_100;
    vi.advanceTimersByTime(1_000);
    expect(h.video.paused).toBe(true);
});

it('defers the initial completed-audio seek while paused and initializes each replacement track', () => {
    const h = harness({ streaming: false });
    h.available(20_000);
    h.video.paused = true;
    h.controller.videoEvent('pause');
    h.video.currentTimeMs = 100;
    h.audio.currentTimeMs = 120;
    vi.advanceTimersByTime(250);
    expect(h.audioSeeks).toEqual([]);

    h.video.paused = false;
    h.controller.videoEvent('play');
    expect(h.audioSeeks).toEqual([100]);
    h.controller.trackChanged({ active: true, streaming: false });
    expect(h.audioSeeks).toEqual([100, 100]);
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
    h.available(20_000);
    expect(h.errors).toEqual([error]);
    expect(h.video.paused).toBe(true);
    h.controller.unbind();
    h.available(30_000);
    vi.advanceTimersByTime(1_000);
    expect(h.video.paused).toBe(true);
});

it('does nothing when conversion is inactive', () => {
    const h = harness({ active: false });
    h.available(10_000);
    h.controller.videoEvent('waiting');
    h.controller.audioEvent('waiting');
    expect(h.video.paused).toBe(false);
    expect(h.controller.clampSeekMs(500_000)).toBe(500_000);
});
