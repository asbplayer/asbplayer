import { describe, expect, it, vi } from 'vitest';
import SubtitleReader, { sanitizeSubtitleHtml } from '@project/common/subtitle-reader/subtitle-reader';
import { AssSigns, SubtitleHtml } from '@project/common/model';

// A special test file separated from the main test file that all other subtile reader tests are added to.
// This ensures that these tests do not get lost among the rest as they focus on security.

const file = (name: string, text: string) => ({ name, text: async () => text }) as unknown as File;

const reader = (
    options: Partial<{
        subtitleHtml: SubtitleHtml;
        regexFilter: string;
        replacement: string;
        convertNetflixRuby: boolean;
    }> = {}
) =>
    new SubtitleReader({
        regexFilter: options.regexFilter ?? '',
        regexFilterTextReplacement: options.replacement ?? '',
        subtitleHtml: options.subtitleHtml ?? SubtitleHtml.render,
        convertNetflixRuby: options.convertNetflixRuby ?? false,
        assSigns: AssSigns.text,
        pgsParserWorkerFactory: () => Promise.reject(new Error('PGS worker is not used in these tests')),
    });

const allowedTags = ['B', 'STRONG', 'I', 'EM', 'U', 'S', 'DEL', 'BR', 'RUBY', 'RT', 'RP', 'SPAN'];

const assertSafeSink = (text: string) => {
    const sink = document.createElement('div');
    sink.innerHTML = `<span>${text}</span>`;
    for (const element of sink.querySelectorAll('*')) {
        expect(allowedTags).toContain(element.tagName);
        expect(Array.from(element.attributes).map((attribute) => attribute.name)).toEqual([]);
    }
    return sink;
};

const srt = (text: string) => file('attack.srt', `1\n00:00:00,000 --> 00:00:01,000\nsafe${text}`);

