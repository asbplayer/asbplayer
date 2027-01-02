import type { SubtitleReference } from '@project/common/subtitle-reader/subtitle-stream';
import type { ChromeExtension } from '@project/common/app';
import type {
    DictionaryLocalTokenInput,
    DictionaryStorage,
    DictionaryTokenKey,
    DictionaryTokenRecord,
    DictionaryRecordDeleteResult,
    DictionaryRecordUpdateInput,
    DictionaryRecordUpdateResult,
    DictionaryRecordsResult,
} from '@project/common/dictionary-db';
import type { ApplyStrategy, AsbplayerSettings } from '@project/common/settings';
import type {
    CardExportedDialogMessage,
    CardUpdatedDialogMessage,
    DictionaryRequestStatisticsSnapshotMessage,
    DictionaryStatisticsMessage,
    DictionaryBuildAnkiCacheState,
    DictionaryBuildAnkiCacheStateMessage,
    DictionaryBuildWaniKaniCacheState,
    DictionaryBuildWaniKaniCacheStateMessage,
    DictionaryDBCommand,
    ExtensionToAsbPlayerCommand,
    DictionaryRequestStatisticsGenerationMessage,
    DictionaryRequestStatisticsMineSentencesMessage,
    DictionaryRequestStatisticsSeekMessage,
    Message,
    ExtensionToVideoCommand,
} from '@project/common';
import type { DictionaryStatisticsSnapshot } from '@project/common/dictionary-statistics';

type ExtensionDictionaryStatisticsCommand<T extends Message> =
    | ExtensionToAsbPlayerCommand<T>
    | ExtensionToVideoCommand<T>;

function isExtensionDictionaryStatisticsSender(sender: string) {
    return sender === 'asbplayer-extension-to-player' || sender === 'asbplayer-extension-to-video';
}

export class AppExtensionDictionaryStorage implements DictionaryStorage {
    private readonly _extension: ChromeExtension;
    private buildAnkiCacheStateChangeCallbacks: ((message: DictionaryBuildAnkiCacheState) => void)[];
    private buildAnkiCacheStateChange?: (event: MessageEvent) => void;
    private buildWaniKaniCacheStateChangeCallbacks: ((message: DictionaryBuildWaniKaniCacheState) => void)[];
    private buildWaniKaniCacheStateChange?: (event: MessageEvent) => void;
    private ankiCardModifiedCallbacks: (() => void)[];
    private ankiCardModified?: (event: MessageEvent) => void;
    private dictionaryStatisticsCallbacks: ((snapshot?: DictionaryStatisticsSnapshot, mediaId?: string) => void)[];
    private dictionaryStatisticsListener?: (event: MessageEvent) => void;
    private dictionaryStatisticsSnapshotRequestCallbacks: ((mediaId?: string) => void)[];
    private dictionaryStatisticsSnapshotRequestListener?: (event: MessageEvent) => void;
    private dictionaryStatisticsGenerationRequestCallbacks: ((mediaId?: string) => void)[];
    private dictionaryStatisticsGenerationRequestListener?: (event: MessageEvent) => void;
    private dictionaryStatisticsSeekCallbacks: ((timestamp: number) => void)[];
    private dictionaryStatisticsSeekListener?: (event: MessageEvent) => void;
    private dictionaryStatisticsMineSentencesCallbacks: ((
        mediaId: string,
        subtitles: readonly SubtitleReference[]
    ) => void)[];
    private dictionaryStatisticsMineSentencesListener?: (event: MessageEvent) => void;

    constructor(extension: ChromeExtension) {
        this._extension = extension;
        this.buildAnkiCacheStateChangeCallbacks = [];
        this.buildWaniKaniCacheStateChangeCallbacks = [];
        this.ankiCardModifiedCallbacks = [];
        this.dictionaryStatisticsCallbacks = [];
        this.dictionaryStatisticsSnapshotRequestCallbacks = [];
        this.dictionaryStatisticsGenerationRequestCallbacks = [];
        this.dictionaryStatisticsSeekCallbacks = [];
        this.dictionaryStatisticsMineSentencesCallbacks = [];
    }

    getBulk(profile: string | undefined, track: number, tokens: string[]) {
        return this._extension.dictionaryGetBulk(profile, track, tokens);
    }

    getAllTokens(profile: string | undefined, track: number) {
        return this._extension.dictionaryGetAllTokens(profile, track);
    }

    getByLemmaBulk(profile: string | undefined, track: number, lemmas: string[]) {
        return this._extension.dictionaryGetByLemmaBulk(profile, track, lemmas);
    }

