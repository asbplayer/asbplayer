import type { Fetcher, IndexedSubtitleModel, Token } from '@project/common';
import { vi } from 'vitest';
import { DictionaryProvider } from '@project/common/dictionary-db';
import {
    defaultSettings,
    SettingsProvider,
    TokenFrequencyAnnotation,
    TokenReadingAnnotation,
    TokenState,
    TokenStatus,
} from '@project/common/settings';
import type { AsbplayerSettings, DictionaryTrack } from '@project/common/settings';
import { MockSettingsStorage } from '@project/common/settings/mock-settings-storage';
import { SubtitleAnnotations } from '@project/common/annotations/subtitle-annotations';
import { Yomitan } from '@project/common/integrations/yomitan';
import type { TokenizedText } from '@project/common/integrations/yomitan';

export const cloneAnnotationConfig = (track: DictionaryTrack) => ({
    ...track.dictionaryTokenAnnotationConfig,
    video: {
        color: { ...track.dictionaryTokenAnnotationConfig.video.color },
        reading: { ...track.dictionaryTokenAnnotationConfig.video.reading },
        frequency: { ...track.dictionaryTokenAnnotationConfig.video.frequency },
        gloss: { ...track.dictionaryTokenAnnotationConfig.video.gloss },
        pitchAccent: { ...track.dictionaryTokenAnnotationConfig.video.pitchAccent },
    },
    subtitlePlayer: {
        color: { ...track.dictionaryTokenAnnotationConfig.subtitlePlayer.color },
        reading: { ...track.dictionaryTokenAnnotationConfig.subtitlePlayer.reading },
        frequency: { ...track.dictionaryTokenAnnotationConfig.subtitlePlayer.frequency },
        gloss: { ...track.dictionaryTokenAnnotationConfig.subtitlePlayer.gloss },
        pitchAccent: { ...track.dictionaryTokenAnnotationConfig.subtitlePlayer.pitchAccent },
    },
    onStatuses: track.dictionaryTokenAnnotationConfig.onStatuses.map((config) => ({ ...config })),
    onStates: track.dictionaryTokenAnnotationConfig.onStates.map((config) => ({ ...config })),
});

export const makeDictionaryTrack = (overrides?: Partial<DictionaryTrack>): DictionaryTrack => {
    const track = {
        ...defaultSettings.dictionaryTracks[0],
        dictionaryCollectWords: overrides?.dictionaryColorizeSubtitles ?? false,
        dictionaryAnkiDecks: [...defaultSettings.dictionaryTracks[0].dictionaryAnkiDecks],
        dictionaryAnkiWordFields: [...defaultSettings.dictionaryTracks[0].dictionaryAnkiWordFields],
        dictionaryAnkiSentenceFields: [...defaultSettings.dictionaryTracks[0].dictionaryAnkiSentenceFields],
        dictionaryTokenStatusColors: [...defaultSettings.dictionaryTracks[0].dictionaryTokenStatusColors],
        dictionaryTokenStatusConfig: defaultSettings.dictionaryTracks[0].dictionaryTokenStatusConfig.map((config) => ({
            ...config,
        })),
        ...overrides,
    };
    const playback = track.dictionaryPlaybackConfig;
    const clonePlaybackFeature = <T extends typeof playback.autoPause>(feature: T): T => ({
        ...feature,
        rules: { ...feature.rules },
        onStatuses: feature.onStatuses.map((config) => ({ ...config })),
        onStates: feature.onStates.map((config) => ({ ...config })),
    });
    const dictionaryPlaybackConfig = {
        selectOnPause: {
            onStatuses: playback.selectOnPause.onStatuses.map((trigger) => ({ ...trigger })),
            onStates: playback.selectOnPause.onStates.map((trigger) => ({ ...trigger })),
        },
        autoPause: clonePlaybackFeature(playback.autoPause),
        condensed: clonePlaybackFeature(playback.condensed),
        fastForward: {
            ...clonePlaybackFeature(playback.fastForward),
            rateByComprehension: { ...playback.fastForward.rateByComprehension },
        },
        repeat: clonePlaybackFeature(playback.repeat),
        wordVisibility: clonePlaybackFeature(playback.wordVisibility),
    };
    const dictionaryTokenAnnotationConfig = cloneAnnotationConfig(track);
    dictionaryTokenAnnotationConfig.colorizeEnabled = track.dictionaryColorizeSubtitles;

    for (const target of [dictionaryTokenAnnotationConfig.video, dictionaryTokenAnnotationConfig.subtitlePlayer]) {
        target.color.onHoverEnabled = track.dictionaryColorizeOnHoverOnly;
        target.reading.onHoverEnabled = track.dictionaryColorizeOnHoverOnly;
        target.frequency.onHoverEnabled = track.dictionaryColorizeOnHoverOnly;
    }

    for (const [status, config] of dictionaryTokenAnnotationConfig.onStatuses.entries()) {
        config.reading =
            track.dictionaryTokenReadingAnnotation === TokenReadingAnnotation.ALWAYS ||
            (track.dictionaryTokenReadingAnnotation === TokenReadingAnnotation.LEARNING_OR_BELOW &&
                status <= TokenStatus.LEARNING) ||
            (track.dictionaryTokenReadingAnnotation === TokenReadingAnnotation.UNKNOWN_OR_BELOW &&
                status <= TokenStatus.UNKNOWN);
        config.frequency =
            track.dictionaryTokenFrequencyAnnotation === TokenFrequencyAnnotation.ALWAYS ||
            (track.dictionaryTokenFrequencyAnnotation === TokenFrequencyAnnotation.UNCOLLECTED_ONLY &&
                status === TokenStatus.UNCOLLECTED);
    }
    dictionaryTokenAnnotationConfig.onStates[TokenState.IGNORED].reading =
        track.dictionaryDisplayIgnoredTokenReadings &&
        track.dictionaryTokenReadingAnnotation !== TokenReadingAnnotation.NEVER;

    return { ...track, dictionaryPlaybackConfig, dictionaryTokenAnnotationConfig };
};

