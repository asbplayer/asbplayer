import project from '@project/common/project';
import { ensureRecipeConsistency, normalizeRecipe } from '@project/common/settings/settings-recipes';
import type {
    AnkiField,
    AnkiFieldSettings,
    AnkiSettings,
    AsbplayerSettings,
    CustomAnkiField,
    KeyBindName,
    PageSettings,
    SubtitleSettings,
    TextSubtitleSettings,
} from '@project/common/settings/settings';
import {
    AutoPauseResumeMode,
    SubtitleListPreference,
    SubtitleListTimestampDisplay,
    SubtitleVisibility,
    textSubtitleSettingsKeys,
    VideoSubtitleSplitBehavior,
} from '@project/common/settings/settings';
import {
    defaultDictionaryTracks,
    ensureDictionaryTracksConsistency,
} from '@project/common/settings/settings-dictionary';
import { AutoPausePreference, PlayMode, PostMineAction, PostMinePlayback, SubtitleHtml } from '@project/common/model';
import { isMacOs } from '@project/common/environment';

const defaultSubtitleTextSettings = {
    subtitleSize: 36,
    subtitleColor: '#ffffff',
    subtitleThickness: 700,
    subtitleOutlineThickness: 0,
    subtitleOutlineColor: '#000000',
    subtitleShadowThickness: 3,
    subtitleShadowColor: '#000000',
    subtitleBackgroundColor: '#000000',
    subtitleBackgroundOpacity: 0,
    subtitleFontFamily: '',
    subtitlePreview: 'アあ安Aa',
    subtitleCustomStyles: [],
    subtitleBlur: false,
};

