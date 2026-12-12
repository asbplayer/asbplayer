import { describe, expect, it } from 'vitest';
import { TokenStatus } from '@project/common/settings/settings-dictionary';
import type { CardModel, FileModel, SubtitleModel, Token, Tokenization } from '@project/common/model';
import { contextValuesFor } from '@project/common/custom-field-template';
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
    tags: [],
    deck: '',
    noteType: '',
    ...overrides,
});

const annotations = (card: CardModel, word: string) => {
    const values = contextValuesFor(fieldContext(card, { word }));

    return {
        reading: values.get('word_reading'),
        frequency: values.get('word_frequency'),
        status: values.get('word_status'),
        pitchAccent: values.get('word_pitch_accent'),
    };
};

describe('contextValuesFor', () => {
    it('fills the base values', () => {
        const file: FileModel = { name: 'episode.mkv', blobUrl: 'blob:episode' };
        const values = contextValuesFor(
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
                    tags: ['a', 'b'],
                    deck: 'Japanese',
                    noteType: 'Note',
                }
            )
        );

        expect(values.get('word')).toBe('テスト');
        expect(values.get('definition')).toBe('test');
        expect(values.get('sentence')).toBe('テスト');
        expect(values.get('source')).toBe('source');
        expect(values.get('url')).toBe('https://example.com');
        expect(values.get('track1')).toBe('one');
        expect(values.get('track2')).toBe('two');
        expect(values.get('track3')).toBe('three');
        expect(values.get('tags')).toBe('a, b');
        expect(values.get('subtitle_start_ms')).toBe('1000');
        expect(values.get('subtitle_end_ms')).toBe('2500');
        expect(values.get('subtitle_duration_ms')).toBe('1500');
        expect(values.get('subtitle_display_time')).toBe('00:02');
        expect(values.get('prev_sentence')).toBe('');
        expect(values.get('next_sentence')).toBe('');
        expect(values.get('video_title')).toBe('episode.mkv');
        expect(values.get('card_title')).toBe('episode.srt');
        expect(values.get('deck')).toBe('Japanese');
        expect(values.get('note_type')).toBe('Note');
    });

    it('leaves annotation values empty without tokenization', () => {
        const values = contextValuesFor(fieldContext(card(subtitle('猫', 0, 500)), { word: '猫' }));

        expect(values.get('word_reading')).toBe('');
        expect(values.get('word_frequency')).toBe('');
        expect(values.get('word_status')).toBe('');
        expect(values.get('word_pitch_accent')).toBe('');
        expect(values.get('sentence_furigana')).toBe('');
    });

    it('extracts annotations from the first exact match', () => {
        const cardModel = card(
            subtitle('猫と猫', 0, 500, {
                tokenization: tokenized(
                    token(0, 1, {
                        readings: [{ pos: [0, 1], reading: 'ねこ' }],
                        frequency: 5,
                        status: TokenStatus.UNKNOWN,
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
            pitchAccent: '1',
        });

        expect(annotations(cardModel, '犬')).toEqual({
            reading: '',
            frequency: '',
            status: '',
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
            reading: 'た',
            frequency: '',
            status: 'learning',
            pitchAccent: '',
        });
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

        expect(contextValuesFor(fieldContext(cardModel)).get('sentence_furigana')).toBe(
            '<ruby>日<rt>にほん</rt></ruby><ruby>本<rt>ご</rt></ruby>語を<ruby>読<rt>よ</rt></ruby>む'
        );
    });

    it('uses surrounding subtitles from the card track for prev and next', () => {
        const cardModel = card(subtitle('current', 1000, 2000, { track: 0 }), {
            surroundingSubtitles: [
                subtitle('prev', 100, 900, {
                    track: 0,
                    tokenization: tokenized(token(0, 4, { readings: [{ pos: [0, 4], reading: 'P' }] })),
                }),
                subtitle('wrong track', 100, 950, { track: 1 }),
                subtitle('next', 2100, 2200, { track: 0, tokenization: tokenized(token(0, 4)) }),
                subtitle('wrong track', 2050, 2150, { track: 1 }),
            ],
        });

        const values = contextValuesFor(fieldContext(cardModel));

        expect(values.get('prev_sentence')).toBe('prev');
        expect(values.get('next_sentence')).toBe('next');
        expect(values.get('prev_sentence_furigana')).toBe('<ruby>prev<rt>P</rt></ruby>');
        expect(values.get('next_sentence_furigana')).toBe('next');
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
});
