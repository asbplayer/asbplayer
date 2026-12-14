import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    createPageBindingBehavior,
    CrunchyrollBindingBehavior,
    DefaultPageBindingBehavior,
    DisneyPlusBindingBehavior,
    HboMaxBindingBehavior,
    NetflixBindingBehavior,
    YouTubeBindingBehavior,
} from '@project/extension/src/services/binding-behaviors';
import type { PageBindingBehaviorCallbacks } from '@project/extension/src/services/binding-behaviors';

function createVideo(overrides?: { duration?: number; currentTime?: number; paused?: boolean; readyState?: number }) {
    const video = document.createElement('video');
    let currentTime = overrides?.currentTime ?? 0;
    const currentTimeWrites: number[] = [];

    Object.defineProperties(video, {
        duration: { configurable: true, value: overrides?.duration ?? 120 },
        paused: { configurable: true, writable: true, value: overrides?.paused ?? true },
        readyState: {
            configurable: true,
            writable: true,
            value: overrides?.readyState ?? HTMLMediaElement.HAVE_ENOUGH_DATA,
        },
        currentTime: {
            configurable: true,
            get: () => currentTime,
            set: (value: number) => {
                currentTimeWrites.push(value);
                currentTime = value;
            },
        },
    });

    const playMock = vi.fn(async () => undefined);
    const pauseMock = vi.fn(() => undefined);
    video.play = playMock;
    video.pause = pauseMock;

    return { video, currentTimeWrites, playMock, pauseMock };
}

function createImpreciseSeekVideo() {
    const video = document.createElement('video');
    let currentTime = 0;
    const currentTimeWrites: number[] = [];

    Object.defineProperties(video, {
        duration: { configurable: true, value: 120 },
        currentTime: {
            configurable: true,
            get: () => currentTime,
            set: (value: number) => {
                currentTimeWrites.push(value);
                currentTime = currentTimeWrites.length === 1 ? value - 0.005 : value;
            },
        },
    });

    return { video, currentTimeWrites };
}

function createCallbacks(): PageBindingBehaviorCallbacks & {
    onSeekStarted: ReturnType<typeof vi.fn<() => void>>;
    onSeeked: ReturnType<typeof vi.fn<(timestampMs: number) => void>>;
    onSeekCanceled: ReturnType<typeof vi.fn<() => void>>;
} {
    return {
        onSeekStarted: vi.fn<() => void>(),
        onSeeked: vi.fn<(timestampMs: number) => void>(),
        onSeekCanceled: vi.fn<() => void>(),
    };
}

describe('createPageBindingBehavior', () => {
    it('returns the expected site-specific behavior class for supported keys', () => {
        expect(createPageBindingBehavior('netflix')).toBeInstanceOf(NetflixBindingBehavior);
        expect(createPageBindingBehavior('disneyPlus')).toBeInstanceOf(DisneyPlusBindingBehavior);
        expect(createPageBindingBehavior('crunchyroll')).toBeInstanceOf(CrunchyrollBindingBehavior);
        expect(createPageBindingBehavior('hboMax')).toBeInstanceOf(HboMaxBindingBehavior);
        expect(createPageBindingBehavior('youtube')).toBeInstanceOf(YouTubeBindingBehavior);
    });

    it('returns a fresh instance on each call', () => {
        const first = createPageBindingBehavior('disneyPlus');
        const second = createPageBindingBehavior('disneyPlus');
        expect(first).not.toBe(second);
    });

    it.each([undefined, 'appsDisneyPlus', 'hulu', 'unknownKey', 'toString'])(
        'returns DefaultPageBindingBehavior for %s',
        (pageKey) => {
            const behavior = createPageBindingBehavior(pageKey);
            expect(behavior).toBeInstanceOf(DefaultPageBindingBehavior);
            expect(behavior.name).toBe('default');
        }
    );
});

