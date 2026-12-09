import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flatten, unflatten } from 'flat';

export type JsonObject = Record<string, any>;
export type FlattenedLocJson = Record<string, Record<string, unknown>>;

export const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

function localePaths(root: string) {
    return {
        common: join(root, 'common/locales'),
        extension: join(root, 'extension/public/_locales'),
        external: join(root, 'loc/external'),
        notes: join(root, 'loc/notes.json'),
    };
}

export function merge(a: JsonObject, b: JsonObject): JsonObject {
    const merged = { ...a, ...b };

    for (const key of Object.keys(a)) {
        if (typeof a[key] !== 'object' || a[key] === null) {
            continue;
        }

        if (key in b) {
            merged[key] = merge(a[key], b[key]);
        }
    }

    return merged;
}

export async function supportedLocales(root = repoRoot): Promise<string[]> {
    const project = await readJson(join(root, 'project.json'));
    return (project.languages as Array<{ code: string }>).map(({ code }) => code);
}

async function readJson(path: string): Promise<JsonObject> {
    return JSON.parse(await readFile(path, 'utf8'));
}

export async function flattenedLocJsonByNamespace(locale: string, root = repoRoot): Promise<FlattenedLocJson> {
    const paths = localePaths(root);
    const common = await readJson(join(paths.common, `${locale}.json`));
    const extension = await readJson(join(paths.extension, locale, 'messages.json'));
    const external = await readJson(join(paths.external, `${locale}.json`));
    return { common: flatten(common), extension: flatten(extension), external: flatten(external) };
}

async function updateWithFlattenedJson(path: string, json: Record<string, unknown>): Promise<void> {
    const existing = await readJson(path);
    const update = unflatten(json as JsonObject);
    await writeFile(path, JSON.stringify(merge(existing, update), null, 4) + '\n');
}

export async function updateWithFlattenedLocJsonByNamespace(
    locale: string,
    flattenedLocJsonByNamespace: FlattenedLocJson,
    root = repoRoot
): Promise<void> {
    const paths = localePaths(root);
    await updateWithFlattenedJson(join(paths.common, `${locale}.json`), flattenedLocJsonByNamespace.common);
    await updateWithFlattenedJson(
        join(paths.extension, locale, 'messages.json'),
        flattenedLocJsonByNamespace.extension
    );
    await updateWithFlattenedJson(join(paths.external, `${locale}.json`), flattenedLocJsonByNamespace.external);
}

export async function flattenedNotesJsonByNamespace(root = repoRoot): Promise<FlattenedLocJson> {
    return await readJson(localePaths(root).notes);
}
