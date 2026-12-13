import { expect, it } from 'vitest';
import type { VideoTabModel } from '@project/common';
import { videoTabsChanged } from '@project/client/src/video-tabs';

const tab = (overrides: Partial<VideoTabModel> = {}): VideoTabModel => ({
    id: 1,
    title: 'Video',
    src: 'https://example.com/video.mp4',
    subscribed: true,
    synced: true,
    loadedSubtitles: false,
    ...overrides,
});

it('reports no change for equal tabs', () => {
    expect(videoTabsChanged([tab()], [tab()])).toBe(false);
});

it('reports a change when the tab list is first populated or resized', () => {
    expect(videoTabsChanged(undefined, [])).toBe(true);
    expect(videoTabsChanged([tab()], [tab(), tab({ id: 2 })])).toBe(true);
});

it('reports a change when subtitles are loaded into a tab', () => {
    expect(videoTabsChanged([tab()], [tab({ loadedSubtitles: true })])).toBe(true);
});

it('reports a change when the subtitle tracks differ', () => {
    const one = [{ trackNumber: 0, fileName: 'a.srt' }];
    expect(videoTabsChanged([tab({ subtitleTracks: one })], [tab({ subtitleTracks: [] })])).toBe(true);
    expect(
        videoTabsChanged(
            [tab({ subtitleTracks: one })],
            [tab({ subtitleTracks: [{ trackNumber: 0, fileName: 'b.srt' }] })]
        )
    ).toBe(true);
    expect(videoTabsChanged([tab({ subtitleTracks: one })], [tab({ subtitleTracks: [{ ...one[0] }] })])).toBe(false);
});
