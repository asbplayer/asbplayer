import type { SubtitleReference } from '@project/common/subtitle-reader/subtitle-stream';
import type {
    CardExportedDialogMessage,
    CardUpdatedDialogMessage,
    DictionaryBuildAnkiCacheMessage,
    DictionaryBuildAnkiCacheState,
    DictionaryBuildAnkiCacheStateMessage,
    DictionaryBuildWaniKaniCacheMessage,
    DictionaryBuildWaniKaniCacheState,
    DictionaryBuildWaniKaniCacheStateMessage,
    DictionaryGetAllTokensMessage,
    DictionaryGetRecordsMessage,
    DictionaryDBCommand,
    DictionaryDeleteRecordsMessage,
    DictionaryDeleteProfileMessage,
    DictionaryDeleteRecordLocalBulkMessage,
    DictionaryExportRecordLocalBulkMessage,
    DictionaryGetBulkMessage,
    DictionaryGetByLemmaBulkMessage,
    DictionaryImportRecordLocalBulkMessage,
    DictionaryRequestStatisticsGenerationMessage,
    DictionaryRequestStatisticsSnapshotMessage,
    DictionaryRequestStatisticsMineSentencesMessage,
    DictionaryRequestStatisticsSeekMessage,
    DictionarySaveRecordLocalBulkMessage,
    DictionaryStatisticsMessage,
    DictionaryUpdateRecordsMessage,
    ExtensionToAsbPlayerCommand,
    ExtensionToVideoCommand,
    Message,
} from '@project/common';
import type { DictionaryStatisticsSnapshot } from '@project/common/dictionary-statistics';
import type {
    DictionaryLocalTokenInput,
    DictionaryStorage,
    DictionaryTokenKey,
    DictionaryTokenRecord,
    DictionaryRecordDeleteResult,
    DictionaryRecordUpdateInput,
    DictionaryRecordUpdateResult,
    DictionaryRecordsResult,
    DictionarySaveRecordLocalResult,
    DictionaryDeleteRecordLocalResult,
    DictionaryDeleteProfileResult,
    DictionaryExportRecordLocalResult,
    DictionaryImportRecordLocalResult,
    LemmaResults,
    TokenResults,
} from '@project/common/dictionary-db';
import type { ApplyStrategy } from '@project/common/settings';
import { v4 as uuidv4 } from 'uuid';
import { send, request } from '@project/extension/src/services/messaging';

type ExtensionDictionaryStatisticsCommand<T extends Message> =
    | ExtensionToAsbPlayerCommand<T>
    | ExtensionToVideoCommand<T>;

function isExtensionDictionaryStatisticsSender(sender: string) {
    return sender === 'asbplayer-extension-to-player' || sender === 'asbplayer-extension-to-video';
}

export class ExtensionDictionaryStorage implements DictionaryStorage {
    private buildAnkiCacheStateChangeCallbacks: ((message: DictionaryBuildAnkiCacheState) => void)[];
    private buildAnkiCacheStateChange?: (
        message: ExtensionToAsbPlayerCommand<DictionaryBuildAnkiCacheStateMessage>
    ) => void;
    private buildWaniKaniCacheStateChangeCallbacks: ((message: DictionaryBuildWaniKaniCacheState) => void)[];
    private buildWaniKaniCacheStateChange?: (
        message: ExtensionToAsbPlayerCommand<DictionaryBuildWaniKaniCacheStateMessage>
    ) => void;
    private ankiCardModifiedCallbacks: (() => void)[];
    private ankiCardModified?: (
        message: DictionaryDBCommand<CardUpdatedDialogMessage | CardExportedDialogMessage>
    ) => void;
    private dictionaryStatisticsCallbacks: ((snapshot?: DictionaryStatisticsSnapshot, mediaId?: string) => void)[];
    private dictionaryStatisticsListener?: (
        message: ExtensionDictionaryStatisticsCommand<DictionaryStatisticsMessage>
    ) => void;
    private dictionaryStatisticsSnapshotRequestCallbacks: ((mediaId?: string) => void)[];
    private dictionaryStatisticsSnapshotRequestListener?: (
        message: ExtensionDictionaryStatisticsCommand<DictionaryRequestStatisticsSnapshotMessage>
    ) => void;
    private dictionaryStatisticsGenerationRequestCallbacks: ((mediaId?: string) => void)[];
    private dictionaryStatisticsGenerationRequestListener?: (
        message: ExtensionDictionaryStatisticsCommand<DictionaryRequestStatisticsGenerationMessage>
    ) => void;
    private dictionaryStatisticsSeekCallbacks: ((timestamp: number) => void)[];
    private dictionaryStatisticsSeekListener?: (
        message: ExtensionDictionaryStatisticsCommand<DictionaryRequestStatisticsSeekMessage>
    ) => void;
    private dictionaryStatisticsMineSentencesCallbacks: ((
        mediaId: string,
        subtitles: readonly SubtitleReference[]
    ) => void)[];
    private dictionaryStatisticsMineSentencesListener?: (
        message: ExtensionDictionaryStatisticsCommand<DictionaryRequestStatisticsMineSentencesMessage>
    ) => void;

