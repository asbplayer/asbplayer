import {
    subtitleKey,
    sameSubtitleText,
    diffCues,
    sameSubtitleSourceContent,
} from '@project/common/subtitle-reader/subtitle-stream';
import type { SubtitleSourceState } from '@project/common/subtitle-reader/subtitle-stream';
import { asbError, asbTrace } from '@project/common/log';
import {
    arrayEquals,
    HAS_LETTER_REGEX,
    inBatches,
    iterateOverStringInBlocks,
    areTokenizationsEqual,
    normalizeToken,
} from '@project/common/util';
import type {
    DictionaryBuildAnkiCacheState,
    DictionaryBuildWaniKaniCacheState,
    Fetcher,
    IndexedSubtitleModel,
    Token,
    Tokenization,
    TokenizedSubtitleModel,
    TokenReading,
} from '@project/common';
import type {
    ApplyStrategy,
    AsbplayerSettings,
    DictionaryTrack,
    SettingsProvider,
    TokenStatus,
} from '@project/common/settings';
import {
    areDictionaryTracksEqual,
    areDictionaryTracksRenderOnly,
    dictionaryCollectWordsEnabled,
    dictionaryStatusCollectionEnabled,
    dictionaryTrackEnabled,
    getEnabledAnnotations,
    getFullyKnownTokenStatus,
    shouldUseAnnotation,
    TokenState,
} from '@project/common/settings';
import type { DictionaryProvider, TokenResults } from '@project/common/dictionary-db';
import { DictionaryStatistics } from '@project/common/dictionary-statistics';
import type { SubtitleSlice } from '@project/common/subtitle-collection';
import { Yomitan } from '@project/common/integrations/yomitan';
import type { InternalToken } from '@project/common/annotations/render-annotations';
import { TrackState } from '@project/common/annotations/track-state';
import { resolveTokenStatus } from '@project/common/annotations/token-collection';
import { AnkiAnnotations } from '@project/common/annotations/anki-annotations';
import { WaniKaniAnnotations } from '@project/common/annotations/wanikani-annotations';

const TOKEN_CACHE_BUILD_AHEAD_INIT = 10;
const TOKEN_CACHE_BUILD_AHEAD = 100;
const TOKEN_CACHE_BUILD_AHEAD_THRESHOLD = 10; // Only build ahead with only this many rich subtitles left
const TOKEN_CACHE_BATCH_SIZE = 1; // Processing more than 1 at a time is slower
const TOKEN_CACHE_DEFAULT_REFRESH_INTERVAL = 10000;
const TOKEN_CACHE_STATISTICS_REFRESH_INTERVAL = 1000;
const YOMITAN_RETRY_DELAY = 10000;
const DICTIONARY_RETRY_DELAY = 2000; // Short so saves recover quickly, long enough not to flood a failing dictionary
const PREFETCH_BATCH_SIZE = 10; // Bounds how long a newly needed line waits behind a running prefetch (10 was measured to be optimal)
const ANNOTATIONS_UPDATE_BATCH_SIZE = 100;
const ANNOTATIONS_UPDATE_BATCH_DELAY = 1000;

export interface InternalSubtitleModel extends TokenizedSubtitleModel {
    text: string;
    __tokenized?: boolean;
}

export interface BuildAnnotationsOptions {
    dictionaryProvider: DictionaryProvider;
    settingsProvider: SettingsProvider;
    getMediaId: () => string;
    subtitlesAt: (timestamp: number) => SubtitleSlice<IndexedSubtitleModel>;
    subtitleAnnotationsUpdated: (
        updatedSubtitles: readonly IndexedSubtitleModel[],
        dictionaryTracks: readonly DictionaryTrack[]
    ) => void;
    getMediaTimeMs?: () => number;
    fetcher?: Fetcher;
}

function untokenize(s: InternalSubtitleModel) {
    s.__tokenized = undefined;
    if (s.tokenization) {
        const tokens = s.tokenization.tokens.filter((t) => !(t as InternalToken).__internal);
        s.tokenization = tokens.length
            ? { tokens: tokens.map(({ pos, readings }) => ({ pos, readings, states: [] })) }
            : undefined;
    }
    if (s.originalText !== undefined) s.text = s.originalText;
}

export class BuildAnnotations {
    private readonly options: BuildAnnotationsOptions;
    private subtitles: InternalSubtitleModel[] = [];
    private sources: readonly SubtitleSourceState[] = [];
    private pendingSubtitles?: { subtitles: InternalSubtitleModel[]; sources: readonly SubtitleSourceState[] };
    private readonly dictionaryStatistics: DictionaryStatistics;
    private totalSubtitlesPerTrack = new Map<number, number>();
    private statisticsBatchProcessedIndex = 0;
    private statisticsProcessedSubtitleIndexesByTrack = new Map<number, Set<number>>();
    private generateStatistics?: boolean; // A manual trigger will keep this a true for the remainder of this class's lifetime, unless auto is toggled off.
    private statisticsBatchRequested = false; // Protect runnable statistics work from foreground cancellation.
    private profile: string | undefined | null = null;
    private readonly ankiAnnotations: AnkiAnnotations;
    private readonly waniKaniAnnotations: WaniKaniAnnotations;
    private trackStates: TrackState[] = [];
    private refreshCache = new Set<number>(); // Re-processes these indexes on next build
    private deferredRefreshCache = new Set<number>(); // Refresh after statistics and the current annotation window finish
    private erroredCache = new Set<number>(); // Re-processes these indexes if they are in the build threshold
    private tokenToIndexesCache = new Map<string, Set<number>>();
    private tokensForRefresh = new Set<string>();
    private externalTokenReadings = new Map<string, Map<number, TokenReading[]>>();
    private annotationsLastRefresh = Date.now();
    private annotationsBuilding = false;
    private annotationsBuildingCurrentIndexes = new Set<number>();
    private shouldCancelBuild = false; // Set to true to stop current build, checked after each async calls
    private pendingBuild?: { annotationsStartIndex: number; annotationsEndIndex: number; init?: boolean };
    private pendingPublicationIndexes = new Set<number>();
    private publicationTimeout?: ReturnType<typeof setTimeout>;
    private tokenRequestFailedTrackStates = new Set<TrackState>(); // Settings changes replace track states mid-build
    private prefetchRequest: readonly IndexedSubtitleModel[] = []; // Latest lines builds need Yomitan data for
    private prefetching = false;
    private prefetchedSinceBuild = false;
    private buildLowerThreshold = 0;
    private buildUpperThreshold = 0;
    private initialized = false; // The first build after startup/reset has been completed
    private showingSubtitles?: IndexedSubtitleModel[];
    private showingNeedsRefreshCount = 0;
    private glossUpdateCounts = { resolved: 0, missing: 0, pending: 0, deferred: 0 };

    constructor(options: BuildAnnotationsOptions) {
        this.options = options;
        this.dictionaryStatistics = new DictionaryStatistics(
            options.settingsProvider,
            options.dictionaryProvider,
            options.getMediaId
        );
        this.ankiAnnotations = new AnkiAnnotations({
            dictionaryProvider: options.dictionaryProvider,
            settingsProvider: options.settingsProvider,
            fetcher: options.fetcher,
            getProfile: () => this.profile,
            getTracks: () => this.trackStates,
            generateStatistics: () => this.generateStatistics,
            tokensWereModified: (tokens) => this.tokensWereModified(tokens),
            replaceStatisticsSnapshot: (snapshot) => this.dictionaryStatistics.replaceAnkiSnapshot(snapshot),
        });
        this.waniKaniAnnotations = new WaniKaniAnnotations({
            dictionaryProvider: options.dictionaryProvider,
            getProfile: () => this.profile,
            getTracks: () => this.trackStates,
            generateStatistics: () => this.generateStatistics,
            tokensWereModified: (tokens) => this.tokensWereModified(tokens),
            replaceStatisticsSnapshots: (snapshots) => this.dictionaryStatistics.replaceWaniKaniSnapshots(snapshots),
        });
    }

    get dictionaryTracks(): readonly DictionaryTrack[] {
        return this.trackStates.map((ts) => ts.dt);
    }

