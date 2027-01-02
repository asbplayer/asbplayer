import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    ApplyStrategy,
    TokenMatchStrategy,
    TokenReadingAnnotation,
    TokenState,
    TokenStatus,
} from '@project/common/settings';
import { Yomitan } from '@project/common/integrations/yomitan';
import { renderRichTextOntoSubtitles } from '@project/common/annotations/render-annotations';
import { mergeSubtitleAnnotations, needsReset } from '@project/common/annotations/subtitle-annotations';
import type { IndexedSubtitleModel } from '@project/common';
import type { InternalToken } from '@project/common/annotations/render-annotations';
import type { DictionaryStatisticsSnapshot } from '@project/common/dictionary-statistics';
import { TrackState } from '@project/common/annotations/track-state';
import {
    makeDictionaryTrack,
    makeDictionaryTracks,
    makeSettings,
    makeSubtitle,
    makeSubtitleAnnotations,
    makeToken,
    mockTokenizeBulk,
} from '@project/common/annotations/annotations-test-utils';

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('TrackState', () => {
    it('filters lemmas by script and honors cross-script matching', async () => {
        const crossScript = new TrackState(0, makeDictionaryTrack({ dictionaryMatchAcrossScripts: true }));
        crossScript.updateYomitan({ lemmatize: vi.fn(async () => ['見る', 'みる']) } as any);
        await expect(crossScript.lemmatizeForScript('みる')).resolves.toEqual({
            lemmas: ['見る', 'みる'],
            lemmaTokenFallback: false,
        });

        const sameScript = new TrackState(0, makeDictionaryTrack({ dictionaryMatchAcrossScripts: false }));
        sameScript.updateYomitan({ lemmatize: vi.fn(async () => ['見る', 'みる']) } as any);
        await expect(sameScript.lemmatizeForScript('見る', false)).resolves.toEqual({
            lemmas: ['見る'],
            lemmaTokenFallback: false,
        });
    });

    it.each([false, true])(
        'uses the token as its lemma when every lemma is filtered out (cross-script matching: %s)',
        async (dictionaryMatchAcrossScripts) => {
            const state = new TrackState(0, makeDictionaryTrack({ dictionaryMatchAcrossScripts }));
            state.updateYomitan({
                lemmatize: vi.fn(async (token: string) => (token === '由' ? ['ユ', 'ゆ'] : [])),
            } as any);

            await expect(state.lemmatizeForScript('由')).resolves.toEqual({ lemmas: ['由'], lemmaTokenFallback: true });
            await expect(state.lemmatizeForScript('、')).resolves.toEqual({ lemmas: [], lemmaTokenFallback: false });
        }
    );

    it('creates stable grouping keys only when the selected strategy uses lemmas', () => {
        const track = makeDictionaryTrack({
            dictionaryMatchAcrossScripts: true,
            dictionaryTokenMatchStrategy: TokenMatchStrategy.ANY_FORM_COLLECTED,
        });
        const state = new TrackState(0, track);
        expect(state.groupingKeysForToken('みる', ['見る', 'みる', '見る'], undefined)).toEqual({
            groupingKey: 'みる',
            lemmasGroupingKey: JSON.stringify(['みる', '見る']),
        });
    });
});

describe('needsReset', () => {
    it('ignores changes to generated text but detects source and external-token changes', () => {
        const previous = [makeSubtitle({ text: 'annotated', originalText: 'word' })];
        expect(needsReset([makeSubtitle({ text: 'updated', originalText: 'word' })], previous)).toBe(false);
        expect(needsReset([makeSubtitle({ text: 'other', originalText: 'other' })], previous)).toBe(true);
        expect(
            needsReset(
                [makeSubtitle({ text: 'word', tokenization: { tokens: [makeToken({ pos: [0, 2] })] } })],
                previous
            )
        ).toBe(true);
        expect(needsReset([], previous)).toBe(true);
        expect(needsReset([makeSubtitle({ text: 'word', index: 1 })], previous)).toBe(true);
    });
});

