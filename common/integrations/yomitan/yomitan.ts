import { asbError, asbInfo, asbTrace, asbWarn } from '@project/common/util/log';
import {
    AsyncSemaphore,
    fromBatches,
    HAS_LETTER_REGEX,
    inBatches,
    isKanaOnly,
    NEWLINES_REGEX,
    STERM_AND_NEWLINES_REGEX,
} from '@project/common/util';
import type { Fetcher, Progress } from '@project/common';
import { HttpFetcher } from '@project/common/fetcher';
import type { DictionaryTrack } from '@project/common/settings';
import { coerce, lt, gte } from 'semver';

const TOKENIZE_BATCH_SIZE = 100; // 1k can cause 1.5GB memory on Yomitan for subtitles, Anki cards may be larger too
const TERM_ENTRIES_BATCH_SIZE = 10; // 100 is only 10% faster (17s vs 19s for a 23min subtitle)
const BATCH_FAIL_THRESHOLD = 3; // If we fail this many times due to batch size, reduce the batch size permanently.
const TERM_ENTRIES_DEBOUNCE_MS = 10; // Prevents using too much resources
const FREQUENCY_MODE_INFERENCE_GROUP_SIZE = 10;
const FREQUENCY_MODE_INFERENCE_RANK_BASED_MATCHES = 7;

const STRUCTURED_CONTENT_BLOCK_TAGS = new Set([
    'br',
    'details',
    'div',
    'li',
    'ol',
    'summary',
    'table',
    'tbody',
    'td',
    'tfoot',
    'th',
    'thead',
    'tr',
    'ul',
]);
const STRUCTURED_CONTENT_INLINE_BOUNDARY_TAGS = new Set(['a', 'ruby', 'span']);
const YEAR_MONTH_REGEX = /(?<year>20\d{2})(?<month>[01]\d)/;
const LEADING_TOKEN_SEPARATOR_REGEX = /^[\p{P}\s]+/u;
const TRAILING_TOKEN_SEPARATOR_REGEX = /[\p{P}\s]+$/u;

export interface TokenPart {
    text: string;
    reading: string;
}

export interface TokenPartResult extends TokenPart {
    lemma?: string;
    lemmaReading?: string;
    headwords?: TermHeadword[][];
}

export type TokenizedText = readonly (readonly TokenPart[])[];

export interface TermHeadword {
    index: number;
    headwordIndex?: number;
    term: string;
    reading: string;
    sources: TermSource[];
    frequencies?: TermFrequency[];
    pronunciations?: TermPronunciation[];
}

export interface TermSource {
    originalText: string;
    transformedText: string;
    deinflectedText: string;
    matchType: 'exact' | 'prefix' | 'suffix';
    matchSource: 'term' | 'reading' | 'sequence';
    isPrimary: boolean;
}

type FrequencyMode = 'rank-based' | 'occurrence-based';
interface TermFrequency {
    index: number;
    headwordIndex: number;
    dictionary: string;
    dictionaryIndex: number;
    dictionaryAlias: string;
    hasReading: boolean;
    frequencyMode?: FrequencyMode | null;
    frequency: number;
    displayValue: string | null;
    displayValueParsed: boolean;
}

/**
 * number: Mora position of the pitch accent downstep. A value of 0 indicates that the word does not have a downstep (heiban).
 * string: Pitch level of each mora with H representing high and L representing low. For example: HHLL for a 4 mora word. Add an additional pitch level at the end to explicitly define the suffix.
 *   - pattern: /^[HL]+$/
 */
export type PitchAccentPosition = number | string;
interface PitchAccent {
    type: 'pitch-accent';
    positions: PitchAccentPosition;
    nasalPositions: number[];
    devoicePositions: number[];
    tags: object[];
}

interface PhoneticTranscription {
    type: 'phonetic-transcription';
    ipa: string;
    tags: object[];
}

interface TermPronunciation {
    index: number;
    headwordIndex: number;
    dictionary: string;
    dictionaryIndex: number;
    dictionaryAlias: string;
    pronunciations: (PitchAccent | PhoneticTranscription)[];
}

export type TermDefinitionEntry =
    | string
    | { type: 'text'; text: string }
    | ({ type: 'image' } & TermImage)
    | { type: 'structured-content'; content: TermStructuredContent };

export type TermStructuredContent = string | TermStructuredContentNode | TermStructuredContent[];

interface TermStructuredContentNodeBase {
    content?: TermStructuredContent;
    data?: Record<string, string>;
    lang?: string;
}

interface TermStructuredContentStyledNode extends TermStructuredContentNodeBase {
    tag: 'span' | 'div' | 'ol' | 'ul' | 'li' | 'details' | 'summary';
    style?: Record<string, string | number | string[]>;
    title?: string;
    open?: boolean;
}

interface TermImage {
    path: string;
    data?: Record<string, string>;
    width?: number;
    height?: number;
    preferredWidth?: number;
    preferredHeight?: number;
    title?: string;
    alt?: string;
    description?: string;
    pixelated?: boolean;
    imageRendering?: 'auto' | 'pixelated' | 'crisp-edges';
    appearance?: 'auto' | 'monochrome';
    background?: boolean;
    collapsed?: boolean;
    collapsible?: boolean;
}

export type TermStructuredContentNode =
    | ({ tag: 'br'; content?: undefined; lang?: undefined } & Pick<TermStructuredContentNodeBase, 'data'>)
    | ({ tag: 'ruby' | 'rt' | 'rp' | 'table' | 'thead' | 'tbody' | 'tfoot' | 'tr' } & TermStructuredContentNodeBase)
    | ({
          tag: 'td' | 'th';
          colSpan?: number;
          rowSpan?: number;
          style?: Record<string, string | number | string[]>;
      } & TermStructuredContentNodeBase)
    | TermStructuredContentStyledNode
    | ({
          tag: 'img';
          content?: undefined;
          verticalAlign?: 'baseline' | 'sub' | 'super' | 'text-top' | 'text-bottom' | 'middle' | 'top' | 'bottom';
          border?: string;
          borderRadius?: string;
          sizeUnits?: 'px' | 'em';
      } & TermImage)
    | ({ tag: 'a'; href: string } & TermStructuredContentNodeBase);

export interface TermDefinitionTag {
    name: string;
    category: string;
    order: number;
    score: number;
    content: string[];
    dictionaries: string[];
    redundant: boolean;
}

export interface TermDefinition {
    index: number;
    headwordIndices: number[];
    dictionary: string;
    dictionaryIndex: number;
    dictionaryAlias: string;
    id: number;
    score: number;
    frequencyOrder: number;
    sequences: number[];
    isPrimary: boolean;
    tags: TermDefinitionTag[];
    entries: TermDefinitionEntry[];
}

export interface TokenizeResult {
    id: string;
    source: string;
    dictionary: string;
    index: number;
    content: TokenPartResult[][];
}

export const splitTextForTokenization = (text: string) =>
    text
        .split(STERM_AND_NEWLINES_REGEX)
        .map((part) => part.trim())
        .filter((part) => HAS_LETTER_REGEX.test(part));