    setSubtitles(
        subtitles: InternalSubtitleModel[],
        { shouldReset, sources }: { shouldReset: boolean; sources: readonly SubtitleSourceState[] }
    ): void {
        const collectionChanged =
            subtitles.length !== this.subtitles.length ||
            subtitles.some((cue, index) => {
                const previous = this.subtitles[index];
                return (
                    previous === undefined ||
                    subtitleKey(cue) !== subtitleKey(previous) ||
                    !sameSubtitleText(cue, previous) ||
                    cue.tokenization !== previous.tokenization
                );
            });
        const timingChanged =
            !collectionChanged &&
            subtitles.some(
                (cue, index) => cue.start !== this.subtitles[index].start || cue.end !== this.subtitles[index].end
            );
        if (!shouldReset && this.annotationsBuilding && (collectionChanged || this.pendingSubtitles)) {
            this.pendingSubtitles = { subtitles, sources }; // Finish against the current indexes, then reconcile the latest collection by cue identity.
            return;
        }
        if (shouldReset) this.pendingSubtitles = undefined;
        if (!shouldReset && collectionChanged) this.reconcileSubtitles(subtitles, sources);
        if (!shouldReset && timingChanged) {
            this.dictionaryStatistics.reconcileSubtitles(
                subtitles,
                new Map(subtitles.map((cue) => [cue.index, cue.index])),
                sources,
                this.statisticsProcessedSubtitleIndexesByTrack
            );
        }
        this.subtitles = subtitles;
        this.sources = sources;
        this.totalSubtitlesPerTrack.clear();
        for (const subtitle of subtitles) {
            this.totalSubtitlesPerTrack.set(subtitle.track, (this.totalSubtitlesPerTrack.get(subtitle.track) ?? 0) + 1);
        }
        this.updateExternalTokenReadings(subtitles);
        if (!shouldReset) {
            this.dictionaryStatistics.setSourceStates(sources);
            return;
        }

        this.reset();
        this.refreshCache.clear();
        this.deferredRefreshCache.clear();
        this.erroredCache.clear();
        this.tokenToIndexesCache.clear();
        this.tokensForRefresh.clear();
    }

    private updateExternalTokenReadings(subtitles: readonly InternalSubtitleModel[]): void {
        this.externalTokenReadings.clear();
        for (const subtitle of subtitles) {
            if (!subtitle.tokenization) continue;
            for (const token of subtitle.tokenization.tokens) {
                if ((token as InternalToken).__internal || !token.readings.length) continue;
                const tokenText = subtitle.text.substring(token.pos[0], token.pos[1]);
                let externalReadings = this.externalTokenReadings.get(tokenText);
                if (!externalReadings) {
                    externalReadings = new Map();
                    this.externalTokenReadings.set(tokenText, externalReadings);
                }
                externalReadings.set(subtitle.track, token.readings);
            }
        }
    }

    private reconcileSubtitles(subtitles: InternalSubtitleModel[], sources: readonly SubtitleSourceState[]) {
        const diff = diffCues(this.subtitles, subtitles, sameSubtitleSourceContent);
        const oldToNewIndexes = new Map<number, number>();
        for (const { previous, next } of diff.retained) {
            next.text = previous.text;
            next.tokenization = previous.tokenization;
            next.__tokenized = previous.__tokenized;
            oldToNewIndexes.set(previous.index, next.index);
        }
        const remap = (values: Iterable<number>) => {
            const indexes = new Set<number>();
            for (const index of values) {
                const mapped = oldToNewIndexes.get(index);
                if (mapped !== undefined) indexes.add(mapped);
            }
            return indexes;
        };
        this.refreshCache = remap(this.refreshCache);
        this.deferredRefreshCache = remap(this.deferredRefreshCache);
        this.erroredCache = remap(this.erroredCache);
        this.pendingPublicationIndexes = remap(this.pendingPublicationIndexes);
        for (const [token, values] of this.tokenToIndexesCache) this.tokenToIndexesCache.set(token, remap(values));
        for (const [track, values] of this.statisticsProcessedSubtitleIndexesByTrack) {
            this.statisticsProcessedSubtitleIndexesByTrack.set(track, remap(values));
        }
        for (const state of this.trackStates) {
            const occurrences = [...state.indexTokenOccurrences];
            state.indexTokenOccurrences.clear();
            for (const [index, tokens] of occurrences) {
                const mapped = oldToNewIndexes.get(index);
                if (mapped !== undefined) state.indexTokenOccurrences.set(mapped, tokens);
            }
        }
        this.dictionaryStatistics.reconcileSubtitles(
            subtitles,
            oldToNewIndexes,
            sources,
            this.statisticsProcessedSubtitleIndexesByTrack
        );
        // Positional lookahead coverage may no longer include newly inserted or corrected cues.
        this.buildLowerThreshold = 0;
        this.buildUpperThreshold = 0;
        const firstUnprocessed = subtitles.findIndex(
            (cue) =>
                this.isTrackEnabled(cue.track) &&
                !this.statisticsProcessedSubtitleIndexesByTrack.get(cue.track)?.has(cue.index)
        );
        this.statisticsBatchProcessedIndex = firstUnprocessed === -1 ? subtitles.length : firstUnprocessed;
        this.showingSubtitles = this.showingSubtitles?.flatMap((cue) => {
            const index = oldToNewIndexes.get(cue.index);
            return index === undefined ? [] : [subtitles[index]];
        });
    }

    private reset(): void {
        this.pendingPublicationIndexes.clear();
        clearTimeout(this.publicationTimeout);
        this.publicationTimeout = undefined;
        asbTrace('annotations/cache', 'Resetting annotation cache', {
            annotationsBuilding: this.annotationsBuilding,
            subtitleCount: this.subtitles.length,
            trackCount: this.trackStates.length,
        });
        if (this.annotationsBuilding) this.shouldCancelBuild = true;
        this.pendingBuild = undefined;
        this.profile = null;
        this.ankiAnnotations.reset();
        this.waniKaniAnnotations.reset();
        this.trackStates.forEach((ts) => ts.resetYomitan());
        this.trackStates = [];
        this.showingSubtitles = undefined;
        this.showingNeedsRefreshCount = 0;
        this.dictionaryStatistics.reset();
        this.statisticsBatchProcessedIndex = 0;
        this.statisticsProcessedSubtitleIndexesByTrack.clear();
        this.statisticsBatchRequested = false;
        this.annotationsLastRefresh = Date.now();
        this.subtitles.forEach(untokenize);
        this.buildLowerThreshold = 0;
        this.buildUpperThreshold = 0;
        this.initialized = false;
    }

    profileChanged(settings?: AsbplayerSettings): void {
        if (settings) {
            this.updateSettings(settings, { force: true });
        } else {
            void this.options.settingsProvider
                .getAll()
                .then((currentSettings) => this.updateSettings(currentSettings, { force: true }))
                .catch((error) => asbError('annotations/settings', 'Failed to refresh profile settings:', error));
        }
    }

    updateSettings(settings: AsbplayerSettings, options: { readonly force: boolean } = { force: false }): void {
        const ankiSettingsChanged = this.ankiAnnotations.updateSettings(settings);
        asbTrace('annotations/settings', 'Annotation settings update received', {
            ankiSettingsChanged,
            configuredTrackCount: settings.dictionaryTracks.length,
            initializedTrackCount: this.trackStates.length,
        });
        let settingsAreEqual =
            !options.force && !ankiSettingsChanged && this.trackStates.length === settings.dictionaryTracks.length;
        let renderSettingsChanged = false;
        for (const [index, dt] of settings.dictionaryTracks.entries()) {
            const ts = this.trackStates[index];
            if (ts && areDictionaryTracksEqual(ts.dt, dt)) continue;
            if (ts && areDictionaryTracksRenderOnly(ts.dt, dt)) {
                renderSettingsChanged = true;
                continue;
            }
            settingsAreEqual = false;
            break;
        }
        if (settingsAreEqual) {
            if (renderSettingsChanged) {
                asbTrace('annotations/settings', 'Applying render-only annotation settings', {
                    trackCount: settings.dictionaryTracks.length,
                });
                for (const [index, dt] of settings.dictionaryTracks.entries()) {
                    const ts = this.trackStates[index];
                    if (ts && !areDictionaryTracksEqual(ts.dt, dt)) ts.updateDictionaryTrack(dt);
                }
                const tokenizedSubtitles = this.subtitles.filter((s) => s.tokenization);
                this.queuePublication(tokenizedSubtitles);
            } else {
                asbTrace('annotations/settings', 'Ignoring unchanged annotation settings');
            }
            return;
        }

        this.updateGenerateStatistics(this.dictionaryTracks, settings.dictionaryTracks);
        const subtitlesToReset: InternalSubtitleModel[] = []; // Tracks that went from enabled to disabled need all subscribers to purge their richText
        for (const index of this.pendingPublicationIndexes) {
            const subtitle = this.subtitles[index];
            const newDt = settings.dictionaryTracks[subtitle.track];
            if (!newDt || !dictionaryTrackEnabled(newDt)) subtitlesToReset.push(subtitle);
        }
        for (const ts of this.trackStates) {
            if (!dictionaryTrackEnabled(ts.dt)) continue; // Already disabled
            const newDt = settings.dictionaryTracks[ts.track];
            if (newDt && dictionaryTrackEnabled(newDt)) continue; // We will be processing, keep current richText on screen until then
            subtitlesToReset.push(...this.subtitles.filter((s) => s.track === ts.track));
            ts.updateDictionaryTrack(newDt);
        }
        this.reset();
        this.trackStates = settings.dictionaryTracks.map((dt, track) => new TrackState(track, dt));
        if (subtitlesToReset.length) {
            asbTrace('annotations/settings', 'Clearing annotations for disabled tracks', {
                subtitleCount: subtitlesToReset.length,
            });
            this.queuePublication(subtitlesToReset);
        }
        const { annotationsStartIndex, annotationsEndIndex } = this.getAnnotationsIndexes(true);
        asbTrace('annotations/settings', 'Scheduling annotation rebuild after settings update', {
            annotationsStartIndex,
            annotationsEndIndex,
            building: this.annotationsBuilding,
        });
        if (this.annotationsBuilding) {
            this.pendingBuild = { annotationsStartIndex, annotationsEndIndex, init: true };
        } else {
            void this.build(annotationsStartIndex, annotationsEndIndex, true);
        }
    }

