import { describe, expect, it } from 'vitest';
import {
    drtvBasename,
    drtvProgrammeNumber,
    drtvRenderedWatchItems,
    drtvSubtitleTracks,
    drtvVideosItemId,
    drtvWatchItem,
    isDrtvPageRequest,
} from '@/pages/drtv';

const api = 'https://api.drtv-platform.dr.dk/api';
const itemId = '70ec238c-e27f-47e6-baa9-14d8556ce15f';
const cdn = 'https://drod24i.akamaized.net/all/clear/none/fd/6826c912086c55267ca89cfd/00572345010/subtitles';

// Trimmed from DR's videos API: https://api.drtv-platform.dr.dk/api/account/items/<item id>/videos?delivery=stream&...
const streams = [
    {
        format: 'video/hls',
        drm: 'None',
        language: 'da',
        url: 'https://drod24i.akamaized.net/all/clear/none/fd/6826c912086c55267ca89cfd/00572345010/stream_fmp4/master.m3u8',
        subtitles: [
            {
                format: 'text/vtt;charset=utf-8',
                isEmbedded: true,
                isHardSubs: false,
                language: 'ForeignLanguageSubtitles',
                link: `${cdn}/Foreign-Andre-folks-pen_DRTV-20240300_FullHD_16x9_VideoMain.vtt`,
            },
            {
                format: 'text/vtt;charset=utf-8',
                isEmbedded: true,
                isHardSubs: false,
                language: 'CombinedLanguageSubtitles',
                link: `${cdn}/Foreign_HardOfHearing-Andre-folks-pen_DRTV-20240300_FullHD_16x9_VideoMain.vtt`,
            },
        ],
    },
];

// Trimmed from DR's page API: https://api.drtv-platform.dr.dk/api/page?path=/se/alle-elsker-debbie_-flyvende-heste_489950&...
const watchPage = {
    id: 'b8352590-bf37-869a-9086-9b8fe59304a8',
    path: '/se/alle-elsker-debbie_-flyvende-heste_489950',
    template: 'Watch',
    entries: [
        {
            id: 'gwgf63n',
            type: 'ItemEntry',
            item: {
                id: itemId,
                type: 'episode',
                title: 'Alle elsker Debbie: Flyvende heste',
                watchPath: '/se/alle-elsker-debbie_-flyvende-heste_489950',
            },
        },
    ],
};