describe('subtitle reader security', () => {
    const errorEvent = 'subtitle-html-error';
    const image = `<img src="data:image/png;base64,AA==" onerror="window.dispatchEvent(new Event('${errorEvent}'))">`;
    const escapedImage = image.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    const decimalEscapedImage = image.replaceAll('<', '&#60;').replaceAll('>', '&#62;');
    const hexEscapedImage = image.replaceAll('<', '&#x3c;').replaceAll('>', '&#x3e;');
    const ytxml = (text: string) =>
        file(
            'attack.ytxml',
            `<transcript><text start="0" dur="1">safe${text}</text><text start="1" dur="1">safe${text}</text></transcript>`
        );
    const vtt = (text: string) => file('attack.vtt', `WEBVTT\n\n00:00.000 --> 00:01.000\nsafe${text}\n\n`);
    const dfxp = (text: string) =>
        file('attack.dfxp', `<tt><body><div><p begin="0s" end="1s">safe${text}</p></div></body></tt>`);

    it.each([
        { scenario: 'raw SRT text', input: srt(image), options: { subtitleHtml: SubtitleHtml.remove } },
        { scenario: 'raw VTT text', input: vtt(image), options: { subtitleHtml: SubtitleHtml.remove } },
        {
            scenario: 'VTT markup formed by timestamp removal',
            input: vtt(image.replace('<img', '<im<00:00.500>g')),
            options: { subtitleHtml: SubtitleHtml.remove },
        },
        {
            scenario: 'regex replacement',
            input: srt('REPLACE'),
            options: { subtitleHtml: SubtitleHtml.remove, regexFilter: 'REPLACE', replacement: image },
        },
        {
            scenario: 'YouTube XML entity decoding',
            input: ytxml(escapedImage),
            options: { subtitleHtml: SubtitleHtml.render },
        },
        {
            scenario: 'YouTube XML numeric entity decoding',
            input: ytxml(decimalEscapedImage),
            options: { subtitleHtml: SubtitleHtml.render },
        },
        {
            scenario: 'YouTube XML hex entity decoding',
            input: ytxml(hexEscapedImage),
            options: { subtitleHtml: SubtitleHtml.render },
        },
        {
            scenario: 'DFXP markup',
            input: dfxp(image.replace('>', '/>')),
            options: { subtitleHtml: SubtitleHtml.render },
        },
        {
            scenario: 'DFXP entity decoding followed by HTML removal',
            input: dfxp(escapedImage),
            options: { subtitleHtml: SubtitleHtml.remove },
        },
    ])('prevents event-handler execution while parsing $scenario', async ({ input, options }) => {
        const onError = vi.fn();
        const activeImages: HTMLImageElement[] = [];
        window.addEventListener(errorEvent, onError);
        const setHtml = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')!.set!;
        const htmlSetter = vi.spyOn(Element.prototype, 'innerHTML', 'set').mockImplementation(function (
            this: Element,
            value: string
        ) {
            setHtml.call(this, value);
            // jsdom does not load images. Dispatch their error event at the active DOM
            // boundary to exercise handlers before inspecting the returned subtitle.
            if (this.ownerDocument === document) {
                for (const image of this.querySelectorAll('img')) {
                    activeImages.push(image);
                    image.dispatchEvent(new Event('error'));
                }
            }
        });

        try {
            const subtitles = await reader(options).subtitles([{ fileParts: [input] }]);

            expect(activeImages).toEqual([]);
            expect(onError).not.toHaveBeenCalled();
            expect(subtitles.length).toBeGreaterThan(0);
            for (const subtitle of subtitles) expect(assertSafeSink(subtitle.text).textContent).toBe('safe');
        } finally {
            htmlSetter.mockRestore();
            window.removeEventListener(errorEvent, onError);
        }
    });

    it('preserves line breaks, entities, and ruby base text when safely removing HTML', async () => {
        const [subtitle] = await reader({ subtitleHtml: SubtitleHtml.remove }).subtitles([
            {
                fileParts: [
                    file(
                        'formatting.vtt',
                        'WEBVTT\n\n00:00.000 --> 00:01.000\n<b>Hello</b><br> &amp; <ruby>語<rt>ご</rt><rp>(ご)</rp></ruby>\n\n'
                    ),
                ],
            },
        ]);

        expect(subtitle).toEqual({ start: 0, end: 1000, text: 'Hello\n & 語', track: 0 });
        expect(assertSafeSink(subtitle.text).textContent).toBe('Hello\n & 語');
    });

    it.each([
        '<img src=x onerror=alert(1)>',
        '&lt;img src=x onerror=alert(1)&gt;',
        '<svg onload=alert(1)>x</svg>',
        '&lt;svg onload=alert(1)&gt;x&lt;/svg&gt;',
        '<a href="javascript:alert(1)">x</a>',
        '<span style="background-image:url(https://attacker.invalid/x)">x</span>',
        '<img src="https://attacker.invalid/x">',
        '<b><i>malformed',
    ])('sanitizes dangerous markup in parsed SRT cue text (%s)', async (payload) => {
        const subtitles = await reader().subtitles([{ fileParts: [srt(payload)] }]);

        expect(subtitles).toHaveLength(1);
        expect(assertSafeSink(subtitles[0].text).textContent).toContain('safe');
    });

    it('sanitizes SRT after regex replacement and XML decoding', async () => {
        const [subtitle] = await reader({
            regexFilter: 'SAFE',
            replacement: '<img src=x onerror=alert(1)>safe',
        }).subtitles([{ fileParts: [file('replace.srt', '1\n00:00:00,000 --> 00:00:01,000\nSAFE')] }]);
        expect(assertSafeSink(subtitle.text).textContent).toBe('safe');

        const [plain] = await reader({ subtitleHtml: SubtitleHtml.remove }).subtitles([
            {
                fileParts: [
                    file('encoded.srt', '1\n00:00:00,000 --> 00:00:01,000\n&lt;img src=x onerror=alert(1)&gt;safe'),
                ],
            },
        ]);
        expect(assertSafeSink(plain.text).textContent).toBe('safe');
    });

    it('preserves allowed subtitle formatting, strips every attribute, and is idempotent', () => {
        const input =
            '<b id="x" data-reading="bold" aria-label="bold">bold</b><br><ruby class="reading">語<rt style="color:red">ご</rt><rp>(</rp></ruby>';
        const sanitized = sanitizeSubtitleHtml(input);

        expect(sanitized).toBe('<b>bold</b><br><ruby>語<rt>ご</rt><rp>(</rp></ruby>');
        expect(sanitizeSubtitleHtml(sanitized)).toBe(sanitized);
    });

    it('sanitizes dialogue text parsed from ASS files', async () => {
        const ass = `[Script Info]\nScriptType: v4.00+\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,20,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,{\\b1}safe{\\b0} <img src=https://attacker.invalid/x onerror=alert(1)>`;
        const [subtitle] = await reader().subtitles([{ fileParts: [file('attack.ass', ass)] }]);
        const sink = assertSafeSink(subtitle.text);
        expect(sink.textContent).toContain('safe');
    });

    it.each([
        '<img src=x onerror=alert(1)>',
        '&lt;img src=x onerror=alert(1)&gt;',
        '<a href="javascript:alert(1)">x</a>',
        '<span style="background:url(https://attacker.invalid/x)">x</span>',
        '<ruby>語<rt>ご</rt></ruby>',
    ])('keeps ASS output formatting-only for %s', async (payload) => {
        const ass = `[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,REPLACE`;
        const subtitles = await reader({ regexFilter: 'REPLACE', replacement: `safe${payload}` }).subtitles([
            { fileParts: [file('attack.ass', ass)] },
        ]);
        expect(subtitles).toHaveLength(1);
        expect(assertSafeSink(subtitles[0].text).textContent).toContain('safe');
    });

    it.each([
        '&lt;img src=x onerror=alert(1)&gt;',
        '&lt;svg onload=alert(1)&gt;x&lt;/svg&gt;',
        '&lt;a href="javascript:alert(1)"&gt;x&lt;/a&gt;',
    ])('sanitizes TTML/DFXP text revived by entity decoding (%s)', async (payload) => {
        const dfxp =
            '<tt xmlns="http://www.w3.org/ns/ttml"><body><div>' +
            `<p begin="0s" end="1s">safe${payload}</p>` +
            '</div></body></tt>';
        const [subtitle] = await reader().subtitles([{ fileParts: [file('attack.dfxp', dfxp)] }]);

        expect(assertSafeSink(subtitle.text).textContent).toContain('safe');
    });

    it('sanitizes YouTube XML text revived by entity decoding', async () => {
        const ytxml =
            '<transcript>' +
            '<text start="0" dur="1">safe&lt;img src=x onerror=alert(1)&gt;</text>' +
            '<text start="1" dur="1">safe&lt;svg onload=alert(1)&gt;x&lt;/svg&gt;</text>' +
            '</transcript>';
        const subtitles = await reader().subtitles([{ fileParts: [file('attack.ytxml', ytxml)] }]);

        expect(subtitles).toHaveLength(2);
        for (const subtitle of subtitles) {
            expect(assertSafeSink(subtitle.text).textContent).toContain('safe');
        }
    });

    it('sanitizes bbjson content', async () => {
        const bbjson = JSON.stringify({
            body: [{ from: 0, to: 1, content: 'safe<img src=x onerror=alert(1)><span style="color:red">x</span>' }],
        });
        const [subtitle] = await reader().subtitles([{ fileParts: [file('attack.bbjson', bbjson)] }]);

        expect(assertSafeSink(subtitle.text).textContent).toContain('safe');
    });

    it('keeps text and extracted readings formatting-only through Netflix ruby conversion', async () => {
        const [subtitle] = await reader({ convertNetflixRuby: true }).subtitles([{ fileParts: [srt('語(ご<b>x)')] }]);

        expect(assertSafeSink(subtitle.text).textContent).toContain('safe');
        expect(subtitle.tokenization?.tokens).toHaveLength(1);

        const [token] = subtitle.tokenization!.tokens;
        expect(subtitle.text.substring(token.pos[0], token.pos[1])).toBe('語');
        assertSafeSink(token.readings[0].reading);
    });
});