const splitTokenSeparators = (tokenParts: TokenPartResult[], tokenText: string): TokenPartResult[][] => {
    const leadingSeparators = tokenText.match(LEADING_TOKEN_SEPARATOR_REGEX)?.[0] ?? '';
    if (leadingSeparators.length === tokenText.length) return [tokenParts];

    const trailingSeparators = tokenText.match(TRAILING_TOKEN_SEPARATOR_REGEX)?.[0] ?? '';
    if (!leadingSeparators && !trailingSeparators) return [tokenParts];
    if (!HAS_LETTER_REGEX.test(tokenText)) return [tokenParts];

    const coreStart = leadingSeparators.length;
    const coreEnd = tokenText.length - trailingSeparators.length;
    const coreParts: TokenPartResult[] = [];
    let partStart = 0;
    for (const part of tokenParts) {
        const partEnd = partStart + part.text.length;
        const start = Math.max(coreStart, partStart);
        const end = Math.min(coreEnd, partEnd);
        if (start < end) {
            coreParts.push({
                ...part,
                text: part.text.slice(start - partStart, end - partStart),
            });
        }
        partStart = partEnd;
    }

    return [
        ...Array.from(leadingSeparators, (text) => [{ text, reading: '' }]),
        coreParts,
        ...Array.from(trailingSeparators, (text) => [{ text, reading: '' }]),
    ];
};

export function filterYomitanDictionaries(
    tokenizeResults: TokenizeResult[],
    parser: DictionaryTrack['dictionaryYomitanParser']
): TokenizeResult[] {
    if (parser !== 'mecab') return tokenizeResults;

    const preferenceMap = new Map<string, { year: number; month: number }>();
    const preference = (dictionary: string): { year: number; month: number } => {
        const lower = dictionary.toLowerCase();
        if (preferenceMap.has(lower)) return preferenceMap.get(lower)!;
        let year = 1;
        let month = 0;
        if (lower.includes('unidic')) {
            const match = dictionary.match(YEAR_MONTH_REGEX);
            year = match?.groups?.year ? parseInt(match.groups.year) : 2;
            month = match?.groups?.month ? parseInt(match.groups.month) : 0;
        } else if (lower === 'ipadic-neologd') {
            year = 0;
        }
        preferenceMap.set(lower, { year, month });
        return preferenceMap.get(lower)!;
    };

    const indexDictMap = new Map<number, { res: TokenizeResult; year: number; month: number }>();
    for (const result of tokenizeResults) {
        const current = indexDictMap.get(result.index);
        const preferred = preference(result.dictionary);
        if (
            !current ||
            preferred.year > current.year ||
            (preferred.year === current.year && preferred.month > current.month)
        ) {
            indexDictMap.set(result.index, { res: result, ...preferred });
        }
    }
    const results: TokenizeResult[] = [];
    for (const [index, value] of indexDictMap.entries()) results[index] = value.res;
    return results;
}

export interface TermEntriesResult {
    dictionaryEntries: TermDictionaryEntry[];
    originalTextLength: number;
    index: number;
}

export interface TermDictionaryEntry {
    headwords: TermHeadword[];
    frequencies: TermFrequency[];
    pronunciations: TermPronunciation[];
    definitions: TermDefinition[];
}

const normalizeGloss = (text: string): string => text.replace(/\s+/g, ' ').trim();

const structuredContentText = (content: TermStructuredContent): string => {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map(structuredContentText).join('');

    const { tag } = content;
    if (tag === 'img' || tag === 'rp' || tag === 'rt') return '';
    const text = content.content === undefined ? '' : structuredContentText(content.content);
    return STRUCTURED_CONTENT_BLOCK_TAGS.has(tag) || STRUCTURED_CONTENT_INLINE_BOUNDARY_TAGS.has(tag)
        ? ` ${text} `
        : text;
};

const firstSemanticGloss = (content: TermStructuredContent): string | null => {
    if (typeof content === 'string') return null;
    if (Array.isArray(content)) {
        for (const child of content) {
            const gloss = firstSemanticGloss(child);
            if (gloss) return gloss;
        }
        return null;
    }

    if (content.data?.content === 'glossary') {
        const children =
            content.content === undefined ? [] : Array.isArray(content.content) ? content.content : [content.content];
        const listItems = children.filter(
            (child): child is TermStructuredContentNode =>
                typeof child === 'object' && child !== null && !Array.isArray(child) && child.tag === 'li'
        );
        const candidates = listItems.length > 0 ? listItems : children;
        for (const candidate of candidates) {
            const gloss = normalizeGloss(structuredContentText(candidate));
            if (gloss) return gloss;
        }
        return null;
    }

    return content.content === undefined ? null : firstSemanticGloss(content.content);
};

const imageGloss = (image: TermImage): string | null => {
    for (const text of [image.description, image.alt, image.title]) {
        if (text === undefined) continue;
        const gloss = normalizeGloss(text);
        if (gloss) return gloss;
    }
    return null;
};

const structuredContentImageGloss = (content: TermStructuredContent): string | null => {
    if (typeof content === 'string') return null;
    if (Array.isArray(content)) {
        for (const child of content) {
            const gloss = structuredContentImageGloss(child);
            if (gloss) return gloss;
        }
        return null;
    }
    if (content.tag === 'img') return imageGloss(content);
    return content.content === undefined ? null : structuredContentImageGloss(content.content);
};

const glossFromDefinitionEntry = (entry: TermDefinitionEntry): string | null => {
    if (typeof entry === 'string') {
        const gloss = normalizeGloss(entry);
        return gloss || null;
    }
    switch (entry.type) {
        case 'text': {
            const gloss = normalizeGloss(entry.text);
            return gloss || null;
        }
        case 'image':
            return null;
        case 'structured-content': {
            const semanticGloss = firstSemanticGloss(entry.content);
            if (semanticGloss) return semanticGloss;
            const gloss = normalizeGloss(structuredContentText(entry.content));
            return gloss || null;
        }
    }
};

const imageGlossFromDefinitionEntry = (entry: TermDefinitionEntry): string | null => {
    if (typeof entry === 'string' || entry.type === 'text') return null;
    return entry.type === 'image' ? imageGloss(entry) : structuredContentImageGloss(entry.content);
};

export class Yomitan {
    private readonly dt: DictionaryTrack;
    private readonly fetcher: Fetcher;
    private readonly asyncSemaphore: AsyncSemaphore;
    private readonly tokenizeCache: Map<string, TokenizedText>;
    private readonly lemmatizeCache: Map<string, readonly string[]>;
    private readonly frequencyCache: Map<string, number | null>;
    private readonly glossCache: Map<string, string | null>;
    private readonly pitchAccentCache: Map<string, PitchAccentPosition | null>;
    private readonly frequencyModeInferenceData: Map<string, Map<string, number>>;
    private readonly inferredFrequencyModes: Map<string, FrequencyMode>;
    private readonly lemmaTokenFallback: boolean; // Allow collecting ungrouped segments (no dictionary entry)
    private readonly tokensWereModified?: (token: string) => void;
    private supportsMecab: boolean;
    private supportsMecabLemma: boolean;
    private supportsTokenizeFrequency: boolean;
    private supportsTokenizePronunciations: boolean;
    private supportsTermEntriesBulk: boolean;
    private lastCancelledAt: number;
    private tokenizeBatchSize: number;
    private tokenizeBatchFailCount: number;
    private termEntriesBatchSize: number;
    private termEntriesBatchFailCount: number;

