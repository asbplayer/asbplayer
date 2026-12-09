import { readFile, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoRoot, supportedLocales, type JsonObject } from './locales.ts';

function childObject(object: JsonObject, key: string, path: string): JsonObject {
    const child = object[key];
    if (typeof child !== 'object' || child === null) {
        throw new Error(`key "${path}" does not exist`);
    }
    return child;
}

export function removeKey(locale: JsonObject, key: string): void {
    const parts = key.split('.');
    let current = locale;
    for (const part of parts.slice(0, -1)) {
        current = childObject(current, part, key);
    }
    delete current[parts[parts.length - 1]];
}

export function removeKeys(locale: JsonObject, keysToRemove: string[]): void {
    for (const key of keysToRemove) {
        removeKey(locale, key);
    }
}

export async function removeKeysFromLocales(root: string, keysToRemove: string[]): Promise<void> {
    const localesPath = join(root, 'common/locales');
    const files = (await supportedLocales(root)).map((code) => `${code}.json`);

    for (const file of files) {
        if (file === 'en.json') {
            continue;
        }

        const localePath = join(localesPath, file);
        const locale = JSON.parse(await readFile(localePath, 'utf8')) as JsonObject;
        removeKeys(locale, keysToRemove);
        await writeFile(localePath, JSON.stringify(locale, null, 4) + '\n', 'utf8');
    }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const keys = process.argv.slice(2);
    if (keys.length > 0) {
        await removeKeysFromLocales(repoRoot, keys);
    }
}
