import { describe, expect, it } from 'vitest';
import { TokenStatus } from '@project/common/settings/settings-dictionary';
import type { CardModel, FileModel, SubtitleModel, Token, Tokenization } from '@project/common/model';
import { buildExprContext, compileTemplate } from '@project/common/custom-field-template';
import { furiganaHtml } from '@project/common/custom-field-template/context';
import type { FieldTemplateContext } from '@project/common/custom-field-template';

const subtitle = (text: string, start: number, end: number, overrides: Partial<SubtitleModel> = {}): SubtitleModel => ({
    text,
    start,
    end,
    originalStart: start,
    originalEnd: end,
    track: 0,
    ...overrides,
});

const card = (subtitle: SubtitleModel, overrides: Partial<CardModel> = {}): CardModel => ({
    subtitle,
    surroundingSubtitles: [],
    subtitleFileName: 'episode.srt',
    mediaTimestamp: 0,
    ...overrides,
});

const token = (start: number, end: number, overrides: Partial<Token> = {}): Token => ({
    pos: [start, end],
    states: [],
    readings: [],
    ...overrides,
});

const tokenized = (...tokens: Token[]): Tokenization => ({ tokens });

const fieldContext = (card: CardModel, overrides: Partial<FieldTemplateContext> = {}): FieldTemplateContext => ({
    card,
    text: card.subtitle.text,
    word: '',
    definition: '',
    source: '',
    url: '',
    track1: '',
    track2: '',
    track3: '',
    deck: '',
    noteType: '',
    ...overrides,
});

const annotations = (card: CardModel, word: string) => {
    const values = buildExprContext(fieldContext(card, { word }));

    return {
        reading: values.word_reading,
        frequency: values.word_frequency,
        status: values.word_status,
        gloss: values.word_gloss,
        pitchAccent: values.word_pitch_accent,
    };
};