    constructor(
        dictionaryTrack: DictionaryTrack,
        fetcher = new HttpFetcher(),
        options?: { lemmaTokenFallback: boolean; tokensWereModified: (token: string) => void }
    ) {
        this.dt = dictionaryTrack;
        this.fetcher = fetcher;
        this.asyncSemaphore = new AsyncSemaphore({ permits: 1 });
        this.tokenizeCache = new Map();
        this.lemmatizeCache = new Map();
        this.frequencyCache = new Map();
        this.glossCache = new Map();
        this.pitchAccentCache = new Map();
        this.frequencyModeInferenceData = new Map();
        this.inferredFrequencyModes = new Map();
        this.lemmaTokenFallback = options?.lemmaTokenFallback ?? false;
        this.tokensWereModified = options?.tokensWereModified;
        this.supportsMecab = false;
        this.supportsMecabLemma = false;
        this.supportsTokenizeFrequency = false;
        this.supportsTokenizePronunciations = false;
        this.supportsTermEntriesBulk = false;
        this.lastCancelledAt = 0;
        this.tokenizeBatchSize = TOKENIZE_BATCH_SIZE;
        this.tokenizeBatchFailCount = 0;
        this.termEntriesBatchSize = TERM_ENTRIES_BATCH_SIZE;
        this.termEntriesBatchFailCount = 0;
    }

    getSupportsMecab(): boolean {
        return this.supportsMecab;
    }

    getSupportsMecabLemma(): boolean {
        return this.supportsMecabLemma;
    }

    getSupportsTermEntriesBulk(): boolean {
        return this.supportsTermEntriesBulk;
    }

    getSupportsBulkFrequency(): boolean {
        if (this.dt.dictionaryYomitanParser === 'scanning-parser') return this.supportsTokenizeFrequency;
        return this.supportsTermEntriesBulk;
    }

    getSupportsBulkGloss(): boolean {
        if (this.dt.dictionaryYomitanParser === 'scanning-parser') return false;
        return this.supportsTermEntriesBulk;
    }

    getSupportsBulkPitchAccent(): boolean {
        if (this.dt.dictionaryYomitanParser === 'scanning-parser') return this.supportsTokenizePronunciations;
        return this.supportsTermEntriesBulk;
    }

    resetCache() {
        asbTrace('yomitan/cache', 'Resetting Yomitan caches', {
            frequencyCount: this.frequencyCache.size,
            glossCount: this.glossCache.size,
            lemmaCount: this.lemmatizeCache.size,
            pitchAccentCount: this.pitchAccentCache.size,
            tokenizeCount: this.tokenizeCache.size,
        });
        this.tokenizeCache.clear();
        this.lemmatizeCache.clear();
        this.frequencyCache.clear();
        this.glossCache.clear();
        this.pitchAccentCache.clear();
        this.frequencyModeInferenceData.clear();
        this.inferredFrequencyModes.clear();
        this.lastCancelledAt = Date.now();
    }

    async splitAndTokenizeBulk(
        text: string,
        statusUpdates?: (progress: Progress) => Promise<void>,
        yomitanUrl?: string
    ): Promise<TokenizedText> {
        return this.tokenizeBulk(splitTextForTokenization(text), statusUpdates, yomitanUrl);
    }

    async tokenize(text: string, yomitanUrl?: string): Promise<TokenizedText> {
        const cached = this.tokenizeCache.get(text);
        if (cached) return cached;
        const tokens: TokenPart[][] = [];

        if (this.dt.dictionaryYomitanParser === 'mecab' && !this.getSupportsMecab()) {
            throw new Error('Yomitan is not configured to support MeCab');
        }
        const res: TokenizeResult[] = await this._executeAction(
            'tokenize',
            { text, scanLength: this.dt.dictionaryYomitanScanLength, parser: this.dt.dictionaryYomitanParser },
            yomitanUrl
        );
        if (!Array.isArray(res)) throw new Error(`Unexpected Yomitan tokenize response: ${JSON.stringify(res)}`);
        const tokenizeResults = filterYomitanDictionaries(res, this.dt.dictionaryYomitanParser);

        const newlines: { text: string; index: number }[] = [];
        for (const m of text.matchAll(NEWLINES_REGEX)) newlines.push({ text: m[0], index: m.index });

        for (const tokenizeResult of tokenizeResults) this.cacheFromTokenize(tokenizeResult, tokens, newlines);
        this.tokenizeCache.set(text, tokens);
        return tokens;
    }

    /** Whether tokenizing this text needs no more Yomitan requests. */
    hasTokenization(text: string): boolean {
        return this.tokenizeCache.has(text);
    }

    async tokenizeBulk(
        allTexts: string[],
        statusUpdates?: (progress: Progress) => Promise<void>,
        yomitanUrl?: string,
        batchSize = this.tokenizeBatchSize
    ): Promise<TokenizedText> {
        let batchError = false;
        const startedAt = Date.now();
        let cachedTextCount = 0;
        let fetchedTextCount = 0;
        let fetchedBatchCount = 0;
        asbTrace('yomitan/tokenize', 'Starting bulk tokenization request', {
            batchSize,
            parser: this.dt.dictionaryYomitanParser,
            textCount: allTexts.length,
        });
        try {
            const tokens = await fromBatches(
                allTexts,
                async (texts) => {
                    const tokensByText: TokenizedText[] = [];
                    const textsToFetch: string[] = [];
                    const fetchedTextIndices: number[] = [];
                    const newlinesByText: { text: string; index: number }[][] = [];
                    for (const [index, text] of texts.entries()) {
                        const tokensForText = this.tokenizeCache.get(text);
                        if (tokensForText) {
                            cachedTextCount++;
                            tokensByText[index] = tokensForText;
                            continue;
                        }
                        textsToFetch.push(text);
                        fetchedTextIndices.push(index);
                        const newlines: { text: string; index: number }[] = [];
                        for (const m of text.matchAll(NEWLINES_REGEX)) newlines.push({ text: m[0], index: m.index });
                        newlinesByText.push(newlines);
                    }
                    if (!textsToFetch.length) return tokensByText.flat();
                    fetchedBatchCount++;
                    fetchedTextCount += textsToFetch.length;

                    if (this.dt.dictionaryYomitanParser === 'mecab' && !this.getSupportsMecab()) {
                        throw new Error('Yomitan is not configured to support MeCab');
                    }
                    const res: TokenizeResult[] | string = await this._executeAction(
                        'tokenize',
                        {
                            text: textsToFetch,
                            scanLength: this.dt.dictionaryYomitanScanLength,
                            parser: this.dt.dictionaryYomitanParser,
                        },
                        yomitanUrl
                    );
                    if (!Array.isArray(res)) {
                        if (typeof res === 'string' && res.includes('exceed')) batchError = true; // {"message":"Message exceeded maximum allowed size of 64MiB."}
                        throw new Error(`Unexpected Yomitan tokenize response: ${JSON.stringify(res)}`);
                    }
                    const tokenizeResults = filterYomitanDictionaries(res, this.dt.dictionaryYomitanParser);
                    // Yomitan answers every text by index, unless parsing failed, such as when MeCab is unavailable.
                    const answeredIndexes = new Set(tokenizeResults.map((tokenizeResult) => tokenizeResult.index));
                    const missingTextCount = textsToFetch.filter((_, index) => !answeredIndexes.has(index)).length;
                    if (missingTextCount) {
                        throw new Error(
                            `Yomitan returned no tokenization for ${missingTextCount} of ${textsToFetch.length} texts`
                        );
                    }

                    for (const tokenizeResult of tokenizeResults) {
                        const tokensForText: TokenPart[][] = [];
                        this.cacheFromTokenize(tokenizeResult, tokensForText, newlinesByText[tokenizeResult.index]);
                        tokensByText[fetchedTextIndices[tokenizeResult.index]] = tokensForText;
                    }

                    if (this.dt.dictionaryYomitanParser !== 'scanning-parser' && this.supportsTermEntriesBulk) {
                        const termsToFetch = new Set<string>();
                        for (const tokenizeResult of tokenizeResults) {
                            for (const tokenParts of tokenizeResult.content) {
                                const tokenPart = tokenParts[0];
                                if (!tokenPart) continue;
                                const token = tokenParts
                                    .map((p) => p.text)
                                    .join('')
                                    .trim();
                                termsToFetch.add(token);
                            }
                        }
                        await this.termEntriesBulk(
                            Array.from(termsToFetch),
                            { triggerTokensWereModified: false },
                            yomitanUrl
                        );
                    }
                    // Cache only complete results, so a cached text never needs single term lookups.
                    for (const [index, text] of textsToFetch.entries()) {
                        this.tokenizeCache.set(text, tokensByText[fetchedTextIndices[index]]);
                    }

                    return tokensByText.flat();
                },
                { batchSize, statusUpdates }
            );
            asbTrace('yomitan/tokenize', 'Finished bulk tokenization request', {
                cachedTextCount,
                durationMs: Date.now() - startedAt,
                fetchedBatchCount,
                fetchedTextCount,
                tokenCount: tokens.length,
            });
            return tokens;
        } catch (e) {
            asbTrace('yomitan/tokenize', 'Bulk tokenization request failed', {
                batchError,
                batchSize,
                error: e,
                textCount: allTexts.length,
            });
            if (!batchError || batchSize <= 1) throw e;
            ++this.tokenizeBatchFailCount;
            if (this.tokenizeBatchFailCount >= BATCH_FAIL_THRESHOLD) {
                const newDefaultBatchSize = Math.ceil(this.tokenizeBatchSize / 2);
                asbWarn(
                    'yomitan/tokenize',
                    `Yomitan tokenize failed due to batch size too many times, reducing batch size from ${this.tokenizeBatchSize} to ${newDefaultBatchSize}`
                );
                this.tokenizeBatchSize = newDefaultBatchSize;
                this.tokenizeBatchFailCount = 0;
            }
            return this.tokenizeBulk(allTexts, statusUpdates, yomitanUrl, Math.ceil(batchSize / 2));
        }
    }

