import type { TokenState, DictionaryTrack } from '@project/common/settings';
import {
    DictionaryTokenSource,
    dictionaryTokenSourcePriority,
    externalWordSourcePriority,
    isExternalWordSource,
    TokenMatchStrategy,
    TokenStatus,
    isWordSource,
    TokenMatchStrategyPriority,
} from '@project/common/settings';
import type { TokenStatusInfo } from '@project/common/dictionary-db';
import { asbTrace } from '@project/common/util/log';
import { isKanaOnly, normalizeToken } from '@project/common/util';
import { getTokenStatus, dedupeTokenStatusInfos } from '@project/common/dictionary-db/token-status';
import type { TrackState } from '@project/common/annotations/track-state';

/**
 * The processed data from the db.
 */
interface TokenStatusResult {
    status: TokenStatus;
    source: DictionaryTokenSource;
    normalizedToken?: string; // For ANY_FORM_COLLECTED to prefer exact, then lemma, then any form.
    externalCandidateStatuses?: TokenStatusInfo[];
}

/**
 * The final status after applying strategies.
 */
interface ResolvedTokenStatusResult {
    status: TokenStatus;
    source?: DictionaryTokenSource;
    externalCandidateStatuses?: TokenStatusInfo[];
}

/**
 * Contains the tokens from the db depending on strategy configured.
 */
export class TokenCollectionBase<T = TokenStatusResult | TokenStatusResult[]> {
    protected readonly collection: Map<string, T>;
    protected readonly dt: DictionaryTrack;
    protected readonly updateTokenStates: (normalizedToken: string, states: TokenState[]) => void;
    readonly enabled: boolean;
    readonly wordEnabled: boolean;
    readonly sentenceEnabled: boolean;

    constructor(
        classType:
            | TokenMatchStrategy.EXACT_FORM_COLLECTED
            | TokenMatchStrategy.LEMMA_FORM_COLLECTED
            | TokenMatchStrategy.ANY_FORM_COLLECTED,
        dt: DictionaryTrack,
        updateTokenStates: (normalizedToken: string, states: TokenState[]) => void
    ) {
        this.collection = new Map();
        this.dt = dt;
        this.updateTokenStates = updateTokenStates;
        switch (classType) {
            case TokenMatchStrategy.EXACT_FORM_COLLECTED:
                this.wordEnabled =
                    dt.dictionaryTokenMatchStrategy === TokenMatchStrategy.EXACT_FORM_COLLECTED ||
                    dt.dictionaryTokenMatchStrategy === TokenMatchStrategy.LEMMA_OR_EXACT_FORM_COLLECTED;
                this.sentenceEnabled =
                    dt.dictionaryAnkiSentenceTokenMatchStrategy === TokenMatchStrategy.EXACT_FORM_COLLECTED ||
                    dt.dictionaryAnkiSentenceTokenMatchStrategy === TokenMatchStrategy.LEMMA_OR_EXACT_FORM_COLLECTED;
                break;
            case TokenMatchStrategy.LEMMA_FORM_COLLECTED:
                this.wordEnabled =
                    dt.dictionaryTokenMatchStrategy === TokenMatchStrategy.LEMMA_FORM_COLLECTED ||
                    dt.dictionaryTokenMatchStrategy === TokenMatchStrategy.LEMMA_OR_EXACT_FORM_COLLECTED;
                this.sentenceEnabled =
                    dt.dictionaryAnkiSentenceTokenMatchStrategy === TokenMatchStrategy.LEMMA_FORM_COLLECTED ||
                    dt.dictionaryAnkiSentenceTokenMatchStrategy === TokenMatchStrategy.LEMMA_OR_EXACT_FORM_COLLECTED;
                break;
            case TokenMatchStrategy.ANY_FORM_COLLECTED:
                this.wordEnabled = dt.dictionaryTokenMatchStrategy === TokenMatchStrategy.ANY_FORM_COLLECTED;
                this.sentenceEnabled =
                    dt.dictionaryAnkiSentenceTokenMatchStrategy === TokenMatchStrategy.ANY_FORM_COLLECTED;
                break;
            default:
                throw new Error(`Unsupported TokenMatchStrategy: ${classType}`);
        }
        this.enabled = this.wordEnabled || this.sentenceEnabled;
    }

    get(normalizedKey: string): T | undefined {
        return this.collection.get(normalizedKey);
    }

    delete(normalizedKey: string): boolean {
        return this.collection.delete(normalizedKey);
    }

