import { describe, expect, it } from 'vitest';
import {
    cuesToVtt,
    fetchSegments,
    isTv2PlayApiUrl,
    mdatPayloads,
    mergeSplitCues,
    stppSegmentsToVtt,
    ttmlCues,
    ttmlTimeMs,
    tv2PlayGuid,
    tv2PlayStream,
    vttDataUrl,
} from '@/pages/tv2-play';

const encoder = new TextEncoder();

const box = (type: string, payload: Uint8Array) => {
    const bytes = new Uint8Array(8 + payload.length);
    new DataView(bytes.buffer).setUint32(0, bytes.length);
    bytes.set(encoder.encode(type), 4);
    bytes.set(payload, 8);
    return bytes;
};

const concat = (...parts: Uint8Array[]) => {
    const bytes = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
    let offset = 0;

    for (const part of parts) {
        bytes.set(part, offset);
        offset += part.length;
    }

    return bytes;
};

// The shape of the TTML documents TV 2 packs into its subtitle segments.
const ttml = (...paragraphs: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:tts="http://www.w3.org/ns/ttml#styling" xml:lang="dan" ttp:timeBase="media" xmlns:ttp="http://www.w3.org/ns/ttml#parameter">
  <head><styling><style xml:id="s1" tts:color="#ffffff"/></styling></head>
  <body><div>
    ${paragraphs.join('\n    ')}
  </div></body>
</tt>`;

const segment = (document: string) =>
    concat(
        box('styp', encoder.encode('cmfsiso9')),
        box('moof', new Uint8Array(16)),
        box('mdat', encoder.encode(document))
    );

describe('tv2-play', () => {
    it('extracts the episode guid from a player path', () => {
        expect(tv2PlayGuid('/afspil/40730c41-100e-4943-a302-14f129d864f6')).toBe(
            '40730c41-100e-4943-a302-14f129d864f6'
        );
        expect(tv2PlayGuid('/afspil/TV2')).toBeUndefined();
        expect(
            tv2PlayGuid(
                '/serie/jo-faerre-jo-bedre-tv2/5/mor-er-den-bedste-i-verden-40730c41-100e-4943-a302-14f129d864f6'
            )
        ).toBeUndefined();
    });

    it('recognizes requests to the TV 2 Play API', () => {
        expect(isTv2PlayApiUrl('https://play.tv2api.dk/')).toBe(true);
        expect(isTv2PlayApiUrl('https://evil.example/?u=https://play.tv2api.dk/')).toBe(false);
        expect(isTv2PlayApiUrl('not a url')).toBe(false);
    });

    it('reads the DASH manifest and title from a playback response', () => {
        const response = {
            data: {
                media: {
                    streams: [
                        { format: 'HLS', url: 'https://example.test/index.m3u8' },
                        { format: 'DASH_SINGLE_PERIOD', url: 'https://example.test/single.mpd' },
                    ],
                },
                entity: {
                    guid: '40730c41-100e-4943-a302-14f129d864f6',
                    title: 'Mor er den bedste i verden',
                    presentationTitle: 'Jo færre jo bedre: Mor er den bedste i verden',
                },
            },
        };

        expect(tv2PlayStream(response)).toEqual({
            guid: '40730c41-100e-4943-a302-14f129d864f6',
            manifestUrl: 'https://example.test/single.mpd',
            basename: 'Jo færre jo bedre: Mor er den bedste i verden',
        });
        expect(tv2PlayStream({ data: { media: null, entity: response.data.entity } })).toBeUndefined();
        expect(tv2PlayStream({ data: { profiles: { nodes: [] } } })).toBeUndefined();
    });

    it('finds the mdat payloads of a segment', () => {
        const bytes = concat(
            box('styp', new Uint8Array(4)),
            box('mdat', encoder.encode('one')),
            box('mdat', encoder.encode('two'))
        );
        expect(mdatPayloads(bytes).map((payload) => new TextDecoder().decode(payload))).toEqual(['one', 'two']);

        // A box running past the end of the data ends the walk.
        const truncated = box('mdat', encoder.encode('cut'));
        new DataView(truncated.buffer).setUint32(0, 100);
        expect(mdatPayloads(truncated)).toEqual([]);
    });

    it('reads a box with a 64-bit size', () => {
        const payload = encoder.encode('large');
        const bytes = new Uint8Array(16 + payload.length);
        const view = new DataView(bytes.buffer);
        view.setUint32(0, 1);
        bytes.set(encoder.encode('mdat'), 4);
        view.setBigUint64(8, BigInt(bytes.length));
        bytes.set(payload, 16);
        expect(mdatPayloads(bytes).map((p) => new TextDecoder().decode(p))).toEqual(['large']);
    });

    it('parses TTML times', () => {
        expect(ttmlTimeMs('00:01:55.200')).toBe(115200);
        expect(ttmlTimeMs('01:00:00')).toBe(3600000);
        expect(ttmlTimeMs('2.5s')).toBe(2500);
        expect(ttmlTimeMs('1500ms')).toBe(1500);
        expect(ttmlTimeMs('00:00:01:12')).toBeUndefined();
        expect(ttmlTimeMs(null)).toBeUndefined();
    });

    it('reads the cues of a TTML document', () => {
        const cues = ttmlCues(
            ttml(
                '<p begin="00:01:55.200" end="00:01:57.040"><span style="s1">Jamen altså, Marie,<br/>man får jo lyst til at synge:</span></p>',
                '<p begin="00:01:57.160" dur="3.8s"><span>- Mor er den  bedste</span> <span>i verden.</span></p>',
                '<p begin="00:02:01.000" end="00:02:02.000">   </p>',
                '<p begin="bad" end="00:02:03.000">Ingen tid</p>'
            )
        );

        expect(cues).toEqual([
            { start: 115200, end: 117040, text: 'Jamen altså, Marie,\nman får jo lyst til at synge:' },
            { start: 117160, end: 120960, text: '- Mor er den bedste i verden.' },
        ]);
        expect(ttmlCues('<tt><body><p begin="00:00:01.000"')).toEqual([]);
    });

    it('joins cues cut at segment boundaries', () => {
        const merged = mergeSplitCues([
            { start: 13720, end: 17280, text: 'Velkommen til quizzen' },
            { start: 15000, end: 17280, text: 'Speaker two' },
            { start: 17280, end: 18800, text: 'Velkommen til quizzen' },
            { start: 17280, end: 19000, text: 'Speaker two' },
            { start: 18920, end: 22880, text: 'Lad os hilse på vores deltagere.' },
            { start: 18920, end: 22880, text: 'Lad os hilse på vores deltagere.' },
            { start: 60000, end: 61000, text: 'Velkommen til quizzen' },
        ]);

        expect(merged).toEqual([
            { start: 13720, end: 18800, text: 'Velkommen til quizzen' },
            { start: 15000, end: 19000, text: 'Speaker two' },
            { start: 18920, end: 22880, text: 'Lad os hilse på vores deltagere.' },
            { start: 60000, end: 61000, text: 'Velkommen til quizzen' },
        ]);
    });

    it('writes WebVTT', () => {
        expect(
            cuesToVtt([
                { start: 115200, end: 117040, text: 'Line one\nLine <two> & more' },
                { start: 3723004, end: 3724000, text: 'Later' },
            ])
        ).toBe(
            'WEBVTT\n\n' +
                '00:01:55.200 --> 00:01:57.040\nLine one\nLine &lt;two&gt; &amp; more\n\n' +
                '01:02:03.004 --> 01:02:04.000\nLater\n'
        );
        expect(decodeURIComponent(vttDataUrl('WEBVTT\n').split(',')[1])).toBe('WEBVTT\n');
    });

    it('converts stpp segments into one WebVTT file', () => {
        const vtt = stppSegmentsToVtt([
            segment(
                ttml(
                    '<p begin="00:00:13.720" end="00:00:17.280">Velkommen til quizzen,<br/>hvor vi jagter det svar.</p>'
                )
            ),
            segment(
                ttml(
                    '<p begin="00:00:17.280" end="00:00:18.800">Velkommen til quizzen,<br/>hvor vi jagter det svar.</p>',
                    '<p begin="00:00:18.920" end="00:00:22.880">Lad os hilse på vores deltagere.</p>'
                )
            ),
            segment(ttml()),
        ]);

        expect(vtt).toBe(
            'WEBVTT\n\n' +
                '00:00:13.720 --> 00:00:18.800\nVelkommen til quizzen,\nhvor vi jagter det svar.\n\n' +
                '00:00:18.920 --> 00:00:22.880\nLad os hilse på vores deltagere.\n'
        );
        expect(stppSegmentsToVtt([segment(ttml())])).toBeUndefined();
    });

    it('fetches segments in order, a few at a time', async () => {
        let active = 0;
        let maxActive = 0;
        const fetcher = async (url: string) => {
            active++;
            maxActive = Math.max(maxActive, active);
            await new Promise((resolve) => setTimeout(resolve, url === 'a' ? 5 : 1));
            active--;
            return new Response(encoder.encode(url));
        };

        const segments = await fetchSegments(['a', 'b', 'c', 'd', 'e'], fetcher, 2);
        expect(segments.map((s) => new TextDecoder().decode(s))).toEqual(['a', 'b', 'c', 'd', 'e']);
        expect(maxActive).toBe(2);

        await expect(
            fetchSegments(['a', 'missing'], async (url) => new Response('', { status: url === 'missing' ? 404 : 200 }))
        ).rejects.toThrow('404');
    });
});