    private cacheFromTokenize(
        tokenizeResult: TokenizeResult,
        tokensForText: TokenPart[][],
        newlines: { text: string; index: number }[]
    ): void {
        let currIndex = 0;
        for (const originalTokenParts of tokenizeResult.content) {
            const tokenPart = originalTokenParts[0];
            if (!tokenPart) continue;

            const tokenText = originalTokenParts.map((p) => p.text).join('');
            currIndex += tokenText.length;
            while (newlines.length && newlines[0].index < currIndex) {
                const { text } = newlines.shift()!;
                if (tokenText.includes(text)) continue; // scanning-parser includes newlines
                tokensForText.push([{ text, reading: '' }]);
                currIndex += text.length;
            }
            const splitTokenParts =
                this.dt.dictionaryYomitanParser === 'scanning-parser'
                    ? splitTokenSeparators(originalTokenParts, tokenText)
                    : [originalTokenParts];
            for (const tokenParts of splitTokenParts) {
                tokensForText.push(tokenParts.map((p) => ({ text: p.text, reading: p.reading })));
                const currentTokenText =
                    tokenParts === originalTokenParts ? tokenText : tokenParts.map((p) => p.text).join('');
                const token = currentTokenText.trim();
                const tokenPart = tokenParts[0];

                if (!this.lemmatizeCache.has(token)) this.extractLemmaFromMecab(token, tokenPart);

                const headwords = tokenPart.headwords;
                if (headwords) {
                    if (!this.lemmatizeCache.has(token)) this.extractLemmas(token, headwords);
                    if (!this.frequencyCache.has(token)) this.extractFrequencyFromTokenize(token, headwords);
                    if (!this.pitchAccentCache.has(token)) this.extractPitchAccentFromTokenize(token, headwords);
                }
            }
        }
        while (newlines.length) {
            const { text } = newlines.shift()!;
            tokensForText.push([{ text, reading: '' }]);
        }
    }

    verifyTokenizeResult(originalText: string, tokenizeRes: TokenizedText): void {
        const originalTextFromTokenize = tokenizeRes.map((t) => t.map((p) => p.text).join('')).join('');
        if (originalTextFromTokenize === originalText) return;
        throw new Error(
            `Tokenize result does not match the original text:\n${originalText}\n--->\n${originalTextFromTokenize}`
        );
    }

    private extractLemmaFromMecab(token: string, tokenPart: TokenPartResult): void {
        if (!this.getSupportsMecabLemma()) return;
        const lemmas: string[] = [];
        if (tokenPart.lemma?.length) lemmas.push(tokenPart.lemma);
        if (tokenPart.lemmaReading?.length && !lemmas.includes(tokenPart.lemmaReading)) {
            lemmas.push(tokenPart.lemmaReading);
        }
        if (lemmas.length) this.lemmatizeCache.set(token, lemmas);
    }

    /**
     * Extract the minimum frequency for a token in a rank-based frequency dictionary using Yomitan's tokenize API.
     */
    private extractFrequencyFromTokenize(
        token: string,
        tokenizeHeadwords: TermHeadword[][],
        preferTermSource = true
    ): void {
        if (!this.supportsTokenizeFrequency) return;
        let minFrequency: number | null = null;
        for (const headwords of tokenizeHeadwords) {
            for (const headword of headwords) {
                for (const source of headword.sources) {
                    if (source.originalText !== token) continue;
                    if (!source.isPrimary) continue;
                    if (source.matchType !== 'exact') continue;
                    if (source.matchSource !== 'term' && preferTermSource) continue; // Frequency of this exact form, don't promote rare kanji
                    if (!headword.frequencies) continue;
                    for (const f of headword.frequencies) {
                        if (!Number.isFinite(f.frequency) || f.frequency <= 0) continue;
                        if (this.resolveFrequencyMode(token, f) !== 'rank-based') continue;
                        minFrequency = minFrequency === null ? f.frequency : Math.min(minFrequency, f.frequency);
                    }
                    break;
                }
            }
        }
        if (minFrequency === null && preferTermSource) {
            return this.extractFrequencyFromTokenize(token, tokenizeHeadwords, false);
        }
        this.frequencyCache.set(token, minFrequency);
    }