    saveRecordLocalBulk(
        profile: string | undefined,
        localTokenInputs: readonly DictionaryLocalTokenInput[],
        applyStates: ApplyStrategy
    ) {
        return this._extension.dictionarySaveRecordLocalBulk(profile, localTokenInputs, applyStates);
    }

    deleteRecordLocalBulk(profile: string | undefined, tokens: string[]) {
        return this._extension.dictionaryDeleteRecordLocalBulk(profile, tokens);
    }

    deleteProfile(profile: string) {
        return this._extension.dictionaryDeleteProfile(profile);
    }

    exportRecordLocalBulk() {
        return this._extension.dictionaryExportRecordLocalBulk();
    }

    importRecordLocalBulk(records: Partial<DictionaryTokenRecord>[], profiles: string[]) {
        return this._extension.dictionaryImportRecordLocalBulk(records, profiles);
    }

    getRecords(profile: string | undefined, track: number | undefined): Promise<DictionaryRecordsResult> {
        return this._extension.dictionaryGetRecords(profile, track);
    }

    updateRecords(
        profile: string | undefined,
        updates: DictionaryRecordUpdateInput[],
        applyStates: ApplyStrategy
    ): Promise<DictionaryRecordUpdateResult> {
        return this._extension.dictionaryUpdateRecords(profile, updates, applyStates);
    }

    deleteRecords(profile: string | undefined, tokenKeys: DictionaryTokenKey[]): Promise<DictionaryRecordDeleteResult> {
        return this._extension.dictionaryDeleteRecords(profile, tokenKeys);
    }

    buildAnkiCache(profile: string | undefined, settings?: AsbplayerSettings) {
        return this._extension.buildAnkiCache(profile, settings);
    }

    buildWaniKaniCache(profile: string | undefined) {
        return this._extension.buildWaniKaniCache(profile);
    }

    ankiCardWasModified() {
        window.parent.postMessage({
            sender: 'asbplayer-dictionary',
            message: { command: 'card-updated-dialog' },
        });
    }

    onAnkiCardModified(callback: () => void) {
        this.ankiCardModifiedCallbacks.push(callback);
        if (!this.ankiCardModified) {
            this.ankiCardModified = (event: MessageEvent) => {
                if (event.type !== 'message') return;
                const data: DictionaryDBCommand<CardUpdatedDialogMessage | CardExportedDialogMessage> = event.data;
                if (data.sender !== 'asbplayer-dictionary') return;
                if (data.message.command !== 'card-updated-dialog' && data.message.command !== 'card-exported-dialog') {
                    return;
                }
                this.ankiCardModifiedCallbacks.forEach((c) => c());
            };
            window.parent.addEventListener('message', this.ankiCardModified);
        }
        return () => {
            this._removeCallback(callback, this.ankiCardModifiedCallbacks);
            if (!this.ankiCardModifiedCallbacks.length && this.ankiCardModified) {
                window.parent.removeEventListener('message', this.ankiCardModified);
                this.ankiCardModified = undefined;
            }
        };
    }

    onBuildAnkiCacheStateChange(callback: (message: DictionaryBuildAnkiCacheState) => void) {
        this.buildAnkiCacheStateChangeCallbacks.push(callback);
        if (!this.buildAnkiCacheStateChange) {
            this.buildAnkiCacheStateChange = (event: MessageEvent) => {
                if (event.type !== 'message') return;
                const data: ExtensionToAsbPlayerCommand<DictionaryBuildAnkiCacheStateMessage> = event.data;
                if (data.sender !== 'asbplayer-extension-to-player') return;
                if (data.message.command !== 'dictionary-build-anki-cache-state') return;
                this.buildAnkiCacheStateChangeCallbacks.forEach((c) => c(data.message));
            };
            window.parent.addEventListener('message', this.buildAnkiCacheStateChange);
        }
        return () => {
            this._removeCallback(callback, this.buildAnkiCacheStateChangeCallbacks);
            if (!this.buildAnkiCacheStateChangeCallbacks.length && this.buildAnkiCacheStateChange) {
                window.parent.removeEventListener('message', this.buildAnkiCacheStateChange);
                this.buildAnkiCacheStateChange = undefined;
            }
        };
    }

