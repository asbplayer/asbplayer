/** @vitest-environment node */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import BackgroundPlaybackController from '@project/common/playback/controllers/background-playback-controller';

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

function playingVideo({ enabled = true } = {}) {
    const video = {
        currentTimeMs: 0,
        paused: false,
        ready: true,
        playbackRate: 1,
        preservesPitch: true,
        volume: 1,
        muted: false,
    };
    let visible = true;
    const browserPause = ({ end = false } = {}) => {
        video.paused = true;
        controller.videoEvent('pause');
        if (end) controller.videoEvent('ended');
    };
    const browserPlay = () => {
        video.paused = false;
        controller.videoEvent('play');
    };
    // Mirrors PlaybackEngine, which reports its own commands before issuing them to the video.
    const play = vi.fn(async () => {
        controller.playCommanded();
        if (video.paused) browserPlay();
    });
    const pause = vi.fn(({ forBuffering = false } = {}) => {
        controller.pauseCommanded({ forBuffering });
        if (!video.paused) browserPause();
    });
    // Mirrors PlaybackEngine when the video rejects play(), as it does when autoplay is blocked.
    const rejectedPlay = () => {
        controller.playCommanded();
        controller.playFailed();
    };
    const controller = new BackgroundPlaybackController(enabled, {
        videoState: () => video,
        videoIsVisible: () => visible,
        play,
        pause: () => pause(),
    });
    return {
        bind: () => controller.bind(),
        play,
        rejectedPlay,
        pause,
        browserPause,
        browserPlay,
        setVisibleState: (value: boolean) => {
            visible = value;
        },
        visibilityChanged: () => {
            controller.visibilityChanged();
        },
        setVisible: (value: boolean) => {
            visible = value;
            controller.visibilityChanged();
        },
    };
}

it('resumes once when the browser pauses video just before it goes out of view', () => {
    const video = playingVideo();

    video.browserPause();
    vi.advanceTimersByTime(100);
    video.setVisible(false);
    expect(video.play).toHaveBeenCalledOnce();

    video.browserPause();
    video.setVisible(true);
    video.setVisible(false);
    expect(video.play).toHaveBeenCalledOnce();
});

it('keeps pauses that asbplayer requested, playback that ended, and pauses long before going out of view', () => {
    const video = playingVideo();

    video.pause();
    video.setVisible(false);
    video.setVisible(true);

    void video.play();
    video.pause({ forBuffering: true });
    video.setVisible(false);
    video.setVisible(true);

    video.browserPlay();
    video.browserPause({ end: true });
    video.setVisible(false);
    video.setVisible(true);

    video.browserPlay();
    video.browserPause();
    vi.advanceTimersByTime(5_000);
    video.setVisible(false);

    expect(video.play).toHaveBeenCalledOnce();
});

it('pauses again when the browser resumes a deliberately paused video just before it comes into view', () => {
    const video = playingVideo();
    video.setVisible(false);
    video.pause();

    video.browserPlay();
    vi.advanceTimersByTime(150);
    video.setVisible(true);

    expect(video.pause).toHaveBeenCalledTimes(2);
});

it('treats a deliberate pause of video already paused for buffering as deliberate', () => {
    const video = playingVideo();
    video.setVisible(false);
    video.pause({ forBuffering: true });

    video.browserPlay();
    video.setVisible(true);
    expect(video.pause).toHaveBeenCalledOnce();

    video.setVisible(false);
    video.pause({ forBuffering: true });
    video.pause();
    video.browserPlay();
    video.setVisible(true);
    expect(video.pause).toHaveBeenCalledTimes(4);
});

it('keeps plays that asbplayer requested, plays after a browser pause, and plays long before coming into view', () => {
    const video = playingVideo();
    video.setVisible(false);

    video.pause();
    void video.play();
    video.setVisible(true);
    video.setVisible(false);

    video.browserPause();
    video.browserPlay();
    video.setVisible(true);
    video.setVisible(false);

    video.pause();
    video.browserPlay();
    vi.advanceTimersByTime(5_000);
    video.setVisible(true);

    expect(video.pause).toHaveBeenCalledTimes(2);
});

it('pauses again when the browser resumes a deliberately paused video after asbplayer failed to play it', () => {
    const video = playingVideo();
    video.setVisible(false);
    video.pause();
    video.rejectedPlay();

    video.browserPlay();
    video.setVisible(true);

    expect(video.pause).toHaveBeenCalledTimes(2);
});

it('leaves browser playback changes alone when disabled', () => {
    const video = playingVideo({ enabled: false });

    video.browserPause();
    video.setVisible(false);
    video.pause();
    video.browserPlay();
    video.setVisible(true);

    expect(video.play).not.toHaveBeenCalled();
    expect(video.pause).toHaveBeenCalledOnce();
});

it('resumes when visibility flips false before the browser pause event and visibilitychange arrives later', () => {
    const video = playingVideo();

    video.setVisibleState(false);
    video.browserPause();
    vi.advanceTimersByTime(200);
    video.visibilityChanged();

    expect(video.play).toHaveBeenCalledOnce();
});

it('pauses again when visibility flips true before the browser play event and visibilitychange arrives later', () => {
    const video = playingVideo();
    video.setVisible(false);
    video.pause();

    video.setVisibleState(true);
    video.browserPlay();
    vi.advanceTimersByTime(200);
    video.visibilityChanged();

    expect(video.pause).toHaveBeenCalledTimes(2);
});

it('resyncs initial visibility on bind so visibility changes before bind do not invert guards', () => {
    const video = playingVideo();
    // Tab started hidden before bind, then became visible when bound.
    video.setVisibleState(false);
    video.bind();
    video.setVisibleState(true);
    video.bind();

    // Now hiding triggers browser pause + visibilitychange -> should resume.
    video.setVisibleState(false);
    video.browserPause();
    vi.advanceTimersByTime(100);
    video.visibilityChanged();

    expect(video.play).toHaveBeenCalledOnce();
});
