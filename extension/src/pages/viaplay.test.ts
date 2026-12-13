import { describe, expect, it } from 'vitest';
import {
    isoDurationMs,
    isViaplayStreamRequest,
    viaplayBasename,
    viaplayContentUrl,
    viaplayManifestKey,
    viaplayProductGuid,
    viaplayProgrammeParts,
    viaplayStream,
    viaplayStreamVtt,
    viaplaySubtitleTracks,
    vttDataUrl,
} from '@/pages/viaplay';

const subtitleCdn = 'https://vod1-subs-cdn1-vp-cdn-viaplay-tv.akamaized.net';

// Trimmed from https://content.viaplay.dk/pcdash-dk/serier/kaos/saeson-1/afsnit-1?partial=true
const episode = {
    type: 'product',
    _embedded: {
        'viaplay:product': {
            type: 'episode',
            publicPath: 'kaos/saeson-1/afsnit-1',
            content: {
                title: 'Kaos',
                language: {
                    subtitles: [
                        { languageCode: 'sv', href: `${subtitleCdn}/ccfa1c2/20771997_sv-1794483301285.vtt` },
                        { languageCode: 'da', href: `${subtitleCdn}/01138bf/20771997_da_sdh-1794483301285.vtt` },
                        { languageCode: 'no', href: `${subtitleCdn}/4c1be6c/20771997_no-1794483301285.vtt` },
                    ],
                },
                series: {
                    title: 'Kaos',
                    episodeTitle: 'Afsnit 1',
                    episodeNumber: 1,
                    season: { seasonNumber: 1, title: 'Sæson 1' },
                },
            },
        },
    },
};

const film = {
    _embedded: {
        'viaplay:product': {
            type: 'movie',
            content: {
                title: 'Den grænseløse',
                language: {
                    subtitles: [{ languageCode: 'da', href: `${subtitleCdn}/cadd2cb/20794887_da-1768385809282.vtt` }],
                },
            },
        },
    },
};

const manifestPath =
    'https://vod-dash-cdn1-vp-cdn-viaplay-tv.akamaized.net/v1/dash/6feb6de/cdn1-hvod-dash/7a88e9a/20771997-1794483321076.ism/index.mpd';

// Trimmed from https://play.viaplay.dk/api/stream/byguid?deviceKey=pcdash-dk&guid=20771997&...
const stream = {
    duration: 1585440,
    product: { content: { title: 'Kaos', type: 'vod' }, system: { guid: '20771997' } },
    _links: {
        'viaplay:media': { href: `${manifestPath}?ssaiflag&ads.guid=20771997`, streamingFormat: 'Dash' },
        'viaplay:fallbackMedia': [
            {
                href: 'https://vod-dash-cdn6-vp.cdn.viaplay.tv/v1/dash/6feb6de/cdn6-hvod-dash/7a88e9a/20771997-1794483321076.ism/index.mpd?ssaiflag',
            },
        ],
    },
    streamingSession: { origin: 'JIT VP VOD', ssai: true },
};

const adPeriod = (id: string, start: string, duration: string) => `
    <Period id="${id}" start="${start}" duration="${duration}">
        <EventStream schemeIdUri="urn:scte:scte35:2013:xml" timescale="90000" />
        <AdaptationSet mimeType="audio/mp4" lang="da" />
        <AdaptationSet mimeType="video/mp4" />
    </Period>`;

const programmePeriod = (id: string, start: string, duration: string) => `
    <Period id="${id}" start="${start}" duration="${duration}">
        <AdaptationSet contentType="audio" lang="da" />
        <AdaptationSet contentType="text" mimeType="application/mp4" codecs="wvtt" lang="da">
            <Label>Dansk for hørehæmmede</Label>
        </AdaptationSet>
        <AdaptationSet contentType="video" />
    </Period>`;

// Trimmed from the manifest of a stream with a preroll and one ad break: the server spliced 6 seconds of ads in
// before the programme, and 1 minute 6.04 seconds after its first 8 minutes 46.08 seconds.
const manifest = `<?xml version="1.0" encoding="utf-8"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" mediaPresentationDuration="PT28M37.44S" type="static">
    ${adPeriod('1_PT0S_0', 'PT0S', 'PT6S')}
    ${programmePeriod('1_PT6S', 'PT6S', 'PT8M46.08S')}
    ${adPeriod('1_PT8M47S_0', 'PT8M52.08S', 'PT6S')}
    ${adPeriod('1_PT8M47S_1', 'PT8M58.08S', 'PT1M0.04S')}
    ${programmePeriod('1_PT9M58.12S', 'PT9M58.12S', 'PT17M39.32S')}
</MPD>`;

