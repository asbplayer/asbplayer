import * as path from 'path';
import * as fs from 'fs';
import * as url from 'url';
import { merge, supportedLocales } from './locales.js';
const dirname = url.fileURLToPath(new URL('.', import.meta.url));
const localesPath = path.join(dirname, '../../common/locales');

const files = (await supportedLocales()).map((code) => `${code}.json`);
const enLocale = JSON.parse(fs.readFileSync(`${localesPath}/en.json`));

for (const f of files) {
    if (f === 'en.json') {
        continue;
    }

    const localePath = `${localesPath}/${f}`;
    const locale = JSON.parse(fs.readFileSync(localePath, 'utf8'));
    const mergedLocale = merge(enLocale, locale);
    fs.writeFileSync(localePath, JSON.stringify(mergedLocale, null, 4) + '\n', 'utf8');
}