export const defaultSettings: AsbplayerSettings = {
    recipes: [],
    activeRecipeId: null,
    ankiConnectUrl: `http://${project.services.ankiConnect.host}:${project.services.ankiConnect.port}`,
    ankiConnectApiKey: '',
    ankiRefreshBrowserAfterUpdate: false,
    deck: '',
    noteType: '',
    sentenceField: '',
    definitionField: '',
    audioField: '',
    imageField: '',
    wordField: '',
    sourceField: '',
    urlField: '',
    track1Field: '',
    track2Field: '',
    track3Field: '',
    ankiFieldSettings: {
        sentence: { order: 1, display: true },
        definition: { order: 2, display: true },
        word: { order: 3, display: true },
        audio: { order: 4, display: true },
        image: { order: 5, display: true },
        source: { order: 6, display: true },
        url: { order: 7, display: true },
        track1: { order: 8, display: false },
        track2: { order: 9, display: false },
        track3: { order: 10, display: false },
    },
    customAnkiFieldSettings: {},
    ...defaultSubtitleTextSettings,
    subtitlePositionOffset: 75,
    topSubtitlePositionOffset: 75,
    subtitleAlignment: 'bottom',
    subtitleAboveThumbnail: true,
    thumbnailPreview: false,
    subtitleTracksV2: [],
    subtitlesWidth: -1,
    subtitlesWidthUnit: '%',
    audioPaddingStart: 0,
    audioPaddingEnd: 500,
    maxImageWidth: 0,
    maxImageHeight: 0,
    mediaFragmentFormat: 'jpeg',
    mediaFragmentTrimStart: 200,
    mediaFragmentTrimEnd: 200,
    mediaFragmentMaxClipLength: 10000,
    trimBlackBars: false,
    surroundingSubtitlesCountRadius: 2,
    surroundingSubtitlesTimeRadius: 10000,
    autoPausePreference: AutoPausePreference.atEnd,
    autoPauseResumeMode: AutoPauseResumeMode.manual,
    autoPauseResumeDelayMs: 300,
    autoPauseFixedDurationMs: 2000,
    autoPauseMinimumDurationMs: 1000,
    autoPauseMaximumDurationMs: 4000,
    autoPauseTimePerCharacterMs: 60,
    subtitleVisibility: SubtitleVisibility.whenDue,
    subtitleTriggerStartOffset: 0,
    subtitleTriggerEndOffset: 0,
    subtitleTriggerGapEndOffset: 0,
    subtitleTriggerGapStartOffset: 0,
    seekableTracks: 1, // Bitset with first bit flipped i.e. first track
    autoCopyableTracks: 1, // Also bitset
    subtitleHtml: SubtitleHtml.remove,
    seekDuration: 3,
    speedChangeStep: 0.1,
    playbackRate: 1,
    playbackRateNotificationEnabled: true,
    rememberPlaybackRate: false,
    fastForwardModePlaybackRate: 2.7,
    fastForwardPlaybackMinimumSkipIntervalMs: 500,
    repeatCountPreference: 0,
    repeatsBeforeShowingSubtitles: 0,
    rememberPlaybackModes: false,
    lastPlaybackModes: [PlayMode.normal],
    lastPlaybackPositions: [],
    keyBindSet: {
        cycleRecipesForward: { keys: '' },
        cycleRecipesBackward: { keys: '' },
        toggleRecipe1: { keys: '' },
        toggleRecipe2: { keys: '' },
        toggleRecipe3: { keys: '' },
        toggleRecipe4: { keys: '' },
        toggleRecipe5: { keys: '' },
        toggleRecipe6: { keys: '' },
        toggleRecipe7: { keys: '' },
        toggleRecipe8: { keys: '' },
        toggleRecipe9: { keys: '' },
        toggleRecipe10: { keys: '' },

        togglePlay: { keys: 'space' },
        toggleAutoPause: { keys: isMacOs ? '⇧+P' : 'shift+P' },
        toggleCondensedPlayback: { keys: isMacOs ? '⇧+O' : 'shift+O' },
        toggleFastForwardPlayback: { keys: isMacOs ? '⇧+F' : 'shift+F' },
        toggleSubtitles: { keys: 'down' },
        toggleVideoSubtitleTrack1: { keys: '1' },
        toggleVideoSubtitleTrack2: { keys: '2' },
        toggleVideoSubtitleTrack3: { keys: '3' },
        toggleAsbplayerSubtitleTrack1: { keys: 'W+1' },
        toggleAsbplayerSubtitleTrack2: { keys: 'W+2' },
        toggleAsbplayerSubtitleTrack3: { keys: 'W+3' },
        unblurAsbplayerTrack1: { keys: 'B+1' },
        unblurAsbplayerTrack2: { keys: 'B+2' },
        unblurAsbplayerTrack3: { keys: 'B+3' },
        seekBackward: { keys: 'A' },
        seekForward: { keys: 'D' },
        seekToPreviousSubtitle: { keys: 'left' },
        seekToNextSubtitle: { keys: 'right' },
        seekToBeginningOfCurrentSubtitle: { keys: 'up' },
        adjustOffsetToPreviousSubtitle: { keys: isMacOs ? '⇧+left' : 'ctrl+left' },
        adjustOffsetToNextSubtitle: { keys: isMacOs ? '⇧+right' : 'ctrl+right' },
        decreaseOffset: { keys: isMacOs ? '⇧+⌃+right' : 'ctrl+shift+right' },
        increaseOffset: { keys: isMacOs ? '⇧+⌃+left' : 'ctrl+shift+left' },
        resetOffset: { keys: isMacOs ? '⇧+⌃+down' : 'ctrl+shift+down' },
        copySubtitle: { keys: isMacOs ? '⇧+⌃+Z' : 'ctrl+shift+Z' },
        ankiExport: { keys: isMacOs ? '⇧+⌃+X' : 'ctrl+shift+X' },
        updateLastCard: { keys: isMacOs ? '⇧+⌃+U' : 'ctrl+shift+U' },
        exportCard: { keys: '' },
        takeScreenshot: { keys: isMacOs ? '⇧+⌃+V' : 'ctrl+shift+V' },
        toggleRecording: { keys: isMacOs ? '⇧+⌃+R' : 'ctrl+shift+R' },
        selectSubtitleTrack: { keys: isMacOs ? '⇧+⌃+F' : 'ctrl+shift+F' },
        decreasePlaybackRate: { keys: isMacOs ? '⇧+⌃+[' : 'ctrl+shift+[' },
        increasePlaybackRate: { keys: isMacOs ? '⇧+⌃+]' : 'ctrl+shift+]' },
        toggleSidePanel: { keys: '`' },
        toggleRepeat: { keys: isMacOs ? '⇧+R' : 'shift+R' },
        toggleSubtitleVisibility: { keys: '' },
        cycleAutoPauseResumeMode: { keys: '' },
        moveBottomSubtitlesUp: { keys: '' },
        moveBottomSubtitlesDown: { keys: '' },
        moveTopSubtitlesUp: { keys: '' },
        moveTopSubtitlesDown: { keys: '' },
        copyCurrentSubtitle: { keys: '' },
        openStatistics: { keys: 'Q+S' },
        jumpToNextToken: { keys: 'Q+E' },
        jumpToPreviousToken: { keys: 'Q+W' },
        markHoveredToken5: { keys: 'Q+5' },
        jumpToNextTokenStatus5: { keys: '' },
        jumpToPreviousTokenStatus5: { keys: '' },
        markHoveredToken4: { keys: 'Q+4' },
        jumpToNextTokenStatus4: { keys: '' },
        jumpToPreviousTokenStatus4: { keys: '' },
        markHoveredToken3: { keys: 'Q+3' },
        jumpToNextTokenStatus3: { keys: '' },
        jumpToPreviousTokenStatus3: { keys: '' },
        markHoveredToken2: { keys: 'Q+2' },
        jumpToNextTokenStatus2: { keys: '' },
        jumpToPreviousTokenStatus2: { keys: '' },
        markHoveredToken1: { keys: 'Q+1' },
        jumpToNextTokenStatus1: { keys: '' },
        jumpToPreviousTokenStatus1: { keys: '' },
        markHoveredToken0: { keys: 'Q+0' },
        jumpToNextTokenStatus0: { keys: '' },
        jumpToPreviousTokenStatus0: { keys: '' },
        toggleHoveredTokenIgnored: { keys: 'Q+I' },
        jumpToNextTokenState0: { keys: '' },
        jumpToPreviousTokenState0: { keys: '' },
    },
    recordWithAudioPlayback: true,
    preferMp3: true,
    alwaysUseSubtitleForSentence: false,
    updateLastCardSentenceForSameSubtitle: false,
    tabName: project.names.short,
    miningHistoryStorageLimit: 25,
    clickToMineDefaultAction: PostMineAction.showAnkiDialog,
    postMiningPlaybackState: PostMinePlayback.remember,
    updateLastCardForSameSubtitle: false,
    themeType: 'dark',
    videoSubtitleSplitBehavior: VideoSubtitleSplitBehavior.rememberSplitPosition,
    showSubtitleListMiningButton: true,
    subtitleListTimestampDisplay: SubtitleListTimestampDisplay.startAndEnd,
    copyToClipboardOnMine: false,
    rememberSubtitleOffset: true,
    lastSubtitleOffset: 0,
    autoCopyCurrentSubtitle: false,
    alwaysPlayOnSubtitleRepeat: true,
    subtitleRegexFilter: '',
    subtitleRegexFilterTextReplacement: '',
    convertNetflixRuby: false,
    language: project.defaultLanguage,
    customAnkiFields: {},
    tags: [],
    imageBasedSubtitleScaleFactor: 1,
    streamingAppUrl: project.urls.app,
    streamingDisplaySubtitles: true,
    streamingRecordMedia: true,
    streamingTakeScreenshot: true,
    streamingCleanScreenshot: true,
    streamingCropScreenshot: true,
    streamingSubsDragAndDrop: true,
    streamingAutoSync: false,
    streamingAutoSyncPromptOnFailure: false,
    streamingLastLanguagesSynced: {},
    streamingCondensedPlaybackMinimumSkipIntervalMs: 1000,
    streamingScreenshotDelay: 1000,
    streamingMediaFragmentFormat: 'jpeg',
    streamingAnimatedImageFps: 10,
    streamingAnimatedImageQuality: 0.85,
    streamingSubtitleListPreference: SubtitleListPreference.noSubtitleList,
    streamingEnableOverlay: true,
    streamingPages: {
        netflix: {},
        youtube: {},
        tver: {},
        bandaiChannel: {},
        amazonPrime: {},
        hulu: {},
        huluJp: {},
        disneyPlus: {},
        appsDisneyPlus: {},
        unext: {},
        viki: {},
        embyJellyfin: {},
        twitch: {},
        osnPlus: {},
        bilibili: {},
        nrktv: {},
        plex: {},
        yleAreena: {},
        hboMax: {},
        stremio: {},
        cijapanese: {},
        iwanttfc: {},
        svtplay: {},
        urplay: {},
        archive: {},
        crunchyroll: {},
        rutube: {},
        okru: {},
        vkvideo: {},
        dreaming: {},
        npoStart: {},
        drtv: {},
        tv2Play: {},
        viaplay: {},
    },
    webSocketClientEnabled: false,
    webSocketServerUrl: `ws://${project.services.webSocket.host}:${project.services.webSocket.port}${project.services.webSocket.path}`,
    pauseOnHoverMode: 0,
    lastSelectedAnkiExportMode: 'default',
    dictionaryTracks: defaultDictionaryTracks,
};

