import type { SubtitleReference } from '@project/common/subtitle-reader/subtitle-stream';
import type {
    DictionaryLocalTokenInput,
    DictionaryTokenKey,
    DictionaryTokenRecord,
    DictionaryExportRecordLocalResult,
    DictionaryImportRecordLocalResult,
    LemmaResults,
    DictionarySaveRecordLocalResult,
    TokenResults,
    DictionaryDeleteRecordLocalResult,
    DictionaryDeleteProfileResult,
    DictionaryRecordDeleteResult,
    DictionaryRecordUpdateInput,
    DictionaryRecordUpdateResult,
    DictionaryRecordsResult,
} from '@project/common/dictionary-db/dictionary-db';
import type { DictionaryBuildAnkiCacheState, DictionaryBuildWaniKaniCacheState } from '@project/common';
import type { DictionaryStatisticsSnapshot } from '@project/common/dictionary-statistics';
import type { ApplyStrategy, AsbplayerSettings } from '@project/common/settings';
import { download, getCurrentTimeString } from '@project/common/util';

export interface DictionaryStorage {
    getBulk: (profile: string | undefined, track: number, tokens: string[]) => Promise<TokenResults>;
    getAllTokens: (profile: string | undefined, track: number) => Promise<TokenResults>;
    getByLemmaBulk: (profile: string | undefined, track: number, lemmas: string[]) => Promise<LemmaResults>;
    saveRecordLocalBulk: (
        profile: string | undefined,
        localTokenInputs: readonly DictionaryLocalTokenInput[],
        applyStates: ApplyStrategy
    ) => Promise<DictionarySaveRecordLocalResult>;
    deleteRecordLocalBulk: (
        profile: string | undefined,
        tokens: string[]
    ) => Promise<DictionaryDeleteRecordLocalResult>;
    deleteProfile: (profile: string) => Promise<DictionaryDeleteProfileResult>;
    exportRecordLocalBulk: () => Promise<DictionaryExportRecordLocalResult>;
    importRecordLocalBulk: (
        records: Partial<DictionaryTokenRecord>[],
        profiles: string[]
    ) => Promise<DictionaryImportRecordLocalResult>;
    getRecords: (profile: string | undefined, track: number | undefined) => Promise<DictionaryRecordsResult>;
    updateRecords: (
        profile: string | undefined,
        updates: DictionaryRecordUpdateInput[],
        applyStates: ApplyStrategy
    ) => Promise<DictionaryRecordUpdateResult>;
    deleteRecords: (
        profile: string | undefined,
        tokenKeys: DictionaryTokenKey[]
    ) => Promise<DictionaryRecordDeleteResult>;
    buildAnkiCache: (profile: string | undefined, settings?: AsbplayerSettings) => Promise<void>;
    buildWaniKaniCache: (profile: string | undefined) => Promise<void>;
    ankiCardWasModified: () => void;
    onAnkiCardModified: (callback: () => void) => () => void;
    onBuildAnkiCacheStateChange: (callback: (message: DictionaryBuildAnkiCacheState) => void) => () => void;
    onBuildWaniKaniCacheStateChange: (callback: (message: DictionaryBuildWaniKaniCacheState) => void) => () => void;
    publishStatisticsSnapshot: (mediaId: string, snapshot?: DictionaryStatisticsSnapshot) => Promise<void>;
    onStatisticsSnapshot: (callback: (snapshot?: DictionaryStatisticsSnapshot, mediaId?: string) => void) => () => void;
    requestStatisticsSnapshot: (mediaId?: string) => Promise<void>;
    onRequestStatisticsSnapshot: (callback: (mediaId?: string) => void) => () => void;
    requestStatisticsGeneration: (mediaId?: string) => Promise<void>;
    onRequestStatisticsGeneration: (callback: (mediaId?: string) => void) => () => void;
    requestStatisticsSeek: (mediaId: string, timestamp: number) => Promise<void>;
    onRequestStatisticsSeek: (callback: (timestamp: number) => void) => () => void;
    requestStatisticsMineSentences: (mediaId: string, subtitles: readonly SubtitleReference[]) => Promise<void>;
    onRequestStatisticsMineSentences: (
        callback: (mediaId: string, subtitles: readonly SubtitleReference[]) => void
    ) => () => void;
    _removeCallback<T>(callback: T, callbacks: T[]): void;
}

export class DictionaryProvider {
    private _storage: DictionaryStorage;

