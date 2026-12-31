import type { CardModel, SubtitleModel, Token, Tokenization } from '@project/common/model';
import { TokenStatus } from '@project/common/settings/settings-dictionary';
import { getContiguousReading, normalizeToken } from '@project/common/util';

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
    readonly deck: string;
    readonly noteType: string;
}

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

export type ContextDependency = ContextValueName | 'surrounding';

export const dependencyValue = (context: ExprContext, dependency: ContextDependency): string =>
    dependency === 'surrounding' ? surroundingFingerprint(context.surroundingWindow) : context[dependency];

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

const wordReading = (subtitleText: string, token: Token | undefined): string =>
    token === undefined ? '' : getContiguousReading(tokenText(subtitleText, token), token);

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

class ContextValueSources {
    private foundToken: Token | undefined | null = null;

    constructor(readonly input: FieldTemplateContext) {}

    get subtitle(): SubtitleModel {
        return this.input.card.subtitle;
    }

    readonly token = (): Token | undefined => {
        if (this.foundToken === null) {
            this.foundToken = findWordToken(this.subtitle.text, this.subtitle.tokenization, this.input.word);
        }

        return this.foundToken;
    };
}

export type ContextValueRequirement = keyof FieldTemplateContext;

export interface ContextValueDefinition {
    readonly compute: (sources: ContextValueSources) => string;
    readonly requirements: readonly ContextValueRequirement[];
    readonly requiresAnnotations?: boolean;
}

export const contextValues = {
    card_word: {
        requirements: ['word'],
        compute: ({ input: { word } }) => word,
    },
    card_definition: {
        requirements: ['definition'],
        compute: ({ input: { definition } }) => definition,
    },
    card_sentence: {
        requirements: ['text'],
        compute: ({ input: { text } }) => text,
    },
    card_source: {
        requirements: ['source'],
        compute: ({ input: { source } }) => source,
    },
    card_url: {
        requirements: ['url'],
        compute: ({ input: { url } }) => url,
    },
    card_track1: {
        requirements: ['track1'],
        compute: ({ input: { track1 } }) => track1,
    },
    card_track2: {
        requirements: ['track2'],
        compute: ({ input: { track2 } }) => track2,
    },
    card_track3: {
        requirements: ['track3'],
        compute: ({ input: { track3 } }) => track3,
    },
    subtitle_start_ms: {
        requirements: ['card'],
        compute: ({ subtitle }) => String(subtitle.start),
    },
    subtitle_end_ms: {
        requirements: ['card'],
        compute: ({ subtitle }) => String(subtitle.end),
    },
    subtitle_duration_ms: {
        requirements: ['card'],
        compute: ({ subtitle }) => String(subtitle.end - subtitle.start),
    },
    subtitle_display_time: {
        requirements: ['card'],
        compute: ({ subtitle }) => subtitle.displayTime ?? '',
    },
    media_file_name: {
        requirements: ['card'],
        compute: ({ input: { card } }) => card.file?.name ?? '',
    },
    anki_deck: {
        requirements: ['deck'],
        compute: ({ input: { deck } }) => deck,
    },
    anki_note_type: {
        requirements: ['noteType'],
        compute: ({ input: { noteType } }) => noteType,
    },
    word_reading: {
        requirements: ['word', 'card'],
        requiresAnnotations: true,
        compute: ({ subtitle, token }) => wordReading(subtitle.text, token()),
    },
    word_frequency: {
        requirements: ['word', 'card'],
        requiresAnnotations: true,
        compute: ({ token }) => wordFrequency(token()),
    },
    word_status: {
        requirements: ['word', 'card'],
        requiresAnnotations: true,
        compute: ({ token }) => wordStatus(token()),
    },
    word_gloss: {
        requirements: ['word', 'card'],
        requiresAnnotations: true,
        compute: ({ token }) => wordGloss(token()),
    },
    word_pitch_accent: {
        requirements: ['word', 'card'],
        requiresAnnotations: true,
        compute: ({ token }) => wordPitchAccent(token()),
    },
    subtitle_furigana: {
        requirements: ['card'],
        requiresAnnotations: true,
        // Token positions come from the cue text, not the edited dialog text.
        compute: ({ subtitle }) => furiganaHtml(subtitle.text, subtitle.tokenization),
    },
} as const satisfies Record<string, ContextValueDefinition>;

export type ContextValueName = keyof typeof contextValues;

/**
 * Values available to a template, resolved lazily. Each field is a memoised
 * getter, so token matching and furigana run only when referenced. The mapped
 * type is derived from `contextValues`, so names and fields cannot drift.
 */
export type ExprContext = { readonly [Name in ContextValueName]: string } & {
    readonly surroundingWindow: SurroundingSubtitles;
    readonly annotationsAvailable?: boolean;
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
    const sources = new ContextValueSources(input);

    const compute = (name: ContextValueName): string => contextValues[name].compute(sources);

    const value = (name: ContextValueName): string => {
        const cached = memo.get(name);

        if (cached !== undefined) return cached;

        const computed = compute(name);
        memo.set(name, computed);

        return computed;
    };

    const context: Record<string, unknown> = {
        surroundingWindow: surrounding,
        annotationsAvailable: subtitle.tokenization !== undefined,
    };

    for (const name of Object.keys(contextValues) as ContextValueName[]) {
        Object.defineProperty(context, name, {
            enumerable: true,
            configurable: true,
            get: () => value(name),
        });
    }

    return context as ExprContext;
}