    onBuildWaniKaniCacheStateChange(callback: (message: DictionaryBuildWaniKaniCacheState) => void) {
        this.buildWaniKaniCacheStateChangeCallbacks.push(callback);
        if (!this.buildWaniKaniCacheStateChange) {
            this.buildWaniKaniCacheStateChange = (event: MessageEvent) => {
                if (event.type !== 'message') return;
                const data: ExtensionToAsbPlayerCommand<DictionaryBuildWaniKaniCacheStateMessage> = event.data;
                if (data.sender !== 'asbplayer-extension-to-player') return;
                if (data.message.command !== 'dictionary-build-wanikani-cache-state') return;
                this.buildWaniKaniCacheStateChangeCallbacks.forEach((c) => c(data.message));
            };
            window.parent.addEventListener('message', this.buildWaniKaniCacheStateChange);
        }
        return () => {
            this._removeCallback(callback, this.buildWaniKaniCacheStateChangeCallbacks);
            if (!this.buildWaniKaniCacheStateChangeCallbacks.length && this.buildWaniKaniCacheStateChange) {
                window.parent.removeEventListener('message', this.buildWaniKaniCacheStateChange);
                this.buildWaniKaniCacheStateChange = undefined;
            }
        };
    }

    async publishStatisticsSnapshot(mediaId: string, snapshot?: DictionaryStatisticsSnapshot) {
        this._extension.publishStatisticsSnapshot(mediaId, snapshot);
    }

    onStatisticsSnapshot(callback: (snapshot?: DictionaryStatisticsSnapshot, mediaId?: string) => void) {
        this.dictionaryStatisticsCallbacks.push(callback);
        if (!this.dictionaryStatisticsListener) {
            this.dictionaryStatisticsListener = (event: MessageEvent) => {
                if (event.type !== 'message') return;
                const data: ExtensionDictionaryStatisticsCommand<DictionaryStatisticsMessage> = event.data;
                if (!isExtensionDictionaryStatisticsSender(data.sender)) return;
                if (data.message.command !== 'dictionary-statistics') return;
                const snapshot = data.message.snapshot;
                const normalized =
                    snapshot && !this._extension.supportsProgressiveSubtitles
                        ? {
                              ...snapshot,
                              snapshots: snapshot.snapshots.map((track) => ({
                                  ...track,
                                  sourceStatus: 'complete' as const,
                              })),
                          }
                        : snapshot;
                this.dictionaryStatisticsCallbacks.forEach((listener) => listener(normalized, data.message.mediaId));
            };
            window.parent.addEventListener('message', this.dictionaryStatisticsListener);
        }
        return () => {
            this._removeCallback(callback, this.dictionaryStatisticsCallbacks);
            if (!this.dictionaryStatisticsCallbacks.length && this.dictionaryStatisticsListener) {
                window.parent.removeEventListener('message', this.dictionaryStatisticsListener);
                this.dictionaryStatisticsListener = undefined;
            }
        };
    }

    async requestStatisticsSnapshot(mediaId?: string) {
        this._extension.requestStatisticsSnapshot(mediaId);
    }

    onRequestStatisticsSnapshot(callback: (mediaId?: string) => void) {
        this.dictionaryStatisticsSnapshotRequestCallbacks.push(callback);
        if (!this.dictionaryStatisticsSnapshotRequestListener) {
            this.dictionaryStatisticsSnapshotRequestListener = (event: MessageEvent) => {
                if (event.type !== 'message') return;
                const data: ExtensionDictionaryStatisticsCommand<DictionaryRequestStatisticsSnapshotMessage> =
                    event.data;
                if (!isExtensionDictionaryStatisticsSender(data.sender)) return;
                if (data.message.command !== 'dictionary-request-statistics-snapshot') return;
                this.dictionaryStatisticsSnapshotRequestCallbacks.forEach((listener) => listener(data.message.mediaId));
            };
            window.parent.addEventListener('message', this.dictionaryStatisticsSnapshotRequestListener);
        }
        return () => {
            this._removeCallback(callback, this.dictionaryStatisticsSnapshotRequestCallbacks);
            if (
                !this.dictionaryStatisticsSnapshotRequestCallbacks.length &&
                this.dictionaryStatisticsSnapshotRequestListener
            ) {
                window.parent.removeEventListener('message', this.dictionaryStatisticsSnapshotRequestListener);
                this.dictionaryStatisticsSnapshotRequestListener = undefined;
            }
        };
    }

    async requestStatisticsGeneration(mediaId?: string) {
        this._extension.requestStatisticsGeneration(mediaId);
    }