    /**
     * Extract the first pitch accent position for a token using Yomitan's tokenize API.
     */
    private extractPitchAccentFromTokenize(token: string, tokenizeHeadwords: TermHeadword[][]): void {
        if (!this.supportsTokenizePronunciations) return;
        const pitchAccents = new Map<PitchAccentPosition, number>();
        for (const headwords of tokenizeHeadwords) {
            for (const headword of headwords) {
                for (const source of headword.sources) {
                    if (source.originalText !== token) continue;
                    if (!source.isPrimary) continue;
                    if (source.matchType !== 'exact') continue;
                    if (!headword.pronunciations) continue;
                    for (const termPronunciations of headword.pronunciations) {
                        for (const p of termPronunciations.pronunciations) {
                            if (p.type !== 'pitch-accent') continue;
                            pitchAccents.set(p.positions, (pitchAccents.get(p.positions) ?? 0) + 1);
                        }
                    }
                }
            }
        }
        let maxCount = 0;
        let selected: PitchAccentPosition | null = null;
        for (const [position, count] of pitchAccents.entries()) {
            if (count < maxCount) continue;
            if (count > maxCount) {
                maxCount = count;
                selected = position;
                continue; // Prefer the most frequent result
            }
            if (typeof position !== 'string') continue; // Prefer string results
            if (typeof selected === 'string') {
                if (position.length > selected.length) selected = position; // Prefer the longer string result when tied
            } else {
                selected = position; // Prefer the first string result when tied
            }
        }
        this.pitchAccentCache.set(token, selected);
    }

    /**
     * Lemmatize a token using Yomitan's termEntries API. There will likely always be edge cases but it should perform
     * well nearly all of the time. Returns the first term and reading lemmas (e.g. kanji and kana for Japanese). Examples:
     * 過ぎる   ->  過ぎる, すぎる
     * 過ぎます ->  過ぎる, すぎる
     * すぎる   ->  過ぎる, すぎる
     * すぎます ->  過ぎる, すぎる
     */
    private extractLemmas(token: string, entries: TermHeadword[][]): string[] {
        let foundLemma = false; // Only add the first valid lemma
        let lookForKanji = isKanaOnly(token); // Use the first valid kanji form if the token is only Hiragana/Katakana
        const lemmas: string[] = [];
        for (const headwords of entries) {
            for (const headword of headwords) {
                for (const source of headword.sources) {
                    if (source.originalText !== token) continue;
                    if (!source.isPrimary) continue;
                    if (source.matchType !== 'exact') continue;
                    const lemma = source.deinflectedText; // This is either the term or reading, whatever the form of the input is
                    if (lookForKanji && lemma !== headword.term && lemma === headword.reading) {
                        lookForKanji = false;
                        if (!lemmas.includes(headword.term)) lemmas.unshift(headword.term); // e.g. すぎます -> 過ぎる
                    }
                    if (foundLemma) continue;
                    foundLemma = true;
                    if (!lemmas.includes(headword.term)) lemmas.unshift(headword.term);
                    if (!lemmas.includes(headword.reading)) lemmas.push(headword.reading);
                    if (!lemmas.includes(lemma)) lemmas.push(lemma); // Usually redundant but matchSource can be 'sequence' which could be different
                }
            }
        }
        if (!lemmas.length && this.lemmaTokenFallback) lemmas.push(token);
        this.lemmatizeCache.set(token, lemmas);
        return lemmas;
    }

    private cacheEmptyToken(token: string): void {
        this.lemmatizeCache.set(token, []);
        this.frequencyCache.set(token, null);
        this.glossCache.set(token, null);
        this.pitchAccentCache.set(token, null);
    }

    async lemmatize(token: string, yomitanUrl?: string): Promise<readonly string[] | undefined> {
        let lemmas = this.lemmatizeCache.get(token);
        if (lemmas) return lemmas;
        if (!HAS_LETTER_REGEX.test(token)) {
            this.cacheEmptyToken(token);
            return [];
        }
        const now = Date.now();
        const semaphoreId = await this.asyncSemaphore.acquire(1);
        try {
            lemmas = this.lemmatizeCache.get(token);
            if (lemmas) return lemmas;
            if (now < this.lastCancelledAt) return;
            const res: TermEntriesResult = await this._executeAction('termEntries', { term: token }, yomitanUrl);
            if (!Array.isArray(res?.dictionaryEntries)) {
                throw new Error(`Unexpected Yomitan termEntries response: ${JSON.stringify(res)}`);
            }
            const dictionaryEntries: TermDictionaryEntry[] = res.dictionaryEntries;
            if (!this.frequencyCache.has(token)) this.extractFrequency(token, dictionaryEntries);
            if (!this.glossCache.has(token)) this.extractGloss(token, dictionaryEntries);
            if (!this.pitchAccentCache.has(token)) this.extractPitchAccent(token, dictionaryEntries);
            return this.extractLemmas(
                token,
                dictionaryEntries.map((entry) => entry.headwords)
            );
        } finally {
            setTimeout(() => this.asyncSemaphore.release(semaphoreId), TERM_ENTRIES_DEBOUNCE_MS);
        }
    }

    private deferTermEntries(token: string, cache: ReadonlyMap<string, unknown>, yomitanUrl?: string): void {
        const now = Date.now();
        void (async () => {
            const semaphoreId = await this.asyncSemaphore.acquire();
            try {
                if (cache.has(token)) return;
                if (now < this.lastCancelledAt) {
                    this.notifyTokenModified(token);
                    return;
                }
                try {
                    const res: TermEntriesResult = await this._executeAction(
                        'termEntries',
                        { term: token },
                        yomitanUrl
                    );
                    if (!Array.isArray(res?.dictionaryEntries)) {
                        throw new Error(`Unexpected Yomitan termEntries response: ${JSON.stringify(res)}`);
                    }
                    const entries = res.dictionaryEntries;
                    if (!this.frequencyCache.has(token)) this.extractFrequency(token, entries);
                    if (!this.glossCache.has(token)) this.extractGloss(token, entries);
                    if (!this.pitchAccentCache.has(token)) this.extractPitchAccent(token, entries);
                    if (!this.lemmatizeCache.has(token)) {
                        this.extractLemmas(
                            token,
                            entries.map((entry) => entry.headwords)
                        );
                    }
                } catch (error) {
                    this.frequencyCache.delete(token);
                    this.glossCache.delete(token);
                    this.pitchAccentCache.delete(token);
                    this.lemmatizeCache.delete(token);
                    asbError('yomitan/termEntries', `Deferred lookup failed for '${token}':`, error);
                }
                this.notifyTokenModified(token);
            } finally {
                setTimeout(() => this.asyncSemaphore.release(semaphoreId), TERM_ENTRIES_DEBOUNCE_MS);
            }
        })();
    }

    private notifyTokenModified(token: string): void {
        try {
            this.tokensWereModified?.(token);
        } catch (error) {
            asbError('yomitan/termEntries', `Token update notification failed for '${token}':`, error);
        }
    }

    /**
     * Get the minimum frequency for a token in a rank-based frequency dictionary using Yomitan's API.
     * This function will return undefined immediately and asynchronously update the cache if tokensWereModified is provided and the token is not in the cache.
     */
    async frequency(token: string, yomitanUrl?: string): Promise<number | undefined | null> {
        const minFrequency = this.frequencyCache.get(token);
        if (minFrequency !== undefined) return minFrequency;
        if (!HAS_LETTER_REGEX.test(token)) {
            this.cacheEmptyToken(token);
            return null;
        }
        if (this.tokensWereModified) {
            this.deferTermEntries(token, this.frequencyCache, yomitanUrl);
            return; // undefined means the caller should call again after notification
        }

        const now = Date.now();
        const semaphoreId = await this.asyncSemaphore.acquire();
        try {
            const freq = this.frequencyCache.get(token);
            if (freq !== undefined) return freq;
            if (now < this.lastCancelledAt) return;
            const res: TermEntriesResult = await this._executeAction('termEntries', { term: token }, yomitanUrl);
            if (!Array.isArray(res?.dictionaryEntries)) {
                throw new Error(`Unexpected Yomitan termEntries response: ${JSON.stringify(res)}`);
            }
            const dictionaryEntries: TermDictionaryEntry[] = res.dictionaryEntries;
            if (!this.glossCache.has(token)) this.extractGloss(token, dictionaryEntries);
            if (!this.pitchAccentCache.has(token)) this.extractPitchAccent(token, dictionaryEntries);
            if (!this.lemmatizeCache.has(token)) {
                this.extractLemmas(
                    token,
                    dictionaryEntries.map((entry) => entry.headwords)
                );
            }
            return this.extractFrequency(token, dictionaryEntries);
        } finally {
            setTimeout(() => this.asyncSemaphore.release(semaphoreId), TERM_ENTRIES_DEBOUNCE_MS);
        }
    }