    private queuePublication(subtitles: readonly IndexedSubtitleModel[]): void {
        for (const subtitle of subtitles) this.pendingPublicationIndexes.add(subtitle.index);
        this.schedulePublication();
    }

    private schedulePublication(): void {
        if (!this.pendingPublicationIndexes.size || this.publicationTimeout !== undefined) return;
        this.publicationTimeout = setTimeout(() => this.publishQueuedAnnotations(), 0);
    }

    private publishQueuedAnnotations(): void {
        this.publicationTimeout = undefined;
        if (this.pendingSubtitles || !this.pendingPublicationIndexes.size) return;

        const batch: InternalSubtitleModel[] = [];
        if (this.options.getMediaTimeMs) {
            const { annotationsStartIndex, annotationsEndIndex } = this.getAnnotationsIndexes(true);
            const indexEnd = Math.min(annotationsEndIndex, this.subtitles.length);
            for (
                let index = annotationsStartIndex;
                index < indexEnd && batch.length < ANNOTATIONS_UPDATE_BATCH_SIZE;
                index++
            ) {
                if (this.pendingPublicationIndexes.delete(index)) batch.push(this.subtitles[index]);
            }
        }
        for (const index of this.pendingPublicationIndexes) {
            if (batch.length === ANNOTATIONS_UPDATE_BATCH_SIZE) break;
            this.pendingPublicationIndexes.delete(index);
            batch.push(this.subtitles[index]);
        }

        this.publicationTimeout = setTimeout(() => this.publishQueuedAnnotations(), ANNOTATIONS_UPDATE_BATCH_DELAY);
        try {
            this.options.subtitleAnnotationsUpdated(batch, this.dictionaryTracks);
        } catch (error) {
            asbError('annotations/publication', 'Failed to publish annotation updates:', error);
        }
    }

    tokensWereModified(modifiedTokens: string[]): void {
        for (const token of modifiedTokens) this.tokensForRefresh.add(normalizeToken(token));
    }

    buildAnkiCacheStateChange(state: DictionaryBuildAnkiCacheState): void {
        this.ankiAnnotations.cacheStateChanged(state);
    }

    buildWaniKaniCacheStateChange(state: DictionaryBuildWaniKaniCacheState): void {
        this.waniKaniAnnotations.cacheStateChanged(state);
    }

    ankiCardWasModified(): void {
        this.ankiAnnotations.cardWasModified();
    }

    async saveTokenLocal(
        track: number,
        token: string,
        status: TokenStatus | null,
        states: TokenState[],
        applyStates: ApplyStrategy
    ): Promise<void> {
        asbTrace('annotations/local-status', 'Saving local token status', {
            applyStates,
            stateCount: states.length,
            status,
            token,
            track,
        });
        if (this.profile === null) return;
        const profile = this.profile;
        const ts = this.trackStates[track];
        if (!ts?.yt || !dictionaryCollectWordsEnabled(ts.dt)) return;
        const lemmas = await ts.yt.lemmatize(token);
        if (!lemmas) return;
        await this.options.dictionaryProvider.saveRecordLocalBulk(
            profile,
            [{ token, status, lemmas, states }],
            applyStates
        );
        this.tokensForRefresh.add(normalizeToken(token));
        for (const lemma of lemmas) this.tokensForRefresh.add(normalizeToken(lemma));
        asbTrace('annotations/local-status', 'Local token status saved', {
            token,
            lemmas,
            refreshTokenCount: this.tokensForRefresh.size,
            track,
        });
    }

    requestStatisticsGeneration(): void {
        asbTrace('annotations/statistics', 'Statistics generation requested');
        this.generateStatistics = true;
    }

    publishStatisticsSnapshot(): void {
        this.dictionaryStatistics.publishSnapshot();
    }

    buildInitial(): Promise<boolean> {
        const { annotationsStartIndex, annotationsEndIndex } = this.getAnnotationsIndexes(true);
        return this.build(annotationsStartIndex, annotationsEndIndex, true);
    }

    async refresh(): Promise<void> {
        if (!this.subtitles.length || this.pendingSubtitles) return;
        if (this.pendingBuild && !this.annotationsBuilding) {
            const { annotationsStartIndex, annotationsEndIndex, init } = this.pendingBuild;
            this.pendingBuild = undefined;
            await this.build(annotationsStartIndex, annotationsEndIndex, init);
            return;
        }
        // While a prefetch runs, another build only helps once it delivers data or saved words need a refresh.
        const buildCanProgress = !this.prefetching || this.prefetchedSinceBuild || this.tokensForRefresh.size > 0;
        if (this.generateStatistics === true && this.initialized && this.statisticsBatch().length) {
            this.statisticsBatchRequested = true;
            if (buildCanProgress) {
                const { annotationsStartIndex, annotationsEndIndex } = this.getAnnotationsIndexes();
                void this.build(annotationsStartIndex, annotationsEndIndex);
            }
            this.annotationsLastRefresh = Date.now();
        }
        if (this.options.getMediaTimeMs) {
            const slice = this.options.subtitlesAt(this.options.getMediaTimeMs());
            const subtitlesAreNew =
                this.showingSubtitles === undefined ||
                !arrayEquals(slice.showing, this.showingSubtitles, (a, b) => a.index === b.index);
            if (subtitlesAreNew) {
                this.showingSubtitles = slice.showing;
                this.showingNeedsRefreshCount++;
                if (
                    this.annotationsBuilding &&
                    !this.statisticsBatchRequested &&
                    this.initialized &&
                    slice.showing.some(
                        (s) =>
                            !this.subtitles[s.index]?.__tokenized &&
                            this.isTrackEnabled(s.track) &&
                            !this.annotationsBuildingCurrentIndexes.has(s.index)
                    )
                ) {
                    this.shouldCancelBuild = true;
                }
            }
            if (this.showingNeedsRefreshCount && (buildCanProgress || subtitlesAreNew)) {
                const { annotationsStartIndex, annotationsEndIndex } = this.getAnnotationsIndexes(false, slice.showing);
                void this.build(annotationsStartIndex, annotationsEndIndex).then((res) => {
                    if (res) this.showingNeedsRefreshCount = Math.max(0, this.showingNeedsRefreshCount - 1);
                });
                this.annotationsLastRefresh = Date.now();
            }
        }
        if (
            (this.tokensForRefresh.size || // Don't force a build for this.refreshCache.size as it may update too frequently for token.frequency
                this.prefetchedSinceBuild ||
                (this.deferredRefreshCache.size &&
                    this.initialized &&
                    !(this.generateStatistics && this.statisticsBatch().length)) ||
                Date.now() - this.annotationsLastRefresh >= this.tokenCacheRefreshIntervalMs()) &&
            !this.showingNeedsRefreshCount
        ) {
            const { annotationsStartIndex, annotationsEndIndex } = this.getAnnotationsIndexes();
            void this.build(annotationsStartIndex, annotationsEndIndex);
            this.annotationsLastRefresh = Date.now();
        }
        this.ankiAnnotations.refreshIfDue();
        this.waniKaniAnnotations.refreshIfDue();
    }