/** Smaller subtitles for phone screens. The app and the extension each add subtitle offsets suited to their players. */
export const mobileSubtitleSettings = {
    subtitleSize: 24,
    subtitleShadowThickness: 2,
    dictionaryTracks: defaultDictionaryTracks.map((track) => ({ ...track, dictionaryTokenStylingThickness: 2 })),
} satisfies Partial<AsbplayerSettings>;

export interface AnkiFieldUiModel {
    key: string;
    field: CustomAnkiField;
    custom: boolean;
}

const ankiFieldEntries = (
    fieldsMap: Record<string, AnkiField> | AnkiFieldSettings,
    custom: boolean
): AnkiFieldUiModel[] => {
    return Object.entries(fieldsMap).map(([key, value]) => ({
        key,
        field: value as CustomAnkiField,
        custom,
    }));
};

const sortedAnkiFields = (models: AnkiFieldUiModel[]) => {
    return models.sort((a, b) => {
        const left = a.field;
        const right = b.field;

        if (left.order < right.order) {
            return -1;
        }

        if (left.order > right.order) {
            return 1;
        }

        return 0;
    });
};

export const sortedAnkiFieldModels = (settings: AnkiSettings): AnkiFieldUiModel[] => {
    let last = Math.max(
        ...Object.values({ ...settings.ankiFieldSettings, ...settings.customAnkiFieldSettings }).map((f) => f.order)
    );
    return sortedAnkiFields([
        ...ankiFieldEntries(settings.ankiFieldSettings, false),
        ...ankiFieldEntries(
            Object.fromEntries(
                Object.keys(settings.customAnkiFields).map((name) => {
                    const fieldSettings = Object.hasOwn(settings.customAnkiFieldSettings, name)
                        ? settings.customAnkiFieldSettings[name]
                        : undefined;

                    return [name, fieldSettings ?? { order: ++last, display: true }];
                })
            ),
            true
        ),
    ]);
};

