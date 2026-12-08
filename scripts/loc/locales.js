import { readFile, writeFile } from 'fs/promises';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { flatten, unflatten } from 'flat';

const dirname = fileURLToPath(new URL('.', import.meta.url));
const commonLocalesPath = join(dirname, '../../common/locales');
const extensionLocalesPath = join(dirname, '../../extension/public/_locales');
const externalLocalesPath = join(dirname, '../../loc/external');
const notesPath = join(dirname, '../../loc/notes.json');

export const merge = (a, b) => {
    const merged = { ...a, ...b };

    for (const key of Object.keys(a)) {
        if (typeof a[key] !== 'object') {
            continue;
        }

        if (key in b) {
            merged[key] = merge(a[key], b[key]);
        }
    }

    return merged;
};

export async function supportedLocales() {
    const project = await readJson(join(dirname, '../../project.json'));
    return project.languages.map(({ code }) => code);
}

async function readJson(path) {
    return JSON.parse(await readFile(path, 'utf8'));
}

export async function flattenedLocJsonByNamespace(locale) {
    const common = await readJson(`${commonLocalesPath}/${locale}.json`);
    const extension = await readJson(`${extensionLocalesPath}/${locale}/messages.json`);
    const external = await readJson(`${externalLocalesPath}/${locale}.json`);
    return { common: flatten(common), extension: flatten(extension), external: flatten(external) };
}

async function updateWithFlattenedJson(path, json) {
    const existing = await readJson(path);
    const update = unflatten(json);
    await writeFile(path, JSON.stringify(merge(existing, update), null, 4) + '\n');
}

export async function updateWithFlattenedLocJsonByNamespace(locale, flattenedLocJsonByNamespace) {
    await updateWithFlattenedJson(`${commonLocalesPath}/${locale}.json`, flattenedLocJsonByNamespace.common);
    await updateWithFlattenedJson(
        `${extensionLocalesPath}/${locale}/messages.json`,
        flattenedLocJsonByNamespace.extension
    );
    await updateWithFlattenedJson(`${externalLocalesPath}/${locale}.json`, flattenedLocJsonByNamespace.external);
}

export async function flattenedNotesJsonByNamespace() {
    return await readJson(notesPath);
}