    constructor() {
        this.buildAnkiCacheStateChangeCallbacks = [];
        this.buildWaniKaniCacheStateChangeCallbacks = [];
        this.ankiCardModifiedCallbacks = [];
        this.dictionaryStatisticsCallbacks = [];
        this.dictionaryStatisticsSnapshotRequestCallbacks = [];
        this.dictionaryStatisticsGenerationRequestCallbacks = [];
        this.dictionaryStatisticsSeekCallbacks = [];
        this.dictionaryStatisticsMineSentencesCallbacks = [];
    }

    getBulk(profile: string | undefined, track: number, tokens: string[]): Promise<TokenResults> {
        const message: DictionaryDBCommand<DictionaryGetBulkMessage> = {
            sender: 'asbplayer-dictionary',
            message: {
                command: 'dictionary-get-bulk',
                profile,
                track,
                tokens,
                messageId: uuidv4(),
            },
        };
        return request(message);
    }

    getAllTokens(profile: string | undefined, track: number): Promise<TokenResults> {
        const message: DictionaryDBCommand<DictionaryGetAllTokensMessage> = {
            sender: 'asbplayer-dictionary',
            message: {
                command: 'dictionary-get-all-tokens',
                messageId: uuidv4(),
                profile,
                track,
            },
        };
        return request(message);
    }

    getByLemmaBulk(profile: string | undefined, track: number, lemmas: string[]): Promise<LemmaResults> {
        const message: DictionaryDBCommand<DictionaryGetByLemmaBulkMessage> = {
            sender: 'asbplayer-dictionary',
            message: {
                command: 'dictionary-get-by-lemma-bulk',
                profile,
                track,
                lemmas,
                messageId: uuidv4(),
            },
        };
        return request(message);
    }

    saveRecordLocalBulk(
        profile: string | undefined,
        localTokenInputs: readonly DictionaryLocalTokenInput[],
        applyStates: ApplyStrategy
    ): Promise<DictionarySaveRecordLocalResult> {
        const message: DictionaryDBCommand<DictionarySaveRecordLocalBulkMessage> = {
            sender: 'asbplayer-dictionary',
            message: {
                command: 'dictionary-save-record-local-bulk',
                profile,
                localTokenInputs,
                applyStates,
                messageId: uuidv4(),
            },
        };
        return request(message);
    }

    deleteRecordLocalBulk(profile: string | undefined, tokens: string[]): Promise<DictionaryDeleteRecordLocalResult> {
        const message: DictionaryDBCommand<DictionaryDeleteRecordLocalBulkMessage> = {
            sender: 'asbplayer-dictionary',
            message: {
                command: 'dictionary-delete-record-local-bulk',
                profile,
                tokens,
                messageId: uuidv4(),
            },
        };
        return request(message);
    }

    deleteProfile(profile: string): Promise<DictionaryDeleteProfileResult> {
        const message: DictionaryDBCommand<DictionaryDeleteProfileMessage> = {
            sender: 'asbplayer-dictionary',
            message: {
                command: 'dictionary-delete-profile',
                profile,
                messageId: uuidv4(),
            },
        };
        return request(message);
    }

    exportRecordLocalBulk(): Promise<DictionaryExportRecordLocalResult> {
        const message: DictionaryDBCommand<DictionaryExportRecordLocalBulkMessage> = {
            sender: 'asbplayer-dictionary',
            message: { command: 'dictionary-export-record-local-bulk', messageId: uuidv4() },
        };
        return request(message, { timeoutMs: null }); // Scales with the size of the collection
    }

    importRecordLocalBulk(
        records: Partial<DictionaryTokenRecord>[],
        profiles: string[]
    ): Promise<DictionaryImportRecordLocalResult> {
        const message: DictionaryDBCommand<DictionaryImportRecordLocalBulkMessage> = {
            sender: 'asbplayer-dictionary',
            message: { command: 'dictionary-import-record-local-bulk', messageId: uuidv4(), records, profiles },
        };
        return request(message, { timeoutMs: null }); // Scales with the size of the collection
    }

