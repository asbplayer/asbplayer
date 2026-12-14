import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { toXliff, unitsOf, writeXliff, xliffJsonByNamespace } from './loc-xliff.ts';
import { applyXliffTranslations, xliffToJson } from './xliff-loc.ts';

function tempRepo(t: Pick<import('vitest').TestContext, 'onTestFinished'>): string {
    const root = mkdtempSync(join(tmpdir(), 'asbplayer-xliff-'));
    t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    return root;
}

function write(root: string, path: string, contents: string): void {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), contents);
}

function seed(root: string): void {
    write(root, 'project.json', JSON.stringify({ languages: [{ code: 'en' }, { code: 'de' }] }));
    write(root, 'common/locales/en.json', JSON.stringify({ settings: { language: 'Language' } }));
    write(root, 'common/locales/de.json', JSON.stringify({ settings: { language: 'Sprache' } }));
    write(root, 'extension/public/_locales/en/messages.json', JSON.stringify({ ext: { message: 'Extension' } }));
    write(root, 'extension/public/_locales/de/messages.json', JSON.stringify({ ext: { message: 'Erweiterung' } }));
    write(root, 'loc/external/en.json', JSON.stringify({ listing: 'Listing' }));
    write(root, 'loc/external/de.json', JSON.stringify({ listing: 'Eintrag' }));
    write(
        root,
        'loc/notes.json',
        JSON.stringify({
            common: { 'settings.language': 'Language label' },
            extension: { 'ext.message': 'Extension label' },
            external: { listing: 'Listing label' },
        })
    );
}

function xliff(units: string): string {
    return [
        '<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0" srcLang="en" trgLang="de">',
        `  <file id="common">${units}</file>`,
        '</xliff>',
    ].join('\n');
}

test('builds XLIFF resources from the English source and target locale', async (t) => {
    const root = tempRepo(t);
    seed(root);

    const json = await xliffJsonByNamespace('de', root);
    assert.equal(json.common.resources.common['settings.language'].source, 'Language');
    assert.equal(json.common.resources.common['settings.language'].target, 'Sprache');
    assert.equal(json.extension.resources.extension['ext.message'].target, 'Erweiterung');
});

test('marks a single unit as final and a target-less unit as initial', async () => {
    const final = await toXliff({
        sourceLanguage: 'en',
        targetLanguage: 'de',
        resources: { common: { 'a.b': { source: 'A', target: 'A' } } },
    });
    assert.match(final, /<unit id="a.b">/);
    assert.match(final, /<segment state="final">/);
    assert.match(final, /<target>A<\/target>/);

    const initial = await toXliff({
        sourceLanguage: 'en',
        targetLanguage: 'de',
        resources: { common: { 'a.b': { source: 'A' } } },
    });
    assert.match(initial, /<segment state="initial">/);
    assert.doesNotMatch(initial, /<target>/);
});

test('treats single XML files and units as lists', () => {
    assert.equal(unitsOf({ unit: { id: 'one' } }).length, 1);
    assert.equal(unitsOf({ unit: [{ id: 'one' }, { id: 'two' }] }).length, 2);
    assert.equal(unitsOf([{ unit: { id: 'one' } }, { unit: [{ id: 'two' }, { id: 'three' }] }]).length, 3);
    assert.deepEqual(unitsOf({}), []);
});

test('imports only final targets from XLIFF', async () => {
    const json = await xliffToJson(
        xliff(
            [
                '<unit id="a.final"><segment state="final"><source>A</source><target>DE</target></segment></unit>',
                '<unit id="a.initial"><segment state="initial"><source>B</source><target>English</target></segment></unit>',
            ].join('')
        )
    );
    assert.equal(json['a.final'], 'DE');
    assert.equal('a.initial' in json, false);
});

test('writes XLIFF files and applies their final translations to the locale tree', async (t) => {
    const root = tempRepo(t);
    seed(root);
    const outDir = join(root, 'xliff');

    await writeXliff(['de'], root, outDir);
    assert.match(readFileSync(join(outDir, 'de/common.xliff'), 'utf8'), /<target>Sprache<\/target>/);

    write(
        root,
        'xliff/de/common.xliff',
        xliff(
            '<unit id="settings.language"><segment state="final"><source>Language</source><target>Sprache 2</target></segment></unit>'
        )
    );
    write(root, 'xliff/de/extension.xliff', xliff(''));
    write(root, 'xliff/de/external.xliff', xliff(''));

    await applyXliffTranslations(root, outDir);

    assert.deepEqual(JSON.parse(readFileSync(join(root, 'common/locales/de.json'), 'utf8')), {
        settings: { language: 'Sprache 2' },
    });
    assert.deepEqual(JSON.parse(readFileSync(join(root, 'common/locales/en.json'), 'utf8')), {
        settings: { language: 'Language' },
    });
});
