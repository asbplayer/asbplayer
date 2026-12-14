import { describe, expect, it, vi } from 'vitest';
import {
    DictionaryTokenSource,
    TokenMatchStrategy,
    TokenMatchStrategyPriority,
    TokenState,
    TokenStatus,
} from '@project/common/settings';
import { getTokenStatus } from '@project/common/dictionary-db/token-status';
import { TrackState } from '@project/common/annotations/track-state';
import { resolveTokenStatus } from '@project/common/annotations/token-collection';
import { makeDictionaryTrack } from '@project/common/annotations/annotations-test-utils';

const cardStatus = (status: TokenStatus, cardId = 1) => ({ cardId, status, suspended: false });

const makeTrackState = (
    overrides: Parameters<typeof makeDictionaryTrack>[0],
    lemmas: string[] = ['lemma']
): TrackState => {
    const trackState = new TrackState(0, makeDictionaryTrack(overrides));
    trackState.updateYomitan({ lemmatize: vi.fn(async () => lemmas) } as any);
    return trackState;
};

type CollectedForm = 'exact' | 'lemma' | 'different-inflection';

describe('getTokenStatus', () => {
    it('folds empty, active, and suspended card statuses', () => {
        expect(getTokenStatus([], 'NORMAL')).toBe(TokenStatus.UNKNOWN);
        expect(getTokenStatus([{ cardId: 1, status: TokenStatus.LEARNING, suspended: false }], 'NORMAL')).toBe(
            TokenStatus.LEARNING
        );
        expect(
            getTokenStatus(
                [
                    { cardId: 1, status: TokenStatus.GRADUATED, suspended: false },
                    { cardId: 2, status: TokenStatus.YOUNG, suspended: false },
                ],
                'NORMAL'
            )
        ).toBe(TokenStatus.YOUNG);
        expect(
            getTokenStatus(
                [
                    { cardId: 1, status: TokenStatus.MATURE, suspended: true },
                    { cardId: 2, status: TokenStatus.LEARNING, suspended: false },
                ],
                TokenStatus.UNKNOWN
            )
        ).toBe(TokenStatus.LEARNING);
        expect(getTokenStatus([{ cardId: 1, status: TokenStatus.MATURE, suspended: true }], TokenStatus.UNKNOWN)).toBe(
            TokenStatus.UNKNOWN
        );
    });
});