    getRecords(profile: string | undefined, track: number | undefined): Promise<DictionaryRecordsResult> {
        const message: DictionaryDBCommand<DictionaryGetRecordsMessage> = {
            sender: 'asbplayer-dictionary',
            message: {
                command: 'dictionary-get-records',
                messageId: uuidv4(),
                profile,
                track,
            },
        };
        return request(message);
    }

    updateRecords(
        profile: string | undefined,
        updates: DictionaryRecordUpdateInput[],
        applyStates: ApplyStrategy
    ): Promise<DictionaryRecordUpdateResult> {
        const message: DictionaryDBCommand<DictionaryUpdateRecordsMessage> = {
            sender: 'asbplayer-dictionary',
            message: {
                command: 'dictionary-update-records',
                profile,
                updates,
                applyStates,
                messageId: uuidv4(),
            },
        };
        return request(message);
    }

    deleteRecords(profile: string | undefined, tokenKeys: DictionaryTokenKey[]): Promise<DictionaryRecordDeleteResult> {
        const message: DictionaryDBCommand<DictionaryDeleteRecordsMessage> = {
            sender: 'asbplayer-dictionary',
            message: {
                command: 'dictionary-delete-records',
                profile,
                tokenKeys,
                messageId: uuidv4(),
            },
        };
        return request(message);
    }

    buildAnkiCache(profile: string | undefined): Promise<void> {
        const message: DictionaryDBCommand<DictionaryBuildAnkiCacheMessage> = {
            sender: 'asbplayer-dictionary',
            message: { command: 'dictionary-build-anki-cache', messageId: uuidv4(), profile },
        };
        return request(message, { timeoutMs: null }); // Scales with the size of the collection
    }

    buildWaniKaniCache(profile: string | undefined): Promise<void> {
        const message: DictionaryDBCommand<DictionaryBuildWaniKaniCacheMessage> = {
            sender: 'asbplayer-dictionary',
            message: { command: 'dictionary-build-wanikani-cache', messageId: uuidv4(), profile },
        };
        return request(message, { timeoutMs: null }); // Scales with the size of the collection
    }

    ankiCardWasModified() {
        send({
            sender: 'asbplayer-dictionary',
            message: { command: 'card-updated-dialog' },
        });
    }

    onAnkiCardModified(callback: () => void) {
        this.ankiCardModifiedCallbacks.push(callback);
        if (!this.ankiCardModified) {
            this.ankiCardModified = (
                message: DictionaryDBCommand<CardUpdatedDialogMessage | CardExportedDialogMessage>
            ) => {
                if (message.sender !== 'asbplayer-dictionary') return;
                if (
                    message.message.command !== 'card-updated-dialog' &&
                    message.message.command !== 'card-exported-dialog'
                ) {
                    return;
                }
                this.ankiCardModifiedCallbacks.forEach((c) => c());
            };
            browser.runtime.onMessage.addListener(this.ankiCardModified);
        }
        return () => {
            this._removeCallback(callback, this.ankiCardModifiedCallbacks);
            if (!this.ankiCardModifiedCallbacks.length && this.ankiCardModified) {
                browser.runtime.onMessage.removeListener(this.ankiCardModified);
                this.ankiCardModified = undefined;
            }
        };
    }

    onBuildAnkiCacheStateChange(callback: (message: DictionaryBuildAnkiCacheState) => void) {
        this.buildAnkiCacheStateChangeCallbacks.push(callback);
        if (!this.buildAnkiCacheStateChange) {
            this.buildAnkiCacheStateChange = (
                message: ExtensionToAsbPlayerCommand<DictionaryBuildAnkiCacheStateMessage>
            ) => {
                if (message.sender !== 'asbplayer-extension-to-player') return;
                if (message.message.command !== 'dictionary-build-anki-cache-state') return;
                this.buildAnkiCacheStateChangeCallbacks.forEach((c) => c(message.message));
            };
            browser.runtime.onMessage.addListener(this.buildAnkiCacheStateChange);
        }
        return () => {
            this._removeCallback(callback, this.buildAnkiCacheStateChangeCallbacks);
            if (!this.buildAnkiCacheStateChangeCallbacks.length && this.buildAnkiCacheStateChange) {
                browser.runtime.onMessage.removeListener(this.buildAnkiCacheStateChange);
                this.buildAnkiCacheStateChange = undefined;
            }
        };
    }

