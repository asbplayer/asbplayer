import '@project/common/copy-history/test-database';
import { IndexedDBCopyHistoryRepository } from '@project/common/copy-history/copy-history-repository';
import type { OmittedTokenField } from '@project/common/copy-history/copy-history-repository';
import { expect, it, beforeEach } from 'vitest';
import { SettingsProvider } from '@project/common/settings';
import type { Token } from '@project/common/model';
import { TokenState } from '@project/common/settings/settings-dictionary';
import { MockSettingsStorage } from '@project/common/settings/mock-settings-storage';

const storedTokenFields = [
    'pos',
    'states',
    'readings',
    'status',
    'frequency',
    'gloss',
    'pitchAccent',
    'lemmasGroupingKey',
] as const satisfies readonly (keyof Token)[];
type StoredTokenField = (typeof storedTokenFields)[number];
type AllTokenFieldsClassified =
    Exclude<keyof Token, StoredTokenField | OmittedTokenField> extends never
        ? Exclude<StoredTokenField | OmittedTokenField, keyof Token> extends never
            ? true
            : false
        : false;
const allTokenFieldsClassified: AllTokenFieldsClassified = true;
void storedTokenFields;
void allTokenFieldsClassified;

beforeEach(async () => {
    const settings = new SettingsProvider(new MockSettingsStorage());
    const repository = new IndexedDBCopyHistoryRepository(settings);
    await repository.clear();
});

const repositoryWithLimit = async (limit: number) => {
    const settings = new SettingsProvider(new MockSettingsStorage());
    await settings.set({ miningHistoryStorageLimit: limit });
    const repository = new IndexedDBCopyHistoryRepository(settings);
    return repository;
};

it('saves and fetches', async () => {
    const repository = await repositoryWithLimit(1);
    const item = {
        subtitle: { text: 'text', start: 0, end: 1, originalStart: 0, originalEnd: 1, track: 0 },
        id: 'id',
        timestamp: 1234,
        surroundingSubtitles: [],
        subtitleFileName: 'subtitle-file',
        mediaTimestamp: 5678,
    };
    await repository.save(item);
    const records = await repository.fetch(1);
    expect(records.length).toEqual(1);
    expect(records[0]).toMatchObject(item);
});

it('attempts to update existing record same ID', async () => {
    const repository = await repositoryWithLimit(1);
    const item = {
        subtitle: { text: 'text1', start: 0, end: 1, originalStart: 0, originalEnd: 1, track: 0 },
        id: 'id',
        timestamp: 1234,
        surroundingSubtitles: [],
        subtitleFileName: 'subtitle-file',
        mediaTimestamp: 5678,
    };
    await repository.save(item);
    await repository.save({ ...item, subtitle: { ...item.subtitle, text: 'text2' } });

    const records = await repository.fetch(2);
    expect(records.length).toEqual(1);
    expect(records[0]).toMatchObject({ ...item, subtitle: { ...item.subtitle, text: 'text2' } });
});

it('respects table size limit', async () => {
    const repository = await repositoryWithLimit(1);
    const item = {
        subtitle: { text: 'text', start: 0, end: 1, originalStart: 0, originalEnd: 1, track: 0 },
        id: 'id',
        timestamp: 1234,
        mediaTimestamp: 56789,
        surroundingSubtitles: [],
        subtitleFileName: 'subtitle-file',
    };
    await repository.save({ ...item, id: 'id1' });
    await repository.save({ ...item, id: 'id2' });
    const records = await repository.fetch(2);
    expect(records.length).toEqual(1);
    expect(records[0]).toMatchObject({ ...item, id: 'id2' });
});

