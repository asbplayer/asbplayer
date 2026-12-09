import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import {
    flattenedLocJsonByNamespace,
    merge,
    supportedLocales,
    updateWithFlattenedLocJsonByNamespace,
    type JsonObject,
} from './locales.ts';

function tempRepo(t: Pick<import('vitest').TestContext, 'onTestFinished'>): string {
    const root = mkdtempSync(join(tmpdir(), 'asbplayer-loc-'));
    t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    return root;
}

function write(root: string, path: string, value: unknown): void {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(value, null, 4) + '\n');
}

function read(root: string, path: string): JsonObject {
    return JSON.parse(readFileSync(join(root, path), 'utf8'));
}

function seed(root: string): void {
    write(root, 'project.json', { languages: [{ code: 'en' }, { code: 'de' }] });
    write(root, 'common/locales/en.json', { settings: { language: 'Language' } });
    write(root, 'common/locales/de.json', { settings: { language: 'Sprache' } });
    write(root, 'extension/public/_locales/en/messages.json', { ext: { message: 'Extension' } });
    write(root, 'extension/public/_locales/de/messages.json', { ext: { message: 'Erweiterung' } });
    write(root, 'loc/external/en.json', { listing: 'Listing' });
    write(root, 'loc/external/de.json', { listing: 'Eintrag' });
    write(root, 'loc/notes.json', {
        common: { 'settings.language': 'Language label' },
        extension: { 'ext.message': 'Extension label' },
        external: { listing: 'Listing label' },
    });
}

test('merges nested objects, preferring the target translation', () => {
    assert.deepEqual(merge({ a: { b: 'B', c: 'C' }, d: 'D' }, { a: { b: 'B2' } }), {
        a: { b: 'B2', c: 'C' },
        d: 'D',
    });
});

test('reads supported locales and flattens each namespace', async (t) => {
    const root = tempRepo(t);
    seed(root);

    assert.deepEqual(await supportedLocales(root), ['en', 'de']);
    assert.deepEqual(await flattenedLocJsonByNamespace('de', root), {
        common: { 'settings.language': 'Sprache' },
        extension: { 'ext.message': 'Erweiterung' },
        external: { listing: 'Eintrag' },
    });
});

test('merges translations into locale files without touching English', async (t) => {
    const root = tempRepo(t);
    seed(root);

    await updateWithFlattenedLocJsonByNamespace(
        'de',
        {
            common: { 'settings.language': 'Sprache', 'settings.theme': 'Design' },
            extension: { 'ext.message': 'Erweiterung', 'ext.new': 'Neu' },
            external: { listing: 'Eintrag', extra: 'Zusatz' },
        },
        root
    );

    assert.deepEqual(read(root, 'common/locales/de.json'), {
        settings: { language: 'Sprache', theme: 'Design' },
    });
    assert.deepEqual(read(root, 'extension/public/_locales/de/messages.json'), {
        ext: { message: 'Erweiterung', new: 'Neu' },
    });
    assert.deepEqual(read(root, 'loc/external/de.json'), { listing: 'Eintrag', extra: 'Zusatz' });
    assert.deepEqual(read(root, 'common/locales/en.json'), { settings: { language: 'Language' } });
});
