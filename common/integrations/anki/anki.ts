import { asbError, asbInfo } from '@project/common/log';
import { extractText, fromBatches, sourceString } from '@project/common/util';
import { AudioClip } from '@project/common/audio-clip';
import type { AnkiExportMode, CardModel, Progress, Fetcher } from '@project/common';
import { MediaFragment } from '@project/common/media-fragment';
import { HttpFetcher } from '@project/common/fetcher';
import { ankiSettingsFieldKeys, ankiSubtitleFieldKeys, snapshotAnkiSettings } from '@project/common/settings';
import type { AnkiSettings, AnkiSettingsFieldKey } from '@project/common/settings';
import {
    CustomFieldTemplateError,
    FieldMap,
    fieldDiagnostics,
    renderCustomFieldTemplates,
    templatedCustomFieldSources,
    templatesMissingWordOrDefinition,
} from '@project/common/custom-field-template';
import type { CustomFieldValue, FieldDiagnostic, RenderedCustomField } from '@project/common/custom-field-template';
import sanitize from 'sanitize-filename';

const ANKI_CARDS_INFO_BATCH_SIZE = 10;
const ANKI_NOTES_INFO_BATCH_SIZE = 100;
const ANKI_MOD_BATCH_SIZE = 10000;

const nonSubtitleFieldKeys = ankiSettingsFieldKeys.filter(
    (fieldKey) => !ankiSubtitleFieldKeys.some((subtitleKey) => fieldKey === subtitleKey)
);

const ankiQuerySpecialCharacters = ['"', '*', '_', '\\', ':'];
const ankiQueryDeckSpecialCharacters = ['"', '*', '_', '\\'];
const alphaNumericCharacters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const unsafeURLChars = /[:/?#[\]@!$&'()*+,;= "<>%{}|\\^`]/g;
const replacement = '_';

const logMediaCreationTime = (type: string, extension: string, durationMs: number, fileName: string) => {
    asbInfo('anki/media', `${type} creation took ${durationMs}ms (${fileName}, .${extension})`);
};

const timedMediaBase64 = async (
    type: string,
    extension: string,
    fileName: string,
    getBase64: () => Promise<string>
) => {
    const startedAt = Date.now();
    const data = await getBase64();
    logMediaCreationTime(type, extension, Date.now() - startedAt, fileName);
    return data;
};

/** The note added last, which is the highest note ID. */
const lastNoteIdOf = (noteIds: readonly number[]): number => [...noteIds].sort((a, b) => a - b)[noteIds.length - 1];

export function escapeAnkiQuery(query: string) {
    let escaped = '';

    for (let i = 0; i < query.length; ++i) {
        const char = query[i];
        if (ankiQuerySpecialCharacters.includes(char)) {
            escaped += `\\${char}`;
        } else {
            escaped += char;
        }
    }

    return `${escaped}`;
}

export function escapeAnkiDeckQuery(query: string) {
    let escaped = '';

    for (let i = 0; i < query.length; ++i) {
        const char = query[i];
        if (ankiQueryDeckSpecialCharacters.includes(char)) {
            escaped += `\\${char}`;
        } else {
            escaped += char;
        }
    }

    return `${escaped}`;
}

function randomString() {
    let string = '';

    for (let i = 0; i < 8; ++i) {
        string += alphaNumericCharacters.charAt(Math.floor(Math.random() * alphaNumericCharacters.length));
    }

    return string;
}

// Makes a file name unique with reasonable probability by appending a string of random characters.
// Leaves more room for the original file name than Anki's appended hash when `storeMediaFile`
// is called with `deleteExisting` == true.
// Also, AnkiConnect Android doesn't support `deleteExisting` anyway.
const makeUniqueFileName = (fileName: string) => {
    const match = /(.*)\.(.*)/.exec(fileName);

    if (match === null || match.length < 3) {
        // Give up (not likely since we expect fileName to have an extension)
        return fileName;
    }

    const baseName = match[1];
    const exension = match[2];
    return `${baseName}_${randomString()}.${exension}`;
};

const htmlTagRegexString = '<([^/ >]+)[^>]*>(.*?)</\\1>';
const anyHtmlTagRegex = /<[^>]+>/;

// Given <a><b>content</b></a> return ['<a><b>content</b></a>', '<b>content</b>', 'content']
const tagContent = (html: string) => {
    const htmlTagRegex = new RegExp(htmlTagRegexString);
    let content = html;
    const contents = [html];

    while (true) {
        const match = htmlTagRegex.exec(content);

        if (match === null || match.length < 3) {
            break;
        }

        content = match[2];
        contents.push(content);
    }

    return contents;
};

const containsHtmlTag = (value: string) => anyHtmlTagRegex.test(value);

const normalizeSubtitleForComparison = (text: string) =>
    text
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/\n/g, ' ')
        .trim();

