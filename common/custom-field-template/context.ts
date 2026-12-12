import type { CardModel, SubtitleModel, Token, Tokenization } from '@project/common/model';
import { TokenStatus } from '@project/common/settings/settings-dictionary';
import { normalizeToken } from '@project/common/util';

export type ExprContextValues = ReadonlyMap<string, string>;

export interface FieldTemplateContext {
    readonly card: CardModel;
    readonly text: string;
    readonly word: string;
    readonly definition: string;
    readonly source: string;
    readonly url: string;
    readonly track1: string;
    readonly track2: string;
    readonly track3: string;
    readonly tags: readonly string[];
    readonly deck: string;
    readonly noteType: string;
}

const annotationValueNames = [
    'word_reading',
    'word_frequency',
    'word_status',
    'word_pitch_accent',
    'sentence_furigana',
    'prev_sentence_furigana',
    'next_sentence_furigana',
] as const;

export const contextValueNames: ReadonlySet<string> = new Set([
    'word',
    'definition',
    'sentence',
    'source',
    'url',
    'track1',
    'track2',
    'track3',
    'tags',
    'subtitle_start_ms',
    'subtitle_end_ms',
    'subtitle_duration_ms',
    'subtitle_display_time',
    'prev_sentence',
    'next_sentence',
    'video_title',
    'card_title',
    'deck',
    'note_type',
    ...annotationValueNames,
]);

/**
 * Subtitles from the same track as the card's own subtitle. A single-track
 * array is trusted as-is; only mixed arrays need filtering.
 */
const surroundingSubtitlesForTrack = (card: CardModel): readonly SubtitleModel[] => {
    const surrounding = card.surroundingSubtitles;

    if (new Set(surrounding.map((subtitle) => subtitle.track)).size <= 1) return surrounding;

    return surrounding.filter((subtitle) => subtitle.track === card.subtitle.track);
};

const previousSurroundingSubtitle = (card: CardModel): SubtitleModel | undefined => {
    const candidates = surroundingSubtitlesForTrack(card);

    for (let i = candidates.length - 1; i >= 0; --i) {
        if (candidates[i].end <= card.subtitle.start) return candidates[i];
    }

    return undefined;
};

const nextSurroundingSubtitle = (card: CardModel): SubtitleModel | undefined => {
    const candidates = surroundingSubtitlesForTrack(card);

    for (const candidate of candidates) {
        if (candidate.start >= card.subtitle.end) return candidate;
    }

    return undefined;
};

const tokenText = (text: string, token: Token): string => text.slice(token.pos[0], token.pos[1]);

const tokenHasLemma = (token: Token, normalizedWord: string): boolean => {
    if (token.lemmasGroupingKey === undefined) return false;

    try {
        const lemmas: unknown = JSON.parse(token.lemmasGroupingKey);

        return (
            Array.isArray(lemmas) &&
            lemmas.some((lemma) => typeof lemma === 'string' && normalizeToken(lemma) === normalizedWord)
        );
    } catch {
        return false;
    }
};

const findWordToken = (text: string, tokenization: Tokenization | undefined, word: string): Token | undefined => {
    if (tokenization === undefined) return undefined;

    const normalizedWord = normalizeToken(word);

    if (normalizedWord === '') return undefined;

    const exactMatch = tokenization.tokens.find((token) => normalizeToken(tokenText(text, token)) === normalizedWord);

    if (exactMatch !== undefined) return exactMatch;

    return tokenization.tokens.find((token) => tokenHasLemma(token, normalizedWord));
};

export function furiganaHtml(text: string, tokenization: Tokenization | undefined): string {
    if (tokenization === undefined) return '';

    let html = '';
    let cursor = 0;

    // Token positions are assumed ordered everywhere else in the app; sorting
    // keeps the cursor from moving backwards if a tokenizer ever emits them out of order.
    const tokens = [...tokenization.tokens].sort((left, right) => left.pos[0] - right.pos[0]);

    for (const token of tokens) {
        const [tokenStart, tokenEnd] = token.pos;
        html += text.slice(cursor, tokenStart);

        if (token.readings.length === 0) {
            html += text.slice(tokenStart, tokenEnd);
        } else {
            let readingCursor = tokenStart;

            for (const { pos, reading } of token.readings) {
                const baseStart = tokenStart + pos[0];
                const baseEnd = tokenStart + pos[1];
                html += text.slice(readingCursor, baseStart);
                html += `<ruby>${text.slice(baseStart, baseEnd)}<rt>${reading}</rt></ruby>`;
                readingCursor = baseEnd;
            }

            html += text.slice(readingCursor, tokenEnd);
        }

        cursor = tokenEnd;
    }

    return html + text.slice(cursor);
}

const wordReading = (token: Token | undefined): string =>
    token === undefined ? '' : token.readings.map((reading) => reading.reading).join('');

const wordFrequency = (token: Token | undefined): string =>
    typeof token?.frequency === 'number' ? String(token.frequency) : '';

const wordStatus = (token: Token | undefined): string => {
    const status = token?.status;

    if (status === undefined || status === null) return '';

    const name: string | undefined = TokenStatus[status];

    return name === undefined ? '' : name.toLowerCase();
};

const wordPitchAccent = (token: Token | undefined): string => {
    const pitchAccent = token?.pitchAccent;

    return typeof pitchAccent === 'number' || typeof pitchAccent === 'string' ? String(pitchAccent) : '';
};

export function contextValuesFor(input: FieldTemplateContext): ExprContextValues {
    const { card } = input;
    const subtitle = card.subtitle;
    const previous = previousSurroundingSubtitle(card);
    const next = nextSurroundingSubtitle(card);
    const token = findWordToken(subtitle.text, subtitle.tokenization, input.word);

    return new Map([
        ['word', input.word],
        ['definition', input.definition],
        ['sentence', input.text],
        ['source', input.source],
        ['url', input.url],
        ['track1', input.track1],
        ['track2', input.track2],
        ['track3', input.track3],
        ['tags', input.tags.join(', ')],
        ['subtitle_start_ms', String(subtitle.start)],
        ['subtitle_end_ms', String(subtitle.end)],
        ['subtitle_duration_ms', String(subtitle.end - subtitle.start)],
        ['subtitle_display_time', subtitle.displayTime ?? ''],
        ['prev_sentence', previous?.text ?? ''],
        ['next_sentence', next?.text ?? ''],
        ['video_title', card.file?.name ?? ''],
        ['card_title', card.subtitleFileName],
        ['deck', input.deck],
        ['note_type', input.noteType],
        ['word_reading', wordReading(token)],
        ['word_frequency', wordFrequency(token)],
        ['word_status', wordStatus(token)],
        ['word_pitch_accent', wordPitchAccent(token)],
        // Token positions refer to the cue's own text, which can differ from the
        // dialog's `text` when surrounding subtitles are included or it was edited.
        ['sentence_furigana', furiganaHtml(subtitle.text, subtitle.tokenization)],
        ['prev_sentence_furigana', furiganaHtml(previous?.text ?? '', previous?.tokenization)],
        ['next_sentence_furigana', furiganaHtml(next?.text ?? '', next?.tokenization)],
    ]);
}