describe('DefaultPageBindingBehavior', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        window.history.replaceState({}, '', 'http://localhost/');
    });

    it('exposes default metadata and timing behavior', () => {
        const behavior = new DefaultPageBindingBehavior();
        const { video } = createVideo({ currentTime: 12.5 });

        expect(behavior.name).toBe('default');
        expect(behavior.externalSeekEvents).toBe(false);
        expect(behavior.autoPauseCorrectionDisabled).toBe(false);
        expect(behavior.videoChangeDebounceMs).toBe(0);
        expect(behavior.playbackRoute).toBe('video-element');
        expect(behavior.seekRoute).toBe('video-element');
        expect(behavior.currentTimeMs(video)).toBe(12_500);
        expect(behavior.frameTimestampMs(video, 5000)).toBeUndefined();
    });

    it('seeks with nudge fallback on imprecise media elements', async () => {
        const behavior = new DefaultPageBindingBehavior();
        const { video, currentTimeWrites } = createImpreciseSeekVideo();

        await behavior.seek(video, 10_000);

        expect(currentTimeWrites).toHaveLength(2);
        expect(currentTimeWrites[0]).toBe(10);
        expect(currentTimeWrites[1]).toBeCloseTo(10.005);
        expect(video.currentTime).toBeCloseTo(10.005);
    });

    it('plays and pauses directly on the media element', async () => {
        const behavior = new DefaultPageBindingBehavior();
        const { video, playMock, pauseMock } = createVideo();

        await behavior.play(video);
        behavior.pause(video);

        expect(playMock).toHaveBeenCalledTimes(1);
        expect(pauseMock).toHaveBeenCalledTimes(1);
    });

    it('retries play on canplay when initial play rejects before HAVE_ENOUGH_DATA', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const behavior = new DefaultPageBindingBehavior();
        const { video, playMock } = createVideo({ readyState: HTMLMediaElement.HAVE_CURRENT_DATA });
        playMock
            .mockRejectedValueOnce(new Error('interrupted'))
            .mockRejectedValueOnce(new Error('retry 1 failed'))
            .mockResolvedValueOnce(undefined);

        let settled = false;
        const playPromise = behavior.play(video).then(() => {
            settled = true;
        });

        await Promise.resolve();
        expect(settled).toBe(false);

        video.dispatchEvent(new Event('canplay'));
        await playPromise;

        expect(settled).toBe(true);
        expect(playMock).toHaveBeenCalledTimes(3);
    });

    it('returns document.location.href in a top-level window and document.referrer in an iframe', () => {
        const behavior = new DefaultPageBindingBehavior();
        window.history.replaceState({}, '', 'http://localhost/watch?id=123');
        expect(behavior.url(1000, 2000)).toBe('http://localhost/watch?id=123');

        const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');
        const originalReferrerDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'referrer');
        try {
            Object.defineProperty(window, 'parent', {
                configurable: true,
                value: { location: { href: 'https://parent.example/' } },
            });
            Object.defineProperty(document, 'referrer', {
                configurable: true,
                value: 'https://parent.example/embed-host',
            });
            expect(behavior.url(1000, 2000)).toBe('https://parent.example/embed-host');
        } finally {
            if (originalParentDescriptor) Object.defineProperty(window, 'parent', originalParentDescriptor);
            if (originalReferrerDescriptor) Object.defineProperty(document, 'referrer', originalReferrerDescriptor);
        }
    });
});