export const allTextSubtitleSettings = (subtitleSettings: SubtitleSettings) => {
    const textSettings: TextSubtitleSettings[] = [];

    for (let i = 0; i <= subtitleSettings.subtitleTracksV2.length; ++i) {
        textSettings.push(textSubtitleSettingsForTrack(subtitleSettings, i) as TextSubtitleSettings);
    }

    return textSettings;
};

export const textSubtitleSettingsForTrack = (
    subtitleSettings: SubtitleSettings,
    track?: number
): Partial<TextSubtitleSettings> | TextSubtitleSettings => {
    if (track === undefined) {
        const valuesAllSame = (k: keyof TextSubtitleSettings) => {
            const val = subtitleSettings[k];

            for (const track of subtitleSettings.subtitleTracksV2) {
                if (!deepEquals(track[k], val)) {
                    return false;
                }
            }

            return true;
        };

        const mergedSettings: any = {};

        for (const key of textSubtitleSettingsKeys) {
            if (valuesAllSame(key)) {
                mergedSettings[key] = subtitleSettings[key];
            } else {
                mergedSettings[key] = undefined;
            }
        }

        return mergedSettings as Partial<TextSubtitleSettings>;
    }

    if (track === 0 || track > subtitleSettings.subtitleTracksV2.length) {
        return Object.fromEntries(textSubtitleSettingsKeys.map((k) => [k, subtitleSettings[k]]));
    }

    return subtitleSettings.subtitleTracksV2[track - 1];
};