describe('mergeSubtitleAnnotations', () => {
    const annotatedCue = (index = 0): IndexedSubtitleModel => {
        const token: InternalToken = {
            pos: [0, 4],
            readings: [{ pos: [0, 4], reading: 'わーど' }],
            states: [],
            status: TokenStatus.UNKNOWN,
            frequency: 7,
            gloss: 'definition',
            pitchAccent: 1,
            __internal: true,
            __usingExternalReadings: false,
            externalCandidateStatuses: [
                { cardId: 1, status: TokenStatus.LEARNING, suspended: false },
                {
                    status: TokenStatus.MATURE,
                    suspended: false,
                    waniKani: {
                        subjectId: 2,
                        subjectLevel: 3,
                        assignmentId: 4,
                        availableAt: null,
                    },
                },
            ],
        };
        return {
            index,
            track: 0,
            start: 500,
            end: 1500,
            originalStart: 0,
            originalEnd: 1000,
            text: 'word',
            originalText: 'word',
            source: { loadId: 'source', cueId: index },
            tokenization: { tokens: [token] },
        };
    };

    it.each([0, 1, 2])('retains array and cue identities for %i unchanged serialized cues', (count) => {
        const current = Array.from({ length: count }, (_, index) => annotatedCue(index));
        const updates = JSON.parse(JSON.stringify(current));
        expect(mergeSubtitleAnnotations(current, updates)).toBe(current);
        expect(mergeSubtitleAnnotations(current, [])).toBe(current);
    });

    it.each<[string, Partial<InternalToken>]>([
        ['status', { status: TokenStatus.MATURE }],
        ['state', { states: [TokenState.IGNORED] }],
        ['frequency', { frequency: 9 }],
        ['gloss', { gloss: 'new definition' }],
        ['pitch accent', { pitchAccent: 2 }],
        ['reading', { readings: [{ pos: [0, 4], reading: 'new reading' }] }],
        ['authored reading provenance', { __usingExternalReadings: true }],
        [
            'external status metadata',
            { externalCandidateStatuses: [{ cardId: 1, status: TokenStatus.YOUNG, suspended: false }] },
        ],
    ])('applies changed %s while retaining other cue identities and current timing', (_, change) => {
        const current = [annotatedCue(), annotatedCue(1)];
        const update = { ...annotatedCue(), index: 99, start: 9000 };
        Object.assign(update.tokenization!.tokens[0], change);
        const result = mergeSubtitleAnnotations(current, [update]);
        expect(result).not.toBe(current);
        expect(result[0].tokenization).toEqual(update.tokenization);
        expect(result[0]).toMatchObject({ index: 0, start: 500, end: 1500 });
        expect(result[1]).toBe(current[1]);
        expect(current[0].tokenization).not.toEqual(update.tokenization);
    });

    it('applies reconstructed text without replacing equivalent tokenization', () => {
        const current = [annotatedCue()];
        const update = { ...annotatedCue(), text: '<b>word</b>' };
        const result = mergeSubtitleAnnotations(current, [update]);
        expect(result[0].text).toBe('<b>word</b>');
        expect(result[0].tokenization).toBe(current[0].tokenization);
    });

    it('applies error and cleared annotation results', () => {
        const current = [annotatedCue()];
        const failed = { ...annotatedCue(), tokenization: { tokens: [], error: true } };
        expect(mergeSubtitleAnnotations(current, [failed])[0].tokenization).toEqual(failed.tokenization);
        expect(
            mergeSubtitleAnnotations(current, [{ ...annotatedCue(), tokenization: undefined }])[0].tokenization
        ).toBeUndefined();
    });

    it('retains a read-only snapshot for stale source or text updates', () => {
        const current = Object.freeze([annotatedCue()]);
        expect(mergeSubtitleAnnotations(current, [{ ...annotatedCue(), source: { loadId: 'stale', cueId: 0 } }])).toBe(
            current
        );
        expect(mergeSubtitleAnnotations(current, [{ ...annotatedCue(), originalText: 'stale' }])).toBe(current);
        const changed = { ...annotatedCue(), tokenization: undefined };
        expect(mergeSubtitleAnnotations(current, [changed])).not.toBe(current);
        expect(current[0].tokenization).toBeDefined();
    });

    it('accepts index-only replies from older extensions without weakening identity checks for other replies', () => {
        const current = [annotatedCue()];
        const update = { ...annotatedCue(), source: undefined, start: 9000 };
        update.tokenization!.tokens[0].status = TokenStatus.MATURE;
        const options = { allowLegacyIndexFallback: true };

        expect(mergeSubtitleAnnotations(current, [update])).toBe(current);
        const merged = mergeSubtitleAnnotations(current, [update], options);
        expect(merged[0].tokenization?.tokens[0].status).toBe(TokenStatus.MATURE);
        expect(merged[0]).toMatchObject({ source: current[0].source, start: 500, end: 1500 });
        expect(mergeSubtitleAnnotations(current, [{ ...update, originalText: 'different' }], options)).toBe(current);
        expect(mergeSubtitleAnnotations(current, [{ ...update, track: 1 }], options)).toBe(current);
        expect(mergeSubtitleAnnotations(current, [{ ...update, source: { loadId: 'stale', cueId: 0 } }], options)).toBe(
            current
        );
    });

    it('keeps published snapshots independent of subsequent builder mutations', () => {
        const initial: IndexedSubtitleModel = { ...annotatedCue(), tokenization: undefined };
        const update = annotatedCue();
        const published = mergeSubtitleAnnotations([initial], [update]);
        const previous = JSON.parse(JSON.stringify(published));
        update.tokenization!.tokens[0].status = TokenStatus.MATURE;
        update.tokenization!.tokens[0].states.push(TokenState.IGNORED);
        update.tokenization!.tokens[0].externalCandidateStatuses![1].waniKani!.assignmentId = 5;
        expect(published).toEqual(previous);
        const refreshed = mergeSubtitleAnnotations(published, [update]);
        expect(refreshed).not.toBe(published);
        expect(refreshed[0].tokenization).toEqual(update.tokenization);
        expect(mergeSubtitleAnnotations(refreshed, [update])).toBe(refreshed);
    });
});