    onBuildWaniKaniCacheStateChange(callback: (message: DictionaryBuildWaniKaniCacheState) => void) {
        this.buildWaniKaniCacheStateChangeCallbacks.push(callback);
        if (!this.buildWaniKaniCacheStateChange) {
            this.buildWaniKaniCacheStateChange = (
                message: ExtensionToAsbPlayerCommand<DictionaryBuildWaniKaniCacheStateMessage>
            ) => {
                if (message.sender !== 'asbplayer-extension-to-player') return;
                if (message.message.command !== 'dictionary-build-wanikani-cache-state') return;
                this.buildWaniKaniCacheStateChangeCallbacks.forEach((c) => c(message.message));
            };
            browser.runtime.onMessage.addListener(this.buildWaniKaniCacheStateChange);
        }
        return () => {
            this._removeCallback(callback, this.buildWaniKaniCacheStateChangeCallbacks);
            if (!this.buildWaniKaniCacheStateChangeCallbacks.length && this.buildWaniKaniCacheStateChange) {
                browser.runtime.onMessage.removeListener(this.buildWaniKaniCacheStateChange);
                this.buildWaniKaniCacheStateChange = undefined;
            }
        };
    }

    async publishStatisticsSnapshot(mediaId: string, snapshot?: DictionaryStatisticsSnapshot) {
        const message: DictionaryDBCommand<DictionaryStatisticsMessage> = {
            sender: 'asbplayer-dictionary',
            message: { command: 'dictionary-statistics', mediaId, snapshot },
        };
        send(message);
    }

    onStatisticsSnapshot(callback: (snapshot?: DictionaryStatisticsSnapshot, mediaId?: string) => void) {
        this.dictionaryStatisticsCallbacks.push(callback);
        if (!this.dictionaryStatisticsListener) {
            this.dictionaryStatisticsListener = (
                message: ExtensionDictionaryStatisticsCommand<DictionaryStatisticsMessage>
            ) => {
                if (!isExtensionDictionaryStatisticsSender(message.sender)) return;
                if (message.message.command !== 'dictionary-statistics') return;
                this.dictionaryStatisticsCallbacks.forEach((listener) =>
                    listener(message.message.snapshot, message.message.mediaId)
                );
            };
            browser.runtime.onMessage.addListener(this.dictionaryStatisticsListener);
        }
        return () => {
            this._removeCallback(callback, this.dictionaryStatisticsCallbacks);
            if (!this.dictionaryStatisticsCallbacks.length && this.dictionaryStatisticsListener) {
                browser.runtime.onMessage.removeListener(this.dictionaryStatisticsListener);
                this.dictionaryStatisticsListener = undefined;
            }
        };
    }

    async requestStatisticsSnapshot(mediaId?: string) {
        const message: DictionaryDBCommand<DictionaryRequestStatisticsSnapshotMessage> = {
            sender: 'asbplayer-dictionary',
            message: { command: 'dictionary-request-statistics-snapshot', mediaId },
        };
        send(message);
    }

    onRequestStatisticsSnapshot(callback: (mediaId?: string) => void) {
        this.dictionaryStatisticsSnapshotRequestCallbacks.push(callback);
        if (!this.dictionaryStatisticsSnapshotRequestListener) {
            this.dictionaryStatisticsSnapshotRequestListener = (
                message: ExtensionDictionaryStatisticsCommand<DictionaryRequestStatisticsSnapshotMessage>
            ) => {
                if (!isExtensionDictionaryStatisticsSender(message.sender)) return;
                if (message.message.command !== 'dictionary-request-statistics-snapshot') return;
                this.dictionaryStatisticsSnapshotRequestCallbacks.forEach((listener) =>
                    listener(message.message.mediaId)
                );
            };
            browser.runtime.onMessage.addListener(this.dictionaryStatisticsSnapshotRequestListener);
        }
        return () => {
            this._removeCallback(callback, this.dictionaryStatisticsSnapshotRequestCallbacks);
            if (
                !this.dictionaryStatisticsSnapshotRequestCallbacks.length &&
                this.dictionaryStatisticsSnapshotRequestListener
            ) {
                browser.runtime.onMessage.removeListener(this.dictionaryStatisticsSnapshotRequestListener);
                this.dictionaryStatisticsSnapshotRequestListener = undefined;
            }
        };
    }

    async requestStatisticsGeneration(mediaId?: string) {
        const message: DictionaryDBCommand<DictionaryRequestStatisticsGenerationMessage> = {
            sender: 'asbplayer-dictionary',
            message: { command: 'dictionary-request-statistics-generation', mediaId },
        };
        send(message);
    }