export const makeDictionaryTracks = (track = makeDictionaryTrack()) =>
    defaultSettings.dictionaryTracks.map((_, index) => (index === 0 ? track : makeDictionaryTrack()));

export const makeSettings = (dictionaryTracks = makeDictionaryTracks()): AsbplayerSettings => ({
    ...defaultSettings,
    dictionaryTracks,
});

export const makeSubtitle = (overrides: Record<string, unknown> = {}): IndexedSubtitleModel => ({
    text: 'word',
    originalText: 'word',
    start: 0,
    originalStart: 0,
    end: 1000,
    originalEnd: 1000,
    track: 0,
    index: 0,
    ...overrides,
});

export const makeToken = (overrides: Partial<Token> = {}): Token => ({
    pos: [0, 4],
    readings: [],
    states: [],
    status: TokenStatus.UNKNOWN,
    ...overrides,
});

export const makeStorage = () => ({
    getBulk: vi.fn(async () => ({})),
    getAllTokens: vi.fn(async () => ({})),
    getByLemmaBulk: vi.fn(async () => ({})),
    saveRecordLocalBulk: vi.fn(async () => ({ savedTokens: [] })),
    deleteRecordLocalBulk: vi.fn(async () => ({ deletedTokens: [] })),
    deleteProfile: vi.fn(async () => ({})),
    exportRecordLocalBulk: vi.fn(async () => ({ exportedRecords: [] })),
    importRecordLocalBulk: vi.fn(async () => ({ importedTokens: [] })),
    getRecords: vi.fn(async () => ({ tokenRecords: [], ankiCardRecords: {}, waniKaniSubjectRecords: {} })),
    updateRecords: vi.fn(async () => ({ savedTokens: [], deletedTokens: [] })),
    deleteRecords: vi.fn(async () => ({ deletedTokens: [] })),
    buildAnkiCache: vi.fn(async () => undefined),
    buildWaniKaniCache: vi.fn(async () => undefined),
    ankiCardWasModified: vi.fn(),
    onAnkiCardModified: vi.fn().mockReturnValue(vi.fn()),
    onBuildAnkiCacheStateChange: vi.fn().mockReturnValue(vi.fn()),
    onBuildWaniKaniCacheStateChange: vi.fn().mockReturnValue(vi.fn()),
    publishStatisticsSnapshot: vi.fn(),
    onStatisticsSnapshot: vi.fn().mockReturnValue(vi.fn()),
    requestStatisticsSnapshot: vi.fn(),
    onRequestStatisticsSnapshot: vi.fn().mockReturnValue(vi.fn()),
    requestStatisticsGeneration: vi.fn(),
    onRequestStatisticsGeneration: vi.fn().mockReturnValue(vi.fn()),
    requestStatisticsSeek: vi.fn(),
    onRequestStatisticsSeek: vi.fn().mockReturnValue(vi.fn()),
    requestStatisticsMineSentences: vi.fn(),
    onRequestStatisticsMineSentences: vi.fn().mockReturnValue(vi.fn()),
    _removeCallback: vi.fn(),
});

export const makeSubtitleAnnotations = (settings = makeSettings(), fetcher?: Fetcher) => {
    const storage = makeStorage();
    const provider = new DictionaryProvider(storage as any);
    const settingsStorage = new MockSettingsStorage();
    settingsStorage.setData(settings);
    const settingsProvider = new SettingsProvider(settingsStorage);
    const subtitleAnnotationsUpdated = vi.fn<ConstructorParameters<typeof SubtitleAnnotations>[4]>();
    const subtitleAnnotations = new SubtitleAnnotations(
        provider,
        settingsProvider,
        { showingCheckRadiusMs: 150 },
        'media-id',
        subtitleAnnotationsUpdated,
        undefined,
        fetcher
    );

    return { subtitleAnnotations, storage, settingsProvider, subtitleAnnotationsUpdated };
};

/**
 * Stubs Yomitan's bulk tokenization and keeps hasTokenization in step with it, like Yomitan's own cache: a text
 * counts as tokenized once a call including it resolves. Returns the tokenized texts.
 */
export const mockTokenizeBulk = (tokenize: (texts: string[]) => Promise<TokenizedText>) => {
    const tokenizedTexts = new Set<string>();
    vi.spyOn(Yomitan.prototype, 'tokenizeBulk').mockImplementation(async (texts) => {
        const tokens = await tokenize(texts);
        for (const text of texts) tokenizedTexts.add(text);
        return tokens;
    });
    vi.spyOn(Yomitan.prototype, 'hasTokenization').mockImplementation((text) => tokenizedTexts.has(text));
    return tokenizedTexts;
};
