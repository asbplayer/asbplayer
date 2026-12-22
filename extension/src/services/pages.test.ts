import { defaultSettings } from '@project/common/settings';
import rawPagesConfig from '@project/extension/src/pages.json';
import { afterEach, beforeAll, expect, it } from 'vitest';
import type {
    PageConfig,
    PageDelegate as PageDelegateClass,
    pageDelegateForUrl as PageDelegateForUrlFunction,
} from '@project/extension/src/services/pages';

const pagesConfig = rawPagesConfig as typeof rawPagesConfig & { pages: PageConfig[] }; // JSON imports widen string literals, including subtitleDiscoveryRequestTarget.

let PageDelegate: typeof PageDelegateClass;
let pageDelegateForUrl: typeof PageDelegateForUrlFunction;

beforeAll(async () => {
    const storage = {
        clear: async () => undefined,
        get: async () => ({}),
        remove: async () => undefined,
        set: async () => undefined,
    };
    Object.defineProperty(globalThis, 'browser', {
        configurable: true,
        value: { runtime: { getURL: (path: string) => path }, storage: { local: storage } },
    });
    Object.defineProperty(globalThis, 'chrome', {
        configurable: true,
        value: { runtime: { getURL: (path: string) => path } },
    });
    const pages = await import('@project/extension/src/services/pages');
    PageDelegate = pages.PageDelegate;
    pageDelegateForUrl = pages.pageDelegateForUrl;
});

afterEach(() => {
    document.body.replaceChildren();
});

it('page settings and page configs are consistent', () => {
    for (const page of pagesConfig.pages) {
        expect(page.key in defaultSettings.streamingPages).toBe(true);
    }

    for (const key of Object.keys(defaultSettings.streamingPages)) {
        expect(pagesConfig.pages.find((p) => p.key === key) !== undefined).toBe(true);
    }
});

it('uses an explicit integration instead of the generic fallback', () => {
    const youtube = pagesConfig.pages.find((page) => page.key === 'youtube')!;
    const page = pageDelegateForUrl(pagesConfig.pages, new URL('https://www.youtube.com/watch?v=video'), {
        tutorial: false,
        genericPage: { parse: 'off' },
    });

    expect(page.config).toMatchObject(youtube);
    expect(page.config.generic).not.toBe(true);
});

it('uses the tutorial integration instead of the generic fallback', () => {
    const page = pageDelegateForUrl(pagesConfig.pages, new URL('https://example.com/tutorial'), {
        tutorial: true,
        genericPage: { parse: 'off' },
    });

    expect(page.config.pageScript).toBe('asbplayer-tutorial-page.js');
    expect(page.config.generic).not.toBe(true);
});

it('does not use generic subtitle detection by default on an unsupported page', () => {
    const page = pageDelegateForUrl(pagesConfig.pages, new URL('https://unsupported.example/video'), {
        tutorial: false,
        genericPage: { parse: 'off' },
    });
    const video = document.createElement('video');

    expect(page.config.pageScript).toBeUndefined();
    expect(page.config.generic).not.toBe(true);
    expect(page.isVideoPage()).toBe(true);
    expect(page.canAutoSync(video)).toBe(false);
});

it('uses non-autosyncing generic discovery when enabled for an unsupported site', () => {
    const page = pageDelegateForUrl(pagesConfig.pages, new URL('https://unsupported.example/video'), {
        tutorial: false,
        genericPage: { parse: 'base' },
    });

    expect(page.config).toMatchObject({
        pageScript: 'base-generic-page.js',
        generic: true,
        refreshSubtitleDataOnPickerOpen: true,
        searchShadowRootsForVideoElements: false,
        autoSync: { enabled: false },
    });
});

it('uses an explicit integration even when generic discovery is enabled for its host', () => {
    const page = pageDelegateForUrl(pagesConfig.pages, new URL('https://www.youtube.com/watch?v=video'), {
        tutorial: false,
        genericPage: {
            parse: 'base',
            searchShadowRootsForVideoElements: true,
            allowVideoElementsWithBlankSrc: true,
        },
    });

    expect(page.config).toMatchObject(pagesConfig.pages.find((page) => page.key === 'youtube')!);
    expect(page.config.generic).not.toBe(true);
    expect(page.config.searchShadowRootsForVideoElements).toBeUndefined();
    expect(page.config.allowVideoElementsWithBlankSrc).toBeUndefined();
});