    /**
     * Extract the minimum frequency for a token in a rank-based frequency dictionary using Yomitan's termEntries API.
     */
    private extractFrequency(token: string, entries: TermDictionaryEntry[], preferTermSource = true): number | null {
        let minFrequency: number | null = null;
        for (const entry of entries) {
            const matchingHeadwordIndices = new Set<number>();
            for (const [i, headword] of entry.headwords.entries()) {
                for (const source of headword.sources) {
                    if (source.originalText !== token) continue;
                    if (!source.isPrimary) continue;
                    if (source.matchType !== 'exact') continue;
                    if (source.matchSource !== 'term' && preferTermSource) continue; // Frequency of this exact form, don't promote rare kanji
                    matchingHeadwordIndices.add(headword.headwordIndex ?? i); // requires this.supportsTokenizeFrequency otherwise array index is more accurate than headword.index
                    break;
                }
            }
            if (!matchingHeadwordIndices.size) continue;
            for (const f of entry.frequencies) {
                if (!matchingHeadwordIndices.has(f.headwordIndex)) continue;
                if (!Number.isFinite(f.frequency) || f.frequency <= 0) continue;
                if (this.resolveFrequencyMode(token, f) !== 'rank-based') continue;
                minFrequency = minFrequency === null ? f.frequency : Math.min(minFrequency, f.frequency);
            }
        }
        if (minFrequency === null && preferTermSource) return this.extractFrequency(token, entries, false);
        this.frequencyCache.set(token, minFrequency);
        return minFrequency;
    }

    /**
     * Get the first plain-text gloss from the first usable definition for a token.
     */
    async gloss(token: string, yomitanUrl?: string): Promise<string | null | undefined> {
        const cached = this.glossCache.get(token);
        if (cached !== undefined) return cached;
        if (!HAS_LETTER_REGEX.test(token)) {
            this.cacheEmptyToken(token);
            return null;
        }
        if (this.tokensWereModified) {
            this.deferTermEntries(token, this.glossCache, yomitanUrl);
            return; // undefined means the caller should call again after notification
        }

        const now = Date.now();
        const semaphoreId = await this.asyncSemaphore.acquire();
        try {
            const cached = this.glossCache.get(token);
            if (cached !== undefined) return cached;
            if (now < this.lastCancelledAt) return;
            const res: TermEntriesResult = await this._executeAction('termEntries', { term: token }, yomitanUrl);
            if (!Array.isArray(res?.dictionaryEntries)) {
                throw new Error(`Unexpected Yomitan termEntries response: ${JSON.stringify(res)}`);
            }
            const dictionaryEntries: TermDictionaryEntry[] = res.dictionaryEntries;
            if (!this.frequencyCache.has(token)) this.extractFrequency(token, dictionaryEntries);
            if (!this.pitchAccentCache.has(token)) this.extractPitchAccent(token, dictionaryEntries);
            if (!this.lemmatizeCache.has(token)) {
                this.extractLemmas(
                    token,
                    dictionaryEntries.map((entry) => entry.headwords)
                );
            }
            return this.extractGloss(token, dictionaryEntries);
        } finally {
            setTimeout(() => this.asyncSemaphore.release(semaphoreId), TERM_ENTRIES_DEBOUNCE_MS);
        }
    }

    private extractGloss(token: string, entries: TermDictionaryEntry[]): string | null {
        const candidates: TermDefinition[] = [];
        let selectedHeadword: TermHeadword | undefined;
        for (const entry of entries) {
            const matchingHeadwordIndices = new Set<number>();
            for (const [i, headword] of entry.headwords.entries()) {
                for (const source of headword.sources) {
                    if (source.originalText !== token) continue;
                    if (!source.isPrimary) continue;
                    if (source.matchType !== 'exact') continue;
                    selectedHeadword ??= headword;
                    if (headword.term !== selectedHeadword.term || headword.reading !== selectedHeadword.reading) {
                        continue;
                    }
                    matchingHeadwordIndices.add(headword.headwordIndex ?? i); // requires this.supportsTokenizeFrequency otherwise array index is more accurate than headword.index
                    break;
                }
            }
            if (!matchingHeadwordIndices.size) continue;
            for (const definition of entry.definitions) {
                if (!definition.headwordIndices.some((i) => matchingHeadwordIndices.has(i))) continue;
                candidates.push(definition);
            }
        }

        candidates.sort((a, b) => a.dictionaryIndex - b.dictionaryIndex);
        for (const definition of candidates) {
            for (const definitionEntry of definition.entries) {
                const entry = glossFromDefinitionEntry(definitionEntry);
                if (!entry) continue;
                this.glossCache.set(token, entry);
                return entry;
            }
        }

        for (const definition of candidates) {
            for (const definitionEntry of definition.entries) {
                const entry = imageGlossFromDefinitionEntry(definitionEntry);
                if (!entry) continue;
                this.glossCache.set(token, entry);
                return entry;
            }
        }

        this.glossCache.set(token, null);
        return null;
    }

    /**
     * Extract the first pitch accent position for a token using Yomitan's termEntries API.
     * This function will return undefined immediately and asynchronously update the cache if tokensWereModified is provided and the token is not in the cache.
     */
    async pitchAccent(token: string, yomitanUrl?: string): Promise<PitchAccentPosition | undefined | null> {
        const positions = this.pitchAccentCache.get(token);
        if (positions !== undefined) return positions;
        if (!HAS_LETTER_REGEX.test(token)) {
            this.cacheEmptyToken(token);
            return null;
        }
        if (this.tokensWereModified) {
            this.deferTermEntries(token, this.pitchAccentCache, yomitanUrl);
            return; // undefined means the caller should call again after notification
        }

        const now = Date.now();
        const semaphoreId = await this.asyncSemaphore.acquire();
        try {
            const positions = this.pitchAccentCache.get(token);
            if (positions !== undefined) return positions;
            if (now < this.lastCancelledAt) return;
            const res: TermEntriesResult = await this._executeAction('termEntries', { term: token }, yomitanUrl);
            if (!Array.isArray(res?.dictionaryEntries)) {
                throw new Error(`Unexpected Yomitan termEntries response: ${JSON.stringify(res)}`);
            }
            const dictionaryEntries: TermDictionaryEntry[] = res.dictionaryEntries;
            if (!this.frequencyCache.has(token)) this.extractFrequency(token, dictionaryEntries);
            if (!this.glossCache.has(token)) this.extractGloss(token, dictionaryEntries);
            if (!this.lemmatizeCache.has(token)) {
                this.extractLemmas(
                    token,
                    dictionaryEntries.map((entry) => entry.headwords)
                );
            }
            return this.extractPitchAccent(token, dictionaryEntries);
        } finally {
            setTimeout(() => this.asyncSemaphore.release(semaphoreId), TERM_ENTRIES_DEBOUNCE_MS);
        }
    }