describe('drtv', () => {
    it('extracts the programme number from a watch path', () => {
        expect(drtvProgrammeNumber('/drtv/se/alle-elsker-debbie_-mors-store-pige_489952')).toBe('489952');
        expect(drtvProgrammeNumber('/se/alle-elsker-debbie_-mors-store-pige_489952')).toBe('489952');
        expect(drtvProgrammeNumber('/drtv/se/10-aar-senere_580994/')).toBe('580994');
        expect(drtvProgrammeNumber('/drtv/episode/alle-elsker-debbie_-mors-store-pige_489952')).toBeUndefined();
        expect(drtvProgrammeNumber('/drtv/serie/10-aar-senere_580994')).toBeUndefined();
        expect(drtvProgrammeNumber('/drtv/se/no-id')).toBeUndefined();
    });

    it('recognizes requests to the videos API', () => {
        expect(drtvVideosItemId(`${api}/account/items/${itemId}/videos?delivery=stream&device=web_browser`)).toBe(
            itemId
        );
        expect(drtvVideosItemId(`${api}/account/items/${itemId}`)).toBeUndefined();
        expect(drtvVideosItemId(`${api}/account/profile/items/${itemId}`)).toBeUndefined();
        expect(drtvVideosItemId(`https://evil.example/api/account/items/${itemId}/videos`)).toBeUndefined();
        expect(drtvVideosItemId('not a url')).toBeUndefined();
    });

    it('recognizes requests to the page API', () => {
        expect(isDrtvPageRequest(`${api}/page?device=web_browser&path=%2Fse%2Fx_489950`)).toBe(true);
        expect(isDrtvPageRequest(`${api}/config?device=web_browser`)).toBe(false);
        expect(isDrtvPageRequest('https://evil.example/api/page?path=%2Fse%2Fx_489950')).toBe(false);
        expect(isDrtvPageRequest('not a url')).toBe(false);
    });

    it('links a watch page to the item it plays', () => {
        expect(drtvWatchItem(watchPage)).toEqual({
            number: '489950',
            itemId,
            title: 'Alle elsker Debbie: Flyvende heste',
        });
        expect(
            drtvWatchItem({ ...watchPage, path: '/episode/alle-elsker-debbie_-flyvende-heste_489950' })
        ).toBeUndefined();
        expect(drtvWatchItem({ ...watchPage, entries: [{ type: 'ListEntry', item: { id: itemId } }] })).toBeUndefined();
        expect(
            drtvWatchItem({ ...watchPage, entries: [{ type: 'ItemEntry', item: { id: itemId, title: null } }] })
        ).toEqual({ number: '489950', itemId, title: '' });
        expect(drtvWatchItem(null)).toBeUndefined();
    });

    it('reads the watch pages the server rendered', () => {
        const showPage = { path: '/episode/alle-elsker-debbie_-flyvende-heste_489950', template: 'Show Detail' };
        expect(
            drtvRenderedWatchItems({
                cache: { page: { [watchPage.path]: watchPage, [showPage.path]: showPage } },
            })
        ).toEqual([{ number: '489950', itemId, title: 'Alle elsker Debbie: Flyvende heste' }]);
        expect(drtvRenderedWatchItems(undefined)).toEqual([]);
        expect(drtvRenderedWatchItems({ cache: {} })).toEqual([]);
    });

    it('drops the site name from the page title', () => {
        expect(drtvBasename('Alle elsker Debbie: Sæson 1 – Mors store pige | DRTV')).toBe(
            'Alle elsker Debbie: Sæson 1 – Mors store pige'
        );
        expect(drtvBasename('Matador')).toBe('Matador');
    });

    it('lists the subtitle files of the streams, the complete Danish track first', () => {
        expect(drtvSubtitleTracks(streams)).toEqual([
            {
                label: 'Dansk',
                language: 'da',
                url: `${cdn}/Foreign_HardOfHearing-Andre-folks-pen_DRTV-20240300_FullHD_16x9_VideoMain.vtt`,
                extension: 'vtt',
            },
            {
                label: 'Dansk · Fremmedsprogstekster',
                language: 'da',
                url: `${cdn}/Foreign-Andre-folks-pen_DRTV-20240300_FullHD_16x9_VideoMain.vtt`,
                extension: 'vtt',
            },
        ]);
    });

    it("puts subtitles of an unknown kind last, labelled with DR's name for the kind", () => {
        const subtitle = { format: 'text/vtt', language: 'SignLanguageSubtitles', link: `${cdn}/Sign.vtt` };
        expect(
            drtvSubtitleTracks([
                {
                    subtitles: [
                        subtitle,
                        { ...subtitle, language: 'ForeignLanguageSubtitles', link: `${cdn}/Foreign.vtt` },
                        { ...subtitle, language: 'DanishLanguageSubtitles', link: `${cdn}/HardOfHearing.vtt` },
                    ],
                },
            ]).map((track) => track.label)
        ).toEqual(['Dansk', 'Dansk · Fremmedsprogstekster', 'Dansk · SignLanguageSubtitles']);
    });

    it('skips burnt-in, non-VTT and repeated subtitles', () => {
        const subtitle = { format: 'text/vtt', language: 'DanishLanguageSubtitles', link: `${cdn}/HardOfHearing.vtt` };
        expect(
            drtvSubtitleTracks([
                { subtitles: [subtitle, { ...subtitle, link: `${cdn}/burnt.vtt`, isHardSubs: true }] },
                { subtitles: [subtitle, { ...subtitle, link: `${cdn}/x.ttml`, format: 'application/ttml+xml' }] },
                { subtitles: null },
            ])
        ).toEqual([{ label: 'Dansk', language: 'da', url: `${cdn}/HardOfHearing.vtt`, extension: 'vtt' }]);
        expect(drtvSubtitleTracks({ error: 'not found' })).toEqual([]);
    });
});