const waitForTokenization = async (annotations: ReturnType<typeof makeSubtitleAnnotations>['subtitleAnnotations']) => {
    const deadline = Date.now() + 2000;
    while (!annotations.subtitles[0]?.tokenization) {
        if (Date.now() > deadline) throw new Error('Timed out waiting for subtitle tokenization');
        await new Promise((resolve) => setTimeout(resolve, 1));
    }
};

const makeFetcher = () => ({
    fetch: vi.fn(async (url: string) => {
        if (url.endsWith('/yomitanVersion')) return { version: '0.0.0.0' };
        if (url.endsWith('/tokenize')) {
            return [
                {
                    id: 'id',
                    source: 'source',
                    dictionary: 'dictionary',
                    index: 0,
                    content: [[{ text: 'word', reading: '', frequency: 7 }]],
                },
            ];
        }
        if (url.endsWith('/termEntries')) return { dictionaryEntries: [] };
        throw new Error(`unexpected request: ${url}`);
    }),
});

describe('SubtitleAnnotations public boundary', () => {
    it.each([
        { color: true, collect: true, statistics: false, canSave: true },
        { color: false, collect: true, statistics: false, canSave: true },
        { color: true, collect: false, statistics: false, canSave: true },
        { color: false, collect: false, statistics: true, canSave: false },
    ])(
        'publishes tokenization and gates saves with coloring $color, collection $collect and statistics $statistics',
        async ({ color, collect, statistics, canSave }) => {
            const fetcher = makeFetcher();
            const track = makeDictionaryTrack({
                dictionaryColorizeSubtitles: color,
                dictionaryCollectWords: collect,
                dictionaryAutoGenerateStatistics: statistics,
            });
            const { subtitleAnnotations, subtitleAnnotationsUpdated, storage } = makeSubtitleAnnotations(
                makeSettings(makeDictionaryTracks(track)),
                fetcher
            );

            const published = new Promise<void>((resolve) => {
                subtitleAnnotationsUpdated.mockImplementation(() => resolve());
            });
            subtitleAnnotations.setSubtitles([makeSubtitle({ text: 'word' })], []);
            await published;

            expect(subtitleAnnotations.subtitles[0].tokenization?.tokens[0]).toEqual(
                expect.objectContaining({ pos: [0, 4], status: expect.any(Number), frequency: null })
            );
            expect(subtitleAnnotationsUpdated).toHaveBeenCalledWith(
                [expect.objectContaining({ index: 0 })],
                expect.any(Array)
            );
            await subtitleAnnotations.saveTokenLocal(
                0,
                'word',
                TokenStatus.UNKNOWN,
                [TokenState.IGNORED],
                ApplyStrategy.ADD
            );
            if (canSave) {
                expect(storage.saveRecordLocalBulk).toHaveBeenCalledWith(
                    undefined,
                    [{ token: 'word', status: TokenStatus.UNKNOWN, lemmas: ['word'], states: [TokenState.IGNORED] }],
                    ApplyStrategy.ADD
                );
            } else {
                expect(storage.saveRecordLocalBulk).not.toHaveBeenCalled();
            }
        }
    );

    it('defaults source text, clones caller data, and preserves generated tokenization on replacement', async () => {
        const track = makeDictionaryTrack({ dictionaryColorizeSubtitles: true });
        const { subtitleAnnotations, subtitleAnnotationsUpdated } = makeSubtitleAnnotations(
            makeSettings(makeDictionaryTracks(track)),
            makeFetcher()
        );
        const input = makeSubtitle({ text: 'word', originalText: undefined });
        subtitleAnnotations.setSubtitles([input], []);
        await waitForTokenization(subtitleAnnotations);
        const tokenization = subtitleAnnotations.subtitles[0].tokenization;
        expect(tokenization?.tokens).toHaveLength(1);
        subtitleAnnotationsUpdated.mockClear();

        subtitleAnnotations.setSubtitles([makeSubtitle({ text: 'word', originalText: 'word' })], []);

        expect(input.originalText).toBe('word');
        expect(subtitleAnnotations.subtitles[0]).not.toBe(input);
        expect(subtitleAnnotations.subtitles[0].tokenization).toBe(tokenization);
        expect(subtitleAnnotationsUpdated).not.toHaveBeenCalled();
    });

    it('does not mutate a published tokenization when disabling annotations', async () => {
        const track = makeDictionaryTrack({ dictionaryColorizeSubtitles: true });
        const { subtitleAnnotations } = makeSubtitleAnnotations(
            makeSettings(makeDictionaryTracks(track)),
            makeFetcher()
        );
        subtitleAnnotations.setSubtitles([makeSubtitle({ text: 'word' })], []);
        await waitForTokenization(subtitleAnnotations);
        const published = subtitleAnnotations.subtitles[0].tokenization;
        const expected = JSON.parse(JSON.stringify(published));
        subtitleAnnotations.settingsUpdated(makeSettings(makeDictionaryTracks()), { force: false });
        expect(published).toEqual(expected);
        expect(subtitleAnnotations.subtitles[0].tokenization).toBeUndefined();
    });

    it('keeps annotations and current timing when subtitles change during tokenization', async () => {
        let release!: () => void;
        let started!: () => void;
        const tokenizationStarted = new Promise<void>((resolve) => {
            started = resolve;
        });
        const tokenizationGate = new Promise<void>((resolve) => {
            release = resolve;
        });
        // Hold the external service response while the caller changes subtitle timing.
        vi.spyOn(Yomitan.prototype, 'version').mockResolvedValue('26.4.6');
        mockTokenizeBulk(async (texts) => texts.map(() => [{ text: 'word', reading: '' }]));
        vi.spyOn(Yomitan.prototype, 'tokenize').mockImplementation(async () => {
            started();
            await tokenizationGate;
            return [[{ text: 'word', reading: '' }]];
        });
        vi.spyOn(Yomitan.prototype, 'lemmatize').mockImplementation(async (text) => [text]);
        const { subtitleAnnotations, subtitleAnnotationsUpdated } = makeSubtitleAnnotations(
            makeSettings(makeDictionaryTracks(makeDictionaryTrack({ dictionaryColorizeSubtitles: true })))
        );
        const completed = new Promise<void>((resolve) => {
            subtitleAnnotationsUpdated.mockImplementation(() => resolve());
        });

        subtitleAnnotations.setSubtitles([makeSubtitle()], []);
        await tokenizationStarted;
        subtitleAnnotations.setSubtitles([makeSubtitle({ start: 500, end: 1500 })], []);
        release();
        await completed;

        expect(subtitleAnnotations.subtitles[0].tokenization?.tokens).toHaveLength(1);
        expect(subtitleAnnotationsUpdated.mock.calls[0][0][0]).toMatchObject({ start: 500, end: 1500 });
    });

    it('preserves all annotations when the player sends subtitle state back after each update', async () => {
        vi.spyOn(Yomitan.prototype, 'version').mockResolvedValue('26.4.6');
        mockTokenizeBulk(async (texts) => texts.map(() => [{ text: 'word', reading: '' }]));
        vi.spyOn(Yomitan.prototype, 'tokenize').mockResolvedValue([[{ text: 'word', reading: '' }]]);
        vi.spyOn(Yomitan.prototype, 'lemmatize').mockImplementation(async (text) => [text]);
        const { subtitleAnnotations, subtitleAnnotationsUpdated } = makeSubtitleAnnotations(
            makeSettings(makeDictionaryTracks(makeDictionaryTrack({ dictionaryColorizeSubtitles: true })))
        );
        let playerSubtitles = [makeSubtitle(), makeSubtitle({ index: 1, start: 2000, end: 3000 })];
        const completed = new Promise<void>((resolve) => {
            subtitleAnnotationsUpdated.mockImplementation((updatedSubtitles) => {
                playerSubtitles = playerSubtitles.map((subtitle) => {
                    const update = updatedSubtitles.find((updated) => updated.index === subtitle.index);
                    return update ? { ...subtitle, text: update.text, tokenization: update.tokenization } : subtitle;
                });
                subtitleAnnotations.setSubtitles(playerSubtitles, []);
                if (updatedSubtitles.some((subtitle) => subtitle.index === 1)) resolve();
            });
        });

        subtitleAnnotations.setSubtitles(playerSubtitles, []);
        await completed;

        expect(subtitleAnnotations.subtitles.map((subtitle) => subtitle.tokenization?.tokens.length)).toEqual([1, 1]);
        expect(playerSubtitles.map((subtitle) => subtitle.tokenization?.tokens.length)).toEqual([1, 1]);
    });

    it('keeps completed cue processing while later batches insert and correct cues', async () => {
        vi.useFakeTimers();
        vi.spyOn(Yomitan.prototype, 'getSupportsBulkFrequency').mockReturnValue(true);
        vi.spyOn(Yomitan.prototype, 'frequency').mockResolvedValue(7);
        vi.spyOn(Yomitan.prototype, 'getSupportsBulkPitchAccent').mockReturnValue(true);
        vi.spyOn(Yomitan.prototype, 'pitchAccent').mockResolvedValue(null);
        vi.spyOn(Yomitan.prototype, 'version').mockResolvedValue('0.0.0.0');
        mockTokenizeBulk(async (texts) => texts.map((text) => [{ text, reading: '' }]));
        const tokenize = vi
            .spyOn(Yomitan.prototype, 'tokenize')
            .mockImplementation(async (text) => [[{ text, reading: '' }]]);
        vi.spyOn(Yomitan.prototype, 'lemmatize').mockImplementation(async (text) => [text]);
        const { subtitleAnnotations } = makeSubtitleAnnotations(
            makeSettings(makeDictionaryTracks(makeDictionaryTrack({ dictionaryColorizeSubtitles: true })))
        );
        const first = makeSubtitle({
            text: 'first',
            originalText: 'first',
            source: { loadId: 'stream', cueId: 0 },
            start: 3000,
            end: 4000,
        });
        const sources = [{ track: 0, loadId: 'stream', name: 'subtitles', status: 'loading' }] as const;
        subtitleAnnotations.bind();
        try {
            subtitleAnnotations.setSubtitles([first], sources);
            await vi.advanceTimersByTimeAsync(0);
            const originalTokens = subtitleAnnotations.subtitles[0].tokenization;
            const earlier = makeSubtitle({
                text: 'earlier',
                originalText: 'earlier',
                source: { loadId: 'stream', cueId: 1 },
            });
            subtitleAnnotations.setSubtitles([earlier, { ...first, index: 1 }], sources);
            await vi.advanceTimersByTimeAsync(10100); // The refresh cadence, then a tick to build the prefetched cue
            expect(subtitleAnnotations.subtitles[1].tokenization).toBe(originalTokens);
            expect(tokenize.mock.calls.filter(([text]) => text === 'first')).toHaveLength(1);
            expect(tokenize.mock.calls.some(([text]) => text === 'earlier')).toBe(true);
            subtitleAnnotations.setSubtitles(
                [
                    { ...earlier, text: 'corrected', originalText: 'corrected' },
                    { ...first, index: 1 },
                ],
                sources
            );
            await vi.advanceTimersByTimeAsync(10100);
            expect(tokenize.mock.calls.some(([text]) => text === 'corrected')).toBe(true);
            expect(subtitleAnnotations.subtitles[1].tokenization).toBe(originalTokens);
        } finally {
            subtitleAnnotations.unbind();
        }
    });

    it.each(['complete', 'failed'] as const)(
        'applies the latest pending collection and %s state after in-flight work',
        async (status) => {
            vi.useFakeTimers();
            vi.spyOn(Yomitan.prototype, 'getSupportsBulkFrequency').mockReturnValue(true);
            vi.spyOn(Yomitan.prototype, 'frequency').mockResolvedValue(7);
            vi.spyOn(Yomitan.prototype, 'getSupportsBulkPitchAccent').mockReturnValue(true);
            vi.spyOn(Yomitan.prototype, 'pitchAccent').mockResolvedValue(null);
            let release!: () => void;
            let started!: () => void;
            const startedPromise = new Promise<void>((resolve) => {
                started = resolve;
            });
            const gate = new Promise<void>((resolve) => {
                release = resolve;
            });
            vi.spyOn(Yomitan.prototype, 'version').mockResolvedValue('0.0.0.0');
            mockTokenizeBulk(async (texts) => texts.map((text) => [{ text, reading: '' }]));
            const tokenize = vi.spyOn(Yomitan.prototype, 'tokenize').mockImplementation(async (text) => {
                if (text === 'first') {
                    started();
                    await gate;
                }
                return [[{ text, reading: '' }]];
            });
            vi.spyOn(Yomitan.prototype, 'lemmatize').mockImplementation(async (text) => [text]);
            const { subtitleAnnotations, subtitleAnnotationsUpdated, storage } = makeSubtitleAnnotations(
                makeSettings(
                    makeDictionaryTracks(
                        makeDictionaryTrack({
                            dictionaryColorizeSubtitles: true,
                            dictionaryAutoGenerateStatistics: true,
                        })
                    )
                )
            );
            const first = makeSubtitle({
                text: 'first',
                originalText: 'first',
                source: { loadId: 'stream', cueId: 0 },
                start: 3000,
                end: 4000,
            });
            const sources = [{ track: 0, loadId: 'stream', name: 'subtitles', status: 'loading' }] as const;
            subtitleAnnotations.bind();
            try {
                subtitleAnnotations.setSubtitles([first], sources);
                await startedPromise;
                subtitleAnnotations.setSubtitles(
                    [
                        makeSubtitle({
                            text: 'earlier',
                            originalText: 'earlier',
                            source: { loadId: 'stream', cueId: 1 },
                        }),
                        { ...first, index: 1 },
                    ],
                    sources
                );
                subtitleAnnotations.setSubtitles(
                    [
                        makeSubtitle({
                            text: 'latest',
                            originalText: 'latest',
                            source: { loadId: 'stream', cueId: 1 },
                        }),
                        { ...first, index: 1 },
                    ],
                    [{ ...sources[0], status }]
                );
                release();
                await vi.advanceTimersByTimeAsync(0);
                expect(subtitleAnnotations.subtitles[1].tokenization?.tokens).toHaveLength(1);
                expect(subtitleAnnotations.subtitles[0].tokenization).toBeUndefined();
                expect(tokenize.mock.calls.filter(([text]) => text === 'first')).toHaveLength(1);
                await vi.advanceTimersByTimeAsync(10000);
                expect(
                    subtitleAnnotations.subtitles.map((cue) => [
                        cue.originalText,
                        cue.index,
                        cue.tokenization?.tokens.length,
                    ])
                ).toEqual([
                    ['latest', 0, 1],
                    ['first', 1, 1],
                ]);
                expect(
                    subtitleAnnotationsUpdated.mock.calls
                        .flatMap(([cues]) => cues)
                        .every((cue) => cue.index === (cue.source?.cueId === 0 ? 1 : 0))
                ).toBe(true);
                expect(tokenize.mock.calls.some(([text]) => text === 'earlier')).toBe(false);
                const snapshot = storage.publishStatisticsSnapshot.mock.calls
                    .map((call) => call[1] as DictionaryStatisticsSnapshot | undefined)
                    .findLast((snapshot) => snapshot !== undefined);
                expect(snapshot?.snapshots[0]).toMatchObject({
                    sourceStatus: status,
                    progress: { current: 2, total: 2 },
                });
            } finally {
                release();
                subtitleAnnotations.unbind();
            }
        }
    );

    it('restores raw subtitle data when an enabled track is switched off', () => {
        const enabled = makeDictionaryTrack({ dictionaryColorizeSubtitles: true });
        const { subtitleAnnotations, subtitleAnnotationsUpdated } = makeSubtitleAnnotations(
            makeSettings(makeDictionaryTracks(enabled))
        );
        subtitleAnnotations.setSubtitles(
            [
                makeSubtitle({
                    text: 'annotated',
                    originalText: 'raw',
                    tokenization: { tokens: [makeToken({ states: [TokenState.IGNORED] })] },
                }),
            ],
            []
        );
        subtitleAnnotationsUpdated.mockClear();

        subtitleAnnotations.settingsUpdated(makeSettings(makeDictionaryTracks(makeDictionaryTrack())));

        expect(subtitleAnnotations.subtitles[0].text).toBe('raw');
        expect(subtitleAnnotations.subtitles[0].tokenization?.tokens[0]).toEqual({
            pos: [0, 4],
            readings: [],
            states: [],
        });
    });

    it('ignores local token saves before a track is initialized', async () => {
        const { subtitleAnnotations, storage } = makeSubtitleAnnotations();
        await subtitleAnnotations.saveTokenLocal(
            0,
            'word',
            TokenStatus.UNKNOWN,
            [TokenState.IGNORED],
            ApplyStrategy.ADD
        );
        expect(storage.saveRecordLocalBulk).not.toHaveBeenCalled();
    });

    it('binds provider callbacks and removes them on unbind', () => {
        const { subtitleAnnotations, storage } = makeSubtitleAnnotations();
        const removeAnkiBuild = vi.fn();
        const removeWaniKaniBuild = vi.fn();
        const removeAnkiCard = vi.fn();
        const removeSnapshot = vi.fn();
        const removeGeneration = vi.fn();
        storage.onBuildAnkiCacheStateChange.mockReturnValue(removeAnkiBuild);
        storage.onBuildWaniKaniCacheStateChange.mockReturnValue(removeWaniKaniBuild);
        storage.onAnkiCardModified.mockReturnValue(removeAnkiCard);
        storage.onRequestStatisticsSnapshot.mockReturnValue(removeSnapshot);
        storage.onRequestStatisticsGeneration.mockReturnValue(removeGeneration);

        subtitleAnnotations.bind();
        subtitleAnnotations.unbind();

        expect(storage.onBuildAnkiCacheStateChange).toHaveBeenCalledTimes(1);
        expect(storage.onBuildWaniKaniCacheStateChange).toHaveBeenCalledTimes(1);
        expect(removeAnkiBuild).toHaveBeenCalledTimes(1);
        expect(removeWaniKaniBuild).toHaveBeenCalledTimes(1);
        expect(removeAnkiCard).toHaveBeenCalledTimes(1);
        expect(removeSnapshot).toHaveBeenCalledTimes(1);
        expect(removeGeneration).toHaveBeenCalledTimes(1);
    });

    it('ignores targeted statistics requests for other media ids', async () => {
        const { subtitleAnnotations, storage } = makeSubtitleAnnotations();
        let onSnapshotRequest: ((mediaId?: string) => void) | undefined;
        let onGenerationRequest: ((mediaId?: string) => void) | undefined;
        storage.onRequestStatisticsSnapshot.mockImplementation((callback: (mediaId?: string) => void) => {
            onSnapshotRequest = callback;
            return () => {};
        });
        storage.onRequestStatisticsGeneration.mockImplementation((callback: (mediaId?: string) => void) => {
            onGenerationRequest = callback;
            return () => {};
        });
        const requestGenerationSpy = vi
            .spyOn(subtitleAnnotations, 'requestStatisticsGeneration')
            .mockImplementation(() => {});

        subtitleAnnotations.bind();
        try {
            onSnapshotRequest?.('other-media');
            await Promise.resolve();
            expect(storage.publishStatisticsSnapshot).not.toHaveBeenCalled();

            onSnapshotRequest?.('media-id');
            await Promise.resolve();
            expect(storage.publishStatisticsSnapshot).toHaveBeenCalledTimes(1);

            onGenerationRequest?.('other-media');
            expect(requestGenerationSpy).not.toHaveBeenCalled();

            onGenerationRequest?.('media-id');
            expect(requestGenerationSpy).toHaveBeenCalledTimes(1);

            onGenerationRequest?.(undefined);
            expect(requestGenerationSpy).toHaveBeenCalledTimes(2);
        } finally {
            subtitleAnnotations.unbind();
        }

        const broadcast = makeSubtitleAnnotations();
        let onBroadcastSnapshotRequest: ((mediaId?: string) => void) | undefined;
        broadcast.storage.onRequestStatisticsSnapshot.mockImplementation((callback: (mediaId?: string) => void) => {
            onBroadcastSnapshotRequest = callback;
            return () => {};
        });
        broadcast.subtitleAnnotations.bind();
        try {
            onBroadcastSnapshotRequest?.(undefined);
            await Promise.resolve();
            expect(broadcast.storage.publishStatisticsSnapshot).toHaveBeenCalledTimes(1);
        } finally {
            broadcast.subtitleAnnotations.unbind();
        }
    });

    it('tracks updated mediaId from getMediaId for targeted statistics requests and publications', async () => {
        let currentMediaId = 'media-1';
        const { subtitleAnnotations, storage } = makeSubtitleAnnotations(undefined, undefined, () => currentMediaId);
        let onSnapshotRequest: ((mediaId?: string) => void) | undefined;
        let onGenerationRequest: ((mediaId?: string) => void) | undefined;
        storage.onRequestStatisticsSnapshot.mockImplementation((callback: (mediaId?: string) => void) => {
            onSnapshotRequest = callback;
            return () => {};
        });
        storage.onRequestStatisticsGeneration.mockImplementation((callback: (mediaId?: string) => void) => {
            onGenerationRequest = callback;
            return () => {};
        });
        const requestGenerationSpy = vi
            .spyOn(subtitleAnnotations, 'requestStatisticsGeneration')
            .mockImplementation(() => {});

        subtitleAnnotations.bind();
        try {
            currentMediaId = 'media-2';

            onSnapshotRequest?.('media-1');
            await Promise.resolve();
            expect(storage.publishStatisticsSnapshot).not.toHaveBeenCalled();

            onSnapshotRequest?.('media-2');
            await Promise.resolve();
            expect(storage.publishStatisticsSnapshot).toHaveBeenCalledWith('media-2', undefined);

            onGenerationRequest?.('media-1');
            expect(requestGenerationSpy).not.toHaveBeenCalled();

            onGenerationRequest?.('media-2');
            expect(requestGenerationSpy).toHaveBeenCalledTimes(1);
        } finally {
            subtitleAnnotations.unbind();
        }
    });

    it('keeps imported ASCII and numeric readings visible when reused on a later subtitle', async () => {
        // Yomitan is an external service; keep annotation building and rendering real.
        vi.spyOn(Yomitan.prototype, 'version').mockResolvedValue('26.4.6');
        mockTokenizeBulk(async (texts) =>
            texts.map(() => [
                { text: 'MIU', reading: '' },
                { text: '007', reading: '' },
            ])
        );
        vi.spyOn(Yomitan.prototype, 'tokenize').mockResolvedValue([
            [{ text: 'MIU', reading: 'dictionary reading' }],
            [{ text: '007', reading: 'dictionary reading' }],
        ]);
        vi.spyOn(Yomitan.prototype, 'lemmatize').mockImplementation(async (text) => [text]);
        const track = makeDictionaryTrack({ dictionaryTokenReadingAnnotation: TokenReadingAnnotation.ALWAYS });
        const settings = makeSettings(makeDictionaryTracks(track));
        const { subtitleAnnotations, subtitleAnnotationsUpdated } = makeSubtitleAnnotations(settings);
        const completed = new Promise<void>((resolve) => {
            subtitleAnnotationsUpdated.mockImplementation((subtitles) => {
                if (subtitles.some((subtitle) => subtitle.index === 1)) resolve();
            });
        });

        subtitleAnnotations.setSubtitles(
            [
                makeSubtitle({
                    text: 'MIU007',
                    originalText: 'MIU007',
                    tokenization: {
                        tokens: [
                            makeToken({ pos: [0, 3], readings: [{ pos: [0, 3], reading: 'ミウ' }] }),
                            makeToken({ pos: [3, 6], readings: [{ pos: [0, 3], reading: 'ゼロゼロセブン' }] }),
                        ],
                    },
                }),
                makeSubtitle({ index: 1, text: 'MIU007', originalText: 'MIU007' }),
            ],
            []
        );
        await completed;

        const rendered = renderRichTextOntoSubtitles(
            subtitleAnnotations.subtitles,
            'video',
            settings.dictionaryTracks,
            { adaptiveWordVisibilityEnabled: true }
        );
        for (const index of [0, 1]) {
            const sink = document.createElement('div');
            sink.innerHTML = rendered.get(index)?.richText ?? '';
            expect(Array.from(sink.querySelectorAll('ruby'), (ruby) => ruby.firstChild?.textContent)).toEqual([
                'MIU',
                '007',
            ]);
            expect(Array.from(sink.querySelectorAll('rt'), (reading) => reading.textContent)).toEqual([
                'ミウ',
                'ゼロゼロセブン',
            ]);
        }
    });
});