    /**
     * Extract the first pitch accent position for a token using Yomitan's termEntries API.
     */
    private extractPitchAccent(token: string, entries: TermDictionaryEntry[]): PitchAccentPosition | null {
        const pitchAccents = new Map<PitchAccentPosition, number>();
        for (const entry of entries) {
            const matchingHeadwordIndices = new Set<number>();
            for (const [i, headword] of entry.headwords.entries()) {
                for (const source of headword.sources) {
                    if (source.originalText !== token) continue;
                    if (!source.isPrimary) continue;
                    if (source.matchType !== 'exact') continue;
                    matchingHeadwordIndices.add(headword.headwordIndex ?? i); // requires this.supportsTokenizeFrequency otherwise array index is more accurate than headword.index
                    break;
                }
            }
            if (!matchingHeadwordIndices.size) continue;
            for (const termPronunciations of entry.pronunciations) {
                if (!matchingHeadwordIndices.has(termPronunciations.headwordIndex)) continue;
                for (const p of termPronunciations.pronunciations) {
                    if (p.type !== 'pitch-accent') continue;
                    pitchAccents.set(p.positions, (pitchAccents.get(p.positions) ?? 0) + 1);
                }
            }
        }
        let maxCount = 0;
        let selected: PitchAccentPosition | null = null;
        for (const [position, count] of pitchAccents.entries()) {
            if (count < maxCount) continue;
            if (count > maxCount) {
                maxCount = count;
                selected = position;
                continue; // Prefer the most frequent result
            }
            if (typeof position !== 'string') continue; // Prefer string results
            if (typeof selected === 'string') {
                if (position.length > selected.length) selected = position; // Prefer the longer string result when tied
            } else {
                selected = position; // Prefer the first string result when tied
            }
        }
        this.pitchAccentCache.set(token, selected);
        return selected;
    }

    async termEntriesBulk(
        tokens: string[],
        options: { triggerTokensWereModified: boolean },
        yomitanUrl?: string,
        batchSize = this.termEntriesBatchSize
    ): Promise<void> {
        let batchError = false;
        const startedAt = Date.now();
        let resolvedGlossCount = 0;
        let missingGlossCount = 0;
        asbTrace('yomitan/termEntries', 'Starting bulk term entry request', {
            batchSize,
            tokenCount: tokens.length,
            triggerTokensWereModified: options.triggerTokensWereModified,
        });
        try {
            const tokensToFetch = new Set<string>();
            for (const token of tokens) {
                if (
                    this.lemmatizeCache.has(token) &&
                    this.frequencyCache.has(token) &&
                    this.glossCache.has(token) &&
                    this.pitchAccentCache.has(token)
                ) {
                    continue;
                }
                if (!HAS_LETTER_REGEX.test(token)) {
                    this.cacheEmptyToken(token);
                    if (options.triggerTokensWereModified) this.tokensWereModified?.(token);
                    continue;
                }
                tokensToFetch.add(token);
            }
            if (!tokensToFetch.size) {
                asbTrace('yomitan/termEntries', 'Skipping bulk term entry request because all tokens are cached');
                return;
            }

            const now = Date.now();
            const semaphoreId = await this.asyncSemaphore.acquire(2);
            try {
                if (now < this.lastCancelledAt) return;
                for (const token of tokensToFetch) {
                    if (
                        this.lemmatizeCache.has(token) &&
                        this.frequencyCache.has(token) &&
                        this.glossCache.has(token) &&
                        this.pitchAccentCache.has(token)
                    ) {
                        tokensToFetch.delete(token);
                    }
                }
                if (!tokensToFetch.size) {
                    asbTrace('yomitan/termEntries', 'Skipping bulk term entry request after cache recheck');
                    return;
                }

                await inBatches(
                    Array.from(tokensToFetch),
                    async (terms) => {
                        const res: TermEntriesResult | string = await this._executeAction(
                            'termEntries',
                            { term: terms },
                            yomitanUrl
                        );
                        if (!Array.isArray(res)) {
                            if (typeof res === 'string' && res.includes('exceed')) batchError = true; // {"message":"Message exceeded maximum allowed size of 64MiB."}
                            throw new Error(`Unexpected Yomitan termEntries response: ${JSON.stringify(res)}`);
                        }
                        const dictionaryEntries: TermDictionaryEntry[][] = [];
                        for (const result of res) dictionaryEntries[result.index] = result.dictionaryEntries;
                        for (const [index, token] of terms.entries()) {
                            const entries = dictionaryEntries[index];
                            let modified = false;
                            if (!this.lemmatizeCache.has(token)) {
                                this.extractLemmas(
                                    token,
                                    entries.map((entry) => entry.headwords)
                                );
                                modified = true;
                            }
                            if (!this.frequencyCache.has(token)) {
                                this.extractFrequency(token, entries);
                                modified = true;
                            }
                            if (!this.glossCache.has(token)) {
                                if (this.extractGloss(token, entries) === null) missingGlossCount++;
                                else resolvedGlossCount++;
                                modified = true;
                            }
                            if (!this.pitchAccentCache.has(token)) {
                                this.extractPitchAccent(token, entries);
                                modified = true;
                            }
                            if (modified && options.triggerTokensWereModified) this.tokensWereModified?.(token);
                        }
                    },
                    { batchSize }
                );
            } finally {
                this.asyncSemaphore.release(semaphoreId);
            }
            asbTrace('yomitan/termEntries', 'Finished bulk term entry request', {
                durationMs: Date.now() - startedAt,
                tokenCount: tokens.length,
                fetchedTokenCount: tokensToFetch.size,
                resolvedGlossCount,
                missingGlossCount,
            });
        } catch (e) {
            asbTrace('yomitan/termEntries', 'Bulk term entry request failed', {
                batchError,
                batchSize,
                error: e,
                tokenCount: tokens.length,
            });
            if (!batchError || batchSize <= 1) throw e;
            ++this.termEntriesBatchFailCount;
            if (this.termEntriesBatchFailCount >= BATCH_FAIL_THRESHOLD) {
                const newDefaultBatchSize = Math.ceil(this.termEntriesBatchSize / 2);
                asbWarn(
                    'yomitan/termEntries',
                    `Yomitan termEntries failed due to batch size too many times, reducing batch size from ${this.termEntriesBatchSize} to ${newDefaultBatchSize}`
                );
                this.termEntriesBatchSize = newDefaultBatchSize;
                this.termEntriesBatchFailCount = 0;
            }
            return this.termEntriesBulk(tokens, options, yomitanUrl, Math.ceil(batchSize / 2));
        }
    }

    private resolveFrequencyMode(token: string, f: TermFrequency): FrequencyMode | undefined {
        if (f.frequencyMode) return f.frequencyMode;

        let frequencies = this.frequencyModeInferenceData.get(f.dictionary);
        if (!frequencies) {
            frequencies = new Map();
            this.frequencyModeInferenceData.set(f.dictionary, frequencies);
        }
        const existingFrequency = frequencies.get(token);
        if (existingFrequency === undefined || f.frequency < existingFrequency) frequencies.set(token, f.frequency);
        return this.inferredFrequencyModes.get(f.dictionary);
    }

