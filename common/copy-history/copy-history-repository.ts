import type { CopyHistoryItem, FileModel, SubtitleModel, Token } from '@project/common';
import Dexie, { liveQuery } from 'dexie';
import type { SettingsProvider } from '@project/common/settings';

class CopyHistoryDatabase extends Dexie {
    copyHistoryItems!: Dexie.Table<CopyHistoryRecord, number>;

    constructor() {
        super('CopyHistoryDatabase');
        this.version(1).stores({
            copyHistoryItems: '++index,id,timestamp',
        });
        this.version(2)
            .stores({
                copyHistoryItems: '++index,id,timestamp',
            })
            .upgrade((trans) => {
                return trans
                    .table('copyHistoryItems')
                    .toCollection()
                    .modify((item) => {
                        const subtitle: SubtitleModel = {
                            text: item.text,
                            textImage: item.textImage,
                            start: item.start,
                            end: item.end,
                            originalStart: item.originalStart,
                            originalEnd: item.originalEnd,
                            track: item.track,
                            index: item.index,
                        };
                        item.subtitle = subtitle;
                        delete item.text;
                        delete item.textImage;
                        delete item.start;
                        delete item.end;
                        delete item.originalStart;
                        delete item.originalEnd;
                        delete item.track;

                        if (item.videoFileName || item.audioFileName) {
                            const file: FileModel = {
                                name: item.videoFileName || item.audioFileName,
                                blobUrl: '',
                                playbackRate: item.filePlaybackRate,
                                audioTrack: item.audioTrack,
                            };
                            item.file = file;

                            delete item.videoFileName;
                            delete item.audioFileName;
                            delete item.filePlaybackRate;
                            delete item.audioTrack;
                        }
                    });
            });
    }
}

interface CopyHistoryRecord extends CopyHistoryItem {
    index?: number;
}

export interface CopyHistoryRepository {
    clear: () => Promise<void>;
    fetch: (count: number, cardIds?: string[]) => Promise<CopyHistoryItem[]>;
    liveFetch: (count: number, callback: (items: CopyHistoryItem[]) => void) => () => void;
    save: (item: CopyHistoryItem) => Promise<void>;
    delete: (id: string) => Promise<void>;
}

/** Fields omitted from stored tokens because they are large or rebuildable. */
export type OmittedTokenField = 'groupingKey' | 'externalCandidateStatuses';
type StoredToken = Omit<Token, OmittedTokenField>;

/**
 * The explicit StoredToken return type makes a new Token field a compile error
 * until it is intentionally kept here or added to OmittedTokenField.
 */
const stripToken = (token: Token): StoredToken => ({
    pos: token.pos,
    states: [],
    readings: token.readings,
    status: token.status,
    frequency: token.frequency,
    gloss: token.gloss,
    pitchAccent: token.pitchAccent,
    lemmasGroupingKey: token.lemmasGroupingKey,
});

/**
 * Keeps the token fields templates read, including the lemma key used to match
 * inflected words. The overlay-only fields are what make records large.
 */
const stripSubtitle = (s: SubtitleModel): SubtitleModel => {
    if (s.tokenization === undefined) return s;

    return {
        ...s,
        tokenization: {
            ...s.tokenization,
            tokens: s.tokenization.tokens.map(stripToken),
        },
    };
};

export class IndexedDBCopyHistoryRepository implements CopyHistoryRepository {
    private readonly _db = new CopyHistoryDatabase();
    private _settings: SettingsProvider;

    constructor(settings: SettingsProvider) {
        this._settings = settings;
    }

    async clear() {
        await this._db.copyHistoryItems.clear();
    }

    async fetch(count: number, cardIds?: string[]): Promise<CopyHistoryItem[]> {
        if (count <= 0) {
            return [];
        }

        if (cardIds !== undefined) {
            if (cardIds.length === 0) {
                return [];
            }
            return (await this._db.copyHistoryItems.where('id').anyOf(cardIds).toArray())
                .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
                .slice(-count);
        }

        const result = await this._db.copyHistoryItems.reverse().limit(count).toArray();
        result.reverse();
        return result;
    }

    liveFetch(count: number, callback: (items: CopyHistoryItem[]) => void): () => void {
        const observable = liveQuery(() => {
            return this.fetch(count);
        });
        const subscription = observable.subscribe(callback);
        return () => subscription.unsubscribe();
    }

    async save(item: CopyHistoryItem) {
        const limit = await this._settings.getSingle('miningHistoryStorageLimit');
        if (limit <= 0) {
            return;
        }

        const record: CopyHistoryRecord = {
            id: item.id,
            timestamp: item.timestamp,
            subtitle: stripSubtitle(item.subtitle),
            surroundingSubtitles: item.surroundingSubtitles.map(stripSubtitle),
            subtitleFileName: item.subtitleFileName,
            url: item.url,
            image: item.image,
            audio: item.audio,
            file: item.file,
            mediaTimestamp: item.mediaTimestamp,
        };
        const existingPrimaryKeys = await this._db.copyHistoryItems.where('id').equals(item.id).primaryKeys();

        if (existingPrimaryKeys.length > 0) {
            record.index = existingPrimaryKeys[0];
        }

        const index = await this._db.copyHistoryItems.put(record);
        await this._prune(index);
    }

    private async _prune(lastIndex: number) {
        const size = await this._db.copyHistoryItems.count();
        const limit = await this._settings.getSingle('miningHistoryStorageLimit');

        if (size > limit) {
            const keys = await this._db.copyHistoryItems
                .where('index')
                .belowOrEqual(lastIndex - limit)
                .primaryKeys();

            if (keys.length > 0) {
                await this._db.copyHistoryItems.bulkDelete(keys);
            }
        }
    }

    async delete(id: string) {
        const keys = await this._db.copyHistoryItems.where('id').equals(id).primaryKeys();
        await this._db.copyHistoryItems.bulkDelete(keys);
    }
}