    /**
     * Adds a token or lemma to look up in this collection's next query, unless its results are already loaded.
     * `queryMap` groups the spellings to send by their normalized form.
     */
    addQuery(queryMap: Map<string, string[]>, key: string): void {
        TokenCollectionBase.addQueryUnlessLoaded(queryMap, key, this.collection);
    }

    /** A key counts as loaded once a result is stored under it, so keys without records are queried again. */
    protected static addQueryUnlessLoaded(
        queryMap: Map<string, string[]>,
        key: string,
        loaded: ReadonlyMap<string, unknown>
    ): void {
        const normalizedKey = normalizeToken(key);
        const queries = queryMap.get(normalizedKey);
        if (queries) {
            if (!queries.includes(key)) queries.push(key); // Send all original forms for backwards compatibility with older extension db lookups
            return;
        }
        if (!loaded.has(normalizedKey)) queryMap.set(normalizedKey, [key]);
    }

    /** The spellings to send to the dictionary for the queries in `queryMap`. */
    getAllQueries(queryMap: Map<string, string[]>): string[] {
        return Array.from(queryMap.values()).flat();
    }

    updateDictionaryTrack(dt: DictionaryTrack) {
        (this.dt as any) = dt;
    }

    protected tokenStatusResult(
        statuses: TokenStatusInfo[],
        source: DictionaryTokenSource,
        externalCandidateStatuses?: TokenStatusInfo[],
        normalizedToken?: string
    ): TokenStatusResult {
        const candidateStatuses = externalCandidateStatuses ?? statuses;
        return {
            status: getTokenStatus(statuses, this.dt.dictionaryAnkiTreatSuspended),
            source,
            normalizedToken,
            externalCandidateStatuses: candidateStatuses.length ? candidateStatuses : undefined,
        };
    }

    private compareTokenStatusResults(left: TokenStatusResult, right: TokenStatusResult): number {
        const sourcePriority = dictionaryTokenSourcePriority(left.source) - dictionaryTokenSourcePriority(right.source);
        if (sourcePriority !== 0) return sourcePriority;
        const statusPriority = left.status - right.status;
        if (statusPriority !== 0) return statusPriority;
        if (isExternalWordSource(left.source) && isExternalWordSource(right.source)) {
            return externalWordSourcePriority(left.source) - externalWordSourcePriority(right.source);
        }
        return 0;
    }

    protected mergeTokenStatusResults(left: TokenStatusResult, right: TokenStatusResult): TokenStatusResult {
        return {
            ...(this.compareTokenStatusResults(left, right) >= 0 ? left : right),
            externalCandidateStatuses: dedupeTokenStatusInfos([
                ...(left.externalCandidateStatuses ?? []),
                ...(right.externalCandidateStatuses ?? []),
            ]),
        };
    }

    static resolveTokenStatusResults(
        tokenStatusResults: TokenStatusResult[],
        cmp: (tokenStatuses: TokenStatus[]) => TokenStatus = (tokenStatuses) => Math.max(...tokenStatuses)
    ): ResolvedTokenStatusResult {
        const status = cmp(tokenStatusResults.map((result) => result.status));
        const selectedResult = tokenStatusResults.find((result) => result.status === status)!;
        return {
            status: selectedResult.status,
            source: selectedResult.source,
            externalCandidateStatuses: dedupeTokenStatusInfos(
                tokenStatusResults.flatMap((result) => result.externalCandidateStatuses ?? [])
            ),
        };
    }
}

export class TokenCollection extends TokenCollectionBase<TokenStatusResult> {
    /**
     * Stores the status of the records found for `key`, the token or lemma that was looked up. Results for the same
     * key merge, keeping the higher priority source. A local record whose status is Uncollected only contributes its
     * states, so it doesn't count as collected.
     */
    add(
        statuses: TokenStatusInfo[],
        source: DictionaryTokenSource,
        externalCandidateStatuses: TokenStatusInfo[] | undefined,
        key: string,
        states: TokenState[]
    ): void {
        const normalizedKey = normalizeToken(key);
        this.updateTokenStates(normalizedKey, states);
        if (source === DictionaryTokenSource.LOCAL && statuses.every((s) => s.status === TokenStatus.UNCOLLECTED)) {
            return;
        }
        const statusResult = this.tokenStatusResult(statuses, source, externalCandidateStatuses);
        const existing = this.collection.get(normalizedKey);
        this.collection.set(
            normalizedKey,
            existing ? super.mergeTokenStatusResults(existing, statusResult) : statusResult
        );
    }

