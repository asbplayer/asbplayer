import type { CardModel, SubtitleModel, Token, Tokenization } from '@project/common/model';
import { TokenStatus } from '@project/common/settings/settings-dictionary';
import { normalizeToken } from '@project/common/util';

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

export const contextValueNames = [
    'word',
    'definition',
    'subtitle',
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
    'media_file_name',
    'subtitle_file_name',
    'deck',
    'note_type',
    'word_reading',
    'word_frequency',
    'word_status',
    'word_gloss',
    'word_pitch_accent',
    'subtitle_furigana',
] as const;

export type ContextValueName = (typeof contextValueNames)[number];

/** Values derived from subtitle token annotations, so they need dictionary tracks. */
export const annotationValueNames: ReadonlySet<string> = new Set([
    'word_reading',
    'word_frequency',
    'word_status',
    'word_gloss',
    'word_pitch_accent',
    'subtitle_furigana',
]);

const contextValueNameSet: ReadonlySet<string> = new Set(contextValueNames);

export const isContextValueName = (name: string): name is ContextValueName => contextValueNameSet.has(name);

/** Values fed by `word`: the word itself and the token annotations matched from it. */
export const wordValueNames: ReadonlySet<ContextValueName> = new Set([
    'word',
    'word_reading',
    'word_frequency',
    'word_status',
    'word_gloss',
    'word_pitch_accent',
]);

export interface SurroundingSubtitles {
    /** Same track as the card's subtitle, in time order. */
    readonly subtitles: readonly SubtitleModel[];
    /** Position of the mined cue in `subtitles`. -1 when absent. */
    readonly cueIndex: number;
}

/** Covers cue index, timing, track, text, and readings. Anything `surrounding_subtitle*` reads must change this. */
export const surroundingFingerprint = ({ subtitles, cueIndex }: SurroundingSubtitles): string =>
    JSON.stringify([
        cueIndex,
        subtitles.map((subtitle) => [
            subtitle.start,
            subtitle.end,
            subtitle.track,
            subtitle.text,
            subtitle.tokenization?.tokens.map((token) => [
                token.pos,
                token.readings.map((reading) => [reading.pos, reading.reading]),
            ]) ?? null,
        ]),
    ]);

/** A context value, or `'surrounding'` for the window `surrounding_subtitle*` reads. `'surrounding'` is not valid template syntax. */
export type ContextDependency = ContextValueName | 'surrounding';

export const dependencyValue = (context: ExprContext, dependency: ContextDependency): string =>
    dependency === 'surrounding' ? surroundingFingerprint(context.surrounding) : context[dependency];

/**
 * Values available to a template, resolved lazily. Each field is a memoised
 * getter, so token matching and furigana run only when referenced. The mapped
 * type is derived from `contextValueNames`, so names and fields cannot drift.
 */
export type ExprContext = { readonly [Name in ContextValueName]: string } & {
    readonly surrounding: SurroundingSubtitles;
};

/**
 * Subtitles from the same track as the card's own subtitle. A single-track
 * array is trusted. Only mixed arrays are filtered.
 */
const surroundingSubtitlesForTrack = (card: CardModel): readonly SubtitleModel[] => {
    const surrounding = card.surroundingSubtitles;

    if (new Set(surrounding.map((subtitle) => subtitle.track)).size <= 1) return surrounding;

    return surrounding.filter((subtitle) => subtitle.track === card.subtitle.track);
};

/**
 * Position of the mined cue inside its surrounding window, so relative offsets
 * can be resolved. Cards restored from history lose object identity, hence the
 * structural fallback.
 */