    /**
     * Ready statistics batches run immediately. The shorter refresh interval applies
     * only while statistics are incomplete and token updates or retries are pending.
     */
    private tokenCacheRefreshIntervalMs(): number {
        if (!this.refreshCache.size && !this.erroredCache.size) return TOKEN_CACHE_DEFAULT_REFRESH_INTERVAL;
        for (const [track, indexes] of this.statisticsProcessedSubtitleIndexesByTrack) {
            if (indexes.size < (this.totalSubtitlesPerTrack.get(track) ?? 0)) {
                return TOKEN_CACHE_STATISTICS_REFRESH_INTERVAL;
            }
        }
        return TOKEN_CACHE_DEFAULT_REFRESH_INTERVAL;
    }

    private isTrackEnabled(track: number): boolean {
        const state = this.trackStates[track];
        return state !== undefined && dictionaryTrackEnabled(state.dt);
    }

    private shouldAutoGenerateStatistics(dictionaryTracks: readonly DictionaryTrack[]) {
        return dictionaryTracks.some((dt) => dictionaryTrackEnabled(dt) && dt.dictionaryAutoGenerateStatistics);
    }

    private updateGenerateStatistics(oldTracks: readonly DictionaryTrack[], newTracks: readonly DictionaryTrack[]) {
        const wasEnabled = this.shouldAutoGenerateStatistics(oldTracks);
        const nowEnabled = this.shouldAutoGenerateStatistics(newTracks);
        if (wasEnabled && !nowEnabled) this.generateStatistics = false;
        else this.generateStatistics = this.generateStatistics || nowEnabled;
    }

    /**
     * Background statistics wait for full batches while loading to avoid repeated small dictionary requests.
     * Terminal sources flush the remainder; foreground annotations do not wait for this threshold.
     */
    private statisticsBatch(startIndex = this.statisticsBatchProcessedIndex): InternalSubtitleModel[] {
        const batch: InternalSubtitleModel[] = [];
        let sourceFinished = false;
        for (let index = startIndex; index < this.subtitles.length && batch.length < TOKEN_CACHE_BUILD_AHEAD; index++) {
            const subtitle = this.subtitles[index];
            if (
                !this.isTrackEnabled(subtitle.track) ||
                this.statisticsProcessedSubtitleIndexesByTrack.get(subtitle.track)?.has(index)
            ) {
                continue;
            }
            batch.push(subtitle);
            if (this.sources.find((source) => source.track === subtitle.track)?.status !== 'loading') {
                sourceFinished = true;
            }
        }
        return batch.length === TOKEN_CACHE_BUILD_AHEAD || sourceFinished ? batch : [];
    }

    private getAnnotationsIndexes(init?: boolean, subtitles?: IndexedSubtitleModel[]) {
        if (!subtitles?.length) {
            if (this.options.getMediaTimeMs) {
                const slice = this.options.subtitlesAt(this.options.getMediaTimeMs());
                subtitles = slice.showing;
                if (!subtitles.length) subtitles = slice.nextToShow ?? [];
            } else {
                return { annotationsStartIndex: 0, annotationsEndIndex: this.subtitles.length };
            }
        }
        const tokenCacheBuildAhead = init ? TOKEN_CACHE_BUILD_AHEAD_INIT : TOKEN_CACHE_BUILD_AHEAD;
        if (!subtitles.length) return { annotationsStartIndex: 0, annotationsEndIndex: tokenCacheBuildAhead };
        return {
            annotationsStartIndex: Math.min(...subtitles.map((s) => s.index)),
            annotationsEndIndex: Math.max(...subtitles.map((s) => s.index)) + 1 + tokenCacheBuildAhead,
        };
    }