export const inheritHtmlMarkup = (original: string, markedUp: string) => {
    const htmlTagRegex = new RegExp(htmlTagRegexString, 'ig');
    const markedUpWithoutBreaklines = markedUp.replaceAll('<br>', '');
    let inherited = original;

    while (true) {
        const match = htmlTagRegex.exec(markedUpWithoutBreaklines);

        if (match === null || match.length < 3) {
            break;
        }

        let newInherited = inherited;

        if (!inherited.includes(match[0])) {
            const candidateTargets = tagContent(match[2]);

            for (const target of candidateTargets) {
                newInherited = inherited.replace(target, match[0]);

                if (newInherited !== inherited) {
                    break;
                }
            }
        }

        inherited = newInherited;
    }

    return inherited;
};

export interface BaseExportParams {
    text: string | undefined;
    track1: string | undefined;
    track2: string | undefined;
    track3: string | undefined;
    definition: string | undefined;
    audioClip: AudioClip | undefined;
    image: MediaFragment | undefined;
    word: string | undefined;
    source: string | undefined;
    url: string | undefined;
    customFieldValues: { [key: string]: string | CustomFieldValue };
    tags: string[];
    mode: AnkiExportMode;
    ankiConnectUrl?: string;
}

export interface ExportParams extends BaseExportParams {
    /** Target note id, required for `updateSpecific` unless `note` supplies it. */
    noteId?: number;
    /** Pre-fetched target note, reused instead of calling `notesInfo` again. */
    note?: NoteInfo;
}

interface EncodedMedia {
    sanitizedName: string;
    data: string;
}

interface Base64Exportable {
    name: string;
    extension: string;
    base64: () => Promise<string>;
}

export interface AnkiExportResult<T = unknown> {
    readonly result: T;
    readonly diagnostics: readonly FieldDiagnostic[];
}

export interface PreparedCardExportFields {
    readonly text: string;
    readonly track1: string;
    readonly track2: string;
    readonly track3: string;
    readonly source: string;
    readonly existingNote: NoteInfo | undefined;
    readonly customFieldValues: Record<string, string>;
    readonly customFieldDiagnostics: readonly FieldDiagnostic[];
}

/**
 * Builds the shared card fields and custom-field values for every export path.
 */
export async function prepareCardExportFields(
    card: CardModel,
    ankiSettings: AnkiSettings,
    anki: Anki,
    exportMode: AnkiExportMode,
    noteId?: number
): Promise<PreparedCardExportFields> {
    const settings = snapshotAnkiSettings(ankiSettings);
    const source = sourceString(card.subtitleFileName, card.mediaTimestamp);
    const text = card.text ?? extractText(card.subtitle, card.surroundingSubtitles);
    const track1 = extractText(card.subtitle, card.surroundingSubtitles, 0);
    const track2 = extractText(card.subtitle, card.surroundingSubtitles, 1);
    const track3 = extractText(card.subtitle, card.surroundingSubtitles, 2);
    const templates = templatedCustomFieldSources(settings.customAnkiFieldSettings, settings.customAnkiFields).filter(
        (_, name) => Boolean(settings.customAnkiFields[name])
    );
    const customFieldOverrides = FieldMap.fromRecord(card.customFieldOverrides).filter((_, name) =>
        templates.has(name)
    );
    const templatesToRender = templates.filter((_, name) => !customFieldOverrides.has(name));
    const isUpdate = exportMode === 'updateLast' || exportMode === 'updateSpecific';
    // The target note only supplies word/definition fallbacks, so skip the lookup
    // when no template needs one.
    const needsExistingNote =
        isUpdate &&
        templatesMissingWordOrDefinition(templatesToRender, {
            word: card.word ?? '',
            definition: card.definition ?? '',
        });
    const existingNote = needsExistingNote ? await anki.updateTargetInfo(exportMode, noteId) : undefined;

    if (needsExistingNote && existingNote === undefined) {
        throw new Error(
            exportMode === 'updateSpecific' && noteId === undefined
                ? 'noteId is required for updateSpecific mode'
                : 'Could not find note to update'
        );
    }

    const templatedCustomFieldValues = await renderCustomFieldTemplates(templatesToRender, {
        card,
        text,
        track1,
        track2,
        track3,
        word: card.word || existingNote?.fields?.[settings.wordField]?.value || '',
        definition: card.definition || existingNote?.fields?.[settings.definitionField]?.value || '',
        source,
        url: card.url ?? '',
        deck: settings.deck,
        noteType: settings.noteType,
    });
    const customFieldDiagnostics = fieldDiagnostics(templatedCustomFieldValues);

    if (customFieldDiagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
        throw new CustomFieldTemplateError(customFieldDiagnostics);
    }

    return {
        text,
        track1,
        track2,
        track3,
        source,
        existingNote,
        customFieldDiagnostics,
        // Templates win over stored manual values so a re-export picks up template
        // changes, but explicit overrides win over templates.
        customFieldValues: {
            ...card.customFieldValues,
            ...FieldMap.fromEntries(
                [...templatedCustomFieldValues.entries()].map(([name, result]) => [name, result.value] as const)
            ).toRecord(),
            ...customFieldOverrides.toRecord(),
        },
    };
}

