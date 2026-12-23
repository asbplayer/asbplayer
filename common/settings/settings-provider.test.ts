import project from '@project/common/project';
import type { SubtitlesWidthUnit, PageSettings, SubtitleAlignment } from '@project/common/settings';
import {
    SettingsProvider,
    SubtitleListTimestampDisplay,
    VideoSubtitleSplitBehavior,
    changeForTextSubtitleSetting,
    defaultSettings,
    dictionaryPlaybackFeatures,
    isSaveOnlySettings,
    saveOnlySettings,
    sortedAnkiFieldModels,
    textSubtitleSettingsForTrack,
} from '@project/common/settings';
import { describe, expect, it } from 'vitest';
import { PlayMode } from '@project/common/model';
import { MockSettingsStorage } from '@project/common/settings/mock-settings-storage';

it('adjusts each feature’s status and state trigger lengths without losing rules or selections', async () => {
    const storage = new MockSettingsStorage();
    const playback = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks[0].dictionaryPlaybackConfig));
    for (const feature of dictionaryPlaybackFeatures) {
        playback[feature].onStatuses[0].enabled = true;
        playback[feature].onStatuses.pop();
        playback[feature].onStates.push({ enabled: true });
        playback[feature].rules.maxWords = 2;
    }
    const savedTrack = { ...defaultSettings.dictionaryTracks[0], dictionaryPlaybackConfig: playback };
    storage.setData({ dictionaryTracks: [savedTrack] });
    const tracks = (await new SettingsProvider(storage).getAll()).dictionaryTracks;
    for (const feature of dictionaryPlaybackFeatures) {
        const actual = tracks[0].dictionaryPlaybackConfig[feature];
        const defaults = defaultSettings.dictionaryTracks[0].dictionaryPlaybackConfig[feature];
        expect(actual.onStatuses).toHaveLength(defaults.onStatuses.length);
        expect(actual.onStates).toHaveLength(defaults.onStates.length);
        expect(actual.onStatuses[0].enabled).toBe(true);
        expect(actual.onStatuses.at(-1)).toEqual({ enabled: false });
        expect(actual.onStates).toEqual(defaults.onStates);
        expect(actual.rules.maxWords).toBe(2);
    }
});

it('starts at default settings', async () => {
    const provider = new SettingsProvider(new MockSettingsStorage());
    const initialSettings = await provider.getAll();
    expect(initialSettings).toEqual(defaultSettings);
    expect(initialSettings.playbackRate).toBe(1);
    expect(initialSettings.playbackRateNotificationEnabled).toBe(true);
    expect(initialSettings.rememberPlaybackRate).toBe(false);
    expect(initialSettings.fastForwardPlaybackMinimumSkipIntervalMs).toBe(500);
    expect(initialSettings.dictionaryTracks[0].dictionaryPlaybackConfig.fastForward.rateByComprehension).toEqual({
        enabled: false,
        minimumPercent: 60,
    });
    expect(initialSettings.repeatCountPreference).toBe(0);
    expect(initialSettings.rememberPlaybackModes).toBe(false);
    expect(initialSettings.lastPlaybackModes).toEqual([PlayMode.normal]);
    expect(initialSettings.lastPlaybackPositions).toEqual([]);
    expect(initialSettings.showSubtitleListMiningButton).toBe(true);
    expect(initialSettings.subtitleListTimestampDisplay).toBe(SubtitleListTimestampDisplay.startAndEnd);
    expect(initialSettings.keyBindSet.jumpToPreviousToken).toEqual({ keys: 'Q+W' });
    expect(initialSettings.keyBindSet.jumpToNextToken).toEqual({ keys: 'Q+E' });
});