it('uses aggressive discovery and searches shadow roots in aggressive mode', () => {
    const page = pageDelegateForUrl(pagesConfig.pages, new URL('https://unsupported.example/video'), {
        tutorial: false,
        genericPage: { parse: 'aggressive' },
    });

    expect(page.config).toMatchObject({
        pageScript: 'aggressive-generic-page.js',
        generic: true,
        refreshSubtitleDataOnPickerOpen: true,
        searchShadowRootsForVideoElements: true,
        autoSync: { enabled: false },
    });
});

it('does not activate generic discovery when parsing is off', () => {
    const page = pageDelegateForUrl(pagesConfig.pages, new URL('https://unsupported.example/video'), {
        tutorial: false,
        genericPage: { parse: 'off' },
    });

    expect(page.config.pageScript).toBeUndefined();
    expect(page.config.searchShadowRootsForVideoElements).toBeUndefined();
});

it('applies non-parser generic page options even when parsing is off', () => {
    const page = pageDelegateForUrl(pagesConfig.pages, new URL('https://unsupported.example/watch/123'), {
        tutorial: false,
        genericPage: {
            parse: 'off',
            searchShadowRootsForVideoElements: true,
            allowVideoElementsWithBlankSrc: true,
            videoSrcChangesIndicateNewVideo: true,
            preferredVideoElementSelector: '.main video',
            syncAllowedAtPath: '^/watch/',
            ignoreVideoElementsSelector: 'video.preview',
        },
    });

    expect(page.config.pageScript).toBeUndefined();
    expect(page.config.generic).toBeUndefined();
    expect(page.config).toMatchObject({
        searchShadowRootsForVideoElements: true,
        allowVideoElementsWithBlankSrc: true,
        videoSrcChangesIndicateNewVideo: true,
        preferredVideoElementSelector: '.main video',
        syncAllowedAtPath: '^/watch/',
        ignoreVideoElements: { selector: 'video.preview' },
        autoSync: { enabled: false },
    });
    expect(page.isVideoPage()).toBe(true);
});

it('respects explicit shadow-root disable and autoSync options on a generic page', () => {
    const page = pageDelegateForUrl(pagesConfig.pages, new URL('https://unsupported.example/watch'), {
        tutorial: false,
        genericPage: {
            parse: 'aggressive',
            searchShadowRootsForVideoElements: false,
            autoSyncEnabled: true,
            autoSyncVideoSrc: '^blob:',
            autoSyncElementId: 'main-player',
        },
    });

    const matchingVideo = document.createElement('video');
    matchingVideo.id = 'main-player';
    matchingVideo.src = 'blob:https://unsupported.example/123';
    const wrongIdVideo = document.createElement('video');
    wrongIdVideo.id = 'main-player-extra';
    wrongIdVideo.src = 'blob:https://unsupported.example/123';

    expect(page.config.searchShadowRootsForVideoElements).toBe(false);
    expect(page.canAutoSync(matchingVideo)).toBe(true);
    expect(page.canAutoSync(wrongIdVideo)).toBe(false);
});

it('uses the built-in page scripts for Twitch and Internet Archive regardless of generic page config', () => {
    for (const [key, url] of [
        ['twitch', 'https://www.twitch.tv/channel'],
        ['archive', 'https://archive.org/details/example'],
    ]) {
        const page = pageDelegateForUrl(pagesConfig.pages, new URL(url), {
            tutorial: false,
            genericPage: { parse: 'aggressive', videoSrcChangesIndicateNewVideo: true },
        });

        expect(page.config).toMatchObject({
            key,
            pageScript: `${key}-page.js`,
            subtitleDiscoveryRequestTarget: 'video',
            refreshSubtitleDataOnPickerOpen: true,
        });
        expect(page.config.generic).not.toBe(true);
        expect(page.config.videoSrcChangesIndicateNewVideo).toBeUndefined();
    }
});