it('respects fetch limit', async () => {
    const repository = await repositoryWithLimit(3);
    const item = {
        subtitle: { text: 'text', start: 0, end: 1, originalStart: 0, originalEnd: 1, track: 0 },
        id: 'id',
        timestamp: 1234,
        mediaTimestamp: 5678,
        surroundingSubtitles: [],
        subtitleFileName: 'subtitle-file',
    };
    await repository.save({ ...item, id: 'id1' });
    await repository.save({ ...item, id: 'id2' });
    await repository.save({ ...item, id: 'id3' });
    const records = await repository.fetch(2);
    expect(records.length).toEqual(2);
    expect(records[0]).toMatchObject({ ...item, id: 'id2' });
    expect(records[1]).toMatchObject({ ...item, id: 'id3' });
});

it('can filter by card ID and returns cards in correct order', async () => {
    const repository = await repositoryWithLimit(5);
    const item = {
        subtitle: { text: 'text', start: 0, end: 1, originalStart: 0, originalEnd: 1, track: 0 },
        id: 'id',
        timestamp: 1234,
        mediaTimestamp: 5678,
        surroundingSubtitles: [],
        subtitleFileName: 'subtitle-file',
    };
    await repository.save({ ...item, id: 'id1' });
    await repository.save({ ...item, id: 'id3' });
    await repository.save({ ...item, id: 'id2' });

    let records = await repository.fetch(3);
    expect(records[0]).toMatchObject({ ...item, id: 'id1' });
    expect(records[1]).toMatchObject({ ...item, id: 'id3' });
    expect(records[2]).toMatchObject({ ...item, id: 'id2' });

    records = await repository.fetch(2);
    expect(records[0]).toMatchObject({ ...item, id: 'id3' });
    expect(records[1]).toMatchObject({ ...item, id: 'id2' });

    records = await repository.fetch(1, ['id1', 'id2', 'id3']);
    expect(records.length).toEqual(1);
    expect(records[0]).toMatchObject({ ...item, id: 'id2' });

    records = await repository.fetch(2, ['id1', 'id2', 'id3']);
    expect(records.length).toEqual(2);
    expect(records[0]).toMatchObject({ ...item, id: 'id3' });
    expect(records[1]).toMatchObject({ ...item, id: 'id2' });

    records = await repository.fetch(1, ['id2']);
    expect(records.length).toEqual(1);
    expect(records[0]).toMatchObject({ ...item, id: 'id2' });

    records = await repository.fetch(1, ['id3']);
    expect(records.length).toEqual(1);
    expect(records[0]).toMatchObject({ ...item, id: 'id3' });

    records = await repository.fetch(1, ['id4']);
    expect(records.length).toEqual(0);

    records = await repository.fetch(1, []);
    expect(records.length).toEqual(0);
});

it('keeps only the token fields templates read', async () => {
    const repository = await repositoryWithLimit(5);
    const token = {
        pos: [0, 2] as [number, number],
        states: [TokenState.IGNORED],
        readings: [{ pos: [0, 2] as [number, number], reading: 'read' }],
        status: 2,
        frequency: 7,
        gloss: 'gloss',
        pitchAccent: 1,
        groupingKey: 'group',
        lemmasGroupingKey: '["lemma"]',
        externalCandidateStatuses: [{ cardId: 1, status: 2, suspended: false }],
    };
    const subtitle = {
        text: 'text',
        start: 0,
        end: 1,
        originalStart: 0,
        originalEnd: 1,
        track: 0,
        tokenization: { tokens: [token] },
    };
    await repository.save({
        subtitle,
        id: 'id',
        timestamp: 1234,
        mediaTimestamp: 5678,
        surroundingSubtitles: [subtitle],
        subtitleFileName: 'subtitle-file',
    });

    const fetched = (await repository.fetch(1))[0];
    const expected = {
        pos: token.pos,
        states: [],
        readings: token.readings,
        status: token.status,
        frequency: token.frequency,
        gloss: token.gloss,
        pitchAccent: token.pitchAccent,
        lemmasGroupingKey: token.lemmasGroupingKey,
    };

    expect(fetched.subtitle.tokenization?.tokens).toEqual([expected]);
    expect(fetched.surroundingSubtitles[0].tokenization?.tokens).toEqual([expected]);
});