    private resolve(
        normalizedTokens: readonly string[],
        sourceMatches: (source: DictionaryTokenSource) => boolean
    ): TokenStatusResult[] {
        const statusResults: TokenStatusResult[] = [];
        for (const normalizedToken of normalizedTokens) {
            const statusResult = this.collection.get(normalizedToken);
            if (statusResult && sourceMatches(statusResult.source)) statusResults.push(statusResult);
        }
        return statusResults;
    }

    resolveForWord(normalizedTokens: readonly string[]): TokenStatusResult[] {
        if (!this.wordEnabled) return [];
        return this.resolve(normalizedTokens, (source) => isWordSource(source));
    }

    resolveForSentence(normalizedTokens: readonly string[]): TokenStatusResult[] {
        if (!this.sentenceEnabled) return [];
        return this.resolve(normalizedTokens, (source) => !isWordSource(source));
    }
}

export class TokenCollectionArray extends TokenCollectionBase<TokenStatusResult[]> {
    /**
     * Records of tokens that are their own lemma because their lemmas were all filtered out (see
     * TrackState.lemmasForScript), found by their token since the lemmas they were stored with can't match.
     * e.g. 由 is stored with ユ and ゆ.
     */
    private readonly statusResultByToken = new Map<string, TokenStatusResult>();

    override delete(normalizedKey: string): boolean {
        const deletedToken = this.statusResultByToken.delete(normalizedKey);
        return super.delete(normalizedKey) || deletedToken;
    }

    /**
     * Adds a token that is its own lemma to look up by its token in the next query, unless its results are already
     * loaded. See addQuery for `queryMap`.
     */
    addTokenQuery(queryMap: Map<string, string[]>, token: string): void {
        TokenCollectionBase.addQueryUnlessLoaded(queryMap, token, this.statusResultByToken);
    }

    /**
     * Stores the status of the records whose token is `token`, found by addTokenQuery. They are resolved only for a
     * subtitle token with the same text, alongside the results of its lemma. Like TokenCollection.add, results merge
     * and an Uncollected local record only contributes its states.
     */
    addToken(
        statuses: TokenStatusInfo[],
        source: DictionaryTokenSource,
        externalCandidateStatuses: TokenStatusInfo[] | undefined,
        token: string,
        states: TokenState[]
    ): void {
        const normalizedToken = normalizeToken(token);
        this.updateTokenStates(normalizedToken, states);
        if (source === DictionaryTokenSource.LOCAL && statuses.every((s) => s.status === TokenStatus.UNCOLLECTED)) {
            return;
        }
        const statusResult = this.tokenStatusResult(statuses, source, externalCandidateStatuses, normalizedToken);
        const existing = this.statusResultByToken.get(normalizedToken);
        this.statusResultByToken.set(
            normalizedToken,
            existing ? super.mergeTokenStatusResults(existing, statusResult) : statusResult
        );
    }

    /**
     * Stores the status of a record with `token` that was found through one of its stored lemmas, `lemma`. A lemma
     * keeps a result per record token, so different forms of a word stay separate candidates and results for the same
     * token merge. Like TokenCollection.add, an Uncollected local record only contributes its states.
     */
    add(
        statuses: TokenStatusInfo[],
        source: DictionaryTokenSource,
        externalCandidateStatuses: TokenStatusInfo[] | undefined,
        lemma: string,
        states: TokenState[],
        token: string
    ): void {
        const normalizedKey = normalizeToken(lemma); // The dictionary returns lemmas as the records store them
        const normalizedToken = normalizeToken(token);
        this.updateTokenStates(normalizedToken, states);
        if (source === DictionaryTokenSource.LOCAL && statuses.every((s) => s.status === TokenStatus.UNCOLLECTED)) {
            return;
        }
        const statusResult = this.tokenStatusResult(statuses, source, externalCandidateStatuses, normalizedToken);
        const statusResults = this.collection.get(normalizedKey);
        if (!statusResults) {
            this.collection.set(normalizedKey, [statusResult]);
            return;
        }
        const duplicateIndex = statusResults.findIndex((r) => r.normalizedToken === statusResult.normalizedToken);
        if (duplicateIndex === -1) {
            statusResults.push(statusResult);
        } else {
            statusResults[duplicateIndex] = super.mergeTokenStatusResults(statusResults[duplicateIndex], statusResult);
        }
    }