describe('viaplay', () => {
    it('maps a player page to its content API address', () => {
        expect(viaplayContentUrl('viaplay.dk', '/player/default/serier/kaos/saeson-1/afsnit-1')).toBe(
            'https://content.viaplay.dk/pcdash-dk/serier/kaos/saeson-1/afsnit-1?partial=true'
        );
        expect(viaplayContentUrl('viaplay.se', '/player/default/film/den-granslosa-2024/')).toBe(
            'https://content.viaplay.se/pcdash-se/film/den-granslosa-2024?partial=true'
        );
        expect(viaplayContentUrl('viaplay.dk', '/serier/kaos')).toBeUndefined();
        expect(viaplayContentUrl('viaplay.dk', '/player/default')).toBeUndefined();
        expect(viaplayContentUrl('example.com', '/player/default/serier/kaos/saeson-1/afsnit-1')).toBeUndefined();
    });

    it('names episodes and films', () => {
        expect(viaplayBasename(episode)).toBe('Kaos - Sæson 1 - Afsnit 1');
        expect(viaplayBasename(film)).toBe('Den grænseløse');
        expect(viaplayBasename({})).toBe('');
    });

    it('lists the subtitle files, marking SDH tracks and putting them last', () => {
        expect(viaplaySubtitleTracks(episode)).toEqual([
            {
                label: 'Svenska',
                language: 'sv',
                url: `${subtitleCdn}/ccfa1c2/20771997_sv-1794483301285.vtt`,
                extension: 'vtt',
            },
            {
                label: 'Norsk',
                language: 'no',
                url: `${subtitleCdn}/4c1be6c/20771997_no-1794483301285.vtt`,
                extension: 'vtt',
            },
            {
                label: 'Dansk · SDH',
                language: 'da',
                url: `${subtitleCdn}/01138bf/20771997_da_sdh-1794483301285.vtt`,
                extension: 'vtt',
            },
        ]);
        expect(
            viaplaySubtitleTracks({
                _embedded: {
                    'viaplay:product': {
                        content: {
                            language: {
                                subtitles: [
                                    { languageCode: 'da', href: `${subtitleCdn}/a/1_da_sdh-1.vtt` },
                                    { languageCode: 'da', href: `${subtitleCdn}/b/1_da-1.vtt` },
                                ],
                            },
                        },
                    },
                },
            }).map((track) => track.label)
        ).toEqual(['Dansk', 'Dansk · SDH']);
        expect(viaplaySubtitleTracks(film).map((track) => track.label)).toEqual(['Dansk']);
        expect(viaplaySubtitleTracks({ _embedded: { 'viaplay:product': { content: {} } } })).toEqual([]);
        expect(
            viaplaySubtitleTracks({
                _embedded: { 'viaplay:product': { content: { language: { subtitles: [{ languageCode: 'da' }] } } } },
            })
        ).toEqual([]);
    });

    it('reads the product guid', () => {
        expect(viaplayProductGuid({ _embedded: { 'viaplay:product': { system: { guid: '20771997' } } } })).toBe(
            '20771997'
        );
        expect(viaplayProductGuid(film)).toBeUndefined();
    });

    it('recognizes requests to the stream API', () => {
        expect(isViaplayStreamRequest('https://play.viaplay.dk/api/stream/byguid?deviceKey=pcdash-dk&guid=1')).toBe(
            true
        );
        expect(isViaplayStreamRequest('https://play.viaplay.se/api/stream/byguid?guid=1')).toBe(true);
        expect(isViaplayStreamRequest('https://content.viaplay.dk/pcdash-dk/serier/kaos?partial=true')).toBe(false);
        expect(isViaplayStreamRequest('https://play.viaplay.dk.example/api/stream/byguid')).toBe(false);
        expect(isViaplayStreamRequest('not a url')).toBe(false);
    });

    it('reads the stream the player gets', () => {
        expect(viaplayStream(stream)).toEqual({
            guid: '20771997',
            ssai: true,
            manifestUrls: [
                `${manifestPath}?ssaiflag&ads.guid=20771997`,
                'https://vod-dash-cdn6-vp.cdn.viaplay.tv/v1/dash/6feb6de/cdn6-hvod-dash/7a88e9a/20771997-1794483321076.ism/index.mpd?ssaiflag',
            ],
        });
        expect(viaplayStream({ ...stream, streamingSession: undefined })?.ssai).toBe(false);
        expect(viaplayStream({ ...stream, _links: {} })).toBeUndefined();
        expect(viaplayStream({})).toBeUndefined();
    });

    it('keys manifests by address without the query the player adds', () => {
        expect(viaplayManifestKey(`${manifestPath}?ssaiflag&ads.guid=20771997&CMCD=cid%3D%2220771997%22`)).toBe(
            manifestPath
        );
        expect(viaplayManifestKey('https://play.viaplay.dk/api/stream/byguid')).toBeUndefined();
        expect(viaplayManifestKey('not a url')).toBeUndefined();
    });

    it('reads ISO 8601 durations', () => {
        expect(isoDurationMs('PT0S')).toBe(0);
        expect(isoDurationMs('PT8M52.08S')).toBe(532080);
        expect(isoDurationMs('PT1H2M3.5S')).toBe(3723500);
        expect(isoDurationMs('P1DT1S')).toBe(86401000);
        expect(isoDurationMs('8:52')).toBeUndefined();
        expect(isoDurationMs(null)).toBeUndefined();
    });

    it('finds the parts of the programme between the ads', () => {
        expect(viaplayProgrammeParts(manifest)).toEqual([
            { streamStart: 6000, programmeStart: 0 },
            { streamStart: 598120, programmeStart: 526080 },
        ]);
        expect(
            viaplayProgrammeParts(
                `<MPD xmlns="urn:mpeg:dash:schema:mpd:2011">${programmePeriod('1', 'PT0S', 'PT26M25.44S')}</MPD>`
            )
        ).toEqual([{ streamStart: 0, programmeStart: 0 }]);
        expect(viaplayProgrammeParts('<MPD><Period>')).toBeUndefined();
    });

    it('follows periods without a start or a duration', () => {
        const periods = `
            <Period duration="PT6S"><AdaptationSet mimeType="video/mp4" /></Period>
            <Period><AdaptationSet mimeType="text/vtt" /></Period>
            <Period start="PT1M6S" duration="PT10S"><AdaptationSet mimeType="video/mp4" /></Period>
            <Period><AdaptationSet mimeType="text/vtt" /></Period>`;
        expect(viaplayProgrammeParts(`<MPD xmlns="urn:mpeg:dash:schema:mpd:2011">${periods}</MPD>`)).toEqual([
            { streamStart: 6000, programmeStart: 0 },
            { streamStart: 76000, programmeStart: 60000 },
        ]);
    });

    it('moves subtitles onto the time of the stream', () => {
        const parts = [
            { streamStart: 6000, programmeStart: 0 },
            { streamStart: 598120, programmeStart: 526080 },
        ];
        const vtt = [
            'WEBVTT',
            '',
            '00:00:10.120 --> 00:00:11.600 align:center line:90%,end',
            'Standby<i>, </i>alle sammen.',
            '',
            'NOTE the second part starts at 08:46.080',
            '',
            '08:50.000 --> 08:52.500',
            'Efter pausen.',
            '',
        ].join('\r\n');
        expect(viaplayStreamVtt(vtt, parts)).toBe(
            [
                'WEBVTT',
                '',
                '00:00:16.120 --> 00:00:17.600 align:center line:90%,end',
                'Standby<i>, </i>alle sammen.',
                '',
                'NOTE the second part starts at 08:46.080',
                '',
                '00:10:02.040 --> 00:10:04.540',
                'Efter pausen.',
                '',
            ].join('\n')
        );
        expect(viaplayStreamVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHej', [])).toBe(
            'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHej'
        );
    });

    it('wraps a WebVTT file in a data URL', () => {
        expect(vttDataUrl('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHej & farvel')).toBe(
            'data:text/vtt;charset=utf-8,WEBVTT%0A%0A00%3A00%3A01.000%20--%3E%2000%3A00%3A02.000%0AHej%20%26%20farvel'
        );
    });
});