describe('buildExprContext', () => {
    it('fills the base values', () => {
        const file: FileModel = { name: 'episode.mkv', blobUrl: 'blob:episode' };
        const values = buildExprContext(
            fieldContext(
                card(subtitle('テスト', 1000, 2500, { displayTime: '00:02' }), {
                    file,
                    subtitleFileName: 'episode.srt',
                }),
                {
                    word: 'テスト',
                    definition: 'test',
                    source: 'source',
                    url: 'https://example.com',
                    track1: 'one',
                    track2: 'two',
                    track3: 'three',
                    deck: 'Japanese',
                    noteType: 'Note',
                }
            )
        );

        expect(values.card_word).toBe('テスト');
        expect(values.card_definition).toBe('test');
        expect(values.card_sentence).toBe('テスト');
        expect(values.card_source).toBe('source');
        expect(values.card_url).toBe('https://example.com');
        expect(values.card_track1).toBe('one');
        expect(values.card_track2).toBe('two');
        expect(values.card_track3).toBe('three');
        expect(values.subtitle_start_ms).toBe('1000');
        expect(values.subtitle_end_ms).toBe('2500');
        expect(values.subtitle_duration_ms).toBe('1500');
        expect(values.subtitle_display_time).toBe('00:02');
        expect(values.media_file_name).toBe('episode.mkv');
        expect(values.anki_deck).toBe('Japanese');
        expect(values.anki_note_type).toBe('Note');
    });

    it('leaves annotation values empty without tokenization', () => {
        const values = buildExprContext(fieldContext(card(subtitle('猫', 0, 500)), { word: '猫' }));

        expect(values.word_reading).toBe('');
        expect(values.word_frequency).toBe('');
        expect(values.word_status).toBe('');
        expect(values.word_gloss).toBe('');
        expect(values.word_pitch_accent).toBe('');
        expect(values.subtitle_furigana).toBe('');
    });

    it('extracts annotations from the first exact match', () => {
        const cardModel = card(
            subtitle('猫と猫', 0, 500, {
                tokenization: tokenized(
                    token(0, 1, {
                        readings: [{ pos: [0, 1], reading: 'ねこ' }],
                        frequency: 5,
                        status: TokenStatus.UNKNOWN,
                        gloss: 'cat',
                        pitchAccent: 1,
                    }),
                    token(2, 3, { frequency: 9, status: TokenStatus.MATURE })
                ),
            })
        );

        expect(annotations(cardModel, '猫')).toEqual({
            reading: 'ねこ',
            frequency: '5',
            status: 'unknown',
            gloss: 'cat',
            pitchAccent: '1',
        });

        expect(annotations(cardModel, '犬')).toEqual({
            reading: '',
            frequency: '',
            status: '',
            gloss: '',
            pitchAccent: '',
        });
    });

    it('matches case-insensitively through normalizeToken', () => {
        const cardModel = card(
            subtitle('Cat', 0, 500, {
                tokenization: tokenized(token(0, 3, { frequency: 3 })),
            })
        );

        expect(annotations(cardModel, 'cat').frequency).toBe('3');
    });

    it('falls back to a lemma match when no exact match exists', () => {
        const cardModel = card(
            subtitle('食べた', 0, 500, {
                tokenization: tokenized(
                    token(0, 3, {
                        readings: [{ pos: [0, 1], reading: 'た' }],
                        status: TokenStatus.LEARNING,
                        lemmasGroupingKey: JSON.stringify(['食べる']),
                    })
                ),
            })
        );

        expect(annotations(cardModel, '食べる')).toEqual({
            reading: 'たべた',
            frequency: '',
            status: 'learning',
            gloss: '',
            pitchAccent: '',
        });
    });

    it('combines partial readings with unannotated kana into one reading', () => {
        const cardModel = card(
            subtitle('食べる 飛び切り', 0, 500, {
                tokenization: tokenized(
                    token(0, 3, { readings: [{ pos: [0, 1], reading: 'た' }] }),
                    token(4, 8, {
                        readings: [
                            { pos: [0, 1], reading: 'と' },
                            { pos: [2, 3], reading: 'き' },
                        ],
                    })
                ),
            })
        );

        expect(annotations(cardModel, '食べる').reading).toBe('たべる');
        expect(annotations(cardModel, '飛び切り').reading).toBe('とびきり');
    });

    it('prefers an exact match over an earlier lemma match', () => {
        const cardModel = card(
            subtitle('走る走った', 0, 500, {
                tokenization: tokenized(
                    token(0, 2, { frequency: 1, lemmasGroupingKey: JSON.stringify(['走った']) }),
                    token(2, 5, { frequency: 7, lemmasGroupingKey: JSON.stringify(['走る']) })
                ),
            })
        );

        expect(annotations(cardModel, '走った').frequency).toBe('7');
    });

    it('renders furigana from the subtitle text and tokens', () => {
        const cardModel = card(
            subtitle('日本語を読む', 0, 500, {
                tokenization: tokenized(
                    token(0, 3, {
                        readings: [
                            { pos: [0, 1], reading: 'にほん' },
                            { pos: [1, 2], reading: 'ご' },
                        ],
                    }),
                    token(3, 4),
                    token(4, 5, { readings: [{ pos: [0, 1], reading: 'よ' }] })
                ),
            })
        );

        expect(buildExprContext(fieldContext(cardModel)).subtitle_furigana).toBe(
            '<ruby>日<rt>にほん</rt></ruby><ruby>本<rt>ご</rt></ruby>語を<ruby>読<rt>よ</rt></ruby>む'
        );
    });

    it('offsets surrounding subtitles relative to the card track', () => {
        const cue = subtitle('current', 1000, 2000, { track: 0 });
        const cardModel = card(cue, {
            surroundingSubtitles: [
                subtitle('prev', 100, 900, {
                    track: 0,
                    tokenization: tokenized(token(0, 4, { readings: [{ pos: [0, 4], reading: 'P' }] })),
                }),
                cue,
                subtitle('wrong track', 100, 950, { track: 1 }),
                subtitle('next', 2100, 2200, { track: 0, tokenization: tokenized(token(0, 4)) }),
                subtitle('wrong track', 2050, 2150, { track: 1 }),
            ],
        });

        const values = buildExprContext(fieldContext(cardModel));

        expect(values.surroundingWindow.cueIndex).toBe(1);
        expect(values.surroundingWindow.subtitles.map((candidate) => candidate.text)).toEqual([
            'prev',
            'current',
            'next',
        ]);
    });

    it('anchors offsets by time when the cue object is not the same instance', () => {
        const cue = subtitle('current', 1000, 2000, { track: 0 });
        const cardModel = card(cue, {
            surroundingSubtitles: [subtitle('prev', 100, 900), subtitle('current', 1000, 2000)],
        });

        const values = buildExprContext(fieldContext(cardModel));

        expect(values.surroundingWindow.cueIndex).toBe(1);
        expect(values.surroundingWindow.subtitles.map((candidate) => candidate.text)).toEqual(['prev', 'current']);
    });

    it('prefers the cue with matching text over an earlier duplicate timestamp', () => {
        const cue = subtitle('current', 1000, 2000, { track: 0 });
        const cardModel = card(cue, {
            surroundingSubtitles: [subtitle('same times, other text', 1000, 2000), subtitle('current', 1000, 2000)],
        });

        expect(buildExprContext(fieldContext(cardModel)).surroundingWindow.cueIndex).toBe(1);
    });
});