export async function exportCard(
    card: CardModel,
    ankiSettings: AnkiSettings,
    exportMode: AnkiExportMode = 'default',
    fetcher?: Fetcher,
    noteId?: number
): Promise<AnkiExportResult> {
    const settings = snapshotAnkiSettings(ankiSettings);
    const anki = new Anki(settings, fetcher);
    const { text, track1, track2, track3, source, existingNote, customFieldValues, customFieldDiagnostics } =
        await prepareCardExportFields(card, settings, anki, exportMode, noteId);
    const audioClip =
        card.audio === undefined
            ? undefined
            : AudioClip.fromBase64(
                  source,
                  card.subtitle.start,
                  card.subtitle.end,
                  card.audio.playbackRate ?? 1,
                  card.audio.base64,
                  card.audio.extension,
                  card.audio.error
              );

    const { result, diagnostics } = await anki.export({
        text,
        track1,
        track2,
        track3,
        definition: card.definition,
        audioClip,
        image:
            card.image === undefined
                ? undefined
                : MediaFragment.fromBase64(
                      source,
                      card.subtitle.start,
                      card.image.base64,
                      card.image.extension,
                      card.image.error,
                      card.image.animated
                  ),
        word: card.word,
        source: source,
        url: card.url,
        customFieldValues,
        tags: settings.tags,
        mode: exportMode,
        noteId,
        note: existingNote,
    });

    return {
        result,
        diagnostics: [...customFieldDiagnostics, ...diagnostics],
    };
}

export interface CreateModelParams {
    modelName: string;
    inOrderFields: string[];
    css: string;
    cardTemplates: { Front: string; Back: string }[];
}

export class DuplicateNoteError extends Error {
    constructor(message: string = 'duplicate') {
        super(message);
        this.name = 'DuplicateNoteError';
    }
}

// Optional fields are unused thus deleted to save memory
export interface CardInfo {
    answer?: string;
    question?: string;
    deckName: string;
    modelName: string;
    fieldOrder: number;
    fields: { [fieldName: string]: { value: string; order: number } };
    css?: string;
    cardId: number;
    interval: number;
    factor: number;
    note: number;
    ord: number;
    type: number;
    queue: number;
    due: number; // This cannot be used to get the due date because it's relative to the Anki db creation time which AnkiConnect doesn't expose
    reps: number;
    lapses: number;
    left: number;
    mod: number;
    nextReviews: [string, string, string, string];
    flags: number;
}

export interface NoteInfo {
    noteId: number;
    profile: string;
    modelName: string;
    tags: string[];
    fields: { [fieldName: string]: { value: string; order: number } };
    mod: number;
    cards: number[];
}

export class Anki {
    private readonly settingsProvider: AnkiSettings;
    private readonly fetcher: Fetcher;

    constructor(settingsProvider: AnkiSettings, fetcher = new HttpFetcher()) {
        this.settingsProvider = settingsProvider;
        this.fetcher = fetcher;
    }

    get ankiConnectUrl() {
        return this.settingsProvider.ankiConnectUrl;
    }

    get ankiConnectApiKey() {
        return this.settingsProvider.ankiConnectApiKey;
    }

    async deckNames(ankiConnectUrl?: string): Promise<string[]> {
        const response = await this._executeAction('deckNames', null, ankiConnectUrl);
        return response.result;
    }

    async modelNames(ankiConnectUrl?: string): Promise<string[]> {
        const response = await this._executeAction('modelNames', null, ankiConnectUrl);
        return response.result;
    }

    async modelFieldNames(modelName: string, ankiConnectUrl?: string): Promise<string[]> {
        const response = await this._executeAction('modelFieldNames', { modelName: modelName }, ankiConnectUrl);
        return response.result;
    }

    async findCards(query: string, ankiConnectUrl?: string): Promise<number[]> {
        const response = await this._executeAction('findCards', { query: query }, ankiConnectUrl);
        return response.result;
    }

