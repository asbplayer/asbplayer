import { writeFile, access, mkdir } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createjs, js2xliff } from 'xliff';
import { XMLParser, XMLBuilder } from 'fast-xml-parser';
import { flattenedLocJsonByNamespace, flattenedNotesJsonByNamespace, repoRoot, supportedLocales } from './locales.ts';

export type XliffByNamespace = Record<string, any>;

export async function xliffJsonByNamespace(locale: string, root = repoRoot): Promise<XliffByNamespace> {
    const source = await flattenedLocJsonByNamespace('en', root);
    const target = await flattenedLocJsonByNamespace(locale, root);
    const notes = await flattenedNotesJsonByNamespace(root);

    const xliffJsonByNamespace: XliffByNamespace = {};

    for (const namespace of Object.keys(source)) {
        const xliffJson = await createjs(
            'en',
            locale,
            source[namespace],
            target[namespace],
            namespace,
            undefined,
            notes[namespace]
        );
        xliffJsonByNamespace[namespace] = xliffJson;
    }

    return xliffJsonByNamespace;
}

async function ensureDirectory(path: string): Promise<void> {
    try {
        await access(path);
    } catch (e) {
        await mkdir(path, { recursive: true });
    }
}

// XMLParser collapses single files and units into objects instead of arrays.
export function unitsOf(file: any): any[] {
    if (Array.isArray(file)) return file.flatMap((entry) => unitsOf(entry));
    const units = file?.unit ?? [];
    return Array.isArray(units) ? units : [units];
}

export async function toXliff(json: any): Promise<string> {
    const options = { ignoreAttributes: false, attributeNamePrefix: '@_', format: true };
    const xliff = await js2xliff(json);
    const parser = new XMLParser(options);
    const modified = parser.parse(xliff);

    for (const unit of unitsOf(modified.xliff.file)) {
        unit.segment['@_state'] = unit.segment.target ? 'final' : 'initial';
    }
    const builder = new XMLBuilder(options);
    return builder.build(modified);
}

export async function writeXliff(locales?: string[], root = repoRoot, outDir = 'xliff'): Promise<void> {
    await ensureDirectory(outDir);
    for (const locale of locales ?? (await supportedLocales(root))) {
        await ensureDirectory(join(outDir, locale));
        const json = await xliffJsonByNamespace(locale, root);
        for (const namespace of Object.keys(json)) {
            await writeFile(join(outDir, locale, `${namespace}.xliff`), await toXliff(json[namespace]));
        }
    }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await writeXliff();
}