it('uses supplied defaults for missing subtitle settings while preserving saved values', async () => {
    const storage = new MockSettingsStorage();
    const defaults = {
        subtitleSize: 24,
        subtitleOutlineThickness: 1.5,
        subtitlePositionOffset: 0,
        dictionaryTracks: defaultSettings.dictionaryTracks.map((track) => ({
            ...track,
            dictionaryTokenStylingThickness: 2,
        })),
    };
    const provider = new SettingsProvider(storage, defaults);
    expect(await provider.get(['subtitleSize', 'subtitleOutlineThickness', 'subtitlePositionOffset'])).toEqual({
        subtitleSize: 24,
        subtitleOutlineThickness: 1.5,
        subtitlePositionOffset: 0,
    });
    expect(
        (await provider.getSingle('dictionaryTracks')).map((track) => track.dictionaryTokenStylingThickness)
    ).toEqual([2, 2, 2]);

    storage.setData({
        subtitleSize: 30,
        subtitleOutlineThickness: 0,
        dictionaryTracks: [
            { ...defaultSettings.dictionaryTracks[0], dictionaryTokenStylingThickness: 4 },
            defaultSettings.dictionaryTracks[1],
        ],
        subtitleTracksV2: [{ subtitleSize: 28 }],
    });
    const settings = await provider.getAll();
    expect(settings).toMatchObject({ subtitleSize: 30, subtitleOutlineThickness: 0, subtitlePositionOffset: 0 });
    expect(settings.subtitleTracksV2[0]).toMatchObject({ subtitleSize: 28, subtitleOutlineThickness: 1.5 });
    expect(settings.dictionaryTracks.map((track) => track.dictionaryTokenStylingThickness)).toEqual([4, 3, 2]);
});

it('keeps playback-owned settings separate from UI settings', () => {
    expect(saveOnlySettings).toEqual(['lastSubtitleOffset', 'lastPlaybackModes', 'lastPlaybackPositions']);
    expect(saveOnlySettings).not.toContain('playbackRate');
    expect(saveOnlySettings).not.toContain('fastForwardModePlaybackRate');
    expect(isSaveOnlySettings({ lastSubtitleOffset: 100 })).toBe(true);
    expect(isSaveOnlySettings({ lastSubtitleOffset: 100, lastPlaybackModes: [PlayMode.normal] })).toBe(true);
    expect(isSaveOnlySettings({ playbackRate: 1 })).toBe(false);
    expect(isSaveOnlySettings({ lastSubtitleOffset: 100, language: 'ja' })).toBe(false);
});

it('can change the value of object-typed settings', async () => {
    const provider = new SettingsProvider(new MockSettingsStorage());
    await provider.set({ tags: ['foo'] });
    expect(await provider.getSingle('tags')).toEqual(['foo']);
    const newKeyBindSet = {
        ...defaultSettings.keyBindSet,
        togglePlay: { keys: 'moon-wolf' },
    };
    await provider.set({ keyBindSet: newKeyBindSet });
    expect(await provider.getSingle('keyBindSet')).toEqual(newKeyBindSet);
});

it('can change the value of value-typed settings', async () => {
    const provider = new SettingsProvider(new MockSettingsStorage());
    await provider.set({ audioField: 'test-value' });
    expect(await provider.getSingle('audioField')).toBe('test-value');
    await provider.set({ videoSubtitleSplitBehavior: VideoSubtitleSplitBehavior.autoMaximizeVideo });
    expect(await provider.getSingle('videoSubtitleSplitBehavior')).toBe(VideoSubtitleSplitBehavior.autoMaximizeVideo);
    await provider.set({ subtitleListTimestampDisplay: SubtitleListTimestampDisplay.hidden });
    expect(await provider.getSingle('subtitleListTimestampDisplay')).toBe(SubtitleListTimestampDisplay.hidden);
});

it('returns the same object references if the values inside do not change', async () => {
    const provider = new SettingsProvider(new MockSettingsStorage());
    const newKeyBindSet = {
        ...defaultSettings.keyBindSet,
        togglePlay: { keys: 'moon-wolf' },
    };
    await provider.set({ keyBindSet: newKeyBindSet });
    expect(await provider.getSingle('keyBindSet')).toBe(await provider.getSingle('keyBindSet'));
});

it('changes different keys for different profiles', async () => {
    const storage = new MockSettingsStorage();
    const provider = new SettingsProvider(storage);
    const defaultProfileValue = 'https://custom.example.com';
    await provider.set({ streamingAppUrl: defaultProfileValue });
    await storage.addProfile('profile');
    await storage.setActiveProfile('profile');
    const profileValue = await provider.getSingle('streamingAppUrl');
    expect(profileValue).toEqual(project.urls.app);
    await storage.setActiveProfile(undefined);
    expect(await provider.getSingle('streamingAppUrl')).toEqual(defaultProfileValue);
});

