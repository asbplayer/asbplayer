import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { generate, slug, tbxDocument, validate, validateCrowdinConfig } from './glossary-tbx.ts';

function tempRepo(t: Pick<import('vitest').TestContext, 'onTestFinished'>): string {
    const root = mkdtempSync(join(tmpdir(), 'asbplayer-glossary-'));
    t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
    return root;
}

function write(root: string, path: string, value: unknown): void {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), typeof value === 'string' ? value : JSON.stringify(value, null, 4) + '\n');
}

function seed(root: string): void {
    write(root, 'project.json', { crowdin: { projectId: 1, glossaryId: 0 } });
    write(root, 'common/locales/en.json', { term: 'Use Anki with asbplayer' });
    write(root, 'extension/public/_locales/en/messages.json', { ext: { message: 'Extension' } });
    write(root, 'loc/external/en.json', { listing: 'Listing' });
    write(root, 'loc/notes.json', {
        common: { term: 'Note' },
        extension: { 'ext.message': 'Note' },
        external: { listing: 'Note' },
    });
    write(root, 'docs/docs/page.md', 'Anki and asbplayer are used together.\n');
    write(root, 'loc/glossary.json', {
        terms: [
            { term: 'Anki', description: 'Flashcard application' },
            { term: 'asbplayer', description: 'Application name' },
        ],
    });
}

test('slugs terms and falls back for symbol-only terms', () => {
    assert.equal(slug('Anki'), 'anki');
    assert.equal(slug('i+1'), 'i-1');
    assert.equal(slug('***'), 'term');
});

test('validates a sorted glossary whose terms appear in English sources', async (t) => {
    const root = tempRepo(t);
    seed(root);

    assert.deepEqual(await validate(root), []);
    assert.deepEqual(await validateCrowdinConfig(root), []);
});

test('reports malformed, duplicate, unsorted, and stale glossary entries', async (t) => {
    const root = tempRepo(t);
    seed(root);
    write(root, 'loc/glossary.json', {
        terms: [
            { term: 'asbplayer', description: 'Application name', extra: true },
            { term: 'Anki', description: '' },
            { term: 'Anki', description: 'Duplicate' },
            { term: 'Missing', description: 'Not in the sources' },
        ],
    });

    const errors = await validate(root);
    assert.ok(errors.some((error) => error.includes('unknown key "extra"')));
    assert.ok(errors.some((error) => error.includes('missing a non-empty "description"')));
    assert.ok(errors.some((error) => error.includes('duplicate term "Anki"')));
    assert.ok(errors.some((error) => error.includes('must be sorted')));
    assert.deepEqual(
        errors.filter((error) => error.includes('does not appear')),
        []
    );
});

test('reports a term missing from every English source', async (t) => {
    const root = tempRepo(t);
    seed(root);
    write(root, 'loc/glossary.json', { terms: [{ term: 'Missing', description: 'Not in the sources' }] });

    assert.deepEqual(await validate(root), ['term "Missing" does not appear in any English source string']);
});

test('reports invalid Crowdin project configuration', async (t) => {
    const root = tempRepo(t);
    seed(root);
    write(root, 'project.json', { crowdin: { projectId: 0, glossaryId: -1 } });

    const errors = await validateCrowdinConfig(root);
    assert.equal(errors.length, 2);
});

test('generates a TBX document for the glossary', async (t) => {
    const root = tempRepo(t);
    seed(root);

    const document = tbxDocument({
        terms: [{ term: 'Anki', description: 'Flashcard application' }],
    });
    assert.equal(document.tbx.text.body.conceptEntry[0]['@_id'], 'anki');

    await generate(root);
    const tbx = readFileSync(join(root, 'scripts/loc/glossary/glossary.tbx'), 'utf8');
    assert.match(tbx, /<term>Anki<\/term>/);
    assert.match(tbx, /<descrip type="definition">Flashcard application<\/descrip>/);
});
