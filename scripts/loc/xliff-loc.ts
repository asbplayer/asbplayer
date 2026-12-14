import { readFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { targetOfjs, xliff2js } from 'xliff';
import { XMLParser, XMLBuilder } from 'fast-xml-parser';
import {
    flattenedLocJsonByNamespace,
    repoRoot,
    supportedLocales,
    updateWithFlattenedLocJsonByNamespace,
    type FlattenedLocJson,
} from './locales.ts';

// XMLParser collapses single files and units into objects instead of arrays.
function unitsOf(file: any): any[] {
    if (Array.isArray(file)) return file.flatMap((entry) => unitsOf(entry));
    const units = file?.unit ?? [];
    return Array.isArray(units) ? units : [units];
}

export async function xliffToJson(xml: string): Promise<Record<string, unknown>> {
    const options = { ignoreAttributes: false, attributeNamePrefix: '@_', format: true };
    const parser = new XMLParser(options);
    const parsed = parser.parse(xml);

    for (const unit of unitsOf(parsed.xliff.file)) {
        if (unit.segment['@_state'] !== 'final') {
            delete unit.segment.target;
        }
    }

    const builder = new XMLBuilder(options);
    return targetOfjs(await xliff2js(builder.build(parsed)));
}

export async function applyXliffTranslations(root = repoRoot, inDir = 'xliff'): Promise<void> {
    const locales = await supportedLocales(root);

    for (const locale of locales) {
        if (locale === 'en') {
            continue;
        }

        const locJson: FlattenedLocJson = {};
        const namespaces = Object.keys(await flattenedLocJsonByNamespace(locale, root));

        for (const namespace of namespaces) {
            locJson[namespace] = await xliffToJson(await readFile(join(inDir, locale, `${namespace}.xliff`), 'utf-8'));
        }

        await updateWithFlattenedLocJsonByNamespace(locale, locJson, root);
    }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await applyXliffTranslations();
}
