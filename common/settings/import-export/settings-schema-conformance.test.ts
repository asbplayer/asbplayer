import { z } from 'zod';
import { PlayMode } from '@project/common/model';
import type { AsbplayerSettings, TextSubtitleSettings } from '@project/common/settings/settings';
import type { IgnorePathSegment } from '@project/common/settings/import-export';
import { defaultSettings } from '@project/common/settings/settings-provider';
import { deprecatedPaths, settingsSchema, validateSettings } from '@project/common/settings/import-export';
import { expect, it } from 'vitest';

type Failure = string;

// populatedSettings is a settings object with all nested objects, including those in arrays,
// filled in with sample values. defaultSettings alone isn't enough because some nested arrays
// are empty, leaving the conformance test without any value to compare the nested schema against.
const populatedSettings: AsbplayerSettings = {
    ...defaultSettings,
    subtitleCustomStyles: [{ key: 'transform', value: 'scale(1)' }],
    subtitleTracksV2: [trackSettings()],
    recipes: [{ name: 'Test recipe', playbackModes: [PlayMode.normal], settings: {} }],
    lastPlaybackPositions: [{ fileName: 'example.mp4', position: 1200 }],
    customAnkiFields: { myCustomField: 'MyCustomField' },
    customAnkiFieldSettings: { myCustomField: { order: 99, display: true } },
    tags: ['mining'],
    streamingLastLanguagesSynced: { 'www.example.com': ['ja'] },
    dictionaryTracks: defaultSettings.dictionaryTracks.map((track) => ({
        ...track,
        dictionaryAnkiDecks: ['Default'],
        dictionaryAnkiWordFields: ['Word'],
        dictionaryAnkiSentenceFields: ['Sentence'],
    })),
};

function trackSettings(): TextSubtitleSettings {
    return {
        subtitleColor: defaultSettings.subtitleColor,
        subtitleSize: defaultSettings.subtitleSize,
        subtitleThickness: defaultSettings.subtitleThickness,
        subtitleOutlineThickness: defaultSettings.subtitleOutlineThickness,
        subtitleOutlineColor: defaultSettings.subtitleOutlineColor,
        subtitleShadowThickness: defaultSettings.subtitleShadowThickness,
        subtitleShadowColor: defaultSettings.subtitleShadowColor,
        subtitleBackgroundOpacity: defaultSettings.subtitleBackgroundOpacity,
        subtitleBackgroundColor: defaultSettings.subtitleBackgroundColor,
        subtitleFontFamily: defaultSettings.subtitleFontFamily,
        subtitleCustomStyles: [{ key: 'transform', value: 'scale(1)' }],
        subtitleBlur: true,
        subtitleAlignment: 'bottom',
    };
}

const describePath = (path: string) => path || 'settings root';

// Keep these typed as z.core.$ZodType. Classic schemas extend the core types,
// but `shape`, `element`, and `valueType` are core-typed children, so recursing
// through them won't typecheck against z.ZodType. Do not narrow the parameter
// or cast around it. instanceof still works: classic schemas are core schemas
// at runtime.
const assertCollectionsPopulated = (schema: z.core.$ZodType, value: unknown, path: string, failures: Failure[]) => {
    if (schema instanceof z.ZodOptional) {
        if (value !== undefined) assertCollectionsPopulated(schema.unwrap(), value, path, failures);
        return;
    }

    if (schema instanceof z.ZodObject) {
        for (const [key, childSchema] of Object.entries(schema.shape)) {
            assertCollectionsPopulated(
                childSchema,
                (value as Record<string, unknown>)[key],
                path ? `${path}.${key}` : key,
                failures
            );
        }
        return;
    }

    if (schema instanceof z.ZodArray) {
        const items = value as unknown[];
        if (items.length === 0) {
            failures.push(`${describePath(path)}: array must contain at least one element`);
        }
        items.forEach((item, index) => assertCollectionsPopulated(schema.element, item, `${path}[${index}]`, failures));
        return;
    }

    if (schema instanceof z.ZodRecord) {
        const entries = Object.entries(value as Record<string, unknown>);
        if (entries.length === 0) {
            failures.push(`${describePath(path)}: record must contain at least one entry`);
        }
        for (const [key, entryValue] of entries) {
            assertCollectionsPopulated(schema.valueType, entryValue, `${path}.${key}`, failures);
        }
        return;
    }
};