describe('templates over a built context', () => {
    it('treats a zero pitch accent as present', async () => {
        const cue = subtitle('猫', 0, 500, {
            tokenization: tokenized(token(0, 1, { pitchAccent: 0 })),
        });

        const compiled = compileTemplate('{{#if word_pitch_accent}}accent {{ word_pitch_accent }}{{/if}}');

        if (!compiled.ok) throw new Error(compiled.errors.join(', '));

        const result = await compiled.template.render(buildExprContext(fieldContext(card(cue), { word: '猫' })));

        expect(result.value).toBe('accent 0');
    });

    it('resolves offset functions and glossary values', async () => {
        const cue = subtitle('current', 1000, 2000);
        const cardModel = card(cue, {
            surroundingSubtitles: [subtitle('prev', 100, 900), cue, subtitle('next', 2100, 2200)],
            subtitle: subtitle('猫', 1000, 2000, {
                tokenization: tokenized(token(0, 1, { gloss: 'cat' })),
            }),
        });

        const compiled = compileTemplate('{{ surrounding_subtitle -1 }}|{{ surrounding_subtitle 1 }}|{{ word_gloss }}');

        if (!compiled.ok) throw new Error(compiled.errors.join(', '));

        const result = await compiled.template.render(buildExprContext(fieldContext(cardModel, { word: '猫' })));

        expect(result.value).toBe('prev|next|cat');
    });
});

describe('furiganaHtml', () => {
    it('returns an empty string without tokenization', () => {
        expect(furiganaHtml('猫', undefined)).toBe('');
    });

    it('keeps text outside tokens and tokens without readings verbatim', () => {
        const text = 'a猫 b犬';

        expect(
            furiganaHtml(text, tokenized(token(1, 2, { readings: [{ pos: [0, 1], reading: 'ねこ' }] }), token(4, 5)))
        ).toBe('a<ruby>猫<rt>ねこ</rt></ruby> b犬');
    });

    it('orders out-of-order readings within a token', () => {
        expect(
            furiganaHtml(
                '日本語',
                tokenized(
                    token(0, 2, {
                        readings: [
                            { pos: [1, 2], reading: 'ご' },
                            { pos: [0, 1], reading: 'にほん' },
                        ],
                    })
                )
            )
        ).toBe('<ruby>日<rt>にほん</rt></ruby><ruby>本<rt>ご</rt></ruby>語');
    });

    it('skips a reading that overlaps an earlier one', () => {
        expect(
            furiganaHtml(
                '日本',
                tokenized(
                    token(0, 2, {
                        readings: [
                            { pos: [0, 2], reading: 'にほん' },
                            { pos: [1, 2], reading: 'ご' },
                        ],
                    })
                )
            )
        ).toBe('<ruby>日本<rt>にほん</rt></ruby>');
    });
});