describe('NetflixBindingBehavior', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('queries Netflix availability on bind and falls back to video-element until enabled', async () => {
        const behavior = new NetflixBindingBehavior();
        const callbacks = createCallbacks();
        const { video, playMock, pauseMock } = createVideo({ paused: true });

        let queried = 0;
        const onQuery = () => {
            queried++;
        };
        document.addEventListener('asbplayer-query-netflix', onQuery);

        try {
            behavior.bind(callbacks);
            expect(queried).toBe(1);
            expect(behavior.name).toBe('netflix');
            expect(behavior.playbackRoute).toBe('video-element');
            expect(behavior.seekRoute).toBe('video-element');

            await behavior.seek(video, 5000);
            expect(video.currentTime).toBe(5);
            await behavior.play(video);
            expect(playMock).toHaveBeenCalledTimes(1);
            behavior.pause(video);
            expect(pauseMock).toHaveBeenCalledTimes(1);

            // Seek-cancelled events are ignored while Netflix player API is disabled.
            document.dispatchEvent(new CustomEvent('asbplayer-netflix-seek-cancelled'));
            expect(callbacks.onSeekCanceled).not.toHaveBeenCalled();
        } finally {
            behavior.unbind();
            document.removeEventListener('asbplayer-query-netflix', onQuery);
        }
    });

    it('routes seek, play, pause, and seek-cancelled after asbplayer-netflix-enabled', async () => {
        const behavior = new NetflixBindingBehavior();
        const callbacks = createCallbacks();
        const { video, playMock, pauseMock } = createVideo({ paused: true });
        const seeks: number[] = [];
        let playEvents = 0;
        let pauseEvents = 0;

        const onSeek = (e: Event) => seeks.push((e as CustomEvent<number>).detail);
        const onPlay = () => {
            playEvents++;
        };
        const onPause = () => {
            pauseEvents++;
        };

        document.addEventListener('asbplayer-netflix-seek', onSeek);
        document.addEventListener('asbplayer-netflix-play', onPlay);
        document.addEventListener('asbplayer-netflix-pause', onPause);

        try {
            behavior.bind(callbacks);
            document.dispatchEvent(new CustomEvent('asbplayer-netflix-enabled', { detail: true }));

            expect(behavior.playbackRoute).toBe('netflix');
            expect(behavior.seekRoute).toBe('netflix');

            await behavior.seek(video, 12_345);
            expect(seeks).toEqual([12_345]);
            expect(video.currentTime).toBe(0);

            behavior.pause(video);
            expect(pauseEvents).toBe(1);
            expect(pauseMock).not.toHaveBeenCalled();

            // Paused video waits for play/playing event.
            let playResolved = false;
            const playPromise = behavior.play(video).then(() => {
                playResolved = true;
            });
            await Promise.resolve();
            expect(playEvents).toBe(1);
            expect(playResolved).toBe(false);
            expect(playMock).not.toHaveBeenCalled();

            video.dispatchEvent(new Event('playing'));
            await playPromise;
            expect(playResolved).toBe(true);

            // Already-playing video resolves immediately.
            Object.defineProperty(video, 'paused', { configurable: true, writable: true, value: false });
            await expect(behavior.play(video)).resolves.toBeUndefined();
            expect(playEvents).toBe(2);

            document.dispatchEvent(new CustomEvent('asbplayer-netflix-seek-cancelled'));
            expect(callbacks.onSeekCanceled).toHaveBeenCalledTimes(1);
        } finally {
            behavior.unbind();
            document.removeEventListener('asbplayer-netflix-seek', onSeek);
            document.removeEventListener('asbplayer-netflix-play', onPlay);
            document.removeEventListener('asbplayer-netflix-pause', onPause);
        }
    });

    it('cleans up listeners and resets enabled state on unbind', () => {
        const behavior = new NetflixBindingBehavior();
        const callbacks = createCallbacks();

        behavior.bind(callbacks);
        document.dispatchEvent(new CustomEvent('asbplayer-netflix-enabled', { detail: true }));
        expect(behavior.playbackRoute).toBe('netflix');

        behavior.unbind();
        expect(behavior.playbackRoute).toBe('video-element');
        expect(behavior.seekRoute).toBe('video-element');

        document.dispatchEvent(new CustomEvent('asbplayer-netflix-enabled', { detail: true }));
        expect(behavior.playbackRoute).toBe('video-element');

        document.dispatchEvent(new CustomEvent('asbplayer-netflix-seek-cancelled'));
        expect(callbacks.onSeekCanceled).not.toHaveBeenCalled();
    });
});