export const changeForTextSubtitleSetting = (
    updates: Partial<TextSubtitleSettings>,
    subtitleSettings: SubtitleSettings,
    track?: number
) => {
    if (track === undefined) {
        // Change settings for all tracks
        const newSubtitleTracks = [];

        for (let i = 0; i < subtitleSettings.subtitleTracksV2.length; ++i) {
            newSubtitleTracks.push({ ...subtitleSettings.subtitleTracksV2[i], ...updates });
        }

        return {
            ...updates,
            subtitleTracksV2: newSubtitleTracks,
        };
    }

    if (track === 0) {
        // Change setting for track 0 (top-level settings object)
        return { ...updates };
    }

    // Change setting for track >= 1 (nested subtitleTracks setting)
    const newSubtitleTracks = [...subtitleSettings.subtitleTracksV2];
    const firstTrack = textSubtitleSettingsForTrack(subtitleSettings, 0) as TextSubtitleSettings;

    while (newSubtitleTracks.length < track) {
        newSubtitleTracks.push(firstTrack);
    }

    newSubtitleTracks[track - 1] = {
        ...newSubtitleTracks[track - 1],
        ...updates,
    };

    let removeFromEnd = 0;

    for (let i = newSubtitleTracks.length - 1; i >= 0; --i) {
        if (!deepEquals(firstTrack, newSubtitleTracks[i])) {
            break;
        }

        ++removeFromEnd;
    }

    if (removeFromEnd > 0) {
        newSubtitleTracks.splice(newSubtitleTracks.length - removeFromEnd);
    }

    return { subtitleTracksV2: newSubtitleTracks };
};

export const textSubtitleSettingsAreDirty = (settings: SubtitleSettings, track: number) => {
    return (
        track !== 0 &&
        !deepEquals(textSubtitleSettingsForTrack(settings, 0), textSubtitleSettingsForTrack(settings, track))
    );
};

type SettingsDeserializers = { [key in keyof AsbplayerSettings]: (serialized: string) => any };
export const settingsDeserializers: SettingsDeserializers = Object.fromEntries(
    Object.entries(defaultSettings).map(([key, value]) => {
        if (typeof value === 'string') {
            return [key, (s: string) => s];
        }

        if (typeof value === 'boolean') {
            return [key, (s: string) => s === 'true'];
        }

        if (typeof value === 'number') {
            return [key, (s: string) => Number(s)];
        }

        if (typeof value === 'object') {
            return [key, (s: string) => JSON.parse(s)];
        }

        throw new Error('Could not determine deserializer for setting');
    })
) as SettingsDeserializers;

