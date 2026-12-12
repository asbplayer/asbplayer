import type { CardTextFieldValues, CopyHistoryItem, SubtitleModel } from '@project/common/model';
import type { AnkiSettings } from '@project/common/settings';
import { templatedCustomFieldSources } from '@project/common/custom-field-template';
import { FieldMap } from '@project/common/custom-field-template/field-map';
import type { Card, SubtitleCue } from '@project/common/external-commands/commands';

export const filterByTracks = (subtitles: SubtitleModel[], trackNumbers: number[] | undefined) => {
    if (trackNumbers === undefined || trackNumbers.length === 0) {
        return subtitles;
    }

    return subtitles.filter((subtitle) => trackNumbers.includes(subtitle.track));
};

export const toSubtitleCues = (subtitles: SubtitleModel[]): SubtitleCue[] =>
    subtitles.map(({ text, start, end, track }) => ({ text, start, end, track }));

const toSubtitleCue = ({ text, start, end, track }: SubtitleModel): SubtitleCue => ({ text, start, end, track });

export const copyHistoryItemsToCards = (copyHistoryItems: CopyHistoryItem[]): Card[] =>
    copyHistoryItems.map((c) => ({
        id: c.id,
        subtitle: toSubtitleCue(c.subtitle),
        url: c.url,
        image: c.image,
        audio: c.audio,
    }));

type AnkiFieldMappingSettings = Pick<
    AnkiSettings,
    'wordField' | 'definitionField' | 'sentenceField' | 'customAnkiFields' | 'customAnkiFieldSettings'
>;

/**
 * Maps values keyed by Anki field name to asbplayer's card fields. Values for
 * templated custom fields become overrides so an explicit command value wins
 * over the rendered template; manual fields keep their values.
 */
export const cardTextFieldValuesFromAnkiFields = (
    ankiSettings: AnkiFieldMappingSettings,
    receivedFields: Readonly<Record<string, string>> | undefined
): CardTextFieldValues => {
    const fields = receivedFields ?? {};
    const readField = (name: string) => (Object.hasOwn(fields, name) ? fields[name] : undefined);
    const templatedFields = templatedCustomFieldSources(
        ankiSettings.customAnkiFieldSettings,
        ankiSettings.customAnkiFields
    );
    const customFieldValues: [string, string][] = [];
    const customFieldOverrides: [string, string][] = [];

    for (const [asbplayerFieldName, ankiFieldName] of Object.entries(ankiSettings.customAnkiFields)) {
        const fieldValue = readField(ankiFieldName);

        if (fieldValue === undefined) continue;

        if (templatedFields.has(asbplayerFieldName)) {
            customFieldOverrides.push([asbplayerFieldName, fieldValue]);
        } else {
            customFieldValues.push([asbplayerFieldName, fieldValue]);
        }
    }

    return {
        word: readField(ankiSettings.wordField) || undefined,
        definition: readField(ankiSettings.definitionField) || undefined,
        text: readField(ankiSettings.sentenceField) || undefined,
        customFieldValues: FieldMap.fromEntries(customFieldValues).toRecord(),
        ...(customFieldOverrides.length > 0
            ? { customFieldOverrides: FieldMap.fromEntries(customFieldOverrides).toRecord() }
            : {}),
    };
};