describe('DisneyPlusBindingBehavior', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('exposes Disney+ capability flags and routes', () => {
        const behavior = new DisneyPlusBindingBehavior();

        expect(behavior.name).toBe('disneyPlus');
        expect(behavior.externalSeekEvents).toBe(true);
        expect(behavior.autoPauseCorrectionDisabled).toBe(true);
        expect(behavior.videoChangeDebounceMs).toBe(1000);
        expect(behavior.playbackRoute).toBe('disney-plus');
        expect(behavior.seekRoute).toBe('disney-plus');
    });

    it('interpolates time from clock anchors, handles rate updates, and resets on video change', () => {
        const behavior = new DisneyPlusBindingBehavior();
        const callbacks = createCallbacks();
        const { video } = createVideo({ currentTime: 4.5 });
        let now = 1000;
        vi.spyOn(performance, 'now').mockImplementation(() => now);

        try {
            behavior.bind(callbacks);

            // Falls back to video.currentTime * 1000 before first anchor.
            expect(behavior.currentTimeMs(video)).toBe(4500);
            expect(behavior.frameTimestampMs(video, 1000)).toBe(4500);

            // Ignores non-finite timestamps.
            document.dispatchEvent(
                new CustomEvent('asbplayer-disney-plus-time', { detail: { timestampMs: Number.NaN, advancing: true } })
            );
            expect(behavior.currentTimeMs(video)).toBe(4500);

            document.dispatchEvent(
                new CustomEvent('asbplayer-disney-plus-time', { detail: { timestampMs: 20_000, advancing: true } })
            );
            now = 1500;
            expect(behavior.currentTimeMs(video)).toBe(20_500);
            expect(behavior.frameTimestampMs(video, 1800)).toBe(20_800);

            behavior.onPlaybackRateChanged(2);
            now = 2000;
            expect(behavior.currentTimeMs(video)).toBe(21_500);

            behavior.onVideoChanged();
            expect(behavior.currentTimeMs(video)).toBe(4500);
        } finally {
            behavior.unbind();
        }
    });

    it('handles seek-started, seeked, and requestId-matched seek resolution', async () => {
        const behavior = new DisneyPlusBindingBehavior();
        const callbacks = createCallbacks();
        const { video } = createVideo();
        const seekRequests: { requestId: string; timestampMs: number }[] = [];
        const onSeek = (e: Event) => {
            seekRequests.push((e as CustomEvent<{ requestId: string; timestampMs: number }>).detail);
        };
        document.addEventListener('asbplayer-disney-plus-seek', onSeek);

        try {
            behavior.bind(callbacks);

            let resolved = false;
            const seekPromise = behavior.seek(video, 30_000).then(() => {
                resolved = true;
            });

            expect(seekRequests).toHaveLength(1);
            expect(seekRequests[0].timestampMs).toBe(30_000);
            const { requestId } = seekRequests[0];

            document.dispatchEvent(
                new CustomEvent('asbplayer-disney-plus-seek-started', {
                    detail: { timestampMs: 30_000, advancing: false, requestId },
                })
            );
            expect(callbacks.onSeekStarted).toHaveBeenCalledTimes(1);
            expect(resolved).toBe(false);

            document.dispatchEvent(
                new CustomEvent('asbplayer-disney-plus-seeked', {
                    detail: { timestampMs: 30_000, advancing: false, requestId },
                })
            );
            await seekPromise;

            expect(resolved).toBe(true);
            expect(callbacks.onSeeked).toHaveBeenCalledWith(30_000);
            expect(behavior.currentTimeMs(video)).toBe(30_000);
        } finally {
            behavior.unbind();
            document.removeEventListener('asbplayer-disney-plus-seek', onSeek);
        }
    });

    it('handles external seek cancellation and 10s seek timeout', async () => {
        const behavior = new DisneyPlusBindingBehavior();
        const callbacks = createCallbacks();
        const { video } = createVideo();
        const seekRequests: { requestId: string; timestampMs: number }[] = [];
        const cancelledIds: string[] = [];

        const onSeek = (e: Event) => {
            seekRequests.push((e as CustomEvent<{ requestId: string; timestampMs: number }>).detail);
        };
        const onCancelled = (e: Event) => {
            cancelledIds.push((e as CustomEvent<string>).detail);
        };
        document.addEventListener('asbplayer-disney-plus-seek', onSeek);
        document.addEventListener('asbplayer-disney-plus-seek-cancelled', onCancelled);

        try {
            behavior.bind(callbacks);

            // External cancellation resolves the pending seek and notifies callback.
            const firstSeek = behavior.seek(video, 15_000);
            const firstId = seekRequests[0].requestId;
            document.dispatchEvent(new CustomEvent('asbplayer-disney-plus-seek-cancelled', { detail: firstId }));
            await firstSeek;
            expect(callbacks.onSeekCanceled).toHaveBeenCalledTimes(1);

            // Timeout dispatches cancellation event and resolves after 10s.
            let timedOutResolved = false;
            const secondSeek = behavior.seek(video, 25_000).then(() => {
                timedOutResolved = true;
            });
            const secondId = seekRequests[1].requestId;

            vi.advanceTimersByTime(9999);
            await Promise.resolve();
            expect(timedOutResolved).toBe(false);

            vi.advanceTimersByTime(1);
            await secondSeek;
            expect(timedOutResolved).toBe(true);
            expect(cancelledIds).toContain(secondId);
            // Timeout removes the pending seek before dispatching the event so onSeekCanceled is not invoked.
            expect(callbacks.onSeekCanceled).toHaveBeenCalledTimes(1);
        } finally {
            behavior.unbind();
            document.removeEventListener('asbplayer-disney-plus-seek', onSeek);
            document.removeEventListener('asbplayer-disney-plus-seek-cancelled', onCancelled);
        }
    });

    it('removes listeners before cancelling and resolving pending seeks on unbind', async () => {
        const behavior = new DisneyPlusBindingBehavior();
        const callbacks = createCallbacks();
        const { video } = createVideo();
        const seekRequests: { requestId: string; timestampMs: number }[] = [];
        const cancelledIds: string[] = [];

        const onSeek = (e: Event) => {
            seekRequests.push((e as CustomEvent<{ requestId: string; timestampMs: number }>).detail);
        };
        const onCancelled = (e: Event) => {
            cancelledIds.push((e as CustomEvent<string>).detail);
        };
        document.addEventListener('asbplayer-disney-plus-seek', onSeek);
        document.addEventListener('asbplayer-disney-plus-seek-cancelled', onCancelled);

        try {
            behavior.bind(callbacks);

            let resolved = false;
            const pendingSeek = behavior.seek(video, 40_000).then(() => {
                resolved = true;
            });
            const requestId = seekRequests[0].requestId;

            behavior.unbind();
            await pendingSeek;

            expect(resolved).toBe(true);
            expect(cancelledIds).toEqual([requestId]);
            // Because listeners were removed first, unbind must not trigger onSeekCanceled.
            expect(callbacks.onSeekCanceled).not.toHaveBeenCalled();

            // Subsequent document events are ignored after unbind.
            document.dispatchEvent(
                new CustomEvent('asbplayer-disney-plus-seek-started', { detail: { timestampMs: 50_000 } })
            );
            document.dispatchEvent(
                new CustomEvent('asbplayer-disney-plus-seeked', { detail: { timestampMs: 50_000 } })
            );
            expect(callbacks.onSeekStarted).not.toHaveBeenCalled();
            expect(callbacks.onSeeked).not.toHaveBeenCalled();
        } finally {
            document.removeEventListener('asbplayer-disney-plus-seek', onSeek);
            document.removeEventListener('asbplayer-disney-plus-seek-cancelled', onCancelled);
        }
    });

    it('dispatches play and pause events and resolves play immediately when already playing', async () => {
        const behavior = new DisneyPlusBindingBehavior();
        const { video, playMock, pauseMock } = createVideo({ paused: true });
        let playEvents = 0;
        let pauseEvents = 0;

        const onPlay = () => {
            playEvents++;
        };
        const onPause = () => {
            pauseEvents++;
        };
        document.addEventListener('asbplayer-disney-plus-play', onPlay);
        document.addEventListener('asbplayer-disney-plus-pause', onPause);

        try {
            behavior.pause();
            expect(pauseEvents).toBe(1);
            expect(pauseMock).not.toHaveBeenCalled();

            let playResolved = false;
            const playPromise = behavior.play(video).then(() => {
                playResolved = true;
            });
            await Promise.resolve();
            expect(playEvents).toBe(1);
            expect(playResolved).toBe(false);
            expect(playMock).not.toHaveBeenCalled();

            video.dispatchEvent(new Event('play'));
            await playPromise;
            expect(playResolved).toBe(true);

            Object.defineProperty(video, 'paused', { configurable: true, writable: true, value: false });
            await expect(behavior.play(video)).resolves.toBeUndefined();
            expect(playEvents).toBe(2);
        } finally {
            document.removeEventListener('asbplayer-disney-plus-play', onPlay);
            document.removeEventListener('asbplayer-disney-plus-pause', onPause);
        }
    });
});