it('provides default values for unpopulated, nested settings', async () => {
    const storage = new MockSettingsStorage();
    const provider = new SettingsProvider(storage);
    storage.setData({ keyBindSet: { togglePlay: { keys: 'p' } } });
    expect(await provider.getSingle('keyBindSet')).toEqual({
        ...defaultSettings.keyBindSet,
        togglePlay: { keys: 'p' },
    });

    storage.setData({ ankiFieldSettings: { url: { order: 12 } } });
    expect(await provider.getSingle('ankiFieldSettings')).toEqual({
        ...defaultSettings.ankiFieldSettings,
        url: { order: 12 },
    });
});

it('removes corresponding field settings when custom anki fields are removed', async () => {
    const storage = new MockSettingsStorage();
    const provider = new SettingsProvider(storage);
    await provider.set({
        customAnkiFields: { foo: 'bar', baz: 'moo' },
        customAnkiFieldSettings: { foo: { order: 1, display: true }, baz: { order: 2, display: false } },
    });
    await provider.set({ customAnkiFields: { foo: 'bar' } });
    expect(await provider.get(['customAnkiFields', 'customAnkiFieldSettings'])).toEqual({
        customAnkiFields: { foo: 'bar' },
        customAnkiFieldSettings: { foo: { order: 1, display: true } },
    });
});

it('prunes orphaned custom field settings when reading settings', async () => {
    const storage = new MockSettingsStorage();
    storage.setData({
        customAnkiFields: { foo: 'Foo' },
        customAnkiFieldSettings: {
            foo: { order: 1, display: true },
            orphan: { order: 2, display: true, template: '{{ card_word }}' },
        },
    });
    const provider = new SettingsProvider(storage);

    expect(await provider.get(['customAnkiFields', 'customAnkiFieldSettings'])).toEqual({
        customAnkiFields: { foo: 'Foo' },
        customAnkiFieldSettings: { foo: { order: 1, display: true } },
    });
});

it('prunes custom field settings written without customAnkiFields', async () => {
    const storage = new MockSettingsStorage();
    const provider = new SettingsProvider(storage);
    await provider.set({ customAnkiFields: { foo: 'Foo' } });
    await provider.set({
        customAnkiFieldSettings: {
            foo: { order: 1, display: true },
            orphan: { order: 2, display: true },
        },
    });

    expect(await provider.get(['customAnkiFields', 'customAnkiFieldSettings'])).toEqual({
        customAnkiFields: { foo: 'Foo' },
        customAnkiFieldSettings: { foo: { order: 1, display: true } },
    });
});

it('keeps own prototype-named custom field settings when pruning', async () => {
    const storage = new MockSettingsStorage();
    storage.setData({
        customAnkiFields: Object.fromEntries([['__proto__', 'Proto']]),
        customAnkiFieldSettings: Object.fromEntries([
            ['__proto__', { order: 1, display: true }],
            ['constructor', { order: 2, display: true }],
        ]),
    });
    const provider = new SettingsProvider(storage);
    const settings = await provider.get(['customAnkiFields', 'customAnkiFieldSettings']);

    expect(Object.hasOwn(settings.customAnkiFieldSettings, '__proto__')).toBe(true);
    expect(settings.customAnkiFieldSettings['__proto__']).toEqual({ order: 1, display: true });
    expect(Object.hasOwn(settings.customAnkiFieldSettings, 'constructor')).toBe(false);
});

const subtitleSettings = {
    subtitleSize: 36,
    subtitleColor: '#ffffff',
    subtitleThickness: 700,
    subtitleOutlineThickness: 0,
    subtitleOutlineColor: '#000000',
    subtitleShadowThickness: 2,
    subtitleShadowColor: '#000000',
    subtitleBackgroundColor: '#000000',
    subtitleBackgroundOpacity: 0,
    subtitleFontFamily: 'ToppanBunkyuMidashiGothicStdN-ExtraBold',
    subtitleBlur: false,
    subtitleAlignment: 'bottom' as SubtitleAlignment,
    subtitleCustomStyles: [],
    imageBasedSubtitleScaleFactor: 1,
    subtitlePositionOffset: 70,
    topSubtitlePositionOffset: 70,
    subtitlesWidth: 100,
    subtitlesWidthUnit: '%' as SubtitlesWidthUnit,
    subtitleTracksV2: [
        {
            subtitleSize: 36,
            subtitleColor: '#ffffff',
            subtitleThickness: 700,
            subtitleOutlineThickness: 0,
            subtitleOutlineColor: '#000000',
            subtitleShadowThickness: 2,
            subtitleShadowColor: '#000000',
            subtitleBackgroundColor: '#000000',
            subtitleBackgroundOpacity: 0,
            subtitleFontFamily: 'ToppanBunkyuMidashiGothicStdN-ExtraBold',
            subtitleBlur: true,
            subtitleAlignment: 'bottom' as SubtitleAlignment,
            subtitleCustomStyles: [],
        },
    ],
};