    inferFrequencyModesFromTokenOccurrences(tokenOccurrencesByIndex: Map<number, Map<string, number>>): void {
        const occurrencesByToken = new Map<string, number>();
        for (const tokenOccurrences of tokenOccurrencesByIndex.values()) {
            for (const [token, occurrences] of tokenOccurrences.entries()) {
                occurrencesByToken.set(token, (occurrencesByToken.get(token) ?? 0) + occurrences);
            }
        }
        for (const [dictionary, frequencies] of this.frequencyModeInferenceData.entries()) {
            const records: { token: string; frequency: number; occurrences: number }[] = [];
            for (const [token, frequency] of frequencies.entries()) {
                const occurrences = occurrencesByToken.get(token);
                if (occurrences === undefined) continue;
                records.push({ token, frequency, occurrences });
            }
            if (records.length < FREQUENCY_MODE_INFERENCE_GROUP_SIZE * 2) continue;
            const previousFrequencyMode = this.inferredFrequencyModes.get(dictionary);

            const recordsByOccurrences = [...records].sort(
                (left, right) => right.occurrences - left.occurrences || left.frequency - right.frequency
            );
            const mostOccurringWords = recordsByOccurrences.slice(0, FREQUENCY_MODE_INFERENCE_GROUP_SIZE);
            const leastOccurringWords = recordsByOccurrences.slice(-FREQUENCY_MODE_INFERENCE_GROUP_SIZE);
            let rankBasedMatches = 0;
            for (let i = 0; i < FREQUENCY_MODE_INFERENCE_GROUP_SIZE; i++) {
                if (mostOccurringWords[i].frequency < leastOccurringWords[i].frequency) ++rankBasedMatches;
            }
            const frequencyMode =
                rankBasedMatches >= FREQUENCY_MODE_INFERENCE_RANK_BASED_MATCHES ? 'rank-based' : 'occurrence-based';

            if (previousFrequencyMode === frequencyMode) continue;
            asbInfo(
                'yomitan/frequency',
                `Inferred '${frequencyMode}' for the '${dictionary}' frequency dictionary (previously ${previousFrequencyMode}) based on:`,
                {
                    mostOccurringWords,
                    leastOccurringWords,
                }
            );

            this.inferredFrequencyModes.set(dictionary, frequencyMode);
            if (frequencyMode === 'rank-based') {
                for (const [token, frequency] of frequencies.entries()) {
                    const cachedFrequency = this.frequencyCache.get(token);
                    this.frequencyCache.set(
                        token,
                        cachedFrequency === undefined || cachedFrequency === null
                            ? frequency
                            : Math.min(cachedFrequency, frequency)
                    );
                    this.tokensWereModified?.(token);
                }
            } else if (previousFrequencyMode === 'rank-based') {
                for (const token of frequencies.keys()) {
                    this.frequencyCache.delete(token);
                    this.tokensWereModified?.(token);
                }
            }
        }
    }

    async version(yomitanUrl?: string) {
        const startedAt = Date.now();
        const version: string = (await this._executeAction('yomitanVersion', {}, yomitanUrl)).version;
        if (version === '0.0.0.0') {
            if (this.dt.dictionaryYomitanParser === 'mecab') {
                await this.verifyMecabSupport(yomitanUrl);
            } else {
                this.supportsMecab = false;
                this.supportsMecabLemma = false;
            }
            this.supportsTokenizeFrequency = true;
            this.supportsTermEntriesBulk = true;
            this.supportsTokenizePronunciations = true;
            asbTrace('yomitan/version', 'Detected Yomitan capabilities', {
                durationMs: Date.now() - startedAt,
                supportsMecab: this.supportsMecab,
                supportsMecabLemma: this.supportsMecabLemma,
                supportsTermEntriesBulk: this.supportsTermEntriesBulk,
                supportsTokenizeFrequency: this.supportsTokenizeFrequency,
                supportsTokenizePronunciations: this.supportsTokenizePronunciations,
                version,
            });
            return version;
        }
        const semver = coerce(version)?.version;
        if (!semver || lt(semver, '25.12.16')) {
            throw new Error(`Minimum Yomitan version is 25.12.16.0, found ${version}`);
        }
        if (this.dt.dictionaryYomitanParser === 'mecab' && gte(semver, '26.3.9')) {
            await this.verifyMecabSupport(yomitanUrl);
        } else {
            this.supportsMecab = false;
            this.supportsMecabLemma = false;
        }
        if (gte(semver, '26.4.6')) {
            this.supportsTokenizeFrequency = true;
            this.supportsTermEntriesBulk = true;
        } else {
            this.supportsTokenizeFrequency = false;
            this.supportsTermEntriesBulk = false;
        }
        if (gte(semver, '26.7.21')) {
            this.supportsTokenizePronunciations = true;
        } else {
            this.supportsTokenizePronunciations = false;
        }
        asbTrace('yomitan/version', 'Detected Yomitan capabilities', {
            durationMs: Date.now() - startedAt,
            supportsMecab: this.supportsMecab,
            supportsMecabLemma: this.supportsMecabLemma,
            supportsTermEntriesBulk: this.supportsTermEntriesBulk,
            supportsTokenizeFrequency: this.supportsTokenizeFrequency,
            supportsTokenizePronunciations: this.supportsTokenizePronunciations,
            version,
        });
        return version;
    }

    private async verifyMecabSupport(yomitanUrl?: string) {
        const text = '思い出せなくなった';
        try {
            const tokenizeResults = filterYomitanDictionaries(
                await this._executeAction(
                    'tokenize',
                    {
                        text,
                        scanLength: this.dt.dictionaryYomitanScanLength,
                        parser: 'mecab',
                    },
                    yomitanUrl
                ),
                'mecab'
            );
            if (tokenizeResults[0].source !== 'mecab') {
                asbError(
                    'yomitan/mecab',
                    `Yomitan did not return MeCab results as expected for '${text}': ${JSON.stringify(tokenizeResults)}`
                );
                this.supportsMecab = false;
                this.supportsMecabLemma = false;
                return;
            }
            const tokenParts = tokenizeResults[0].content[0];
            if (tokenParts.map((p) => p.text).join('') !== '思い出せなく') {
                asbError(
                    'yomitan/mecab',
                    `Yomitan MeCab tokenization unexpected for '${text}': ${JSON.stringify(tokenizeResults)}`
                );
                this.supportsMecab = false;
                this.supportsMecabLemma = false;
                return;
            }
            this.supportsMecab = true;
            if (tokenParts[0].lemma !== '思い出す' || tokenParts[0].lemmaReading !== 'おもいだす') {
                asbError(
                    'yomitan/mecab',
                    `Yomitan MeCab lemma unexpected for '${text}': ${JSON.stringify(tokenizeResults)}`
                );
                this.supportsMecabLemma = false;
                return;
            }
            this.supportsMecabLemma = true;
        } catch (e) {
            asbError('yomitan/mecab', `Yomitan MeCab support check failed for '${text}':`, e);
            this.supportsMecab = false;
            this.supportsMecabLemma = false;
        }
    }

    private async _executeAction(path: string, body: object, yomitanUrl?: string) {
        const json = await this.fetcher.fetch(`${yomitanUrl ?? this.dt.dictionaryYomitanUrl}/${path}`, body);
        if (!json || json === '{}') throw new Error(`Yomitan API error for ${path}: ${json}`);
        return json;
    }
}