describe('resolveTokenStatus', () => {
    describe('ignored tokens', () => {
        const lemma = 'うわ';
        const sibling = 'うわーっ';
        const inflection = 'うわー';
        const addIgnoredToken = (trackState: TrackState, token = lemma) => {
            const statuses = [{ status: TokenStatus.UNCOLLECTED, suspended: false }];
            const states = [TokenState.IGNORED];
            trackState.tokenCollectionExact.add(statuses, DictionaryTokenSource.LOCAL, undefined, token, states);
            trackState.tokenCollectionLemma.add(statuses, DictionaryTokenSource.LOCAL, undefined, token, states);
            trackState.tokenCollectionAny.add(statuses, DictionaryTokenSource.LOCAL, undefined, lemma, states, token);
        };

        it.each(
            Object.values(TokenMatchStrategy).flatMap((strategy) =>
                [lemma, inflection].map((ignoredToken) => [strategy, ignoredToken] as const)
            )
        )('keeps uncollected siblings uncollected with %s after ignoring %s', async (strategy, ignoredToken) => {
            const trackState = makeTrackState({ dictionaryTokenMatchStrategy: strategy }, [lemma]);
            addIgnoredToken(trackState, ignoredToken);

            await expect(resolveTokenStatus(sibling, sibling, trackState)).resolves.toEqual({
                status: TokenStatus.UNCOLLECTED,
            });
            expect(trackState.tokenStates.get(ignoredToken)).toEqual([TokenState.IGNORED]);
            expect(trackState.tokenStates.has(sibling)).toBe(false);
        });

        it.each([false, true])(
            'keeps external matches unknown when a card status is present: %s',
            async (hasCardStatus) => {
                const trackState = makeTrackState(
                    { dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED },
                    [lemma]
                );
                addIgnoredToken(trackState);
                trackState.tokenCollectionAny.add(
                    hasCardStatus ? [cardStatus(TokenStatus.UNKNOWN)] : [],
                    DictionaryTokenSource.ANKI_WORD,
                    undefined,
                    lemma,
                    [],
                    sibling
                );

                await expect(resolveTokenStatus(sibling, sibling, trackState)).resolves.toMatchObject({
                    status: TokenStatus.UNKNOWN,
                    source: DictionaryTokenSource.ANKI_WORD,
                });
            }
        );

        it.each(
            [
                DictionaryTokenSource.ANKI_WORD,
                DictionaryTokenSource.WANIKANI,
                DictionaryTokenSource.ANKI_SENTENCE,
            ].flatMap((source) => [lemma, sibling].map((ignoredToken) => [source, ignoredToken] as const))
        )('allows source %s to supply knowledge after ignoring %s', async (source, ignoredToken) => {
            const trackState = makeTrackState(
                {
                    dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
                    dictionaryAnkiSentenceTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
                },
                [lemma]
            );
            addIgnoredToken(trackState, ignoredToken);
            trackState.tokenCollectionAny.add([cardStatus(TokenStatus.MATURE)], source, undefined, lemma, [], sibling);

            await expect(resolveTokenStatus(sibling, sibling, trackState)).resolves.toMatchObject({
                status: TokenStatus.MATURE,
                source,
            });
            expect(trackState.tokenStates.get(ignoredToken)).toEqual([TokenState.IGNORED]);
            expect(trackState.tokenStates.get(sibling) ?? []).toEqual(
                ignoredToken === sibling ? [TokenState.IGNORED] : []
            );
        });

        it.each(Object.values(TokenMatchStrategyPriority))(
            'does not prioritize a state-only lemma under %s',
            async (priority) => {
                const trackState = makeTrackState(
                    {
                        dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
                        dictionaryTokenMatchStrategyPriority: priority,
                    },
                    [lemma]
                );
                addIgnoredToken(trackState);
                trackState.tokenCollectionAny.add(
                    [{ status: TokenStatus.MATURE, suspended: false }],
                    DictionaryTokenSource.LOCAL,
                    undefined,
                    lemma,
                    [],
                    sibling
                );

                await expect(resolveTokenStatus(sibling, sibling, trackState)).resolves.toMatchObject({
                    status: TokenStatus.MATURE,
                    source: DictionaryTokenSource.LOCAL,
                });
                expect(trackState.tokenStates.has(sibling)).toBe(false);
            }
        );

        it('falls through to an exact sentence match when the word match only stores ignored state', async () => {
            const trackState = makeTrackState(
                {
                    dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
                    dictionaryAnkiSentenceTokenMatchStrategy: TokenMatchStrategy.EXACT_FORM_COLLECTED,
                },
                [lemma]
            );
            addIgnoredToken(trackState);
            trackState.tokenCollectionExact.add(
                [cardStatus(TokenStatus.MATURE)],
                DictionaryTokenSource.ANKI_SENTENCE,
                undefined,
                sibling,
                []
            );

            await expect(resolveTokenStatus(sibling, sibling, trackState)).resolves.toMatchObject({
                status: TokenStatus.MATURE,
                source: DictionaryTokenSource.ANKI_SENTENCE,
            });
            expect(trackState.tokenStates.get(lemma)).toEqual([TokenState.IGNORED]);
            expect(trackState.tokenStates.has(sibling)).toBe(false);
        });
    });

    it('ignores capitalization when resolving collected word matches', async () => {
        const trackState = new TrackState(
            0,
            makeDictionaryTrack({
                dictionaryTokenMatchStrategy: TokenMatchStrategy.EXACT_FORM_COLLECTED,
                dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.EXACT,
            })
        );
        trackState.updateYomitan({ lemmatize: vi.fn(async () => ['word']) } as any);
        trackState.tokenCollectionExact.add(
            [{ cardId: 1, status: TokenStatus.MATURE, suspended: false }],
            DictionaryTokenSource.ANKI_WORD,
            undefined,
            'Word',
            []
        );

        await expect(resolveTokenStatus('word', 'word', trackState)).resolves.toEqual({
            status: TokenStatus.MATURE,
            source: DictionaryTokenSource.ANKI_WORD,
            externalCandidateStatuses: [{ cardId: 1, status: TokenStatus.MATURE, suspended: false }],
        });
    });

    it('ignores capitalization of the stored lemmas of any-form matches', async () => {
        const trackState = makeTrackState({ dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED }, [
            'Run',
        ]);
        trackState.tokenCollectionAny.add(
            [cardStatus(TokenStatus.MATURE)],
            DictionaryTokenSource.ANKI_WORD,
            undefined,
            'Run',
            [],
            'Ran'
        );

        await expect(resolveTokenStatus('running', 'running', trackState)).resolves.toMatchObject({
            status: TokenStatus.MATURE,
            source: DictionaryTokenSource.ANKI_WORD,
        });
    });

    it('matches kana subtitle tokens against collected kanji forms only when cross-script matching is enabled', async () => {
        const status = {
            cardId: 1,
            status: TokenStatus.MATURE,
            suspended: false,
        };
        const makeTrackState = (dictionaryMatchAcrossScripts: boolean) => {
            const trackState = new TrackState(
                0,
                makeDictionaryTrack({
                    dictionaryMatchAcrossScripts,
                    dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
                    dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.EXACT,
                })
            );
            trackState.updateYomitan({ lemmatize: vi.fn(async () => ['見る']) } as any);
            trackState.tokenCollectionAny.add([status], DictionaryTokenSource.ANKI_WORD, undefined, '見る', [], '見る');
            return trackState;
        };

        await expect(resolveTokenStatus('みる', 'みる', makeTrackState(true))).resolves.toEqual({
            status: TokenStatus.MATURE,
            source: DictionaryTokenSource.ANKI_WORD,
            externalCandidateStatuses: [status],
        });
        await expect(resolveTokenStatus('みる', 'みる', makeTrackState(false))).resolves.toEqual({
            status: TokenStatus.UNCOLLECTED,
        });
    });

    it('does not match kanji subtitle tokens against collected kana forms even when cross-script matching is enabled', async () => {
        const trackState = makeTrackState(
            {
                dictionaryMatchAcrossScripts: true,
                dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
                dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.EXACT,
            },
            ['みる']
        );
        trackState.tokenCollectionAny.add(
            [cardStatus(TokenStatus.MATURE)],
            DictionaryTokenSource.ANKI_WORD,
            undefined,
            'みる',
            [],
            'みる'
        );

        await expect(resolveTokenStatus('見る', '見る', trackState)).resolves.toEqual({
            status: TokenStatus.UNCOLLECTED,
        });
    });

    it.each<[TokenMatchStrategy, CollectedForm]>([
        [TokenMatchStrategy.EXACT_FORM_COLLECTED, 'exact'],
        [TokenMatchStrategy.LEMMA_FORM_COLLECTED, 'lemma'],
        [TokenMatchStrategy.LEMMA_OR_EXACT_FORM_COLLECTED, 'lemma'],
        [TokenMatchStrategy.ANY_FORM_COLLECTED, 'different-inflection'],
    ])('matches the expected collected form for %s', async (strategy, collectedForm) => {
        const trackState = makeTrackState(
            {
                dictionaryTokenMatchStrategy: strategy,
                dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.EXACT,
            },
            ['走る']
        );
        switch (collectedForm) {
            case 'exact':
                trackState.tokenCollectionExact.add(
                    [cardStatus(TokenStatus.MATURE)],
                    DictionaryTokenSource.ANKI_WORD,
                    undefined,
                    '走った',
                    []
                );
                break;
            case 'lemma':
                trackState.tokenCollectionLemma.add(
                    [cardStatus(TokenStatus.MATURE)],
                    DictionaryTokenSource.ANKI_WORD,
                    undefined,
                    '走る',
                    []
                );
                break;
            case 'different-inflection':
                trackState.tokenCollectionAny.add(
                    [cardStatus(TokenStatus.MATURE)],
                    DictionaryTokenSource.ANKI_WORD,
                    undefined,
                    '走る',
                    [],
                    '走れ'
                );
                break;
        }

        await expect(resolveTokenStatus('走った', '走った', trackState)).resolves.toMatchObject({
            status: TokenStatus.MATURE,
            source: DictionaryTokenSource.ANKI_WORD,
        });
    });

    it.each<[TokenMatchStrategy, CollectedForm]>([
        [TokenMatchStrategy.EXACT_FORM_COLLECTED, 'lemma'],
        [TokenMatchStrategy.LEMMA_FORM_COLLECTED, 'exact'],
        [TokenMatchStrategy.LEMMA_FORM_COLLECTED, 'different-inflection'],
        [TokenMatchStrategy.LEMMA_OR_EXACT_FORM_COLLECTED, 'different-inflection'],
    ])('does not match unsupported collected forms for %s', async (strategy, collectedForm) => {
        const trackState = makeTrackState(
            {
                dictionaryTokenMatchStrategy: strategy,
                dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.EXACT,
            },
            ['走る']
        );
        switch (collectedForm) {
            case 'exact':
                trackState.tokenCollectionExact.add(
                    [cardStatus(TokenStatus.MATURE)],
                    DictionaryTokenSource.ANKI_WORD,
                    undefined,
                    '走った',
                    []
                );
                break;
            case 'lemma':
                trackState.tokenCollectionLemma.add(
                    [cardStatus(TokenStatus.MATURE)],
                    DictionaryTokenSource.ANKI_WORD,
                    undefined,
                    '走る',
                    []
                );
                break;
            case 'different-inflection':
                trackState.tokenCollectionAny.add(
                    [cardStatus(TokenStatus.MATURE)],
                    DictionaryTokenSource.ANKI_WORD,
                    undefined,
                    '走る',
                    [],
                    '走れ'
                );
                break;
        }

        await expect(resolveTokenStatus('走った', '走った', trackState)).resolves.toEqual({
            status: TokenStatus.UNCOLLECTED,
        });
    });

    it('uses exact matches before lemma and any-form matches when configured for exact priority', async () => {
        const trackState = new TrackState(
            0,
            makeDictionaryTrack({
                dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
                dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.EXACT,
            })
        );
        trackState.updateYomitan({ lemmatize: vi.fn(async () => ['lemma']) } as any);
        trackState.tokenCollectionAny.add(
            [{ cardId: 1, status: TokenStatus.UNKNOWN, suspended: false }],
            DictionaryTokenSource.ANKI_WORD,
            undefined,
            'lemma',
            [],
            'surface'
        );
        trackState.tokenCollectionAny.add(
            [{ status: TokenStatus.MATURE, suspended: false }],
            DictionaryTokenSource.WANIKANI,
            undefined,
            'lemma',
            [],
            'collected-lemma'
        );

        await expect(resolveTokenStatus('surface', 'surface', trackState)).resolves.toEqual({
            status: TokenStatus.UNKNOWN,
            source: DictionaryTokenSource.ANKI_WORD,
            externalCandidateStatuses: [{ cardId: 1, status: TokenStatus.UNKNOWN, suspended: false }],
        });
    });

    it.each([
        [TokenMatchStrategyPriority.EXACT, TokenStatus.UNKNOWN],
        [TokenMatchStrategyPriority.LEMMA, TokenStatus.MATURE],
        [TokenMatchStrategyPriority.BEST_KNOWN, TokenStatus.MATURE],
        [TokenMatchStrategyPriority.LEAST_KNOWN, TokenStatus.UNKNOWN],
    ])('uses %s card choice priority when exact and lemma candidates both exist', async (priority, expectedStatus) => {
        const trackState = makeTrackState({
            dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
            dictionaryTokenMatchStrategyPriority: priority,
        });
        trackState.tokenCollectionAny.add(
            [cardStatus(TokenStatus.UNKNOWN, 1)],
            DictionaryTokenSource.ANKI_WORD,
            undefined,
            'lemma',
            [],
            'surface'
        );
        trackState.tokenCollectionAny.add(
            [cardStatus(TokenStatus.MATURE, 2)],
            DictionaryTokenSource.ANKI_WORD,
            undefined,
            'lemma',
            [],
            'lemma'
        );

        await expect(resolveTokenStatus('surface', 'surface', trackState)).resolves.toMatchObject({
            status: expectedStatus,
            source: DictionaryTokenSource.ANKI_WORD,
        });
    });

    it.each(['token', 'lemma'] as const)(
        'lets a local status found by its %s override an external one for a token that is its own lemma',
        async (localFoundBy) => {
            // MeCab lemmatizes 由 to only ユ and ゆ, so 由 is its own lemma and its record is also found by its token.
            const trackState = makeTrackState(
                {
                    dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
                    dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.BEST_KNOWN,
                },
                ['ユ', 'ゆ']
            );
            const local = {
                statuses: [{ status: TokenStatus.UNKNOWN, suspended: false }],
                source: DictionaryTokenSource.LOCAL,
            };
            const anki = { statuses: [cardStatus(TokenStatus.MATURE)], source: DictionaryTokenSource.ANKI_WORD };
            const [foundByToken, foundByLemma] = localFoundBy === 'token' ? [local, anki] : [anki, local];
            trackState.tokenCollectionExact.add(foundByToken.statuses, foundByToken.source, undefined, '由', []);
            trackState.tokenCollectionAny.add(foundByLemma.statuses, foundByLemma.source, undefined, '由', [], '由る');

            await expect(resolveTokenStatus('由', '由', trackState)).resolves.toMatchObject({
                status: TokenStatus.UNKNOWN,
                source: DictionaryTokenSource.LOCAL,
            });
        }
    );

    it('matches a token with usable lemmas only through them even when its exact form is loaded', async () => {
        const trackState = makeTrackState(
            {
                dictionaryMatchAcrossScripts: true,
                dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
                dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.BEST_KNOWN,
            },
            ['見る', 'みる']
        );
        const unknown = [{ status: TokenStatus.UNKNOWN, suspended: false }];
        trackState.tokenCollectionExact.add(unknown, DictionaryTokenSource.LOCAL, undefined, 'みる', []); // Loaded for Anki sentences, which match exact forms by default
        trackState.tokenCollectionAny.add(unknown, DictionaryTokenSource.LOCAL, undefined, 'みる', [], 'みる');
        trackState.tokenCollectionAny.add(
            [cardStatus(TokenStatus.MATURE)],
            DictionaryTokenSource.ANKI_WORD,
            undefined,
            '見る',
            [],
            '見る'
        );

        await expect(resolveTokenStatus('みる', 'みる', trackState)).resolves.toMatchObject({
            status: TokenStatus.MATURE,
            source: DictionaryTokenSource.ANKI_WORD,
        });
    });

    it('can choose the best known word status across exact, lemma, and any-form matches', async () => {
        const trackState = new TrackState(
            0,
            makeDictionaryTrack({
                dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
                dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.BEST_KNOWN,
            })
        );
        trackState.updateYomitan({ lemmatize: vi.fn(async () => ['lemma']) } as any);
        trackState.tokenCollectionAny.add(
            [{ cardId: 1, status: TokenStatus.UNKNOWN, suspended: false }],
            DictionaryTokenSource.ANKI_WORD,
            undefined,
            'lemma',
            [],
            'surface'
        );
        trackState.tokenCollectionAny.add(
            [
                {
                    status: TokenStatus.MATURE,
                    suspended: false,
                    waniKani: { subjectId: 1, subjectLevel: 1, assignmentId: 1, availableAt: null },
                },
            ],
            DictionaryTokenSource.WANIKANI,
            undefined,
            'lemma',
            [],
            'collected-lemma'
        );

        await expect(resolveTokenStatus('surface', 'surface', trackState)).resolves.toEqual({
            status: TokenStatus.MATURE,
            source: DictionaryTokenSource.WANIKANI,
            externalCandidateStatuses: [
                { cardId: 1, status: TokenStatus.UNKNOWN, suspended: false },
                {
                    status: TokenStatus.MATURE,
                    suspended: false,
                    waniKani: { subjectId: 1, subjectLevel: 1, assignmentId: 1, availableAt: null },
                },
            ],
        });
    });

    it('uses sentence matches only when no word match is present', async () => {
        const withWordAndSentence = makeTrackState({
            dictionaryTokenMatchStrategy: TokenMatchStrategy.EXACT_FORM_COLLECTED,
            dictionaryAnkiSentenceTokenMatchStrategy: TokenMatchStrategy.EXACT_FORM_COLLECTED,
            dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.EXACT,
        });
        withWordAndSentence.tokenCollectionExact.add(
            [cardStatus(TokenStatus.UNKNOWN, 1)],
            DictionaryTokenSource.ANKI_WORD,
            undefined,
            'surface',
            []
        );
        withWordAndSentence.tokenCollectionExact.add(
            [cardStatus(TokenStatus.MATURE, 2)],
            DictionaryTokenSource.ANKI_SENTENCE,
            undefined,
            'surface',
            []
        );

        await expect(resolveTokenStatus('surface', 'surface', withWordAndSentence)).resolves.toMatchObject({
            status: TokenStatus.UNKNOWN,
            source: DictionaryTokenSource.ANKI_WORD,
        });

        const sentenceOnly = makeTrackState({
            dictionaryTokenMatchStrategy: TokenMatchStrategy.EXACT_FORM_COLLECTED,
            dictionaryAnkiSentenceTokenMatchStrategy: TokenMatchStrategy.EXACT_FORM_COLLECTED,
            dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.EXACT,
        });
        sentenceOnly.tokenCollectionExact.add(
            [cardStatus(TokenStatus.MATURE, 2)],
            DictionaryTokenSource.ANKI_SENTENCE,
            undefined,
            'surface',
            []
        );

        await expect(resolveTokenStatus('surface', 'surface', sentenceOnly)).resolves.toMatchObject({
            status: TokenStatus.MATURE,
            source: DictionaryTokenSource.ANKI_SENTENCE,
        });
    });

    it('uses the sentence match strategy independently from the word match strategy', async () => {
        const trackState = makeTrackState(
            {
                dictionaryTokenMatchStrategy: TokenMatchStrategy.EXACT_FORM_COLLECTED,
                dictionaryAnkiSentenceTokenMatchStrategy: TokenMatchStrategy.LEMMA_FORM_COLLECTED,
                dictionaryTokenMatchStrategyPriority: TokenMatchStrategyPriority.EXACT,
            },
            ['lemma']
        );
        trackState.tokenCollectionExact.add(
            [cardStatus(TokenStatus.UNKNOWN, 1)],
            DictionaryTokenSource.ANKI_SENTENCE,
            undefined,
            'surface',
            []
        );
        trackState.tokenCollectionLemma.add(
            [cardStatus(TokenStatus.MATURE, 2)],
            DictionaryTokenSource.ANKI_SENTENCE,
            undefined,
            'lemma',
            []
        );

        await expect(resolveTokenStatus('surface', 'surface', trackState)).resolves.toMatchObject({
            status: TokenStatus.MATURE,
            source: DictionaryTokenSource.ANKI_SENTENCE,
        });
    });
});