    onRequestStatisticsGeneration(callback: (mediaId?: string) => void) {
        this.dictionaryStatisticsGenerationRequestCallbacks.push(callback);
        if (!this.dictionaryStatisticsGenerationRequestListener) {
            this.dictionaryStatisticsGenerationRequestListener = (
                message: ExtensionDictionaryStatisticsCommand<DictionaryRequestStatisticsGenerationMessage>
            ) => {
                if (!isExtensionDictionaryStatisticsSender(message.sender)) return;
                if (message.message.command !== 'dictionary-request-statistics-generation') return;
                this.dictionaryStatisticsGenerationRequestCallbacks.forEach((listener) =>
                    listener(message.message.mediaId)
                );
            };
            browser.runtime.onMessage.addListener(this.dictionaryStatisticsGenerationRequestListener);
        }
        return () => {
            this._removeCallback(callback, this.dictionaryStatisticsGenerationRequestCallbacks);
            if (
                !this.dictionaryStatisticsGenerationRequestCallbacks.length &&
                this.dictionaryStatisticsGenerationRequestListener
            ) {
                browser.runtime.onMessage.removeListener(this.dictionaryStatisticsGenerationRequestListener);
                this.dictionaryStatisticsGenerationRequestListener = undefined;
            }
        };
    }

    async requestStatisticsSeek(mediaId: string, timestamp: number) {
        const message: DictionaryDBCommand<DictionaryRequestStatisticsSeekMessage> = {
            sender: 'asbplayer-dictionary',
            message: {
                command: 'dictionary-request-statistics-seek',
                timestamp,
                mediaId,
            },
        };
        send(message);
    }

    onRequestStatisticsSeek(callback: (timestamp: number) => void) {
        this.dictionaryStatisticsSeekCallbacks.push(callback);
        if (!this.dictionaryStatisticsSeekListener) {
            this.dictionaryStatisticsSeekListener = (
                message: ExtensionDictionaryStatisticsCommand<DictionaryRequestStatisticsSeekMessage>
            ) => {
                if (!isExtensionDictionaryStatisticsSender(message.sender)) return;
                if (message.message.command !== 'dictionary-request-statistics-seek') return;
                this.dictionaryStatisticsSeekCallbacks.forEach((listener) => listener(message.message.timestamp));
            };
            browser.runtime.onMessage.addListener(this.dictionaryStatisticsSeekListener);
        }
        return () => {
            this._removeCallback(callback, this.dictionaryStatisticsSeekCallbacks);
            if (!this.dictionaryStatisticsSeekCallbacks.length && this.dictionaryStatisticsSeekListener) {
                browser.runtime.onMessage.removeListener(this.dictionaryStatisticsSeekListener);
                this.dictionaryStatisticsSeekListener = undefined;
            }
        };
    }

    async requestStatisticsMineSentences(mediaId: string, subtitles: readonly SubtitleReference[]) {
        const message: DictionaryDBCommand<DictionaryRequestStatisticsMineSentencesMessage> = {
            sender: 'asbplayer-dictionary',
            message: {
                command: 'dictionary-request-statistics-mine-sentences',
                mediaId,
                indexes: subtitles.map((subtitle) => (typeof subtitle === 'number' ? subtitle : subtitle.index)),
                subtitles,
            },
        };
        send(message);
    }

    onRequestStatisticsMineSentences(callback: (mediaId: string, subtitles: readonly SubtitleReference[]) => void) {
        this.dictionaryStatisticsMineSentencesCallbacks.push(callback);
        if (!this.dictionaryStatisticsMineSentencesListener) {
            this.dictionaryStatisticsMineSentencesListener = (
                message: ExtensionDictionaryStatisticsCommand<DictionaryRequestStatisticsMineSentencesMessage>
            ) => {
                if (!isExtensionDictionaryStatisticsSender(message.sender)) return;
                if (message.message.command !== 'dictionary-request-statistics-mine-sentences') return;
                this.dictionaryStatisticsMineSentencesCallbacks.forEach((listener) =>
                    listener(message.message.mediaId, message.message.subtitles)
                );
            };
            browser.runtime.onMessage.addListener(this.dictionaryStatisticsMineSentencesListener);
        }
        return () => {
            this._removeCallback(callback, this.dictionaryStatisticsMineSentencesCallbacks);
            if (
                !this.dictionaryStatisticsMineSentencesCallbacks.length &&
                this.dictionaryStatisticsMineSentencesListener
            ) {
                browser.runtime.onMessage.removeListener(this.dictionaryStatisticsMineSentencesListener);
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
