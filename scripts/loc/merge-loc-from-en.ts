import { readFile, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { merge, repoRoot, supportedLocales, type JsonObject } from './locales.ts';

export async function mergeLocalesFromEnglish(root = repoRoot): Promise<void> {
    const localesPath = join(root, 'common/locales');
    const files = (await supportedLocales(root)).map((code) => `${code}.json`);
    const enLocale = JSON.parse(await readFile(join(localesPath, 'en.json'), 'utf8')) as JsonObject;

    for (const file of files) {
        if (file === 'en.json') {
            continue;
        }

        const localePath = join(localesPath, file);
        const locale = JSON.parse(await readFile(localePath, 'utf8')) as JsonObject;
        await writeFile(localePath, JSON.stringify(merge(enLocale, locale), null, 4) + '\n', 'utf8');
    }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await mergeLocalesFromEnglish();
}