describe('CrunchyrollBindingBehavior', () => {
    it('dispatches cancelable asbplayer-crunchyroll-seek in seconds and skips fallback when cancelled', async () => {
        const behavior = new CrunchyrollBindingBehavior();
        const { video, currentTimeWrites } = createVideo();
        const receivedSeconds: number[] = [];

        const onSeek = (e: Event) => {
            expect(e.cancelable).toBe(true);
            receivedSeconds.push((e as CustomEvent<number>).detail);
            e.preventDefault();
        };
        document.addEventListener('asbplayer-crunchyroll-seek', onSeek);

        try {
            expect(behavior.name).toBe('crunchyroll');
            expect(behavior.seekRoute).toBe('crunchyroll');

            await behavior.seek(video, 12_500);

            expect(receivedSeconds).toEqual([12.5]);
            expect(currentTimeWrites).toEqual([]);
        } finally {
            document.removeEventListener('asbplayer-crunchyroll-seek', onSeek);
        }
    });

    it('falls back to seekWithNudge when asbplayer-crunchyroll-seek is not cancelled', async () => {
        const behavior = new CrunchyrollBindingBehavior();
        const { video, currentTimeWrites } = createImpreciseSeekVideo();

        await behavior.seek(video, 10_000);

        expect(currentTimeWrites).toHaveLength(2);
        expect(currentTimeWrites[0]).toBe(10);
        expect(currentTimeWrites[1]).toBeCloseTo(10.005);
        expect(video.currentTime).toBeCloseTo(10.005);
    });
});