const deepEquals = (a: any, b: any) => {
    if (typeof a !== typeof b) {
        return false;
    }

    if (a === null || b === null || typeof a !== 'object') {
        return a === b;
    }

    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);

    if (a.length !== b.length) {
        return false;
    }

    for (const k of aKeys) {
        if (!deepEquals(a[k], b[k])) {
            return false;
        }
    }

    for (const k of bKeys) {
        if (!deepEquals(a[k], b[k])) {
            return false;
        }
    }

    return true;
};

const ensureStreamingPagesConsistency = (settings: Partial<AsbplayerSettings>) => {
    const streamingPages = settings.streamingPages;

    if (streamingPages === undefined) {
        return;
    }

    const newStreamingPages: any = {};
    let streamingPagesModified = false;

    for (const key of Object.keys(defaultSettings.streamingPages)) {
        const pageName = key as keyof PageSettings;

        if (
            streamingPages[pageName] === null ||
            streamingPages[pageName] === undefined ||
            typeof streamingPages[pageName] !== 'object'
        ) {
            newStreamingPages[pageName] = defaultSettings.streamingPages[pageName];
            streamingPagesModified = true;
        } else {
            newStreamingPages[pageName] = streamingPages[pageName];
        }
    }

    if (!streamingPagesModified) {
        return;
    }

    (settings as any).streamingPages = newStreamingPages;
};

/**
 * Fills incoming text subtitle settings with key/value pairs from fillSource.
 * Intended to migrate old settings to the latest type.
 */