    /**
     * Need to check ANY_FORM_COLLECTED results against dictionaryMatchAcrossScripts explicitly since we never checked
     * the token, only the lemmas. EXACT_FORM_COLLECTED and LEMMA_FORM_COLLECTED looks for an exact match with either the
     * surface form or lemma form so they don't need this extra filtering, and neither does the record found by token.
     */
    private getStatusResults(
        normalizedToken: string,
        normalizedLemmas: readonly string[],
        sourceMatches: (source: DictionaryTokenSource) => boolean
    ): TokenStatusResult[] {
        const tokenIsKanaOnly = isKanaOnly(normalizedToken);
        const anyFormStatusResults: TokenStatusResult[] = [];
        for (const normalizedLemma of normalizedLemmas) {
            const statusResults = this.collection.get(normalizedLemma);
            if (!statusResults) continue;
            for (const statusResult of statusResults) {
                if (!sourceMatches(statusResult.source)) continue;
                const collectedTokenIsKanaOnly = isKanaOnly(statusResult.normalizedToken!);
                if (this.dt.dictionaryMatchAcrossScripts) {
                    if (tokenIsKanaOnly || !collectedTokenIsKanaOnly) anyFormStatusResults.push(statusResult);
                } else {
                    if (tokenIsKanaOnly === collectedTokenIsKanaOnly) anyFormStatusResults.push(statusResult);
                }
            }
        }

        const tokenStatusResult = this.statusResultByToken.get(normalizedToken);
        if (!tokenStatusResult || !sourceMatches(tokenStatusResult.source)) return anyFormStatusResults;

        // The token's record joins the results of its lemma, where a local status overrides external ones like in DictionaryDB.getByLemmaBulk.
        anyFormStatusResults.push(tokenStatusResult);
        const isLocal = (r: TokenStatusResult) => r.source === DictionaryTokenSource.LOCAL;
        return anyFormStatusResults.some(isLocal) ? anyFormStatusResults.filter(isLocal) : anyFormStatusResults;
    }

    private tokenMatchesKey(normalizedToken: string, normalizedKey: string): boolean {
        return normalizedToken === normalizedKey;
    }

    private tokenMatchesAnyKey(normalizedToken: string, normalizedKeys: readonly string[]): boolean {
        return normalizedKeys.some((normalizedKey) => this.tokenMatchesKey(normalizedToken, normalizedKey));
    }

    private resolve(
        normalizedToken: string,
        lemmas: readonly string[],
        sourceMatches: (source: DictionaryTokenSource) => boolean,
        exactPriority: boolean | null
    ): TokenStatusResult[] {
        const statusResults = this.getStatusResults(normalizedToken, lemmas, sourceMatches);
        if (!statusResults.length || exactPriority === null) return statusResults;
        if (exactPriority === true) {
            const exactMatches = statusResults.filter((r) => this.tokenMatchesKey(r.normalizedToken!, normalizedToken));
            if (exactMatches.length) return exactMatches;
            const lemmaMatches = statusResults.filter((r) => this.tokenMatchesAnyKey(r.normalizedToken!, lemmas));
            if (lemmaMatches.length) return lemmaMatches;
        } else if (exactPriority === false) {
            const lemmaMatches = statusResults.filter((r) => this.tokenMatchesAnyKey(r.normalizedToken!, lemmas));
            if (lemmaMatches.length) return lemmaMatches;
            const exactMatches = statusResults.filter((r) => this.tokenMatchesKey(r.normalizedToken!, normalizedToken));
            if (exactMatches.length) return exactMatches;
        }
        return statusResults;
    }

    resolveForWord(
        normalizedToken: string,
        lemmas: readonly string[],
        exactPriority: boolean | null
    ): TokenStatusResult[] {
        if (!this.wordEnabled) return [];
        return this.resolve(normalizedToken, lemmas, (source) => isWordSource(source), exactPriority);
    }

    resolveForSentence(
        normalizedToken: string,
        lemmas: readonly string[],
        exactPriority: boolean | null
    ): TokenStatusResult[] {
        if (!this.sentenceEnabled) return [];
        return this.resolve(normalizedToken, lemmas, (source) => !isWordSource(source), exactPriority);
    }
}