it('ignores videos matching ignoreVideoElements.selector and handles invalid selectors/regexes safely', () => {
    const validPage = new PageDelegate(
        {
            host: 'example\\.com',
            ignoreVideoElements: { selector: 'video[data-preview]' },
        },
        new URL('https://example.com/watch')
    );
    const previewVideo = document.createElement('video');
    previewVideo.setAttribute('data-preview', 'true');
    const mainVideo = document.createElement('video');

    expect(validPage.shouldIgnore(previewVideo)).toBe(true);
    expect(validPage.shouldIgnore(mainVideo)).toBe(false);

    const invalidPage = new PageDelegate(
        {
            host: 'example\\.com',
            syncAllowedAtPath: '[unclosed',
            preferredVideoElementSelector: 'div..invalid',
            ignoreVideoElements: { selector: 'video[=invalid]' },
            autoSync: { enabled: true, videoSrc: '[unclosed' },
        },
        new URL('https://example.com/watch')
    );

    expect(invalidPage.shouldIgnore(mainVideo)).toBe(false);
    expect(invalidPage.videoElementPreference(mainVideo)).toBe(1);
    expect(invalidPage.canAutoSync(mainVideo)).toBe(false);
    expect(invalidPage.isVideoPage()).toBe(false);
});

it('keeps nonmatching videos bindable but prevents them from auto-syncing', () => {
    const page = new PageDelegate(
        {
            host: 'www\\.youtube\\.com',
            preferredVideoElementSelector: '#movie_player video',
            autoSync: { enabled: true },
        },
        new URL('https://www.youtube.com/watch?v=video')
    );
    const player = document.createElement('div');
    player.id = 'movie_player';
    const playerVideo = document.createElement('video');
    const thumbnailVideo = document.createElement('video');
    player.append(playerVideo);
    document.body.append(player, thumbnailVideo);

    expect(page.shouldIgnore(playerVideo)).toBe(false);
    expect(page.shouldIgnore(thumbnailVideo)).toBe(false);
    expect(page.canAutoSync(playerVideo)).toBe(true);
    expect(page.canAutoSync(thumbnailVideo)).toBe(false);
});

it('sorts preferred videos before nonmatching videos for manual selection', () => {
    const page = new PageDelegate(
        {
            host: 'www\\.youtube\\.com',
            preferredVideoElementSelector: '#movie_player video',
            autoSync: { enabled: true },
        },
        new URL('https://www.youtube.com/watch?v=video')
    );
    const player = document.createElement('div');
    player.id = 'movie_player';
    const playerVideo = document.createElement('video');
    const firstThumbnailVideo = document.createElement('video');
    const secondThumbnailVideo = document.createElement('video');
    player.append(playerVideo);
    document.body.append(firstThumbnailVideo, player, secondThumbnailVideo);

    const sorted = [firstThumbnailVideo, playerVideo, secondThumbnailVideo].sort(
        (a, b) => page.videoElementPreference(a) - page.videoElementPreference(b)
    );

    expect(sorted).toEqual([playerVideo, firstThumbnailVideo, secondThumbnailVideo]);
});

it('preserves auto-sync eligibility and ordering when no selector is configured', () => {
    const page = new PageDelegate(
        {
            host: 'example\\.com',
            autoSync: { enabled: true },
        },
        new URL('https://example.com/video')
    );
    const firstVideo = document.createElement('video');
    const secondVideo = document.createElement('video');

    expect(page.shouldIgnore(firstVideo)).toBe(false);
    expect(page.canAutoSync(firstVideo)).toBe(true);
    expect(page.canAutoSync(secondVideo)).toBe(true);
    expect(page.videoElementPreference(firstVideo)).toBe(0);
    expect(page.videoElementPreference(secondVideo)).toBe(0);
});

it('restricts video detection only on unconfigured sites when opted in', () => {
    const url = new URL('https://example.org/');
    const restricted = { tutorial: false, limitVideoDetection: true };
    expect(pageDelegateForUrl([], url, { tutorial: false }).detectVideo).toBe(true);
    expect(pageDelegateForUrl([], url, restricted).detectVideo).toBe(false);
    expect(pageDelegateForUrl([], url, { ...restricted, tutorial: true }).detectVideo).toBe(true);
    expect(
        pageDelegateForUrl(pagesConfig.pages, new URL('https://www.youtube.com/watch'), restricted).detectVideo
    ).toBe(true);
    for (const parse of ['off', 'base', 'aggressive'] as const) {
        expect(pageDelegateForUrl([], url, { ...restricted, genericPage: { parse } }).detectVideo).toBe(true);
    }
});