it('calculates diff for text subtitle settings', () => {
    expect(
        changeForTextSubtitleSetting({ subtitleCustomStyles: [{ key: 'opacity', value: '0.5' }] }, subtitleSettings, 2)
    ).toEqual({
        subtitleTracksV2: [
            {
                subtitleSize: 36,
                subtitleColor: '#ffffff',
                subtitleThickness: 700,
                subtitleOutlineThickness: 0,
                subtitleOutlineColor: '#000000',
                subtitleShadowThickness: 2,
                subtitleShadowColor: '#000000',
                subtitleBackgroundColor: '#000000',
                subtitleBackgroundOpacity: 0,
                subtitleFontFamily: 'ToppanBunkyuMidashiGothicStdN-ExtraBold',
                subtitleBlur: true,
                subtitleAlignment: 'bottom',
                subtitleCustomStyles: [],
            },
            {
                subtitleSize: 36,
                subtitleColor: '#ffffff',
                subtitleThickness: 700,
                subtitleOutlineThickness: 0,
                subtitleOutlineColor: '#000000',
                subtitleShadowThickness: 2,
                subtitleShadowColor: '#000000',
                subtitleBackgroundColor: '#000000',
                subtitleBackgroundOpacity: 0,
                subtitleFontFamily: 'ToppanBunkyuMidashiGothicStdN-ExtraBold',
                subtitleBlur: false,
                subtitleAlignment: 'bottom',
                subtitleCustomStyles: [{ key: 'opacity', value: '0.5' }],
            },
        ],
    });
    expect(changeForTextSubtitleSetting({ subtitleBlur: false }, subtitleSettings, 0)).toEqual({
        subtitleBlur: false,
    });
    expect(changeForTextSubtitleSetting({ subtitleOutlineColor: '#ccc' }, subtitleSettings, 1)).toEqual({
        subtitleTracksV2: [
            {
                subtitleSize: 36,
                subtitleColor: '#ffffff',
                subtitleThickness: 700,
                subtitleOutlineThickness: 0,
                subtitleOutlineColor: '#ccc',
                subtitleShadowThickness: 2,
                subtitleShadowColor: '#000000',
                subtitleBackgroundColor: '#000000',
                subtitleBackgroundOpacity: 0,
                subtitleFontFamily: 'ToppanBunkyuMidashiGothicStdN-ExtraBold',
                subtitleBlur: true,
                subtitleAlignment: 'bottom',
                subtitleCustomStyles: [],
            },
        ],
    });
    expect(changeForTextSubtitleSetting({ subtitleBlur: false }, subtitleSettings, 1)).toEqual({
        subtitleTracksV2: [],
    });
});

it('targets correct values for text subtitle ', () => {
    expect(textSubtitleSettingsForTrack(subtitleSettings, 0)).toEqual({
        subtitleSize: 36,
        subtitleColor: '#ffffff',
        subtitleThickness: 700,
        subtitleOutlineThickness: 0,
        subtitleOutlineColor: '#000000',
        subtitleShadowThickness: 2,
        subtitleShadowColor: '#000000',
        subtitleBackgroundColor: '#000000',
        subtitleBackgroundOpacity: 0,
        subtitleFontFamily: 'ToppanBunkyuMidashiGothicStdN-ExtraBold',
        subtitleBlur: false,
        subtitleAlignment: 'bottom',
        subtitleCustomStyles: [],
    });
    expect(textSubtitleSettingsForTrack(subtitleSettings, 1)).toEqual({
        subtitleSize: 36,
        subtitleColor: '#ffffff',
        subtitleThickness: 700,
        subtitleOutlineThickness: 0,
        subtitleOutlineColor: '#000000',
        subtitleShadowThickness: 2,
        subtitleShadowColor: '#000000',
        subtitleBackgroundColor: '#000000',
        subtitleBackgroundOpacity: 0,
        subtitleFontFamily: 'ToppanBunkyuMidashiGothicStdN-ExtraBold',
        subtitleBlur: true,
        subtitleAlignment: 'bottom',
        subtitleCustomStyles: [],
    });
});

