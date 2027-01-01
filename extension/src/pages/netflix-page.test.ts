import { expect, it, vi } from 'vitest';
import type { VideoData } from '@project/common';

it('allows another language request after both a Netflix track switch and its restore stall', async () => {
    vi.useFakeTimers();
    const originalApply = Function.prototype.apply;
    const tracks = ['ja', 'en'].map((language) => ({ bcp47: language, displayName: language, trackId: language }));
    const timedText = [{ type: 'timedtext', trackId: 'en', urls: [{ url: 'english.xml' }] }];
    const player = {
        getMovieId: () => '1',
        getTimedTextTrack: () => ({ trackId: 'off' }),
        getTimedTextTrackList: () => tracks,
        setTimedTextTrack: vi.fn(() => new Promise<void>(() => {})),
    };
    const playerApp = {
        getAPI: () => ({
            videoPlayer: {
                getAllPlayerSessionIds: () => ['session'],
                getVideoPlayerBySessionId: () => player,
            },
            getVideoMetadataByVideoId: () => ({ getCurrentVideo: () => ({ getTitle: () => 'Episode' }) }),
        }),
        getState: () => ({ videoPlayer: { cadmiumPlayerRepository: { playersById: { session: timedText } } } }),
    };
    vi.stubGlobal('netflix', { appContext: { state: { playerApp } } });
    vi.stubGlobal('defineUnlistedScript', (fn: () => void) => fn);
    vi.stubGlobal('document', new EventTarget());
    const replies = new Map<string, VideoData>();
    document.addEventListener('asbplayer-synced-language-data', (event) => {
        const { requestId, data } = (event as CustomEvent<{ requestId: string; data: VideoData }>).detail;
        replies.set(requestId, data);
    });
    const request = (language: string, requestId: string) => {
        document.dispatchEvent(
            new CustomEvent('asbplayer-get-synced-language-data', { detail: { language, requestId } })
        );
    };

    try {
        const { default: setup } = await import('@project/extension/src/entrypoints/netflix-page');
        (setup as unknown as () => void)();
        await vi.advanceTimersByTimeAsync(0);
        request('ja', 'first');
        request('en', 'second');
        await vi.advanceTimersByTimeAsync(10_000);
        expect(replies.get('first')?.error).toContain('Timed out');
        expect(player.setTimedTextTrack).toHaveBeenLastCalledWith({ trackId: 'off' });
        expect(replies.has('second')).toBe(false);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(replies.get('second')?.subtitles?.find((track) => track.language === 'en')?.url).toBe('english.xml');
    } finally {
        Function.prototype.apply = originalApply;
        vi.unstubAllGlobals();
        vi.useRealTimers();
    }
});