    private async build(annotationsStartIndex: number, annotationsEndIndex: number, init?: boolean): Promise<boolean> {
        if (!this.subtitles.length) {
            this.pendingBuild = undefined;
            return true;
        }
        if (this.annotationsBuilding) return false;

        this.pendingBuild = undefined;
        const requestedAnnotationsStartIndex = annotationsStartIndex;
        const requestedAnnotationsEndIndex = annotationsEndIndex;
        const startedAt = Date.now();
        const tokensRefreshed = new Set<string>();
        const skipTracks: number[] = [];
        let buildWasCancelled = false;
        let buildOutcome: 'completed' | 'cancelled' | 'retry' | 'skipped' = 'completed';
        let updateThresholds = false;
        let statisticsBatching = false;
        let builtNewTokenization = false;
        let selectedSubtitleCount = 0;
        let tokenizationAttemptCount = 0;
        let tokenizationUpdateCount = 0;
        let tokenizationErrorCount = 0;
        let skippedUnfetchedSubtitles = false;
        const prefetchWindowSubtitles: InternalSubtitleModel[] = [];
        const prefetchStatisticsSubtitles: InternalSubtitleModel[] = [];
        this.glossUpdateCounts = { resolved: 0, missing: 0, pending: 0, deferred: 0 };

        try {
            this.annotationsBuilding = true; // Important to keep the above code non-async from the start of this function to here
            this.prefetchedSinceBuild = false;
            if (this.profile === null) {
                const profile = (await this.options.settingsProvider.activeProfile())?.name;
                if (this.profile === null) this.profile = profile;
                asbTrace('annotations/build', 'Resolved active dictionary profile', {
                    hasProfile: this.profile !== undefined && this.profile !== null,
                });
            }
            const profile = this.profile;
            if (!this.trackStates.length) {
                this.trackStates = (await this.options.settingsProvider.getSingle('dictionaryTracks')).map(
                    (dt, track) => new TrackState(track, dt)
                );
                if (this.generateStatistics === undefined) {
                    this.generateStatistics = this.shouldAutoGenerateStatistics(this.dictionaryTracks);
                }
                asbTrace('annotations/build', 'Initialized annotation track state', {
                    generateStatistics: this.generateStatistics === true,
                    trackCount: this.trackStates.length,
                    tracks: this.trackStates.map((ts) => ({
                        enabled: dictionaryTrackEnabled(ts.dt),
                        track: ts.track,
                    })),
                });
            }
            if (this.trackStates.every((t) => !dictionaryTrackEnabled(t.dt))) {
                buildOutcome = 'skipped';
                return true;
            }
            for (const ts of this.trackStates) {
                if (this.shouldCancelBuild) break;
                if (!dictionaryTrackEnabled(ts.dt)) continue;
                if (Date.now() - ts.dictionaryLookupFailedAt < DICTIONARY_RETRY_DELAY) {
                    skipTracks.push(ts.track);
                    continue;
                }
                if (ts.yt) continue;
                if (Date.now() - ts.ytLastResetAt < YOMITAN_RETRY_DELAY) {
                    skipTracks.push(ts.track);
                    continue;
                }
                try {
                    const yt = new Yomitan(ts.dt, this.options.fetcher, {
                        lemmaTokenFallback: true,
                        tokensWereModified: (token) => {
                            const indexes = this.tokenToIndexesCache.get(normalizeToken(token)) ?? [];
                            for (const index of indexes) this.refreshCache.add(index);
                        },
                    });
                    const version = await yt.version();
                    ts.updateYomitan(yt);
                    asbTrace('annotations/yomitan', 'Initialized Yomitan for annotation track', {
                        parser: ts.dt.dictionaryYomitanParser,
                        track: ts.track,
                        version,
                        glossEnabled: getEnabledAnnotations(ts.dt).gloss,
                        supportsBulkGloss: yt.getSupportsBulkGloss(),
                        supportsTermEntriesBulk: yt.getSupportsTermEntriesBulk(),
                    });
                } catch (e) {
                    asbError('annotations/yomitan', `YomitanTrack${ts.track + 1} version request failed:`, e);
                    ts.resetYomitan();
                }
            }
            if (this.shouldCancelBuild) {
                buildOutcome = 'cancelled';
                return false;
            }

            const statisticsSubtitles =
                this.generateStatistics === true && this.initialized ? this.statisticsBatch() : [];
            const generatingStatistics =
                this.generateStatistics === true &&
                this.initialized &&
                (statisticsSubtitles.length > 0 || this.sources.every((source) => source.status !== 'loading'));
            if (generatingStatistics) {
                // Yomitan data for a batch is fetched outside the build, so building it stays short.
                // Saved words are refreshed before the next batch, and the batch after it is fetched meanwhile
                // so Yomitan stays busy.
                const unfetchedStatisticsSubtitles = statisticsSubtitles.filter((s) => !this.isFetched(s));
                const followingStatisticsSubtitles = statisticsSubtitles.length
                    ? this.statisticsBatch(statisticsSubtitles[statisticsSubtitles.length - 1].index + 1)
                    : [];
                prefetchStatisticsSubtitles.push(
                    ...unfetchedStatisticsSubtitles,
                    ...followingStatisticsSubtitles.filter((s) => !this.isFetched(s))
                );
                statisticsBatching =
                    statisticsSubtitles.length > 0 &&
                    !unfetchedStatisticsSubtitles.length &&
                    !this.tokensForRefresh.size;
                if (statisticsBatching) {
                    annotationsStartIndex = statisticsSubtitles[0].index;
                    annotationsEndIndex = statisticsSubtitles[statisticsSubtitles.length - 1].index + 1;
                    for (const subtitle of statisticsSubtitles) this.refreshCache.add(subtitle.index);
                }
                if (!this.dictionaryStatistics.hasStatistics()) {
                    this.statisticsBatchRequested = statisticsBatching;
                    for (const ts of this.trackStates) {
                        if (!dictionaryTrackEnabled(ts.dt)) continue;
                        this.dictionaryStatistics.init(ts.track, this.totalSubtitlesPerTrack.get(ts.track) ?? 0);
                        this.dictionaryStatistics.setSourceStates(this.sources);
                        this.statisticsProcessedSubtitleIndexesByTrack.set(ts.track, new Set());
                    }
                    void this.dictionaryStatistics.refreshDictionaryTokens(profile).catch((error) => {
                        asbError('annotations/statistics', 'Failed to refresh dictionary statistics:', error);
                    }); // Init with dictionary token state
                    this.ankiAnnotations.requestRefresh();
                    this.waniKaniAnnotations.requestRefresh();
                }
                if (statisticsBatching) {
                    asbTrace('annotations/statistics', 'Preparing annotation statistics batch', {
                        batching: statisticsBatching,
                        endIndex: annotationsEndIndex,
                        startIndex: annotationsStartIndex,
                    });
                }
            }

            const batch = statisticsBatching
                ? statisticsSubtitles
                : this.subtitles.slice(annotationsStartIndex, annotationsEndIndex);
            const subtitlesToBuild = !skipTracks.length ? batch : batch.filter((s) => !skipTracks.includes(s.track));
            selectedSubtitleCount = subtitlesToBuild.length;
            if (!subtitlesToBuild.length) {
                buildOutcome = skipTracks.length ? 'retry' : 'skipped';
                return !skipTracks.length;
            }
            if (
                this.deferredRefreshCache.size &&
                this.initialized &&
                !this.statisticsBatchRequested &&
                subtitlesToBuild.every((subtitle) => subtitle.__tokenized || !this.isTrackEnabled(subtitle.track))
            ) {
                asbTrace('annotations/build', 'Scheduling deferred annotation refresh', {
                    subtitleCount: this.deferredRefreshCache.size,
                });
                for (const index of this.deferredRefreshCache) this.refreshCache.add(index);
                this.deferredRefreshCache.clear();
            }
            if (this.refreshCache.size || this.tokensForRefresh.size) {
                const existingIndexes = new Set(subtitlesToBuild.map((s) => s.index));
                for (const token of this.tokensForRefresh) {
                    tokensRefreshed.add(token);
                    for (const index of this.tokenToIndexesCache.get(token) ?? []) this.refreshCache.add(index);
                    for (const ts of this.trackStates) ts.deleteToken(token);
                }
                this.tokensForRefresh.clear(); // Tokens saved during this build are refreshed by the next one
                for (const index of this.refreshCache) {
                    if (existingIndexes.has(index)) continue;
                    existingIndexes.add(index);
                    subtitlesToBuild.push(this.subtitles[index]); // Process all relevant subtitles even if not in buffer
                }
            } else if (!subtitlesToBuild.some((s) => this.erroredCache.has(s.index))) {
                if (
                    annotationsStartIndex >= this.buildLowerThreshold &&
                    annotationsStartIndex < this.buildUpperThreshold
                ) {
                    buildOutcome = 'skipped';
                    return true;
                }
                updateThresholds = !skipTracks.length; // A track waiting to retry is missing from this window.
            }

            let subtitlesToProcess = subtitlesToBuild.filter(
                (s) =>
                    (!s.__tokenized || this.refreshCache.has(s.index) || this.erroredCache.has(s.index)) &&
                    this.isTrackEnabled(s.track)
            );
            if (this.initialized && !init) {
                // Lines without Yomitan data wait for the prefetch instead of holding up saved word refreshes.
                prefetchWindowSubtitles.push(...subtitlesToProcess.filter((s) => !this.isFetched(s)));
                if (prefetchWindowSubtitles.length) {
                    skippedUnfetchedSubtitles = true;
                    updateThresholds = false;
                    subtitlesToProcess = subtitlesToProcess.filter((s) => this.isFetched(s));
                }
            }
            if (!subtitlesToProcess.length) {
                buildOutcome = 'skipped';
                return !skippedUnfetchedSubtitles;
            }

            try {
                for (const subtitle of subtitlesToProcess) this.annotationsBuildingCurrentIndexes.add(subtitle.index);
                await this.buildTokenAndLemmaMap(profile, subtitlesToProcess);
            } finally {
                this.annotationsBuildingCurrentIndexes.clear();
            }

            const buildTrackStates = this.trackStates;
            const updatedSubtitles: IndexedSubtitleModel[] = [];
            const statisticsTracksToUpdate = new Set<number>();
            await inBatches(
                subtitlesToProcess,
                async (batch) => {
                    await Promise.all(
                        batch.map(async ({ index, text, track }) => {
                            if (this.shouldCancelBuild) return;
                            tokenizationAttemptCount++;
                            const ts = this.trackStates[track];
                            const deletedFromRefreshCache = this.refreshCache.delete(index);
                            const deletedFromErroredCache = this.erroredCache.delete(index);
                            try {
                                this.annotationsBuildingCurrentIndexes.add(index);
                                const existingTokenization = this.subtitles[index].tokenization;
                                const tokenizationModel = !existingTokenization
                                    ? await this.tokenizationModel(text, index, ts)
                                    : await this.tokenizationModelMergedWithExistingOne(
                                          text,
                                          existingTokenization,
                                          index,
                                          ts
                                      );
                                if (this.shouldCancelBuild) return;
                                if (
                                    areTokenizationsEqual(tokenizationModel?.tokenization, existingTokenization) &&
                                    !this.statisticsBatchRequested
                                ) {
                                    return;
                                }
                                builtNewTokenization = true;
                                if (tokenizationModel) {
                                    const { tokenization, reconstructedText } = tokenizationModel;
                                    // Callers can replace the collection while tokenization is in flight.
                                    const subtitle = this.subtitles[index];
                                    subtitle.tokenization = tokenization;
                                    if (subtitle.originalText === undefined) subtitle.originalText = subtitle.text;
                                    subtitle.text = reconstructedText;
                                    subtitle.__tokenized = true;
                                    updatedSubtitles.push(subtitle);
                                    this.recordTokenOccurrences(index, reconstructedText, tokenization, ts);
                                    tokenizationUpdateCount++;
                                    if (generatingStatistics) {
                                        const sentence = { ...subtitle };
                                        this.dictionaryStatistics.ingest(sentence); // Treat the entire source entry as a single sentence
                                        if (
                                            sentence.tokenization!.tokens.every(
                                                (t) =>
                                                    t.frequency !== undefined ||
                                                    !HAS_LETTER_REGEX.test(
                                                        reconstructedText.substring(t.pos[0], t.pos[1])
                                                    )
                                            )
                                        ) {
                                            this.statisticsProcessedSubtitleIndexesByTrack.get(track)!.add(index);
                                            statisticsTracksToUpdate.add(track);
                                        }
                                    }
                                }
                            } catch (e) {
                                tokenizationErrorCount++;
                                asbError(
                                    'annotations/tokenization',
                                    `Error building annotations for subtitle index ${index}:`,
                                    e
                                );
                                if (deletedFromRefreshCache) this.refreshCache.add(index);
                                else this.erroredCache.add(index);
                            } finally {
                                if (this.shouldCancelBuild) {
                                    if (deletedFromRefreshCache) this.refreshCache.add(index);
                                    else if (deletedFromErroredCache) this.erroredCache.add(index);
                                }
                                this.annotationsBuildingCurrentIndexes.delete(index);
                            }
                        })
                    );
                },
                { batchSize: TOKEN_CACHE_BATCH_SIZE }
            );
            if (!this.shouldCancelBuild && this.trackStates === buildTrackStates) {
                this.queuePublication(updatedSubtitles);
            }

            for (const track of statisticsTracksToUpdate) {
                const indexes = this.statisticsProcessedSubtitleIndexesByTrack.get(track)!;
                this.dictionaryStatistics.updateProgress(track, indexes.size);
            }
            if (tokensRefreshed.size && generatingStatistics) {
                void this.dictionaryStatistics.refreshDictionaryTokens(profile).catch((error) => {
                    asbError('annotations/statistics', 'Failed to refresh dictionary statistics:', error);
                });
            }
            if (this.shouldCancelBuild || skipTracks.length) {
                buildWasCancelled = true;
                buildOutcome = 'cancelled';
                updateThresholds = false;
            }
        } finally {
            if (this.tokenRequestFailedTrackStates.size) {
                buildOutcome = 'retry';
                updateThresholds = false;
                for (const ts of this.tokenRequestFailedTrackStates) ts.resetYomitan();
                this.tokenRequestFailedTrackStates.clear();
            } else if (!this.shouldCancelBuild && !skipTracks.length) {
                if (builtNewTokenization) this.inferFrequencyModesFromTokenOccurrences();
                this.initialized = true;
                if (statisticsBatching) {
                    this.statisticsBatchProcessedIndex = annotationsEndIndex;
                    if (!this.statisticsBatch().length) this.statisticsBatchRequested = false;
                }
            }
            if (updateThresholds && !init) {
                this.buildUpperThreshold = annotationsEndIndex - TOKEN_CACHE_BUILD_AHEAD_THRESHOLD;
                this.buildLowerThreshold = annotationsStartIndex; // Build whenever the user seeks backwards
            }
            if (buildOutcome === 'cancelled' || buildOutcome === 'retry') {
                for (const token of tokensRefreshed) this.tokensForRefresh.add(token);
                tokensRefreshed.clear();
            }
            if (this.initialized) this.prefetch([...prefetchWindowSubtitles, ...prefetchStatisticsSubtitles]);
            this.shouldCancelBuild = false;
            this.annotationsBuilding = false;
            if (this.pendingSubtitles) {
                const pending = this.pendingSubtitles;
                this.pendingSubtitles = undefined;
                this.setSubtitles(pending.subtitles, { shouldReset: false, sources: pending.sources });
                this.schedulePublication();
            }
            const didWork =
                init === true ||
                statisticsBatching ||
                builtNewTokenization ||
                tokenizationAttemptCount > 0 ||
                tokenizationUpdateCount > 0 ||
                tokenizationErrorCount > 0 ||
                tokensRefreshed.size > 0 ||
                this.glossUpdateCounts.resolved > 0 ||
                this.glossUpdateCounts.missing > 0;
            if (didWork || buildOutcome === 'cancelled' || buildOutcome === 'retry') {
                asbTrace('annotations/build', 'Finished annotation build', {
                    buildOutcome,
                    durationMs: Date.now() - startedAt,
                    effectiveAnnotationsEndIndex: annotationsEndIndex,
                    effectiveAnnotationsStartIndex: annotationsStartIndex,
                    erroredCacheSize: this.erroredCache.size,
                    init: init === true,
                    requestedAnnotationsEndIndex,
                    requestedAnnotationsStartIndex,
                    selectedSubtitleCount,
                    skipTracks,
                    subtitleCount: this.subtitles.length,
                    tokenizationAttemptCount,
                    tokenizationErrorCount,
                    tokenizationUpdateCount,
                    tokensRefreshedCount: tokensRefreshed.size,
                    skippedUnfetchedSubtitles,
                    glossUpdateCounts: this.glossUpdateCounts,
                    deferredRefreshCacheSize: this.deferredRefreshCache.size,
                });
            }
        }
        return !buildWasCancelled && !skippedUnfetchedSubtitles;
    }