describe('streamingPages consistency', () => {
    it('back-fills page settings missing from the stored blob', async () => {
        const storage = new MockSettingsStorage();
        const storedStreamingPages: Partial<PageSettings> = { ...defaultSettings.streamingPages };
        delete (storedStreamingPages as any).crunchyroll;
        delete (storedStreamingPages as any).youtube;
        storage.setData({ streamingPages: storedStreamingPages });
        const provider = new SettingsProvider(storage);

        const streamingPages = await provider.getSingle('streamingPages');

        expect(streamingPages.crunchyroll).toEqual(defaultSettings.streamingPages.crunchyroll);
        expect(streamingPages.youtube).toEqual(defaultSettings.streamingPages.youtube);
        expect(streamingPages.netflix).toEqual(defaultSettings.streamingPages.netflix);
    });

    it('preserves user modifications to existing page settings', async () => {
        const storage = new MockSettingsStorage();
        const storedStreamingPages: Partial<PageSettings> = { ...defaultSettings.streamingPages };
        delete (storedStreamingPages as any).crunchyroll;
        storage.setData({
            streamingPages: {
                ...storedStreamingPages,
                youtube: { targetLanguages: ['ja'] },
            },
        });
        const provider = new SettingsProvider(storage);

        const streamingPages = await provider.getSingle('streamingPages');

        expect(streamingPages.youtube).toEqual({ targetLanguages: ['ja'] });
        expect(streamingPages.crunchyroll).toEqual(defaultSettings.streamingPages.crunchyroll);
    });

    it('replaces malformed page settings values', async () => {
        const storage = new MockSettingsStorage();
        storage.setData({
            streamingPages: {
                ...defaultSettings.streamingPages,
                netflix: null,
                youtube: 'not-an-object',
            },
        });
        const provider = new SettingsProvider(storage);

        const streamingPages = await provider.getSingle('streamingPages');

        expect(streamingPages.netflix).toEqual(defaultSettings.streamingPages.netflix);
        expect(streamingPages.youtube).toEqual(defaultSettings.streamingPages.youtube);
    });

    it('leaves complete page settings untouched', async () => {
        const storage = new MockSettingsStorage();
        const storedStreamingPages = { ...defaultSettings.streamingPages };
        storage.setData({ streamingPages: storedStreamingPages });
        const provider = new SettingsProvider(storage);

        const streamingPages = await provider.getSingle('streamingPages');

        expect(streamingPages).toEqual(defaultSettings.streamingPages);
    });
});

it('normalizes pause-selection trigger lengths without adding playback rules', async () => {
    const storage = new MockSettingsStorage();
    const track = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks[0]));
    const selection = track.dictionaryPlaybackConfig.selectOnPause;
    selection.onStatuses[1].enabled = true;
    selection.onStates[0].enabled = true;
    selection.onStatuses.pop();
    selection.onStates.push({ enabled: true });
    storage.setData({ dictionaryTracks: [track] });
    const actual = (await new SettingsProvider(storage).getAll()).dictionaryTracks[0].dictionaryPlaybackConfig
        .selectOnPause;
    expect(actual.onStatuses.map((trigger) => trigger.enabled)).toEqual([false, true, false, false, false, false]);
    expect(actual.onStates).toEqual([{ enabled: true }]);
    expect(actual).not.toHaveProperty('rules');
});

it('gives a prototype-named custom field default settings when it has no entry', () => {
    const settings = {
        ...defaultSettings,
        customAnkiFields: { constructor: 'Word' },
        customAnkiFieldSettings: {},
    };

    const model = sortedAnkiFieldModels(settings).find(
        (candidate) => candidate.custom && candidate.key === 'constructor'
    );

    expect(model?.field.display).toBe(true);
    expect(typeof model?.field.order).toBe('number');
});