    async findCardsWithWord(word: string, fields: string[], ankiConnectUrl?: string): Promise<number[]> {
        if (!fields.length) return [];
        return this.findCards(
            fields.map((field) => `"${field}:${escapeAnkiQuery(word)}"`).join(' OR '),
            ankiConnectUrl
        );
    }

    async findCardsContainingWord(word: string, fields: string[], ankiConnectUrl?: string): Promise<number[]> {
        if (!fields.length) return [];
        return this.findCards(
            fields.map((field) => `"${field}:*${escapeAnkiQuery(word)}*"`).join(' OR '),
            ankiConnectUrl
        );
    }

    async findNotesWithWord(word: string, ankiConnectUrl?: string): Promise<number[]> {
        return this.findNotes(`"${this.settingsProvider.wordField}:${escapeAnkiQuery(word)}"`, ankiConnectUrl);
    }

    async findNotesWithFieldsContainingWord(
        word: string,
        fields: string[],
        ankiConnectUrl?: string
    ): Promise<number[]> {
        if (!fields.length) return [];
        return this.findNotes(
            fields.map((field) => `"${field}:*${escapeAnkiQuery(word)}*"`).join(' OR '),
            ankiConnectUrl
        );
    }

    async findNotesWithWordGui(word: string, ankiConnectUrl?: string): Promise<number[]> {
        const response = await this._executeAction(
            'guiBrowse',
            { query: `"${this.settingsProvider.wordField}:${escapeAnkiQuery(word)}"` },
            ankiConnectUrl
        );
        return response.result;
    }

    async findRecentlyEditedOrReviewedCards(
        sinceDays: number,
        fields: string[],
        decks: string[] = [],
        ankiConnectUrl?: string
    ): Promise<number[]> {
        if (!fields.length) return [];
        if (sinceDays < 1) sinceDays = 1;
        const fieldsQuery = fields.map((field) => `"${escapeAnkiQuery(field)}:_*"`).join(' OR ');
        const decksQuery = decks.map((deck) => `"deck:${escapeAnkiDeckQuery(deck)}"`).join(' OR ');
        const query = decksQuery.length ? `(${decksQuery}) (${fieldsQuery})` : fieldsQuery;
        const recentQuery = `(edited:${sinceDays} OR rated:${sinceDays})`;
        return this.findCards(`${recentQuery} (${query})`, ankiConnectUrl);
    }

    async findCardsDueBy(
        dueDays: number,
        fields: string[],
        decks: string[] = [],
        ankiConnectUrl?: string
    ): Promise<number[]> {
        if (!fields.length) return [];
        if (dueDays < 0) dueDays = 0;
        const fieldsQuery = fields.map((field) => `"${escapeAnkiQuery(field)}:_*"`).join(' OR ');
        const decksQuery = decks.map((deck) => `"deck:${escapeAnkiDeckQuery(deck)}"`).join(' OR ');
        const query = decksQuery.length ? `(${decksQuery}) (${fieldsQuery})` : fieldsQuery;
        const dueQuery = `prop:due<=${dueDays}`;
        return this.findCards(`${dueQuery} (${query})`, ankiConnectUrl);
    }

    async cardsInfo(
        allCards: number[],
        statusUpdates?: (progress: Progress) => Promise<void>,
        ankiConnectUrl?: string
    ): Promise<CardInfo[]> {
        if (!allCards.length) return [];
        return (
            await fromBatches(
                allCards,
                async (cards) => {
                    const cardsInfo: CardInfo[] = (await this._executeAction('cardsInfo', { cards }, ankiConnectUrl))
                        .result;
                    for (const cardInfo of cardsInfo) {
                        delete cardInfo.answer;
                        delete cardInfo.question;
                        delete cardInfo.css;
                    }
                    return cardsInfo;
                },
                { batchSize: ANKI_CARDS_INFO_BATCH_SIZE, statusUpdates }
            )
        ).flat();
    }

    async cardsModTime(allCards: number[], ankiConnectUrl?: string): Promise<{ cardId: number; mod: number }[]> {
        if (!allCards.length) return [];
        return (
            await fromBatches(
                allCards,
                async (cards) => {
                    return (await this._executeAction('cardsModTime', { cards }, ankiConnectUrl)).result as {
                        cardId: number;
                        mod: number;
                    }[];
                },
                { batchSize: ANKI_MOD_BATCH_SIZE }
            )
        ).flat();
    }

    async areSuspended(cards: number[], ankiConnectUrl?: string): Promise<(boolean | null)[]> {
        if (!cards.length) return [];
        return (await this._executeAction('areSuspended', { cards }, ankiConnectUrl)).result;
    }

    async findNotes(query: string, ankiConnectUrl?: string): Promise<number[]> {
        const response = await this._executeAction('findNotes', { query: query }, ankiConnectUrl);
        return response.result;
    }