    constructor(storage: DictionaryStorage) {
        this._storage = storage;
    }

    getBulk(profile: string | undefined, track: number, tokens: string[]) {
        return this._storage.getBulk(profile, track, tokens);
    }

    getAllTokens(profile: string | undefined, track: number) {
        return this._storage.getAllTokens(profile, track);
    }

    getByLemmaBulk(profile: string | undefined, track: number, lemmas: string[]) {
        return this._storage.getByLemmaBulk(profile, track, lemmas);
    }

    saveRecordLocalBulk(
        profile: string | undefined,
        localTokenInputs: readonly DictionaryLocalTokenInput[],
        applyStates: ApplyStrategy
    ) {
        return this._storage.saveRecordLocalBulk(profile, localTokenInputs, applyStates);
    }

    deleteRecordLocalBulk(profile: string | undefined, tokens: string[]) {
        return this._storage.deleteRecordLocalBulk(profile, tokens);
    }

    deleteProfile(profile: string) {
        return this._storage.deleteProfile(profile);
    }

    async exportRecordLocalBulk() {
        download(
            new Blob([JSON.stringify((await this._storage.exportRecordLocalBulk()).exportedRecords)], {
                type: 'application/json',
            }),
            `asbplayer-local-words-${getCurrentTimeString()}.json`
        );
    }

    importRecordLocalBulk(records: Partial<DictionaryTokenRecord>[], profiles: string[]) {
        return this._storage.importRecordLocalBulk(records, profiles);
    }

    getRecords(profile: string | undefined, track: number | undefined) {
        return this._storage.getRecords(profile, track);
    }

    updateRecords(profile: string | undefined, updates: DictionaryRecordUpdateInput[], applyStates: ApplyStrategy) {
        return this._storage.updateRecords(profile, updates, applyStates);
    }

    deleteRecords(profile: string | undefined, tokenKeys: DictionaryTokenKey[]) {
        return this._storage.deleteRecords(profile, tokenKeys);
    }

    buildAnkiCache(profile: string | undefined, settings?: AsbplayerSettings) {
        return this._storage.buildAnkiCache(profile, settings);
    }

    buildWaniKaniCache(profile: string | undefined) {
        return this._storage.buildWaniKaniCache(profile);
    }

    ankiCardWasModified() {
        return this._storage.ankiCardWasModified();
    }

    onAnkiCardModified(callback: () => void) {
        return this._storage.onAnkiCardModified(callback);
    }

    onBuildAnkiCacheStateChange(callback: (message: DictionaryBuildAnkiCacheState) => void) {
        return this._storage.onBuildAnkiCacheStateChange(callback);
    }

    onBuildWaniKaniCacheStateChange(callback: (message: DictionaryBuildWaniKaniCacheState) => void) {
        return this._storage.onBuildWaniKaniCacheStateChange(callback);
    }

    publishStatisticsSnapshot(mediaId: string, snapshot?: DictionaryStatisticsSnapshot) {
        return this._storage.publishStatisticsSnapshot(mediaId, snapshot);
    }

    onStatisticsSnapshot(callback: (snapshot?: DictionaryStatisticsSnapshot, mediaId?: string) => void) {
        return this._storage.onStatisticsSnapshot(callback);
    }

    requestStatisticsSnapshot(mediaId?: string) {
        return this._storage.requestStatisticsSnapshot(mediaId);
    }

    onRequestStatisticsSnapshot(callback: (mediaId?: string) => void) {
        return this._storage.onRequestStatisticsSnapshot(callback);
    }

    requestStatisticsGeneration(mediaId?: string) {
        return this._storage.requestStatisticsGeneration(mediaId);
    }

    onRequestStatisticsGeneration(callback: (mediaId?: string) => void) {
        return this._storage.onRequestStatisticsGeneration(callback);
    }

    requestStatisticsSeek(mediaId: string, timestamp: number) {
        return this._storage.requestStatisticsSeek(mediaId, timestamp);
    }

    onRequestStatisticsSeek(callback: (timestamp: number) => void) {
        return this._storage.onRequestStatisticsSeek(callback);
    }

    requestStatisticsMineSentences(mediaId: string, subtitles: readonly SubtitleReference[]) {
        return this._storage.requestStatisticsMineSentences(mediaId, subtitles);
    }

    onRequestStatisticsMineSentences(callback: (mediaId: string, subtitles: readonly SubtitleReference[]) => void) {
        return this._storage.onRequestStatisticsMineSentences(callback);
    }
}