// Key-set equality between the schema and the settings model at every object
// level. A key in the settings but not the schema means current exports would
// fail to import; a key in the schema but not the settings means the schema
// validates a setting that does not exist.
const assertKeysConform = (
    schema: z.core.$ZodType,
    value: unknown,
    path: string,
    failures: Failure[],
    rootExemptKeys?: ReadonlySet<string>
) => {
    if (schema instanceof z.ZodOptional) {
        if (value !== undefined) assertKeysConform(schema.unwrap(), value, path, failures);
        return;
    }

    if (schema instanceof z.ZodObject) {
        const settingsObject = value as Record<string, unknown>;
        for (const key of Object.keys(settingsObject)) {
            if (!(key in schema.shape) && !(rootExemptKeys?.has(key) ?? false)) {
                failures.push(`${describePath(path)}: settings key "${key}" is missing from the schema`);
            }
        }
        for (const [key, childSchema] of Object.entries(schema.shape)) {
            if (!(key in settingsObject)) {
                // Optional keys such as `AnkiField.template` are legitimately
                // absent; only required schema keys must be present.
                if (!(childSchema instanceof z.ZodOptional)) {
                    failures.push(`${describePath(path)}: schema key "${key}" is missing from the settings`);
                }
            } else {
                assertKeysConform(childSchema, settingsObject[key], path ? `${path}.${key}` : key, failures);
            }
        }
        return;
    }

    if (schema instanceof z.ZodArray) {
        (value as unknown[]).forEach((item, index) =>
            assertKeysConform(schema.element, item, `${path}[${index}]`, failures)
        );
        return;
    }

    if (schema instanceof z.ZodRecord) {
        for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
            assertKeysConform(schema.valueType, entryValue, `${path}.${key}`, failures);
        }
    }
};

it('populates every array and record in the test settings', () => {
    const failures: Failure[] = [];
    assertCollectionsPopulated(settingsSchema, populatedSettings, '', failures);
    expect(failures).toEqual([]);
});

it('matches the settings schema key-for-key at every nesting level', () => {
    const failures: Failure[] = [];
    assertKeysConform(settingsSchema, populatedSettings, '', failures, new Set(['streamingPages']));
    expect(failures).toEqual([]);
});

it('validates the fully populated settings', () => {
    validateSettings(populatedSettings);
});

// Resolves one path segment against the schema so deprecated path entries can
// be checked for typos; a typo would otherwise silently strip nothing.
const descendSchema = (schema: z.core.$ZodType, segment: IgnorePathSegment, failures: Failure[]): z.core.$ZodType => {
    if (segment === '*') {
        if (!(schema instanceof z.ZodArray)) {
            failures.push(`deprecated path segment "${segment}" must traverse an array schema`);
            return schema;
        }
        return schema.element;
    }
    if (!(schema instanceof z.ZodObject)) {
        failures.push(`deprecated path segment "${segment}" must land on an object schema`);
        return schema;
    }
    if (!(segment in schema.shape)) {
        failures.push(`deprecated path segment "${segment}" does not resolve in the schema`);
        return schema;
    }
    return schema.shape[segment];
};

// A deprecated path must point at a key the schema no longer knows, so the
// entry is only valid if strict validation would have rejected the key.
it('points every deprecated path at a key missing from the schema', () => {
    const failures: Failure[] = [];
    for (const path of deprecatedPaths) {
        let schemaNode: z.core.$ZodType = settingsSchema;
        for (const segment of path.slice(0, -1)) {
            schemaNode = descendSchema(schemaNode, segment, failures);
        }
        const lastSegment = path[path.length - 1];
        if (schemaNode instanceof z.ZodObject && lastSegment in schemaNode.shape) {
            failures.push(`deprecated path ${path.join('.')} points at a key the schema still accepts`);
        }
    }
    expect(failures).toEqual([]);
});

const setAtPath = (target: any, path: readonly IgnorePathSegment[], value: unknown) => {
    const [segment, ...remainingPath] = path;
    if (segment === '*') {
        for (const item of target as unknown[]) setAtPath(item, remainingPath, value);
        return;
    }
    if (remainingPath.length === 0) {
        target[segment] = value;
        return;
    }
    if (!(segment in target)) {
        target[segment] = remainingPath[0] === '*' ? [] : {};
    }
    setAtPath(target[segment], remainingPath, value);
};

const getAtPath = (value: any, path: readonly IgnorePathSegment[]): unknown => {
    const [segment, ...remainingPath] = path;
    if (segment === '*') {
        return (value as unknown[]).map((item) => getAtPath(item, remainingPath));
    }
    if (remainingPath.length === 0) {
        return value?.[segment];
    }
    return getAtPath(value?.[segment], remainingPath);
};

it('strips deprecated keys from older exports instead of rejecting them', () => {
    // Every listed key must import and then disappear, so a file that still
    // contains one is not rejected.
    for (const path of deprecatedPaths) {
        const legacySettings = JSON.parse(JSON.stringify(populatedSettings));
        setAtPath(legacySettings, path, 'legacy-value');

        const imported = validateSettings(legacySettings);

        expect(getAtPath(imported, path)).toBeUndefined();
    }
});