    /** The note an update mode targets, for rendering templates against its fields. */
    async updateTargetInfo(
        mode: AnkiExportMode,
        noteId?: number,
        ankiConnectUrl?: string
    ): Promise<NoteInfo | undefined> {
        if (mode === 'updateSpecific') {
            return noteId === undefined ? undefined : (await this.notesInfo([noteId], ankiConnectUrl))[0];
        }

        if (mode !== 'updateLast') return undefined;

        const recentNotes = await this.recentUpdateNotes(ankiConnectUrl);

        if (recentNotes.length === 0) return undefined;

        return (await this.notesInfo([lastNoteIdOf(recentNotes)], ankiConnectUrl))[0];
    }

    /** Recent notes for resolving an update-last target or updating matching subtitles. */
    private async recentUpdateNotes(ankiConnectUrl?: string): Promise<number[]> {
        const updateMatching =
            this.settingsProvider.updateLastCardForSameSubtitle ||
            this.settingsProvider.updateLastCardSentenceForSameSubtitle;
        return this.findNotes(updateMatching ? 'added:2' : 'added:1', ankiConnectUrl);
    }

    async notesInfo(allNotes: number[], ankiConnectUrl?: string): Promise<NoteInfo[]> {
        if (!allNotes.length) return [];
        return (
            await fromBatches(
                allNotes,
                async (notes) => {
                    return (await this._executeAction('notesInfo', { notes }, ankiConnectUrl)).result as NoteInfo[];
                },
                { batchSize: ANKI_NOTES_INFO_BATCH_SIZE }
            )
        ).flat();
    }

    async notesModTime(allNotes: number[], ankiConnectUrl?: string): Promise<{ noteId: number; mod: number }[]> {
        if (!allNotes.length) return [];
        return (
            await fromBatches(
                allNotes,
                async (notes) => {
                    return (await this._executeAction('notesModTime', { notes }, ankiConnectUrl)).result as {
                        noteId: number;
                        mod: number;
                    }[];
                },
                { batchSize: ANKI_MOD_BATCH_SIZE }
            )
        ).flat();
    }

    async createDeck(name: string, ankiConnectUrl?: string) {
        const response = await this._executeAction('createDeck', { deck: name }, ankiConnectUrl);
        return response.result;
    }

    async createModel(params: CreateModelParams, ankiConnectUrl?: string) {
        const response = await this._executeAction('createModel', params, ankiConnectUrl);
        return response.result;
    }

    async requestPermission(ankiConnectUrl?: string) {
        const response = await this._executeAction('requestPermission', null, ankiConnectUrl);
        return response.result;
    }

    async version(ankiConnectUrl?: string) {
        const response = await this._executeAction('version', null, ankiConnectUrl);
        return response.result;
    }

    static requiresApiKey(result: any): boolean {
        if (result === null || result === undefined) return false;
        if (result instanceof Error) return Anki.requiresApiKey(result.message);
        if (typeof result === 'string') return result.toLowerCase().includes('valid api key must be provided');
        if (typeof result !== 'object') return false;
        return result.requireApikey === true || result.requireApiKey === true || Anki.requiresApiKey(result.error);
    }

    async export(params: ExportParams): Promise<AnkiExportResult> {
        const operation = new Anki(snapshotAnkiSettings(this.settingsProvider), this.fetcher);
        return operation.exportWithSnapshot(params);
    }