    private isFetched(subtitle: IndexedSubtitleModel): boolean {
        return this.trackStates[subtitle.track]?.yt?.hasTokenization(subtitle.text) ?? false;
    }

    /**
     * Fetches Yomitan data outside the build lock, so builds never wait on Yomitan requests. One prefetch
     * runs at a time, in small batches taken from the latest request, so lines a build needs next wait at
     * most one batch.
     */
    private prefetch(subtitles: readonly IndexedSubtitleModel[]): void {
        this.prefetchRequest = subtitles;
        if (this.prefetching || !subtitles.length) return;
        this.prefetching = true;
        void this.runPrefetch().finally(() => {
            this.prefetching = false;
        });
    }

    private async runPrefetch(): Promise<void> {
        while (true) {
            const fetchesByTrack = new Map<TrackState, { yt: Yomitan; texts: Set<string> }>();
            let textCount = 0;
            for (const subtitle of this.prefetchRequest) {
                if (textCount === PREFETCH_BATCH_SIZE) break;
                const ts = this.trackStates[subtitle.track];
                if (!ts?.yt || this.isFetched(subtitle)) continue;
                const trackFetch = fetchesByTrack.get(ts) ?? { yt: ts.yt, texts: new Set<string>() };
                if (trackFetch.texts.has(subtitle.text)) continue;
                fetchesByTrack.set(ts, trackFetch);
                trackFetch.texts.add(subtitle.text);
                textCount++;
            }
            if (!textCount) return;

            const startedAt = Date.now();
            await Promise.all(
                Array.from(fetchesByTrack, async ([ts, { yt, texts }]) => {
                    try {
                        await yt.tokenizeBulk(Array.from(texts));
                    } catch (e) {
                        asbError('annotations/yomitan', `YomitanTrack${ts.track + 1} prefetch failed:`, e);
                        if (ts.yt === yt) ts.resetYomitan(); // Retried after YOMITAN_RETRY_DELAY like a failed build
                    }
                })
            );
            this.prefetchedSinceBuild = true;
            asbTrace('annotations/prefetch', 'Prefetched subtitle tokenizations', {
                durationMs: Date.now() - startedAt,
                textCount,
            });
        }
    }

    private recordTokenOccurrences(
        index: number,
        reconstructedText: string,
        tokenization: Tokenization,
        ts: TrackState
    ): void {
        const tokenOccurrences = new Map<string, number>();
        for (const token of tokenization.tokens) {
            const tokenText = reconstructedText.substring(token.pos[0], token.pos[1]).trim();
            if (!HAS_LETTER_REGEX.test(tokenText)) continue;
            tokenOccurrences.set(tokenText, (tokenOccurrences.get(tokenText) ?? 0) + 1);
        }
        ts.indexTokenOccurrences.set(index, tokenOccurrences);
    }

    private inferFrequencyModesFromTokenOccurrences(): void {
        for (const ts of this.trackStates) {
            if (!dictionaryTrackEnabled(ts.dt) || !ts.yt) continue;
            ts.yt.inferFrequencyModesFromTokenOccurrences(ts.indexTokenOccurrences);
        }
    }