const cueIndexIn = (surrounding: readonly SubtitleModel[], cue: SubtitleModel): number => {
    const byIdentity = surrounding.indexOf(cue);

    if (byIdentity !== -1) return byIdentity;

    // Restored cues have no identity to match on. Match text first, then times alone.
    const byText = surrounding.findIndex(
        (candidate) =>
            candidate.start === cue.start &&
            candidate.end === cue.end &&
            candidate.track === cue.track &&
            candidate.text === cue.text
    );

    if (byText !== -1) return byText;

    return surrounding.findIndex(
        (candidate) => candidate.start === cue.start && candidate.end === cue.end && candidate.track === cue.track
    );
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

    // Guard against unordered tokens, which would move the cursor backwards.
    const tokens = [...tokenization.tokens].sort((left, right) => left.pos[0] - right.pos[0]);

    for (const token of tokens) {
        const [tokenStart, tokenEnd] = token.pos;
        html += text.slice(cursor, tokenStart);

        if (token.readings.length === 0) {
            html += text.slice(tokenStart, tokenEnd);
        } else {
            let readingCursor = tokenStart;

            // Readings may arrive out of order. Sort them and skip overlaps.
            const readings = [...token.readings].sort((left, right) => left.pos[0] - right.pos[0]);

            for (const { pos, reading } of readings) {
                const baseStart = tokenStart + pos[0];
                const baseEnd = tokenStart + pos[1];

                if (baseStart < readingCursor) continue;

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

const wordGloss = (token: Token | undefined): string => (typeof token?.gloss === 'string' ? token.gloss : '');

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

export function buildExprContext(input: FieldTemplateContext): ExprContext {
    const { card } = input;
    const subtitle = card.subtitle;
    const surroundingSubtitles = surroundingSubtitlesForTrack(card);
    const surrounding: SurroundingSubtitles = {
        subtitles: surroundingSubtitles,
        cueIndex: cueIndexIn(surroundingSubtitles, subtitle),
    };
    const memo = new Map<ContextValueName, string>();
    // null means not resolved yet. A missing token stays undefined.
    let wordToken: Token | undefined | null = null;

    const token = (): Token | undefined => {
        if (wordToken === null) wordToken = findWordToken(subtitle.text, subtitle.tokenization, input.word);

        return wordToken;
    };

    const compute = (name: ContextValueName): string => {
        switch (name) {
            case 'word':
                return input.word;
            case 'definition':
                return input.definition;
            case 'subtitle':
                return input.text;
            case 'source':
                return input.source;
            case 'url':
                return input.url;
            case 'track1':
                return input.track1;
            case 'track2':
                return input.track2;
            case 'track3':
                return input.track3;
            case 'tags':
                return input.tags.join(', ');
            case 'subtitle_start_ms':
                return String(subtitle.start);
            case 'subtitle_end_ms':
                return String(subtitle.end);
            case 'subtitle_duration_ms':
                return String(subtitle.end - subtitle.start);
            case 'subtitle_display_time':
                return subtitle.displayTime ?? '';
            case 'media_file_name':
                return card.file?.name ?? '';
            case 'subtitle_file_name':
                return card.subtitleFileName;
            case 'deck':
                return input.deck;
            case 'note_type':
                return input.noteType;
            case 'word_reading':
                return wordReading(token());
            case 'word_frequency':
                return wordFrequency(token());
            case 'word_status':
                return wordStatus(token());
            case 'word_gloss':
                return wordGloss(token());
            case 'word_pitch_accent':
                return wordPitchAccent(token());
            case 'subtitle_furigana':
                // Token positions refer to the cue's own text, which can differ from
                // the dialog's edited value.
                return furiganaHtml(subtitle.text, subtitle.tokenization);
        }
    };

    const value = (name: ContextValueName): string => {
        const cached = memo.get(name);

        if (cached !== undefined) return cached;

        const computed = compute(name);
        memo.set(name, computed);

        return computed;
    };

    return {
        get word() {
            return value('word');
        },
        get definition() {
            return value('definition');
        },
        get subtitle() {
            return value('subtitle');
        },
        get source() {
            return value('source');
        },
        get url() {
            return value('url');
        },
        get track1() {
            return value('track1');
        },
        get track2() {
            return value('track2');
        },
        get track3() {
            return value('track3');
        },
        get tags() {
            return value('tags');
        },
        get subtitle_start_ms() {
            return value('subtitle_start_ms');
        },
        get subtitle_end_ms() {
            return value('subtitle_end_ms');
        },
        get subtitle_duration_ms() {
            return value('subtitle_duration_ms');
        },
        get subtitle_display_time() {
            return value('subtitle_display_time');
        },
        get media_file_name() {
            return value('media_file_name');
        },
        get subtitle_file_name() {
            return value('subtitle_file_name');
        },
        get deck() {
            return value('deck');
        },
        get note_type() {
            return value('note_type');
        },
        get word_reading() {
            return value('word_reading');
        },
        get word_frequency() {
            return value('word_frequency');
        },
        get word_status() {
            return value('word_status');
        },
        get word_gloss() {
            return value('word_gloss');
        },
        get word_pitch_accent() {
            return value('word_pitch_accent');
        },
        get subtitle_furigana() {
            return value('subtitle_furigana');
        },
        surrounding,
    };
}