    private async exportWithSnapshot({
        text,
        track1,
        track2,
        track3,
        definition,
        audioClip,
        image,
        word,
        source,
        url,
        customFieldValues,
        tags,
        mode,
        ankiConnectUrl,
        noteId,
        note: existingNote,
    }: ExportParams): Promise<AnkiExportResult> {
        const subtitleTextByFieldKey: Record<(typeof ankiSubtitleFieldKeys)[number], string | undefined> = {
            sentenceField: text,
            track1Field: track1,
            track2Field: track2,
            track3Field: track3,
        };
        const subtitleFields: Record<string, string> = {};
        for (const fieldKey of ankiSubtitleFieldKeys) {
            this._appendField(subtitleFields, this.settingsProvider[fieldKey], subtitleTextByFieldKey[fieldKey], true);
        }

        const fields = { ...subtitleFields };
        this._appendField(fields, this.settingsProvider.definitionField, definition, true);
        this._appendField(fields, this.settingsProvider.wordField, word, false);
        this._appendField(fields, this.settingsProvider.sourceField, source, false);
        this._appendField(fields, this.settingsProvider.urlField, url, false);

        const params: any = {
            note: {
                deckName: this.settingsProvider.deck,
                modelName: this.settingsProvider.noteType,
                tags: tags,
                options: {
                    allowDuplicate: true,
                    duplicateScope: 'deck',
                    duplicateScopeOptions: {
                        deckName: this.settingsProvider.deck,
                        checkChildren: false,
                    },
                },
            },
        };

        const gui = mode === 'gui';
        const updateLast = mode === 'updateLast';
        const isUpdate = updateLast || mode === 'updateSpecific';
        const updateMatchingMedia = updateLast && this.settingsProvider.updateLastCardForSameSubtitle;
        const updateMatchingSentences = updateLast && this.settingsProvider.updateLastCardSentenceForSameSubtitle;
        const updateMatchingNotes = updateMatchingMedia || updateMatchingSentences;

        let recentNotes: number[] = [];
        if (updateLast && existingNote === undefined) {
            recentNotes = await this.recentUpdateNotes(ankiConnectUrl);
            if (recentNotes.length === 0) {
                throw new Error('Could not find note to update');
            }
        } else if (updateMatchingNotes) {
            // The target was already resolved; only same-subtitle updates need the window.
            recentNotes = await this.recentUpdateNotes(ankiConnectUrl);
        }

        const exportableAudio =
            this.settingsProvider.audioField && audioClip && audioClip.error === undefined ? audioClip : undefined;
        const exportableImage =
            this.settingsProvider.imageField && image && image.error === undefined ? image : undefined;

        const customAnkiFields = this.settingsProvider.customAnkiFields;
        const mappedCustomFieldValues = Object.entries(customFieldValues ?? {}).filter(
            ([name]) => Object.hasOwn(customAnkiFields, name) && Boolean(customAnkiFields[name])
        );
        const [encodedAudio, encodedImage, resolvedCustomFieldValues] = await Promise.all([
            this._encodeMedia(exportableAudio, 'audio'),
            this._encodeMedia(exportableImage, image?.extension === 'webm' ? 'clip' : 'image'),
            Promise.all(
                mappedCustomFieldValues.map(async ([name, value]) => {
                    const result: RenderedCustomField =
                        typeof value === 'string' ? { value, diagnostics: [], unresolved: [] } : await value.resolve();
                    return [name, result] as const;
                })
            ),
        ]);
        const customFieldResults = FieldMap.fromEntries(resolvedCustomFieldValues);
        const diagnostics = fieldDiagnostics(customFieldResults);

        if (diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
            throw new CustomFieldTemplateError(diagnostics);
        }

        for (const [customFieldName, result] of customFieldResults.entries()) {
            if (!Object.hasOwn(this.settingsProvider.customAnkiFields, customFieldName)) continue;

            this._appendField(fields, this.settingsProvider.customAnkiFields[customFieldName], result.value, true);
        }

        if (encodedAudio) {
            await this._attachAudio(params, fields, encodedAudio, gui || isUpdate, ankiConnectUrl);
        }

        if (encodedImage && image) {
            await this._attachMediaFragment(params, fields, encodedImage, image, gui || isUpdate, ankiConnectUrl);
        }

        params.note['fields'] = fields;

        let result: unknown;

        switch (mode) {
            case 'gui':
                result = (await this._executeAction('guiAddCards', params, ankiConnectUrl)).result;
                break;
            case 'updateLast': {
                // A pre-fetched note fixes the target for the whole operation; resolve it only once.
                const lastNoteId = existingNote?.noteId ?? lastNoteIdOf(recentNotes);
                result = await this._updateNoteFields(lastNoteId, existingNote, params, tags, ankiConnectUrl);

                if (updateMatchingNotes && text && this.settingsProvider.sentenceField) {
                    const mediaFields: Record<string, string> = {};
                    if (updateMatchingMedia) {
                        for (const fieldName of [this.settingsProvider.audioField, this.settingsProvider.imageField]) {
                            if (fieldName && fields[fieldName]) mediaFields[fieldName] = fields[fieldName];
                        }
                    }

                    await this._updateSameSubtitleNotes(
                        recentNotes,
                        lastNoteId,
                        text,
                        updateMatchingSentences ? subtitleFields : {},
                        mediaFields,
                        tags,
                        ankiConnectUrl
                    );
                }

                break;
            }
            case 'updateSpecific': {
                const targetNoteId = noteId ?? existingNote?.noteId;

                if (targetNoteId === undefined) {
                    throw new Error('noteId is required for updateSpecific mode');
                }

                result = await this._updateNoteFields(targetNoteId, existingNote, params, tags, ankiConnectUrl);
                break;
            }
            case 'default':
                result = (await this._executeAction('addNote', params, ankiConnectUrl)).result;
                break;
            default:
                throw new Error('Unknown export mode: ' + mode);
        }

        return { result, diagnostics };
    }