    private async buildTokenAndLemmaMap(profile: string | undefined, subtitles: IndexedSubtitleModel[]): Promise<void> {
        const eventsPerTrack = new Map<number, string[]>();
        for (const subtitle of subtitles) {
            const eventsForTrack = eventsPerTrack.get(subtitle.track);
            if (eventsForTrack) eventsForTrack.push(subtitle.text);
            else eventsPerTrack.set(subtitle.track, [subtitle.text]);
        }
        for (const [track, texts] of eventsPerTrack.entries()) {
            const ts = this.trackStates[track];
            if (!ts) continue;
            try {
                asbTrace('annotations/token-map', 'Building token and lemma map', {
                    subtitleCount: texts.length,
                    track,
                });
                if (!ts.yt) {
                    asbTrace('annotations/token-map', 'Skipping token and lemma map because Yomitan is unavailable', {
                        track,
                    });
                    continue;
                }
                const tokenizationStartedAt = Date.now();
                const tokenizeBulkRes = await ts.yt.tokenizeBulk(texts);
                asbTrace('annotations/token-map', 'Tokenized subtitle batch', {
                    durationMs: Date.now() - tokenizationStartedAt,
                    track,
                });
                if (this.shouldCancelBuild) return;
                if (
                    getEnabledAnnotations(ts.dt).gloss &&
                    !ts.yt.getSupportsBulkGloss() &&
                    ts.yt.getSupportsTermEntriesBulk() &&
                    this.initialized &&
                    !this.statisticsBatchRequested
                ) {
                    const tokenTexts = tokenizeBulkRes.map((tokenParts) =>
                        tokenParts
                            .map((p) => p.text)
                            .join('')
                            .trim()
                    );
                    asbTrace('annotations/gloss', 'Prefetching glosses through bulk term entries', {
                        track,
                        tokenCount: tokenTexts.length,
                        parser: ts.dt.dictionaryYomitanParser,
                    });
                    await ts.yt.termEntriesBulk(tokenTexts, { triggerTokensWereModified: true });
                    if (this.shouldCancelBuild) return;
                }
                if (!dictionaryStatusCollectionEnabled(ts.dt, { includeStates: true })) {
                    asbTrace(
                        'annotations/token-map',
                        'Skipping dictionary status queries because collection is disabled',
                        {
                            track,
                        }
                    );
                    continue; // Still want to bulk tokenize if all statuses are enabled but no coloring
                }

                const forExactFormQuery = new Map<string, string[]>();
                const forLemmaFormQuery = new Map<string, string[]>();
                const forAnyFormQuery = new Map<string, string[]>();
                for (const tokenParts of tokenizeBulkRes) {
                    const token = tokenParts
                        .map((p) => p.text)
                        .join('')
                        .trim();
                    if (ts.tokenCollectionExact.enabled) ts.tokenCollectionExact.addQuery(forExactFormQuery, token);
                    if (ts.tokenCollectionLemma.enabled || ts.tokenCollectionAny.enabled) {
                        const scriptLemmas = await ts.lemmatizeForScript(token, false);
                        if (this.shouldCancelBuild) return;
                        const lemmas = scriptLemmas?.lemmas ?? [];
                        if (ts.tokenCollectionLemma.enabled) {
                            for (const lemma of lemmas) ts.tokenCollectionLemma.addQuery(forLemmaFormQuery, lemma);
                        }
                        if (ts.tokenCollectionAny.enabled) {
                            for (const lemma of lemmas) ts.tokenCollectionAny.addQuery(forAnyFormQuery, lemma);
                            // The lemmas this token's records were stored with can't match, so find them by token
                            if (scriptLemmas?.lemmaTokenFallback) {
                                ts.tokenCollectionExact.addQuery(forExactFormQuery, token);
                            }
                        }
                    }
                }
                if (this.shouldCancelBuild) return;
                asbTrace('annotations/token-map', 'Querying dictionary token statuses', {
                    exactQueryCount: forExactFormQuery.size,
                    lemmaQueryCount: forLemmaFormQuery.size,
                    anyFormQueryCount: forAnyFormQuery.size,
                    track,
                });
                const emptyTokenResults: TokenResults = {};
                const resultMaps = await Promise.all([
                    forExactFormQuery.size
                        ? this.options.dictionaryProvider.getBulk(
                              profile,
                              track,
                              ts.tokenCollectionExact.getAllQueries(forExactFormQuery)
                          )
                        : emptyTokenResults,
                    forLemmaFormQuery.size
                        ? this.options.dictionaryProvider.getBulk(
                              profile,
                              track,
                              ts.tokenCollectionLemma.getAllQueries(forLemmaFormQuery)
                          )
                        : emptyTokenResults,
                    forAnyFormQuery.size
                        ? this.options.dictionaryProvider.getByLemmaBulk(
                              profile,
                              track,
                              ts.tokenCollectionAny.getAllQueries(forAnyFormQuery)
                          )
                        : emptyTokenResults,
                ]).catch((e) => {
                    // The dictionary can be briefly unavailable, such as while the extension rebuilds its Anki
                    // cache. Yomitan's data is still valid, so cancel this build and retry the track shortly.
                    asbError('annotations/dictionary', `Dictionary status lookup failed for track ${track}:`, e);
                    ts.dictionaryLookupFailedAt = Date.now();
                    this.shouldCancelBuild = true;
                });
                if (!resultMaps) return;
                const [exactFormResultMap, lemmaFormResultMap, anyFormResultsMap] = resultMaps;
                if (this.shouldCancelBuild) return;
                asbTrace('annotations/token-map', 'Loaded dictionary token statuses', {
                    anyFormResultCount: Object.keys(anyFormResultsMap).length,
                    durationMs: Date.now() - tokenizationStartedAt,
                    exactResultCount: Object.keys(exactFormResultMap).length,
                    lemmaResultCount: Object.keys(lemmaFormResultMap).length,
                    track,
                });
                for (const [token, { states, statuses, externalCandidateStatuses, source }] of Object.entries(
                    exactFormResultMap
                )) {
                    ts.tokenCollectionExact.add(statuses, source, externalCandidateStatuses, token, states);
                }
                for (const [lemma, { states, statuses, externalCandidateStatuses, source }] of Object.entries(
                    lemmaFormResultMap
                )) {
                    ts.tokenCollectionLemma.add(statuses, source, externalCandidateStatuses, lemma, states);
                }
                for (const [lemma, lemmaResults] of Object.entries(anyFormResultsMap)) {
                    for (const { states, statuses, externalCandidateStatuses, source, token } of lemmaResults) {
                        ts.tokenCollectionAny.add(statuses, source, externalCandidateStatuses, lemma, states, token);
                    }
                }
                asbTrace('annotations/token-map', 'Finished token and lemma map', { track });
            } catch (e) {
                asbTrace('annotations/token-map', 'Token and lemma map failed', { error: e, track });
                asbError('annotations/yomitan', `Error building token and lemma map for track ${track}:`, e);
                ts.resetYomitan();
            }
        }
    }

    /**
     * If a subtitle has an existing tokenization, the existing tokens are respected.
     * This function only tokenizes the pieces of text in between the existing tokens, and returns a tokenization
     * containing both the existing and newly-computed tokens.
     */
    private async tokenizationModelMergedWithExistingOne(
        fullText: string,
        existingTokenization: Tokenization,
        index: number,
        ts: TrackState
    ): Promise<{ reconstructedText: string; tokenization: Tokenization } | undefined> {
        if (!ts.yt) {
            this.tokenRequestFailedTrackStates.add(ts);
            asbError('annotations/yomitan', `Yomitan not initialized`);
            return { reconstructedText: fullText, tokenization: { ...existingTokenization, error: true } };
        }
        if (!existingTokenization.tokens.length) return this.tokenizationModel(fullText, index, ts);

        // We only respect tokens that were not generated by this class i.e. not marked __internal: true
        const externalTokens = existingTokenization.tokens.filter((t) => !(t as InternalToken).__internal);

        // To ensure that the final token list is in-order, all tokens (existing or not) are chained onto this promise
        let promise: Promise<void> = Promise.resolve();
        const reconstructedTextParts: string[] = [];
        const allTokens: Token[] = [];
        let error = false;

        iterateOverStringInBlocks(
            fullText,
            (_, blockIndex) => externalTokens[blockIndex],
            (left, right, existingToken?: Token) => {
                if (existingToken === undefined) {
                    promise = promise.then(async () => {
                        if (this.shouldCancelBuild) return;
                        const model = await this.tokenizationModel(fullText.substring(left, right), index, ts, left);
                        if (this.shouldCancelBuild) return;
                        if (!model) {
                            error = true; // Should only be undefined if this.shouldCancelBuild
                            this.erroredCache.add(index);
                            return;
                        }
                        reconstructedTextParts.push(model.reconstructedText);
                        if (model.tokenization.tokens.length) {
                            allTokens.push(...model.tokenization.tokens);
                        } else if (model.tokenization.error) {
                            error = true;
                            this.erroredCache.add(index);
                        }
                    });
                } else {
                    promise = promise.then(async () => {
                        if (this.shouldCancelBuild) return;
                        const tokenText = fullText.substring(existingToken.pos[0], existingToken.pos[1]);
                        const trimmedToken = tokenText.trim();
                        const normalizedToken = normalizeToken(trimmedToken);
                        const indexes = this.tokenToIndexesCache.get(normalizedToken);
                        if (indexes) indexes.add(index);
                        else this.tokenToIndexesCache.set(normalizedToken, new Set([index]));
                        const lemmas = await ts.yt!.lemmatize(trimmedToken);
                        if (this.shouldCancelBuild) return;
                        if (!lemmas) {
                            error = true;
                            this.erroredCache.add(index);
                            return;
                        }
                        for (const lemma of lemmas) {
                            const normalizedLemma = normalizeToken(lemma);
                            const lemmaIndexes = this.tokenToIndexesCache.get(normalizedLemma);
                            if (lemmaIndexes) lemmaIndexes.add(index);
                            else this.tokenToIndexesCache.set(normalizedLemma, new Set([index]));
                        }
                        const states = ts.tokenStates.get(normalizedToken) ?? [];
                        const tokenStatusResult =
                            states.includes(TokenState.IGNORED) || !HAS_LETTER_REGEX.test(trimmedToken)
                                ? { status: getFullyKnownTokenStatus() }
                                : ((await resolveTokenStatus(trimmedToken, normalizedToken, ts)) ?? { status: null });
                        if (this.shouldCancelBuild) return;
                        const token: Token = {
                            pos: [existingToken.pos[0], existingToken.pos[1]],
                            readings: existingToken.readings.map((r) => ({
                                pos: [r.pos[0], r.pos[1]],
                                reading: r.reading,
                            })),
                            status: tokenStatusResult.status,
                            states,
                            ...ts.groupingKeysForToken(
                                trimmedToken,
                                lemmas,
                                'source' in tokenStatusResult ? tokenStatusResult.source : undefined
                            ),
                        };
                        if ('externalCandidateStatuses' in tokenStatusResult) {
                            token.externalCandidateStatuses = tokenStatusResult.externalCandidateStatuses;
                        }
                        if (token.status === null) this.erroredCache.add(index);
                        await this.updateFrequency(token, trimmedToken, index, ts);
                        await this.updateGloss(token, trimmedToken, index, ts);
                        await this.updatePitchAccent(token, trimmedToken, index, ts);
                        if (this.shouldCancelBuild) return;
                        reconstructedTextParts.push(tokenText);
                        allTokens.push(token);
                    });
                }
            }
        );
        try {
            await promise;
        } catch (e) {
            this.tokenRequestFailedTrackStates.add(ts);
            asbError('annotations/tokenization', `Tokenization request failed for index ${index}:`, e);
            this.erroredCache.add(index);
            return { reconstructedText: fullText, tokenization: { ...existingTokenization, error: true } };
        }
        if (this.shouldCancelBuild) return;
        return { reconstructedText: reconstructedTextParts.join(''), tokenization: { tokens: allTokens, error } };
    }