export async function resolveTokenStatus(
    trimmedToken: string,
    normalizedToken: string,
    ts: TrackState
): Promise<ResolvedTokenStatusResult | null> {
    if (!ts.yt) throw new Error('Yomitan uninitialized - cannot calculate token status');
    const lemmas = (await ts.lemmatizeForScript(trimmedToken))?.lemmas;
    if (!lemmas) {
        asbTrace('annotations/status', 'Unable to resolve token status because lemma resolution was unavailable', {
            token: trimmedToken,
            track: ts.track,
        });
        return null;
    }

    let tokenStatusResult: ResolvedTokenStatusResult | null;
    switch (ts.dt.dictionaryTokenMatchStrategyPriority) {
        case TokenMatchStrategyPriority.EXACT:
            tokenStatusResult = await handlePriorityExact(normalizedToken, lemmas, ts);
            break;
        case TokenMatchStrategyPriority.LEMMA:
            tokenStatusResult = await handlePriorityLemma(normalizedToken, lemmas, ts);
            break;
        case TokenMatchStrategyPriority.BEST_KNOWN:
            tokenStatusResult = await handlePriorityKnown(normalizedToken, lemmas, ts, (tokenStatuses) =>
                Math.max(...tokenStatuses)
            );
            break;
        case TokenMatchStrategyPriority.LEAST_KNOWN:
            tokenStatusResult = await handlePriorityKnown(normalizedToken, lemmas, ts, (tokenStatuses) =>
                Math.min(...tokenStatuses)
            );
            break;
        default:
            throw new Error(`Unknown strategy priority: ${ts.dt.dictionaryTokenMatchStrategyPriority}`);
    }
    return tokenStatusResult;
}

async function handlePriorityExact(
    normalizedToken: string,
    lemmas: readonly string[],
    ts: TrackState
): Promise<ResolvedTokenStatusResult | null> {
    const statusResults: TokenStatusResult[] = [];

    statusResults.push(...ts.tokenCollectionExact.resolveForWord([normalizedToken]));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);
    statusResults.push(...ts.tokenCollectionLemma.resolveForWord(lemmas));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);
    statusResults.push(...ts.tokenCollectionAny.resolveForWord(normalizedToken, lemmas, true));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);

    statusResults.push(...ts.tokenCollectionExact.resolveForSentence([normalizedToken]));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);
    statusResults.push(...ts.tokenCollectionLemma.resolveForSentence(lemmas));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);
    statusResults.push(...ts.tokenCollectionAny.resolveForSentence(normalizedToken, lemmas, true));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);

    return { status: TokenStatus.UNCOLLECTED };
}

async function handlePriorityLemma(
    normalizedToken: string,
    lemmas: readonly string[],
    ts: TrackState
): Promise<ResolvedTokenStatusResult | null> {
    const statusResults: TokenStatusResult[] = [];

    statusResults.push(...ts.tokenCollectionLemma.resolveForWord(lemmas));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);
    statusResults.push(...ts.tokenCollectionExact.resolveForWord([normalizedToken]));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);
    statusResults.push(...ts.tokenCollectionAny.resolveForWord(normalizedToken, lemmas, false));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);

    statusResults.push(...ts.tokenCollectionLemma.resolveForSentence(lemmas));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);
    statusResults.push(...ts.tokenCollectionExact.resolveForSentence([normalizedToken]));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);
    statusResults.push(...ts.tokenCollectionAny.resolveForSentence(normalizedToken, lemmas, false));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults);

    return { status: TokenStatus.UNCOLLECTED };
}

async function handlePriorityKnown(
    normalizedToken: string,
    lemmas: readonly string[],
    ts: TrackState,
    cmp: (tokenStatuses: TokenStatus[]) => TokenStatus
): Promise<ResolvedTokenStatusResult | null> {
    const statusResults: TokenStatusResult[] = [];

    statusResults.push(...ts.tokenCollectionExact.resolveForWord([normalizedToken]));
    statusResults.push(...ts.tokenCollectionLemma.resolveForWord(lemmas));
    statusResults.push(...ts.tokenCollectionAny.resolveForWord(normalizedToken, lemmas, null));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults, cmp);

    statusResults.push(...ts.tokenCollectionExact.resolveForSentence([normalizedToken]));
    statusResults.push(...ts.tokenCollectionLemma.resolveForSentence(lemmas));
    statusResults.push(...ts.tokenCollectionAny.resolveForSentence(normalizedToken, lemmas, null));
    if (statusResults.length) return TokenCollectionBase.resolveTokenStatusResults(statusResults, cmp);

    return { status: TokenStatus.UNCOLLECTED };
}