    private _appendField(fields: any, fieldName: string | undefined, value: string | undefined, multiline: boolean) {
        if (!fieldName || !value) {
            return;
        }

        let newValue = value;
        if (multiline && !containsHtmlTag(value)) {
            newValue = value.split('\n').join('<br>');
        }
        const existingValue = fields[fieldName];

        if (existingValue) {
            newValue = existingValue + '<br>' + newValue;
        }

        fields[fieldName] = newValue;
    }

    private async _encodeMedia(media: Base64Exportable | undefined, type: string): Promise<EncodedMedia | undefined> {
        if (!media) {
            return undefined;
        }

        const sanitizedName = this._sanitizeFileName(media.name);
        const data = await timedMediaBase64(type, media.extension, sanitizedName, () => media.base64());

        if (!data) {
            return undefined;
        }

        return { sanitizedName, data };
    }

    private async _attachAudio(
        params: any,
        fields: any,
        encodedAudio: EncodedMedia,
        storeMediaFile: boolean,
        ankiConnectUrl?: string
    ) {
        if (storeMediaFile) {
            await this._storeAndAppendField(
                fields,
                this.settingsProvider.audioField,
                encodedAudio,
                (fileName) => `[sound:${fileName}]`,
                ankiConnectUrl
            );
            return;
        }

        params.note['audio'] = {
            filename: encodedAudio.sanitizedName,
            data: encodedAudio.data,
            fields: [this.settingsProvider.audioField],
        };
    }

    private async _attachMediaFragment(
        params: any,
        fields: any,
        encodedImage: EncodedMedia,
        image: MediaFragment,
        storeMediaFile: boolean,
        ankiConnectUrl?: string
    ) {
        if (image.extension === 'webm' || storeMediaFile) {
            await this._storeAndAppendField(
                fields,
                this.settingsProvider.imageField,
                encodedImage,
                (fileName) => this._mediaFragmentFieldHtml(fileName, image.extension),
                ankiConnectUrl
            );
            return;
        }

        params.note['picture'] = {
            filename: encodedImage.sanitizedName,
            data: encodedImage.data,
            fields: [this.settingsProvider.imageField],
        };
    }

    private async _storeAndAppendField(
        fields: any,
        fieldName: string | undefined,
        encodedMedia: EncodedMedia,
        value: (fileName: string) => string,
        ankiConnectUrl?: string
    ) {
        const fileName = (await this._storeMediaFile(encodedMedia.sanitizedName, encodedMedia.data, ankiConnectUrl))
            .result;
        this._appendField(fields, fieldName, value(fileName), false);
    }

    private _mediaFragmentFieldHtml(fileName: string, extension: string) {
        if (extension === 'webm') {
            return `<video autoplay loop muted playsinline src="${fileName}"></video>`;
        }

        return `<img src="${fileName}">`;
    }

    private _sanitizeUnsafeURLChars(name: string) {
        return name.replace(unsafeURLChars, replacement);
    }

    private _sanitizeFileName(name: string) {
        if (typeof name.toWellFormed === 'function') {
            name = name.toWellFormed();
        }

        // Sanitize unsafe URL characters for AnkiWeb compatibility.
        name = this._sanitizeUnsafeURLChars(name);
        // Sanitize for file system compatibility on various operating systems.
        name = sanitize(name, { replacement: replacement });
        // Prefix to allow filtering by asbplayer created files,
        // and to prevent Anki from skipping cleanup of files that start with an underscore.
        return 'asbp_' + name;
    }

    private async _storeMediaFile(name: string, base64: string, ankiConnectUrl?: string) {
        return this._executeAction(
            'storeMediaFile',
            { filename: makeUniqueFileName(name), data: base64, deleteExisting: false },
            ankiConnectUrl
        );
    }