const ensureTextSubtitleSettingsConsistency = (settings: Partial<AsbplayerSettings>, fillSource: AsbplayerSettings) => {
    if (!settings.subtitleTracksV2) return;
    for (const entry of settings.subtitleTracksV2) {
        for (const key of textSubtitleSettingsKeys) {
            if ((entry as any)[key] === undefined) {
                (entry as any)[key] = structuredClone((fillSource as any)[key]);
            }
        }
    }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

type CustomAnkiFieldSettingsRecord = AsbplayerSettings['customAnkiFieldSettings'];

const prunedCustomAnkiFieldSettings = (
    customAnkiFields: unknown,
    customAnkiFieldSettings: unknown
): CustomAnkiFieldSettingsRecord | undefined => {
    if (!isRecord(customAnkiFields) || !isRecord(customAnkiFieldSettings)) return undefined;

    const entries = Object.entries(customAnkiFieldSettings);
    const kept = entries.filter(([name]) => Object.hasOwn(customAnkiFields, name));

    return kept.length === entries.length
        ? (customAnkiFieldSettings as CustomAnkiFieldSettingsRecord)
        : (Object.fromEntries(kept) as CustomAnkiFieldSettingsRecord);
};

const pruneCustomAnkiFieldSettings = <T extends Partial<AsbplayerSettings>>(settings: T): T => {
    const pruned = prunedCustomAnkiFieldSettings(settings.customAnkiFields, settings.customAnkiFieldSettings);

    if (pruned === undefined || pruned === settings.customAnkiFieldSettings) return settings;

    return { ...settings, customAnkiFieldSettings: pruned };
};

export const ensureConsistencyOnRead = (
    settings: Partial<AsbplayerSettings>,
    fillSource: AsbplayerSettings = defaultSettings
) => {
    ensureRecipeConsistency(settings);
    ensureDictionaryTracksConsistency(settings, fillSource);
    ensureTextSubtitleSettingsConsistency(settings, fillSource);
    ensureStreamingPagesConsistency(settings);

    let keyBindSetModified = false;
    const newKeyBindSet: any = {};
    let ankiFieldSettingsModified = false;
    const newAnkiFieldSettings: any = {};

    if (settings.keyBindSet !== undefined) {
        const keyBindSet = settings.keyBindSet;

        for (const key of Object.keys(fillSource.keyBindSet)) {
            const keyBindName = key as KeyBindName;

            if (keyBindSet[keyBindName] === undefined) {
                newKeyBindSet[keyBindName] = fillSource.keyBindSet[keyBindName];
                keyBindSetModified = true;
            } else {
                newKeyBindSet[keyBindName] = keyBindSet[keyBindName];
            }
        }
    }

    if (settings.ankiFieldSettings !== undefined) {
        const ankiFieldSettings = settings.ankiFieldSettings;

        for (const key of Object.keys(fillSource.ankiFieldSettings)) {
            const fieldName = key as keyof AnkiFieldSettings;

            if (ankiFieldSettings[fieldName] === undefined) {
                newAnkiFieldSettings[fieldName] = fillSource.ankiFieldSettings[fieldName];
                ankiFieldSettingsModified = true;
            } else {
                newAnkiFieldSettings[fieldName] = ankiFieldSettings[fieldName];
            }
        }
    }

    if (!ankiFieldSettingsModified && !keyBindSetModified) {
        return pruneCustomAnkiFieldSettings(settings);
    }

    return pruneCustomAnkiFieldSettings({
        ...settings,
        ...(ankiFieldSettingsModified ? { ankiFieldSettings: newAnkiFieldSettings } : {}),
        ...(keyBindSetModified ? { keyBindSet: newKeyBindSet } : {}),
    });
};

type SettingsKey = keyof AsbplayerSettings;

const complexValuedKeys = Object.fromEntries(
    Object.keys(defaultSettings)
        .filter((k) => typeof defaultSettings[k as SettingsKey] === 'object')
        .map((k) => [k, true])
);

export class SettingsProvider {
    private _storage: SettingsStorage;
    private readonly _defaults: AsbplayerSettings;
    private _complexValues: { [key: string]: any } = {};

    constructor(storage: SettingsStorage, overrides?: Partial<AsbplayerSettings>) {
        this._storage = storage;
        this._defaults = overrides === undefined ? defaultSettings : { ...defaultSettings, ...overrides };
    }

    async getAll(): Promise<AsbplayerSettings> {
        return this.get(Object.keys(this._defaults) as SettingsKey[]);
    }

    async getSingle<K extends keyof AsbplayerSettings>(key: K): Promise<AsbplayerSettings[K]> {
        const vals = (await this.get([key])) as Partial<AsbplayerSettings>;
        const val = vals[key];
        return val as AsbplayerSettings[K];
    }

    async get<K extends keyof AsbplayerSettings>(keys: K[]): Promise<Pick<AsbplayerSettings, K>> {
        const includeRecipes = keys.includes('activeRecipeId' as K) && !keys.includes('recipes' as K);
        const parameters: Partial<AsbplayerSettings> = includeRecipes ? { recipes: this._defaults.recipes } : {};

        for (const key of keys) {
            parameters[key] = this._defaults[key];
        }

        const data = await this._storage.get(parameters);
        const result: any = {};

        for (const key in parameters) {
            const value = data?.[key as SettingsKey] ?? this._defaults[key as SettingsKey];

            if (complexValuedKeys[key]) {
                const lastValue = this._complexValues[key as SettingsKey];

                if (lastValue !== undefined && deepEquals(lastValue, value)) {
                    result[key] = lastValue;
                } else {
                    this._complexValues[key as SettingsKey] = value;
                    result[key] = value;
                }
            } else {
                result[key] = value;
            }
        }

        const consistent = ensureConsistencyOnRead(result, this._defaults);
        if (includeRecipes) delete (consistent as any).recipes;
        return consistent as Pick<AsbplayerSettings, K>;
    }

    async set(settings: Partial<AsbplayerSettings>): Promise<void> {
        await this._storage.set(await this._ensureConsistencyOnWrite(settings));
    }

    private async _ensureConsistencyOnWrite(settings: Partial<AsbplayerSettings>) {
        if (settings.recipes !== undefined) {
            if (settings.activeRecipeId === undefined) {
                settings = { ...settings, activeRecipeId: await this.getSingle('activeRecipeId') };
            }
            ensureRecipeConsistency(settings);
        } else if (settings.activeRecipeId !== undefined) {
            // Only write the selection: writing a list read here could overwrite another context's recipe edits.
            const current = await this._storage.get({ recipes: this._defaults.recipes });
            const validIndexes = Array.isArray(current.recipes)
                ? current.recipes.flatMap((recipe, index) => (normalizeRecipe(recipe) ? [index] : []))
                : [];
            settings = {
                ...settings,
                activeRecipeId:
                    settings.activeRecipeId !== null && Number.isSafeInteger(settings.activeRecipeId)
                        ? (validIndexes[settings.activeRecipeId] ?? null)
                        : null,
            };
        }
        ensureDictionaryTracksConsistency(settings, this._defaults);

        if (settings.customAnkiFields === undefined && settings.customAnkiFieldSettings === undefined) {
            return settings;
        }

        const customAnkiFields =
            settings.customAnkiFields ??
            (
                await this._storage.get({
                    customAnkiFields: this._defaults.customAnkiFields,
                })
            ).customAnkiFields ??
            this._defaults.customAnkiFields;
        const customAnkiFieldSettings =
            settings.customAnkiFieldSettings ??
            (
                await this._storage.get({
                    customAnkiFieldSettings: this._defaults.customAnkiFieldSettings,
                })
            ).customAnkiFieldSettings ??
            this._defaults.customAnkiFieldSettings;

        const pruned = prunedCustomAnkiFieldSettings(customAnkiFields, customAnkiFieldSettings);

        if (pruned === undefined || pruned === customAnkiFieldSettings) return settings;

        return { ...settings, customAnkiFieldSettings: pruned };
    }

    async activeProfile() {
        return this._storage.activeProfile();
    }

    async setActiveProfile(name: string | undefined) {
        await this._storage.setActiveProfile(name);
    }

    async profiles() {
        return this._storage.profiles();
    }

    async addProfile(name: string) {
        await this._storage.addProfile(name);
    }

    async removeProfile(name: string) {
        await this._storage.removeProfile(name);
    }
}

export type AsbplayerSettingsProfile<P extends string> = {
    [K in keyof AsbplayerSettings as K extends string ? `_prof_${P}_${K}` : never]: AsbplayerSettings[K];
};

const keyPrefix = (profile: string) => {
    return `_prof_${profile}_`;
};

export const prefixKey = (key: string, profile: string) => {
    return `${keyPrefix(profile)}${key}`;
};

export const unprefixKey = (key: string, profile: string) => {
    return key.substring(profile.length + 7);
};

export const prefixedSettings = <P extends string>(
    settings: Partial<AsbplayerSettings>,
    profile: P
): Partial<AsbplayerSettingsProfile<P>> => {
    const prefixed: any = {};

    for (const key of Object.keys(settings)) {
        prefixed[prefixKey(key, profile)] = settings[key as keyof AsbplayerSettings];
    }

    return prefixed;
};

export const unprefixedSettings = <P extends string>(settings: Partial<AsbplayerSettingsProfile<P>>, profile: P) => {
    const unprefixed: any = {};

    for (const key of Object.keys(settings)) {
        const unprefixedKey = unprefixKey(key, profile);
        unprefixed[unprefixedKey] = settings[key as keyof AsbplayerSettingsProfile<P>];
    }

    return unprefixed;
};

export interface Profile {
    name: string;
}

export interface SettingsStorage {
    get: (keysAndDefaults: Partial<AsbplayerSettings>) => Promise<Partial<AsbplayerSettings>>;
    set: (settings: Partial<AsbplayerSettings>) => Promise<void>;

    activeProfile: () => Promise<Profile | undefined>;
    setActiveProfile: (name: string | undefined) => Promise<void>;
    profiles: () => Promise<Profile[]>;
    addProfile: (name: string) => Promise<void>;
    removeProfile: (name: string) => Promise<void>;
}
