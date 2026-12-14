import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { mergeLocalesFromEnglish } from './merge-loc-from-en.ts';
import { removeKeys, removeKeysFromLocales } from './remove-keys.ts';
import { getKey, updateKey, updateKeyFromEnglish } from './update-key-from-en.ts';

function tempRepo(t: Pick<import('vitest').TestContext, 'onTestFinished'>): string {
    const root = mkdtempSync(join(tmpdir(), 'asbplayer-loc-files-'));
    t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    write(root, 'project.json', { languages: [{ code: 'en' }, { code: 'de' }] });
    return root;
}

function write(root: string, path: string, value: unknown): void {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(value, null, 4) + '\n');
}

function read(root: string, path: string): any {
    return JSON.parse(readFileSync(join(root, path), 'utf8'));
}

test('fills missing English keys while keeping existing translations', async (t) => {
    const root = tempRepo(t);
    write(root, 'common/locales/en.json', { a: { b: 'B', c: 'C' }, d: 'D' });
    write(root, 'common/locales/de.json', { a: { b: 'DE' } });

    await mergeLocalesFromEnglish(root);

    assert.deepEqual(read(root, 'common/locales/de.json'), { a: { b: 'DE', c: 'C' }, d: 'D' });
});

test('removes deep keys from locale files but not English', async (t) => {
    const root = tempRepo(t);
    write(root, 'common/locales/en.json', { a: { b: { c: 'C', d: 'D' } } });
    write(root, 'common/locales/de.json', { a: { b: { c: 'DE', d: 'BEHALTEN' } } });

    await removeKeysFromLocales(root, ['a.b.c']);

    assert.deepEqual(read(root, 'common/locales/de.json'), { a: { b: { d: 'BEHALTEN' } } });
    assert.deepEqual(read(root, 'common/locales/en.json'), { a: { b: { c: 'C', d: 'D' } } });

    const locale = { a: { b: { c: 'C' } } };
    removeKeys(locale, ['a.b.c']);
    assert.deepEqual(locale, { a: { b: {} } });
});

test('updates a deep key from English in every other locale', async (t) => {
    const root = tempRepo(t);
    write(root, 'common/locales/en.json', { a: { b: { c: 'English', d: 'Also English' } } });
    write(root, 'common/locales/de.json', { a: { b: { c: 'Deutsch', d: 'Auch Deutsch' } } });

    const english = read(root, 'common/locales/en.json');
    assert.equal(getKey(english, 'a.b.c'), 'English');

    await updateKeyFromEnglish(root, 'a.b.c');

    assert.deepEqual(read(root, 'common/locales/de.json'), {
        a: { b: { c: 'English', d: 'Auch Deutsch' } },
    });

    const locale = { a: { b: {} } };
    updateKey(locale, 'a.b.c', 'C');
    assert.deepEqual(locale, { a: { b: { c: 'C' } } });
});