    private async _updateSameSubtitleNotes(
        recentNotes: readonly number[],
        lastNoteId: number,
        text: string,
        subtitleFields: Readonly<Record<string, string>>,
        mediaFields: Readonly<Record<string, string>>,
        tags: readonly string[],
        ankiConnectUrl?: string
    ) {
        // Include the previous day to handle cards mined across Anki's day boundary.
        // Stop at the first different subtitle so earlier mining sessions are not updated.
        const precedingNoteIds = recentNotes.filter((id) => id < lastNoteId).sort((a, b) => b - a);
        if (!precedingNoteIds.length) return;

        const normalizedSubtitle = normalizeSubtitleForComparison(text);
        if (!normalizedSubtitle) return;

        const sentenceFieldName = this.settingsProvider.sentenceField;
        const nonSubtitleFieldNames = new Set([
            ...nonSubtitleFieldKeys.map((key) => this.settingsProvider[key]),
            ...Object.values(this.settingsProvider.customAnkiFields),
        ]);
        const subtitleUpdates = Object.entries(subtitleFields).filter(
            ([fieldName]) => !nonSubtitleFieldNames.has(fieldName)
        );
        if (!subtitleUpdates.length && !Object.keys(mediaFields).length) return;

        const precedingInfo = await this.notesInfo(precedingNoteIds, ankiConnectUrl);

        for (const otherInfo of precedingInfo) {
            const otherSentenceHtml = otherInfo.fields?.[sentenceFieldName]?.value;
            if (!otherSentenceHtml) break;

            const otherSentencePlain = normalizeSubtitleForComparison(otherSentenceHtml);

            if (
                otherSentencePlain.length === 0 ||
                (!normalizedSubtitle.includes(otherSentencePlain) && !otherSentencePlain.includes(normalizedSubtitle))
            ) {
                break;
            }

            const otherFields = { ...mediaFields };
            for (const [fieldName, value] of subtitleUpdates) {
                otherFields[fieldName] = inheritHtmlMarkup(value, otherInfo.fields?.[fieldName]?.value ?? '');
            }

            await this._executeAction(
                'updateNoteFields',
                { note: { id: otherInfo.noteId, fields: otherFields } },
                ankiConnectUrl
            );

            if (tags.length > 0) {
                await this._executeAction(
                    'addTags',
                    { notes: [otherInfo.noteId], tags: tags.join(' ') },
                    ankiConnectUrl
                );
            }
        }
    }

    private async _updateNoteFields(
        noteId: number,
        existingNoteInfo: NoteInfo | undefined,
        params: any,
        tags: string[],
        ankiConnectUrl?: string
    ) {
        if (existingNoteInfo !== undefined && existingNoteInfo.noteId !== noteId) {
            throw new Error('existingNoteInfo.noteId must match noteId');
        }

        params.note['id'] = noteId;
        let info: NoteInfo;

        if (existingNoteInfo === undefined) {
            const infoResponse = await this._executeAction('notesInfo', { notes: [noteId] }, ankiConnectUrl);

            if (infoResponse.result.length === 0 || infoResponse.result[0].noteId !== noteId) {
                throw new Error('Could not update card because the card info could not be fetched');
            }

            info = infoResponse.result[0] as NoteInfo;
        } else {
            info = existingNoteInfo;
        }

        for (const fieldKey of ankiSubtitleFieldKeys) this._inheritHtmlMarkupFromField(fieldKey, info, params);

        await this._executeAction('updateNoteFields', params, ankiConnectUrl);

        if (tags.length > 0) {
            await this._executeAction('addTags', { notes: [noteId], tags: tags.join(' ') }, ankiConnectUrl);
        }

        if (this.settingsProvider.ankiRefreshBrowserAfterUpdate) {
            await this._refreshBrowser(noteId, ankiConnectUrl);
        }

        if (!this.settingsProvider.wordField || !info.fields) {
            return info.noteId;
        }

        const wordField = info.fields[this.settingsProvider.wordField];

        if (!wordField || !wordField.value) {
            return info.noteId;
        }

        return wordField.value;
    }

    private async _refreshBrowser(noteId: number, ankiConnectUrl?: string) {
        try {
            await this._executeAction('guiBrowse', { query: 'nid:1' }, ankiConnectUrl);
            await this._executeAction('guiBrowse', { query: `nid:${noteId}` }, ankiConnectUrl);
        } catch (e) {
            asbError('anki/connect', 'Failed to refresh Anki card browser after updating note:', e);
        }
    }

    private _inheritHtmlMarkupFromField(fieldKey: AnkiSettingsFieldKey, info: any, params: any) {
        const fieldName = this.settingsProvider[fieldKey];

        if (
            fieldName &&
            info.fields &&
            typeof info.fields[fieldName]?.value === 'string' &&
            typeof params.note.fields[fieldName] === 'string'
        ) {
            params.note.fields[fieldName] = inheritHtmlMarkup(
                params.note.fields[fieldName],
                info.fields[fieldName].value
            );
        }
    }

    private async _executeAction(action: string, params: any, ankiConnectUrl?: string) {
        const body: any = {
            action: action,
            version: 6,
        };

        if (this.settingsProvider.ankiConnectApiKey) {
            body['key'] = this.settingsProvider.ankiConnectApiKey;
        }

        if (params) {
            body['params'] = params;
        }

        const json = await this.fetcher.fetch(ankiConnectUrl || this.settingsProvider.ankiConnectUrl, body);

        if (json.error) {
            if (json.error.includes('duplicate')) {
                throw new DuplicateNoteError(json.error);
            }
            throw new Error(json.error);
        }

        return json;
    }
}
