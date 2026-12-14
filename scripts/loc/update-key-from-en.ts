import { readFile, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoRoot, supportedLocales, type JsonObject } from './locales.ts';

function parentObject(object: JsonObject, key: string): JsonObject {
    const parts = key.split('.');
    let current = object;
    for (const part of parts.slice(0, -1)) {
        const child = current[part];
        if (typeof child !== 'object' || child === null) {
            throw new Error(`key "${key}" does not exist`);
        }
        current = child;
    }
    return current;
}

export function updateKey(locale: JsonObject, key: string, value: unknown): void {
    const parent = parentObject(locale, key);
    parent[key.split('.').pop()!] = value;
}

export function getKey(locale: JsonObject, key: string): unknown {
    const parent = parentObject(locale, key);
    return parent[key.split('.').pop()!];
}

export async function updateKeyFromEnglish(root: string, key: string): Promise<void> {
    const localesPath = join(root, 'common/locales');
    const files = (await supportedLocales(root)).map((code) => `${code}.json`);
    const enValue = getKey(JSON.parse(await readFile(join(localesPath, 'en.json'), 'utf8')) as JsonObject, key);

    if (!enValue) {
        throw new Error('key not found in en.json');
    }

    for (const file of files) {
        if (file === 'en.json') {
            continue;
        }

        const localePath = join(localesPath, file);
        const locale = JSON.parse(await readFile(localePath, 'utf8')) as JsonObject;
        updateKey(locale, key, enValue);
        await writeFile(localePath, JSON.stringify(locale, null, 4) + '\n', 'utf8');
    }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const key = process.argv[2];
    if (!key) {
        console.error(`usage: ${process.argv[1]} <key to update from English text>`);
        process.exitCode = 1;
    } else {
        await updateKeyFromEnglish(repoRoot, key);
    }
}