    onRequestStatisticsGeneration(callback: (mediaId?: string) => void) {
        this.dictionaryStatisticsGenerationRequestCallbacks.push(callback);
        if (!this.dictionaryStatisticsGenerationRequestListener) {
            this.dictionaryStatisticsGenerationRequestListener = (event: MessageEvent) => {
                if (event.type !== 'message') return;
                const data: ExtensionDictionaryStatisticsCommand<DictionaryRequestStatisticsGenerationMessage> =
                    event.data;
                if (!isExtensionDictionaryStatisticsSender(data.sender)) return;
                if (data.message.command !== 'dictionary-request-statistics-generation') return;
                this.dictionaryStatisticsGenerationRequestCallbacks.forEach((listener) =>
                    listener(data.message.mediaId)
                );
            };
            window.parent.addEventListener('message', this.dictionaryStatisticsGenerationRequestListener);
        }
        return () => {
            this._removeCallback(callback, this.dictionaryStatisticsGenerationRequestCallbacks);
            if (
                !this.dictionaryStatisticsGenerationRequestCallbacks.length &&
                this.dictionaryStatisticsGenerationRequestListener
            ) {
                window.parent.removeEventListener('message', this.dictionaryStatisticsGenerationRequestListener);
                this.dictionaryStatisticsGenerationRequestListener = undefined;
            }
        };
    }

    async requestStatisticsSeek(mediaId: string, timestamp: number) {
        this._extension.requestStatisticsSeek(mediaId, timestamp);
    }

    onRequestStatisticsSeek(callback: (timestamp: number) => void) {
        this.dictionaryStatisticsSeekCallbacks.push(callback);
        if (!this.dictionaryStatisticsSeekListener) {
            this.dictionaryStatisticsSeekListener = (event: MessageEvent) => {
                if (event.type !== 'message') return;
                const data: ExtensionDictionaryStatisticsCommand<DictionaryRequestStatisticsSeekMessage> = event.data;
                if (!isExtensionDictionaryStatisticsSender(data.sender)) return;
                if (data.message.command !== 'dictionary-request-statistics-seek') return;
                this.dictionaryStatisticsSeekCallbacks.forEach((listener) => listener(data.message.timestamp));
            };
            window.parent.addEventListener('message', this.dictionaryStatisticsSeekListener);
        }
        return () => {
            this._removeCallback(callback, this.dictionaryStatisticsSeekCallbacks);
            if (!this.dictionaryStatisticsSeekCallbacks.length && this.dictionaryStatisticsSeekListener) {
                window.parent.removeEventListener('message', this.dictionaryStatisticsSeekListener);
                this.dictionaryStatisticsSeekListener = undefined;
            }
        };
    }

    async requestStatisticsMineSentences(mediaId: string, subtitles: readonly SubtitleReference[]) {
        this._extension.requestStatisticsMineSentences(mediaId, subtitles);
    }

    onRequestStatisticsMineSentences(callback: (mediaId: string, subtitles: readonly SubtitleReference[]) => void) {
        this.dictionaryStatisticsMineSentencesCallbacks.push(callback);
        if (!this.dictionaryStatisticsMineSentencesListener) {
            this.dictionaryStatisticsMineSentencesListener = (event: MessageEvent) => {
                if (event.type !== 'message') return;
                const data: ExtensionDictionaryStatisticsCommand<
                    | DictionaryRequestStatisticsMineSentencesMessage
                    | Omit<DictionaryRequestStatisticsMineSentencesMessage, 'subtitles'>
                > = event.data;
                if (!isExtensionDictionaryStatisticsSender(data.sender)) return;
                if (data.message.command !== 'dictionary-request-statistics-mine-sentences') return;
                this.dictionaryStatisticsMineSentencesCallbacks.forEach((listener) =>
                    listener(
                        data.message.mediaId,
                        'subtitles' in data.message ? data.message.subtitles : data.message.indexes
                    )
                );
            };
            window.parent.addEventListener('message', this.dictionaryStatisticsMineSentencesListener);
        }
        return () => {
            this._removeCallback(callback, this.dictionaryStatisticsMineSentencesCallbacks);
            if (
                !this.dictionaryStatisticsMineSentencesCallbacks.length &&
                this.dictionaryStatisticsMineSentencesListener
            ) {
                window.parent.removeEventListener('message', this.dictionaryStatisticsMineSentencesListener);
                this.dictionaryStatisticsMineSentencesListener = undefined;
            }
        };
    }

    _removeCallback<T>(callback: T, callbacks: T[]) {
        for (let i = callbacks.length - 1; i >= 0; --i) {
            if (callback === callbacks[i]) {
                callbacks.splice(i, 1);
                break;
            }
        }
    }
}