    private async tokenizationModel(
        fullText: string,
        index: number,
        ts: TrackState,
        baseIndex = 0
    ): Promise<{ reconstructedText: string; tokenization: Tokenization } | undefined> {
        try {
            if (!ts.yt) throw new Error(`Yomitan not initialized for Track${ts.track + 1}`);
            const tokenizeRes = await ts.yt.tokenize(fullText);
            if (this.shouldCancelBuild) return;
            ts.yt.verifyTokenizeResult(fullText, tokenizeRes);
            const tokens: (Token & Partial<InternalToken>)[] = [];
            let currentOffset = 0;
            const reconstructedTextParts: string[] = [];
            for (const tokenParts of tokenizeRes) {
                const tokenText = tokenParts.map((p) => p.text).join('');
                reconstructedTextParts.push(tokenText);
                const trimmedToken = tokenText.trim();
                const normalizedToken = normalizeToken(trimmedToken);
                const indexes = this.tokenToIndexesCache.get(normalizedToken);
                if (indexes) indexes.add(index);
                else this.tokenToIndexesCache.set(normalizedToken, new Set([index]));

                // Build token
                const token: InternalToken = {
                    pos: [baseIndex + currentOffset, baseIndex + currentOffset + tokenText.length],
                    states: ts.tokenStates.get(normalizedToken) ?? [],
                    __internal: true, // This token was generated by this class
                    readings: [],
                };
                tokens.push(token);
                currentOffset += tokenText.length;

                // Build readings
                const externalReadings = this.externalTokenReadings.get(tokenText);
                if (externalReadings) {
                    token.readings = externalReadings.get(ts.track) ?? externalReadings.values().next().value!;
                    token.__usingExternalReadings = true;
                } else {
                    let currentPartOffset = 0;
                    for (const part of tokenParts) {
                        if (part.reading) {
                            token.readings.push({
                                pos: [currentPartOffset, currentPartOffset + part.text.length],
                                reading: part.reading,
                            });
                        }
                        currentPartOffset += part.text.length;
                    }
                }
                const lemmas = await ts.yt.lemmatize(trimmedToken);
                if (this.shouldCancelBuild) return;
                if (!lemmas) {
                    this.erroredCache.add(index);
                    token.status = null;
                    continue;
                }
                for (const lemma of lemmas) {
                    const normalizedLemma = normalizeToken(lemma);
                    const lemmaIndexes = this.tokenToIndexesCache.get(normalizedLemma);
                    if (lemmaIndexes) lemmaIndexes.add(index);
                    else this.tokenToIndexesCache.set(normalizedLemma, new Set([index]));
                }

                // Build token status
                const tokenStatusResult =
                    token.states.includes(TokenState.IGNORED) || !HAS_LETTER_REGEX.test(trimmedToken)
                        ? { status: getFullyKnownTokenStatus() }
                        : ((await resolveTokenStatus(trimmedToken, normalizedToken, ts)) ?? { status: null });
                if (this.shouldCancelBuild) return;
                token.status = tokenStatusResult.status;
                const { groupingKey, lemmasGroupingKey } = ts.groupingKeysForToken(
                    trimmedToken,
                    lemmas,
                    'source' in tokenStatusResult ? tokenStatusResult.source : undefined
                );
                token.groupingKey = groupingKey;
                token.lemmasGroupingKey = lemmasGroupingKey;
                if ('externalCandidateStatuses' in tokenStatusResult) {
                    token.externalCandidateStatuses = tokenStatusResult.externalCandidateStatuses;
                }
                if (token.status === null) this.erroredCache.add(index);
                await this.updateFrequency(token, trimmedToken, index, ts);
                await this.updateGloss(token, trimmedToken, index, ts);
                await this.updatePitchAccent(token, trimmedToken, index, ts);
                if (this.shouldCancelBuild) return;
            }
            return { reconstructedText: reconstructedTextParts.join(''), tokenization: { tokens } };
        } catch (error) {
            this.tokenRequestFailedTrackStates.add(ts);
            asbError('annotations/tokenization', `Error annotating subtitle text for Track${ts.track + 1}:`, error);
            this.erroredCache.add(index);
            return { reconstructedText: fullText, tokenization: { tokens: [], error: true } };
        }
    }

    private async updateFrequency(token: Token, trimmedToken: string, index: number, ts: TrackState): Promise<void> {
        if (this.shouldCancelBuild) return;
        if (!ts.yt) throw new Error('Yomitan uninitialized - cannot update token frequency');
        if (this.initialized || ts.yt.getSupportsBulkFrequency()) token.frequency = await ts.yt.frequency(trimmedToken);
        else this.deferredRefreshCache.add(index);
    }

    private async updateGloss(token: Token, trimmedToken: string, index: number, ts: TrackState): Promise<void> {
        if (this.shouldCancelBuild) return;
        if (!ts.yt) throw new Error('Yomitan uninitialized - cannot update token gloss');
        if (token.status == null || !shouldUseAnnotation('gloss', token.status, token.states, ts.dt)) return; // gloss is not always in tokenize so prevent unnecessary requests
        if ((this.initialized && !this.statisticsBatchRequested) || ts.yt.getSupportsBulkGloss()) {
            token.gloss = await ts.yt.gloss(trimmedToken);
            if (token.gloss === undefined) this.glossUpdateCounts.pending++;
            else if (token.gloss === null) this.glossUpdateCounts.missing++;
            else this.glossUpdateCounts.resolved++;
        } else {
            this.glossUpdateCounts.deferred++;
            this.deferredRefreshCache.add(index);
        }
    }

    private async updatePitchAccent(token: Token, trimmedToken: string, index: number, ts: TrackState): Promise<void> {
        if (this.shouldCancelBuild) return;
        if (!ts.yt) throw new Error('Yomitan uninitialized - cannot update token pitch accent');
        if ((this.initialized && !this.statisticsBatchRequested) || ts.yt.getSupportsBulkPitchAccent()) {
            token.pitchAccent = await ts.yt.pitchAccent(trimmedToken);
        } else {
            this.deferredRefreshCache.add(index);
        }
    }
}