describe('HboMaxBindingBehavior', () => {
    it('dispatches bubbling composed cancelable asbplayer-hbo-max-seek on video and skips fallback when cancelled', async () => {
        const behavior = new HboMaxBindingBehavior();
        const { video, currentTimeWrites } = createVideo();
        document.body.appendChild(video);
        const receivedMs: number[] = [];

        const onSeek = (e: Event) => {
            expect(e.bubbles).toBe(true);
            expect(e.composed).toBe(true);
            expect(e.cancelable).toBe(true);
            receivedMs.push((e as CustomEvent<number>).detail);
            e.preventDefault();
        };
        document.addEventListener('asbplayer-hbo-max-seek', onSeek);

        try {
            expect(behavior.name).toBe('hboMax');
            expect(behavior.seekRoute).toBe('hbo-player-api');

            await behavior.seek(video, 15_250);

            expect(receivedMs).toEqual([15_250]);
            expect(currentTimeWrites).toEqual([]);
        } finally {
            document.removeEventListener('asbplayer-hbo-max-seek', onSeek);
            video.remove();
        }
    });

    it('falls back to a single direct video.currentTime write without nudging when not cancelled', async () => {
        const behavior = new HboMaxBindingBehavior();
        const { video, currentTimeWrites } = createImpreciseSeekVideo();

        await behavior.seek(video, 10_000);

        expect(currentTimeWrites).toEqual([10]);
        expect(video.currentTime).toBe(9.995);
    });
});

describe('YouTubeBindingBehavior', () => {
    afterEach(() => {
        window.history.replaceState({}, '', 'http://localhost/');
    });

    it('builds YouTube embed URLs with and without end timestamp when v query param is present', () => {
        const behavior = new YouTubeBindingBehavior();
        window.history.replaceState({}, '', 'http://localhost/watch?v=dQw4w9WgXcQ&t=42s');

        expect(behavior.name).toBe('youtube');
        expect(behavior.url(12_900)).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ?start=12&autoplay=1');
        expect(behavior.url(12_900, 18_700)).toBe(
            'https://www.youtube.com/embed/dQw4w9WgXcQ?start=12&autoplay=1&end=18'
        );
    });

    it('falls back to default URL when v query param is absent', () => {
        const behavior = new YouTubeBindingBehavior();
        window.history.replaceState({}, '', 'http://localhost/shorts/abc123');

        expect(behavior.url(5000, 9000)).toBe('http://localhost/shorts/abc123');
    });
});
