import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { clearAutoPauseTokenSelectionInRoot, selectTokenInRoot } from '@project/common/annotations/dom-token-selection';
import { AutoPausePreference, PlayMode } from '@project/common/model';
import type { IndexedSubtitleModel, PlaybackState } from '@project/common';
import { AutoPauseResumeMode, defaultSettings, isSaveOnlySettings, SubtitleVisibility } from '@project/common/settings';
import type { AsbplayerSettings, SettingsProvider } from '@project/common/settings';
import PlaybackEngine, { formatPlaybackRateNotification } from '@project/common/playback/playback-engine';
import Clock from '@project/common/playback/media/clock';
import VideoFrameTimingDriver from '@project/common/playback/media/video-frame-timing-driver';
import { makeSubtitle } from '@project/common/playback/playback-test-utils';
import type { InitialPlaybackSettings, PlaybackEngineCallbacks } from '@project/common/playback/playback-engine';
import type {
    InternalSeekCompletion,
    TimingDriver,
    TimingDriverCallbacks,
} from '@project/common/playback/media/timing-driver';

beforeEach(() => {
    localStorage.clear();
});

class FakeTimingDriver implements TimingDriver {
    callbacks: TimingDriverCallbacks = {
        onTime: async () => {},
        onPlaybackStarted: async () => {},
        onPlaybackPaused: () => {},
        onSeekStarted: () => {},
        onDiscontinuity: () => {},
        onCancel: () => {},
        onError: () => {},
    };
    bound = false;
    emitInitialDiscontinuity = false;
    bindCalls = 0;
    unbindCalls = 0;
    timestampMs = 0;
    durationMsValue = 6000;
    durationMsReads = 0;
    playbackRateValue = 1;
    isPaused = false;
    expectedInternalSeekCalls = 0;
    cancelExpectedInternalSeekCalls = 0;
    internalSeekCompletion: InternalSeekCompletion = 'completed';
    internalSeekCompletionPromise?: Promise<InternalSeekCompletion>;

    bind(): void {
        if (this.bound) return;
        this.bindCalls += 1;
        this.bound = true;
        if (this.emitInitialDiscontinuity) this.callbacks.onDiscontinuity(this.timestampMs);
    }

    unbind(): void {
        if (!this.bound) return;
        this.unbindCalls += 1;
        this.bound = false;
    }

    setCallbacks(callbacks: TimingDriverCallbacks): void {
        this.callbacks = callbacks;
    }

    frameTimingEnabled = false;

    setFrameTimingEnabled(enabled: boolean): void {
        this.frameTimingEnabled = enabled;
    }

    mediaState() {
        return {
            currentTimeMs: this.currentTimeMs(),
            paused: this.paused(),
            ready: true,
            playbackRate: this.playbackRate(),
            preservesPitch: true,
            volume: 1,
            muted: false,
        };
    }

    beginInternalSeek(): Promise<InternalSeekCompletion> {
        this.expectedInternalSeekCalls++;
        return this.internalSeekCompletionPromise ?? Promise.resolve(this.internalSeekCompletion);
    }

    cancelExpectedInternalSeek(): void {
        this.cancelExpectedInternalSeekCalls++;
    }

    currentTimeMs(): number {
        return this.timestampMs;
    }

    frameTimeMs(): number {
        return 1000 / 60;
    }

    playbackRate(): number {
        return this.playbackRateValue;
    }

    durationMs(): number {
        this.durationMsReads += 1;
        return this.durationMsValue;
    }

    onDurationChange(): void {}

    paused(): boolean {
        return this.isPaused;
    }

    async time(timestampMs: number, lookaheadTimestampMs?: number): Promise<void> {
        this.timestampMs = timestampMs;
        await this.callbacks.onTime(timestampMs, { lookaheadTimestampMs });
    }

    discontinuity(timestampMs: number): void {
        this.timestampMs = timestampMs;
        this.callbacks.onDiscontinuity(timestampMs);
    }

    async start(): Promise<void> {
        this.isPaused = false;
        await this.callbacks.onPlaybackStarted();
    }
}

const subtitle: IndexedSubtitleModel = {
    text: 'subtitle',
    start: 1000,
    end: 2000,
    originalStart: 1000,
    originalEnd: 2000,
    track: 0,
    index: 0,
};
const subtitleWithLongEnd: IndexedSubtitleModel = {
    ...subtitle,
    end: 70_000,
    originalEnd: 70_000,
};
const secondSubtitle: IndexedSubtitleModel = {
    ...subtitle,
    start: 4000,
    end: 5000,
    originalStart: 4000,
    originalEnd: 5000,
    index: 1,
};

const playbackSettings = (overrides: Partial<AsbplayerSettings> = {}): AsbplayerSettings => ({
    ...defaultSettings,
    seekableTracks: 1,
    autoPausePreference: AutoPausePreference.atEnd,
    subtitleTriggerStartOffset: 0,
    subtitleTriggerEndOffset: 0,
    subtitleTriggerGapEndOffset: 0,
    subtitleTriggerGapStartOffset: 0,
    repeatCountPreference: 0,
    streamingCondensedPlaybackMinimumSkipIntervalMs: 500,
    playbackRate: 1,
    fastForwardModePlaybackRate: 2,
    fastForwardPlaybackMinimumSkipIntervalMs: 500,
    ...overrides,
});

const flushPlaybackSaves = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
};

const flushPlaybackInitialization = flushPlaybackSaves;

async function makePlaybackEngine(
    modes: PlayMode[],
    options?: Partial<{
        timestampMs: number;
        subtitles: readonly IndexedSubtitleModel[];
        paused: boolean;
        notifyPauseSynchronously: boolean;
        pause: () => void;
        selectToken: PlaybackEngineCallbacks['selectToken'];
        clearAutoPauseTokenSelection: () => void;
        playbackStateChanged: (state: PlaybackState) => void;
        play: () => Promise<void>;
        seek: PlaybackEngineCallbacks['seek'];
        durationMs?: number;
        settings: Partial<AsbplayerSettings>;
        settingsReady: boolean;
        bind: boolean;
        emitInitialDiscontinuity?: boolean;
        appIntegration?: boolean;
        autoPauseCorrectionDisabled?: boolean;
        playbackModesDisabled?: boolean;
        playbackPositionKeys?: readonly string[];
        profile?: string;
    }>
) {
    const overrides = options ?? {};
    const timestampMs = overrides.timestampMs ?? 0;
    const subtitles = overrides.subtitles ?? [subtitle];
    const driver = new FakeTimingDriver();
    driver.timestampMs = timestampMs;
    driver.isPaused = overrides.paused ?? false;
    driver.durationMsValue = overrides.durationMs ?? 6000;
    driver.emitInitialDiscontinuity = overrides.emitInitialDiscontinuity ?? false;
    const seeks: number[] = [];
    const showing: (readonly IndexedSubtitleModel[])[] = [];
    const pauses: number[] = [];
    const plays: number[] = [];
    const savedSettings: Partial<AsbplayerSettings>[] = [];
    const playbackRates: number[] = [];
    const playbackStates: PlaybackState[] = [];
    const subtitleOffsets: number[] = [];
    const subtitleOffsetOptions: { readonly offset: number; readonly notifyPlayer: boolean; readonly key: string }[] =
        [];
    const initialPlaybackSettings: InitialPlaybackSettings[] = [];
    const playbackPositionChanges: (number | undefined)[] = [];
    const errors: unknown[] = [];
    const recipeChanges: (string | null)[] = [];
    const blockedSettings: string[] = [];
    const modeChanges: {
        readonly modes: Set<PlayMode>;
        readonly added: Set<PlayMode>;
        readonly removed: Set<PlayMode>;
    }[] = [];
    const settings = playbackSettings({
        ...overrides.settings,
        rememberPlaybackModes: overrides.settings?.rememberPlaybackModes ?? true,
        lastPlaybackModes: overrides.settings?.lastPlaybackModes ?? modes,
    });
    let providerSettings = settings;
    let providerPositions = settings.lastPlaybackPositions;
    let providerProfile = overrides.profile;
    let resolveSettings: ((settings: AsbplayerSettings) => void) | undefined;
    let settingsLoadPending = overrides.settingsReady === false;
    const settingsProvider = (overrides.settingsReady === false
        ? {
              getAll: () => {
                  if (!settingsLoadPending) return Promise.resolve(providerSettings);
                  settingsLoadPending = false;
                  return new Promise<AsbplayerSettings>((resolve) => {
                      resolveSettings = resolve;
                  });
              },
              getSingle: async () => providerPositions,
              activeProfile: async () => (providerProfile === undefined ? undefined : { name: providerProfile }),
          }
        : {
              getAll: async () => providerSettings,
              getSingle: async () => providerPositions,
              activeProfile: async () => (providerProfile === undefined ? undefined : { name: providerProfile }),
          }) as unknown as SettingsProvider;
    const playbackEngine = new PlaybackEngine({
        settingsProvider,
        appIntegration: overrides.appIntegration ?? true,
        autoPauseCorrectionDisabled: overrides.autoPauseCorrectionDisabled ?? false,
        guardBackgroundPlayback: false,
        subtitles,
        sources: [],
        playbackModesDisabled: overrides.playbackModesDisabled ?? false,
        playbackModesSuppressed: false,
        playbackPositionKeys: overrides.playbackPositionKeys ?? [],
        timingDriver: driver,
        callbacks: {
            selectToken: overrides.selectToken ?? (() => false),
            clearAutoPauseTokenSelection: overrides.clearAutoPauseTokenSelection ?? (() => {}),
            pause:
                overrides.pause ??
                (() => {
                    driver.isPaused = true;
                    pauses.push(driver.timestampMs);
                    if (overrides.notifyPauseSynchronously) driver.callbacks.onPlaybackPaused();
                }),
            play:
                overrides.play ??
                (() => {
                    driver.isPaused = false;
                    plays.push(driver.timestampMs);
                    return Promise.resolve();
                }),
            seek:
                overrides.seek ??
                ((targetTimestampMs) => {
                    seeks.push(targetTimestampMs);
                    driver.timestampMs = targetTimestampMs;
                    return Promise.resolve();
                }),
            setMuted: () => {},
            setPlaybackRate: (playbackRate) => {
                playbackRates.push(playbackRate);
                driver.playbackRateValue = playbackRate;
            },
            setSubtitleOffset: (offset, options, key) => {
                subtitleOffsets.push(offset);
                subtitleOffsetOptions.push({ offset, notifyPlayer: options.notifyPlayer, key });
            },
            playbackStateChanged: (state) => {
                overrides.playbackStateChanged?.(state);
                playbackStates.push(state);
                showing.push(state.showingSubtitleIndexes.map((index) => subtitles[index]));
            },
            playbackPositionChanged: (position) => playbackPositionChanges.push(position),
            saveSettings: (settings) => {
                savedSettings.push(settings);
                if (settings.lastPlaybackPositions !== undefined) {
                    providerPositions = settings.lastPlaybackPositions;
                }
            },
            recipeChanged: (name) => recipeChanges.push(name),
            settingChangeBlocked: (key) => blockedSettings.push(key),
            playbackModesChanged: (transition) => modeChanges.push(transition),
            initialPlaybackSettingsChanged: (settings) => initialPlaybackSettings.push(settings),
            onError: (error) => errors.push(error),
        },
    });
    if (overrides.bind ?? overrides.settingsReady !== false) playbackEngine.bind();
    if (overrides.settingsReady ?? true) await flushPlaybackInitialization();
    return {
        playbackEngine,
        driver,
        seeks,
        showing,
        pauses,
        plays,
        modeChanges,
        recipeChanges,
        blockedSettings,
        savedSettings,
        playbackRates,
        playbackStates,
        subtitleOffsets,
        subtitleOffsetOptions,
        initialPlaybackSettings,
        playbackPositionChanges,
        errors,
        settings,
        setDuration: (value: number) => {
            driver.durationMsValue = value;
        },
        resolveSettings: (loadedSettings: AsbplayerSettings) => resolveSettings?.(loadedSettings),
        setProfile: (profile: string | undefined) => {
            providerProfile = profile;
        },
        setProviderSettings: (newSettings: AsbplayerSettings) => {
            providerSettings = newSettings;
            providerPositions = newSettings.lastPlaybackPositions;
        },
        providerPositions: () => providerPositions,
    };
}

describe('adaptive fast-forward rate changes', () => {
    const makeAdaptiveEngine = (settings?: Partial<AsbplayerSettings>, statuses = [5, 5, 5, 5, 1]) => {
        const config = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks[0].dictionaryPlaybackConfig));
        config.fastForward.rateByComprehension.enabled = true;
        const annotated: IndexedSubtitleModel = {
            ...subtitle,
            text: statuses.map(() => 'a').join(' '),
            tokenization: {
                tokens: statuses.map((status, index) => ({
                    pos: [index * 2, index * 2 + 1] as [number, number],
                    states: [],
                    status,
                    groupingKey: `word-${index}`,
                    readings: [],
                })),
            },
        };
        return makePlaybackEngine([PlayMode.fastForward], {
            timestampMs: 1500,
            subtitles: [annotated],
            settings: {
                playbackRate: 1.25,
                fastForwardModePlaybackRate: 2.5,
                dictionaryTracks: [
                    { ...defaultSettings.dictionaryTracks[0], dictionaryPlaybackConfig: config },
                    ...defaultSettings.dictionaryTracks.slice(1),
                ],
                ...settings,
            },
        });
    };

    it.each([
        { statuses: [1], effective: 1.25 },
        { statuses: [5, 5, 5, 1, 1], effective: 1.25 },
        { statuses: [5, 5, 3, 1], effective: 1.334375 },
        { statuses: [5, 5, 5, 5, 1], effective: 1.925 },
        { statuses: [5], effective: 2.6 },
    ])(
        'uses the same fast-forward endpoint for native controls and shortcuts: $statuses',
        async ({ statuses, effective }) => {
            for (const control of ['native', 'shortcut'] as const) {
                const harness = await makeAdaptiveEngine({ rememberPlaybackRate: true }, statuses);
                try {
                    const changed =
                        control === 'native'
                            ? harness.playbackEngine.playbackRateChanged(2.6)
                            : harness.playbackEngine.adjustPlaybackRate(0.1);
                    expect(changed?.playbackRate).toBeCloseTo(effective);
                    expect(harness.driver.playbackRateValue).toBeCloseTo(effective);
                    expect(harness.savedSettings.at(-1)).toEqual({ fastForwardModePlaybackRate: 2.6 });
                    expect(changed?.notification.locKey).toBe('info.fastForwardPlaybackRate');

                    // The executor's applied-rate echo must not reinterpret the interpolated speed as another edit.
                    expect(harness.playbackEngine.playbackRateChanged(harness.driver.playbackRateValue)?.notify).toBe(
                        false
                    );
                    expect(harness.savedSettings).toHaveLength(1);
                    harness.driver.discontinuity(3000);
                    expect(harness.driver.playbackRateValue).toBe(2.6);
                    harness.playbackEngine.togglePlaybackMode(PlayMode.fastForward);
                    expect(harness.driver.playbackRateValue).toBe(1.25);
                } finally {
                    harness.playbackEngine.unbind();
                }
            }
        }
    );

    it.each([0.063, 0.75, 1, 2.5, 16])(
        'reinterpolates a native endpoint edit to %s without changing the base',
        async (rate) => {
            const harness = await makeAdaptiveEngine({
                playbackRate: 1,
                fastForwardModePlaybackRate: 2.5,
                rememberPlaybackRate: true,
            });
            try {
                harness.driver.playbackRateValue = rate;
                const result = harness.playbackEngine.playbackRateChanged(rate);
                expect(result?.playbackRate).toBeCloseTo((1 + rate) / 2);
                expect(harness.driver.playbackRateValue).toBeCloseTo((1 + rate) / 2);
                if (rate !== 2.5) expect(harness.savedSettings.at(-1)).toEqual({ fastForwardModePlaybackRate: rate });
                else expect(harness.savedSettings).toEqual([]);
                harness.playbackEngine.togglePlaybackMode(PlayMode.fastForward);
                expect(harness.driver.playbackRateValue).toBe(1);
            } finally {
                harness.playbackEngine.unbind();
            }
        }
    );

    it('keeps a matching word filter in control when comprehension is also enabled', async () => {
        const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
        dictionaryTracks[0].dictionaryPlaybackConfig.fastForward.rateByComprehension.enabled = true;
        dictionaryTracks[0].dictionaryPlaybackConfig.fastForward.onStatuses[5].enabled = true;
        const harness = await makeAdaptiveEngine({ dictionaryTracks, rememberPlaybackRate: true }, [5]);
        try {
            expect(harness.driver.playbackRateValue).toBe(1.25);
            expect(harness.playbackEngine.playbackRateChanged(1.5)?.playbackRate).toBe(1.5);
            expect(harness.savedSettings.at(-1)).toEqual({ playbackRate: 1.5 });
            harness.driver.discontinuity(3000);
            expect(harness.driver.playbackRateValue).toBe(2.5);
        } finally {
            harness.playbackEngine.unbind();
        }
    });

    it.each([
        { playbackRate: 1, fastForwardModePlaybackRate: 2.701, effectiveRate: 1.8505 },
        { playbackRate: 1.25, fastForwardModePlaybackRate: 2.501, effectiveRate: 1.8755 },
    ])('ignores unchanged interpolated media rate events at $effectiveRate', async (settings) => {
        const harness = await makeAdaptiveEngine({
            playbackRate: settings.playbackRate,
            fastForwardModePlaybackRate: settings.fastForwardModePlaybackRate,
            rememberPlaybackRate: true,
        });
        try {
            expect(harness.driver.playbackRateValue).toBeCloseTo(settings.effectiveRate);
            const result = harness.playbackEngine.playbackRateChanged(harness.driver.playbackRateValue);
            expect(result?.notify).toBe(false);
            expect(result?.playbackRate).toBeCloseTo(settings.effectiveRate);
            expect(harness.savedSettings).toEqual([]);

            harness.driver.discontinuity(3000);
            expect(harness.driver.playbackRateValue).toBe(settings.fastForwardModePlaybackRate);
        } finally {
            harness.playbackEngine.unbind();
        }
    });

    it('keeps the player clock at the effective rate on initialization and unchanged media rate events', async () => {
        const harness = await makeAdaptiveEngine({ playbackRate: 1, fastForwardModePlaybackRate: 2 });
        let now = 0;
        const clock = new Clock(() => now);
        try {
            clock.rate = harness.initialPlaybackSettings[0].playbackRate;
            clock.start();
            now = 1000;
            expect(clock.time({ maxMs: Infinity })).toBe(1500);

            const result = harness.playbackEngine.playbackRateChanged(harness.driver.playbackRateValue);
            expect(result?.notify).toBe(false);
            clock.rate = result!.playbackRate;
            now = 2000;
            expect(clock.time({ maxMs: Infinity })).toBe(3000);
        } finally {
            clock.stop();
            harness.playbackEngine.unbind();
        }
    });

    it.each([
        { delta: 0.1, maximum: 2.6, effective: 1.925 },
        { delta: -0.1, maximum: 2.4, effective: 1.825 },
    ])(
        'adjusts the fast-forward maximum by $delta and recalculates interpolation',
        async ({ delta, maximum, effective }) => {
            const harness = await makeAdaptiveEngine({ rememberPlaybackRate: true });
            expect(harness.driver.playbackRateValue).toBe(1.875);

            const changed = harness.playbackEngine.adjustPlaybackRate(delta);

            expect(changed?.playbackRate).toBeCloseTo(effective);
            expect(harness.driver.playbackRateValue).toBeCloseTo(effective);
            expect(harness.savedSettings).toContainEqual({ fastForwardModePlaybackRate: maximum });
            expect(harness.playbackEngine.playbackRateChanged(effective)?.notify).toBe(false);

            harness.driver.discontinuity(3000);
            expect(harness.driver.playbackRateValue).toBe(maximum);
        }
    );
});

describe('pause token selection', () => {
    it.each([
        { event: 'pause', navigateDuringRetry: false },
        { event: 'pause', navigateDuringRetry: true },
        { event: 'seek', navigateDuringRetry: false },
        { event: 'seek', navigateDuringRetry: true },
    ])(
        'preserves manual token navigation across delayed pause selection: %j',
        async ({ event, navigateDuringRetry }) => {
            vi.useFakeTimers();
            const root = document.createElement('div');
            const html =
                '<div data-asb-subtitle-index="0">' +
                '<span data-asb-token-start="0">one</span> ' +
                '<span data-asb-token-start="4">two</span></div>';
            document.body.append(root);
            const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
            dictionaryTracks[0].dictionaryPlaybackConfig.selectOnPause.onStatuses[1].enabled = true;
            const harness = await makePlaybackEngine([PlayMode.normal], {
                timestampMs: 1500,
                paused: true,
                subtitles: [
                    {
                        ...subtitle,
                        text: 'one two',
                        tokenization: {
                            tokens: [
                                { pos: [0, 3], states: [], status: 1, readings: [] },
                                { pos: [4, 7], states: [], status: 1, readings: [] },
                            ],
                        },
                    },
                ],
                settings: { dictionaryTracks },
                selectToken: (target, options) => selectTokenInRoot(root, target, { ...options, autoPause: true }),
                clearAutoPauseTokenSelection: () => clearAutoPauseTokenSelectionInRoot(root),
            });
            try {
                const navigate = () => {
                    root.innerHTML = html;
                    selectTokenInRoot(root, { subtitleIndex: 0, tokenStart: 4 });
                };
                if (!navigateDuringRetry) navigate();
                if (event === 'pause') {
                    harness.driver.callbacks.onPlaybackPaused();
                } else {
                    harness.driver.callbacks.onSeekStarted('user-seek');
                    harness.driver.discontinuity(1500);
                }
                if (navigateDuringRetry) {
                    vi.advanceTimersByTime(32);
                    navigate();
                }
                vi.advanceTimersByTime(200);
                expect(root.querySelector('.asb-token-selected')?.textContent).toBe('two');
                await harness.driver.start();
                expect(root.querySelector('.asb-token-selected')?.textContent).toBe('two');
            } finally {
                harness.playbackEngine.unbind();
                root.remove();
                document.getSelection()?.removeAllRanges();
                vi.useRealTimers();
            }
        }
    );

    it.each([false, true])(
        'selects late annotations without another playback event (automatic pause: %s)',
        async (automatic) => {
            vi.useFakeTimers();
            const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
            dictionaryTracks[0].dictionaryPlaybackConfig.selectOnPause.onStatuses[1].enabled = true;
            const selected: number[] = [];
            const harness = await makePlaybackEngine([automatic ? PlayMode.autoPause : PlayMode.normal], {
                timestampMs: 1500,
                settings: { dictionaryTracks },
                autoPauseCorrectionDisabled: true,
                selectToken: ({ tokenStart }) => {
                    selected.push(tokenStart);
                    return true;
                },
            });
            try {
                if (automatic) {
                    await harness.driver.time(2100);
                } else {
                    harness.driver.isPaused = true;
                    harness.driver.callbacks.onPlaybackPaused();
                }
                vi.advanceTimersByTime(200);
                expect(selected).toEqual([]);

                harness.playbackEngine.subtitlesChanged(
                    [{ ...subtitle, tokenization: { tokens: [{ pos: [0, 8], states: [], status: 1, readings: [] }] } }],
                    { sources: [], timingChanged: false }
                );
                vi.advanceTimersByTime(200);
                expect(selected).toEqual([0]);
            } finally {
                harness.playbackEngine.unbind();
                vi.useRealTimers();
            }
        }
    );

    it.each(['none', 'manual-before-update', 'manual-during-retry', 'resume', 'seek', 'timing-change'])(
        'respects subsequent actions when annotations arrive after a pause: %s',
        async (action) => {
            vi.useFakeTimers();
            const root = document.createElement('div');
            document.body.append(root);
            const html =
                '<div class="asbplayer-subtitles" data-asb-subtitle-index="0">' +
                '<span class="asb-token" data-asb-token-start="0">one</span> ' +
                '<span class="asb-token" data-asb-token-start="4">two</span></div>';
            const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
            dictionaryTracks[0].dictionaryPlaybackConfig.selectOnPause.onStatuses[1].enabled = true;
            const harness = await makePlaybackEngine([PlayMode.normal], {
                timestampMs: 1500,
                settings: { dictionaryTracks },
                selectToken: (target, options) => selectTokenInRoot(root, target, { ...options, autoPause: true }),
                clearAutoPauseTokenSelection: () => clearAutoPauseTokenSelectionInRoot(root),
            });
            try {
                harness.driver.isPaused = true;
                harness.driver.callbacks.onPlaybackPaused();
                vi.advanceTimersByTime(200);
                if (action === 'manual-before-update') {
                    root.innerHTML = html;
                    selectTokenInRoot(root, { subtitleIndex: 0, tokenStart: 4 });
                }
                if (action === 'resume') await harness.driver.start();
                if (action === 'seek') harness.driver.discontinuity(4500);
                harness.playbackEngine.subtitlesChanged(
                    [{ ...subtitle, tokenization: { tokens: [{ pos: [0, 3], states: [], status: 1, readings: [] }] } }],
                    { sources: [], timingChanged: action === 'timing-change' }
                );
                vi.advanceTimersByTime(32); // Annotations can precede their rendered tokens.
                if (action !== 'manual-before-update') root.innerHTML = html;
                if (action === 'manual-during-retry') selectTokenInRoot(root, { subtitleIndex: 0, tokenStart: 4 });
                vi.advanceTimersByTime(200);
                const manual = action.startsWith('manual-');
                expect(root.querySelector('.asb-token-selected')?.textContent).toBe(
                    manual ? 'two' : action === 'none' ? 'one' : undefined
                );
                await harness.driver.start();
                expect(root.querySelector('.asb-token-selected')?.textContent).toBe(manual ? 'two' : undefined);
            } finally {
                harness.playbackEngine.unbind();
                root.remove();
                document.getSelection()?.removeAllRanges();
                vi.useRealTimers();
            }
        }
    );

    it.each([
        { adapter: 'timing-driver', paused: false },
        { adapter: 'timing-driver', paused: true },
        { adapter: 'external', paused: false },
        { adapter: 'external', paused: true },
    ])('selects at the seek destination only when paused: %j', async ({ adapter, paused }) => {
        vi.useFakeTimers();
        const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
        dictionaryTracks[0].dictionaryPlaybackConfig.selectOnPause.onStatuses[1].enabled = true;
        const selected: { subtitleIndex: number; tokenStart: number }[] = [];
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1500,
            paused,
            subtitles: [subtitle, secondSubtitle].map((subtitle) => ({
                ...subtitle,
                tokenization: { tokens: [{ pos: [0, 8], states: [], status: 1, readings: [] }] },
            })),
            settings: { dictionaryTracks },
            selectToken: (target) => {
                selected.push(target);
                return true;
            },
        });
        try {
            for (const timestampMs of [4500, 1500]) {
                if (adapter === 'external') harness.playbackEngine.seekStarted();
                else harness.driver.callbacks.onSeekStarted('user-seek');
                vi.advanceTimersByTime(200);
                const selectionsBeforeSeekCompleted = selected.length;
                harness.driver.timestampMs = timestampMs;
                if (adapter === 'external') harness.playbackEngine.seeked(timestampMs);
                else harness.driver.discontinuity(timestampMs);
                vi.advanceTimersByTime(200);
                expect(selected.length).toBe(selectionsBeforeSeekCompleted + (paused ? 1 : 0));
            }
            expect(selected).toEqual(
                paused
                    ? [
                          { subtitleIndex: 1, tokenStart: 0 },
                          { subtitleIndex: 0, tokenStart: 0 },
                      ]
                    : []
            );
        } finally {
            harness.playbackEngine.unbind();
            vi.useRealTimers();
        }
    });

    it('uses manual selection rules after seeking away from an automatic pause', async () => {
        vi.useFakeTimers();
        const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
        dictionaryTracks[0].dictionaryPlaybackConfig.autoPause.onStatuses[1].enabled = true;
        dictionaryTracks[0].dictionaryPlaybackConfig.selectOnPause.onStatuses[5].enabled = true;
        const selected: { subtitleIndex: number; tokenStart: number }[] = [];
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 500,
            subtitles: [subtitle, secondSubtitle].map((subtitle) => ({
                ...subtitle,
                text: 'one two',
                tokenization: {
                    tokens: [
                        { pos: [0, 3], states: [], status: 5, readings: [] },
                        { pos: [4, 7], states: [], status: 1, readings: [] },
                    ],
                },
            })),
            settings: { dictionaryTracks, autoPausePreference: AutoPausePreference.atStart },
            selectToken: (target) => {
                selected.push(target);
                return true;
            },
        });
        try {
            await harness.driver.time(1000);
            vi.advanceTimersByTime(200);
            harness.driver.callbacks.onSeekStarted('user-seek');
            harness.driver.discontinuity(4500);
            vi.advanceTimersByTime(200);
            expect(selected).toEqual([
                { subtitleIndex: 0, tokenStart: 4 },
                { subtitleIndex: 1, tokenStart: 0 },
            ]);
        } finally {
            harness.playbackEngine.unbind();
            vi.useRealTimers();
        }
    });

    it.each([false, true])(
        'gives adaptive auto-pause selection precedence while keeping manual pause selection (adaptive: %s)',
        async (adaptive) => {
            vi.useFakeTimers();
            const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
            dictionaryTracks[0].dictionaryPlaybackConfig.autoPause.onStatuses[1].enabled = adaptive;
            dictionaryTracks[0].dictionaryPlaybackConfig.selectOnPause.onStatuses[5].enabled = true;
            const selected: number[] = [];
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                timestampMs: 500,
                notifyPauseSynchronously: true,
                subtitles: [
                    {
                        ...subtitle,
                        text: 'one two',
                        tokenization: {
                            tokens: [
                                { pos: [0, 3], states: [], status: 5, readings: [] },
                                { pos: [4, 7], states: [], status: 1, readings: [] },
                            ],
                        },
                    },
                ],
                settings: { dictionaryTracks, autoPausePreference: AutoPausePreference.atStart },
                selectToken: ({ tokenStart }) => {
                    selected.push(tokenStart);
                    return true;
                },
            });
            try {
                await harness.driver.time(1000);
                vi.advanceTimersByTime(200);
                expect(harness.pauses).toEqual([1000]);
                expect(selected).toEqual([adaptive ? 4 : 0]);
                await harness.driver.start();
                harness.driver.timestampMs = 1500;
                harness.driver.isPaused = true;
                harness.driver.callbacks.onPlaybackPaused();
                vi.advanceTimersByTime(200);
                expect(selected).toEqual([adaptive ? 4 : 0, 0]);
            } finally {
                harness.playbackEngine.unbind();
                vi.useRealTimers();
            }
        }
    );

    it.each<{
        statuses: number[];
        states: number[];
        expected: number | undefined;
        firstStates?: number[];
    }>([
        { statuses: [], states: [], expected: undefined },
        { statuses: [1], states: [], expected: 4 },
        { statuses: [5], states: [], expected: 0 },
        { statuses: [5, 1], states: [], expected: 0 },
        { statuses: [], states: [0], expected: 8 },
        { statuses: [1], states: [0], expected: 4 },
        { statuses: [5], states: [], firstStates: [0], expected: undefined },
        { statuses: [5], states: [0], firstStates: [0], expected: 0 },
    ])(
        'selects the first word matching $statuses / $states on a manual pause',
        async ({ statuses, states, expected, firstStates = [] }) => {
            vi.useFakeTimers();
            const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
            const selection = dictionaryTracks[0].dictionaryPlaybackConfig.selectOnPause;
            for (const status of statuses) selection.onStatuses[status].enabled = true;
            for (const state of states) selection.onStates[state].enabled = true;
            const selected: number[] = [];
            const harness = await makePlaybackEngine([PlayMode.normal], {
                timestampMs: 1500,
                subtitles: [
                    {
                        ...subtitle,
                        text: 'one two three',
                        tokenization: {
                            tokens: [
                                { pos: [0, 3], states: firstStates, status: 5, readings: [] },
                                { pos: [4, 7], states: [], status: 1, readings: [] },
                                { pos: [8, 13], states: [0], status: 5, readings: [] },
                            ],
                        },
                    },
                ],
                settings: { dictionaryTracks, subtitleVisibility: SubtitleVisibility.whileManuallyPaused },
                selectToken: ({ tokenStart }) => {
                    selected.push(tokenStart);
                    return true;
                },
            });
            try {
                harness.driver.isPaused = true;
                harness.driver.callbacks.onPlaybackPaused();
                vi.advanceTimersByTime(200);
                expect(selected).toEqual(expected === undefined ? [] : [expected]);
                expect(harness.pauses).toEqual([]);
            } finally {
                harness.playbackEngine.unbind();
                vi.useRealTimers();
            }
        }
    );

    it.each(['none', 'resume', 'seek', 'unbind'])(
        'retries manual pause selection until rendering, cancelled by %s',
        async (cancellation) => {
            vi.useFakeTimers();
            const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
            dictionaryTracks[0].dictionaryPlaybackConfig.selectOnPause.onStatuses[1].enabled = true;
            let rendered = false;
            const selected: number[] = [];
            const harness = await makePlaybackEngine([PlayMode.normal], {
                timestampMs: 1500,
                subtitles: [
                    { ...subtitle, tokenization: { tokens: [{ pos: [0, 8], states: [], status: 1, readings: [] }] } },
                ],
                settings: { dictionaryTracks },
                selectToken: ({ subtitleIndex }) => {
                    if (!rendered) return false;
                    selected.push(subtitleIndex);
                    return true;
                },
            });
            try {
                harness.driver.isPaused = true;
                harness.driver.callbacks.onPlaybackPaused();
                vi.advanceTimersByTime(0);
                if (cancellation === 'resume') await harness.driver.start();
                if (cancellation === 'seek') harness.driver.callbacks.onSeekStarted('user-seek');
                if (cancellation === 'unbind') harness.playbackEngine.unbind();
                rendered = true;
                vi.advanceTimersByTime(200);
                expect(selected).toEqual(cancellation === 'none' ? [0] : []);
            } finally {
                harness.playbackEngine.unbind();
                vi.useRealTimers();
            }
        }
    );

    it.each(['none', 'seek-start', 'seek-completion', 'disable-auto-pause', 'visibility-change', 'subtitles-change'])(
        'retries token selection only while its automatic pause is active: %s',
        async (cancellation) => {
            vi.useFakeTimers();
            const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
            dictionaryTracks[0].dictionaryPlaybackConfig.autoPause.onStatuses[1].enabled = true;
            const annotated: IndexedSubtitleModel = {
                ...subtitle,
                tokenization: { tokens: [{ pos: [0, 8], states: [], status: 1, readings: [] }] },
            };
            let rendered = false;
            const selected: number[] = [];
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                timestampMs: 500,
                subtitles: [annotated],
                settings: { dictionaryTracks, autoPausePreference: AutoPausePreference.atStart },
                selectToken: ({ subtitleIndex }) => {
                    if (!rendered) return false;
                    selected.push(subtitleIndex);
                    return true;
                },
            });
            try {
                await harness.driver.time(1000);
                vi.advanceTimersByTime(0);
                switch (cancellation) {
                    case 'seek-start':
                        harness.driver.callbacks.onSeekStarted('user-seek');
                        break;
                    case 'seek-completion':
                        harness.driver.discontinuity(1500);
                        break;
                    case 'disable-auto-pause':
                        harness.playbackEngine.togglePlaybackMode(PlayMode.autoPause);
                        break;
                    case 'visibility-change':
                        harness.playbackEngine.toggleSubtitleVisibility();
                        break;
                    case 'subtitles-change':
                        harness.playbackEngine.subtitlesChanged([{ ...annotated }], { sources: [] });
                        break;
                }
                rendered = true;
                vi.advanceTimersByTime(200);
                expect(selected).toEqual(cancellation === 'none' ? [0] : []);
            } finally {
                harness.playbackEngine.unbind();
                vi.useRealTimers();
            }
        }
    );

    it.each([AutoPausePreference.atEnd, AutoPausePreference.atStartAndEnd])(
        'selects a visible matching subtitle at each overlapping pause boundary: %s',
        async (preference) => {
            vi.useFakeTimers();
            const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
            dictionaryTracks[0].dictionaryPlaybackConfig.autoPause.onStatuses[1].enabled = true;
            const selected: number[] = [];
            const annotated = (index: number, start: number, end: number): IndexedSubtitleModel => ({
                ...subtitle,
                index,
                start,
                end,
                originalStart: start,
                originalEnd: end,
                tokenization: { tokens: [{ pos: [0, 8], states: [], status: 1, readings: [] }] },
            });
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                subtitles: [annotated(0, 1000, 3000), annotated(1, 2000, 4000)],
                settings: { dictionaryTracks, autoPausePreference: preference },
                selectToken: ({ subtitleIndex }) => {
                    selected.push(subtitleIndex);
                    return true;
                },
            });
            try {
                if (preference === AutoPausePreference.atStartAndEnd) {
                    await harness.driver.time(1000);
                    vi.advanceTimersByTime(0);
                    expect(selected).toEqual([0]);
                    await harness.driver.start();
                }
                await harness.driver.time(3999);
                vi.advanceTimersByTime(0);
                expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([1]);
                expect(selected).toEqual(preference === AutoPausePreference.atStartAndEnd ? [0, 1] : [1]);
            } finally {
                harness.playbackEngine.unbind();
                vi.useRealTimers();
            }
        }
    );

    it.each([undefined, 0, 4])(
        'hides adaptive words again on resume while preserving user selection at %s',
        async (userTokenStart) => {
            vi.useFakeTimers();
            const style = document.createElement('style');
            style.textContent = readFileSync(join(__dirname, '../ui/components/subtitles.css'), 'utf8');
            const root = document.createElement('div');
            root.className = 'asb-token-container';
            root.innerHTML =
                '<div class="asbplayer-subtitles" data-asb-subtitle-index="0">' +
                '<span class="asb-token" data-asb-token-start="0">one</span> ' +
                '<span class="asb-token asb-token-adaptive-hidden" data-asb-token-start="4">two</span></div>';
            document.head.append(style);
            document.body.append(root);
            try {
                const config = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks[0].dictionaryPlaybackConfig));
                config.autoPause.onStatuses[1].enabled = true;
                config.wordVisibility.onStatuses[5].enabled = true;
                const hiddenWord = root.querySelector('.asb-token-adaptive-hidden')!;
                const harness = await makePlaybackEngine([PlayMode.autoPause], {
                    timestampMs: 500,
                    subtitles: [
                        {
                            ...subtitle,
                            text: 'one two',
                            tokenization: {
                                tokens: [
                                    { pos: [0, 3], states: [], status: 5, readings: [] },
                                    { pos: [4, 7], states: [], status: 1, readings: [] },
                                ],
                            },
                        },
                    ],
                    settings: {
                        autoPausePreference: AutoPausePreference.atStart,
                        dictionaryTracks: [
                            {
                                ...defaultSettings.dictionaryTracks[0],
                                dictionaryPlaybackConfig: config,
                            },
                            ...defaultSettings.dictionaryTracks.slice(1),
                        ],
                    },
                    selectToken: (target) => selectTokenInRoot(root, target, { autoPause: true }),
                    clearAutoPauseTokenSelection: () => clearAutoPauseTokenSelectionInRoot(root),
                    playbackStateChanged: (state) => root.classList.toggle('asb-playback-paused', state.paused),
                });
                expect(getComputedStyle(hiddenWord).visibility).toBe('hidden');

                await harness.driver.time(1000, 1000);
                vi.advanceTimersByTime(0);
                expect(root.querySelector('.asb-token-selected')?.textContent).toBe('two');
                expect(getComputedStyle(hiddenWord).visibility).toBe('visible');
                if (userTokenStart !== undefined) {
                    selectTokenInRoot(root, { subtitleIndex: 0, tokenStart: userTokenStart });
                }

                harness.driver.isPaused = false;
                await harness.driver.callbacks.onPlaybackStarted();

                expect(getComputedStyle(hiddenWord).visibility).toBe(
                    userTokenStart === undefined ? 'hidden' : 'visible'
                );
                expect(root.querySelector('.asb-token-selected')?.getAttribute('data-asb-token-start')).toBe(
                    userTokenStart === undefined ? undefined : String(userTokenStart)
                );
                harness.playbackEngine.unbind();
            } finally {
                style.remove();
                root.remove();
                document.getSelection()?.removeAllRanges();
                vi.useRealTimers();
            }
        }
    );

    it.each([
        {
            visibility: SubtitleVisibility.whenDue,
            expectedSelection: [{ subtitleIndex: 0, tokenStart: 4 }],
            resumeBeforeSelection: false,
        },
        { visibility: SubtitleVisibility.whileManuallyPaused, expectedSelection: [], resumeBeforeSelection: false },
        { visibility: SubtitleVisibility.whenDue, expectedSelection: [], resumeBeforeSelection: true },
    ])(
        'selects a matching token only during a visible automatic pause: $visibility, resumed: $resumeBeforeSelection',
        async ({ visibility, expectedSelection, resumeBeforeSelection }) => {
            vi.useFakeTimers();
            try {
                const config = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks[0].dictionaryPlaybackConfig));
                config.autoPause.onStatuses[1].enabled = true;
                const annotated: IndexedSubtitleModel = {
                    ...subtitle,
                    text: 'one two',
                    tokenization: {
                        tokens: [
                            { pos: [0, 3], states: [], status: 5, readings: [] },
                            { pos: [4, 7], states: [], status: 1, readings: [] },
                        ],
                    },
                };
                const selected: { readonly subtitleIndex: number; readonly tokenStart: number }[] = [];
                const harness = await makePlaybackEngine([PlayMode.autoPause], {
                    timestampMs: 500,
                    subtitles: [annotated],
                    settings: {
                        autoPausePreference: AutoPausePreference.atStart,
                        subtitleVisibility: visibility,
                        dictionaryTracks: [
                            {
                                ...defaultSettings.dictionaryTracks[0],
                                dictionaryPlaybackConfig: config,
                            },
                            ...defaultSettings.dictionaryTracks.slice(1),
                        ],
                    },
                    selectToken: (target) => {
                        selected.push(target);
                        return true;
                    },
                });
                await harness.driver.time(1000, 1000);
                if (resumeBeforeSelection) {
                    harness.driver.isPaused = false;
                    await harness.driver.callbacks.onPlaybackStarted();
                }
                vi.advanceTimersByTime(0);
                expect(harness.pauses).toEqual([1000]);
                expect(selected).toEqual(expectedSelection);
            } finally {
                vi.useRealTimers();
            }
        }
    );
});

describe('PlaybackEngine', () => {
    it('exposes the remember-aware initial subtitle offset to its consumers', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settings: { lastSubtitleOffset: 375, rememberSubtitleOffset: false },
        });

        expect(harness.playbackEngine.lastSubtitleOffset).toBe(0);
        expect(harness.playbackEngine.currentSubtitleOffset).toBe(0);

        harness.playbackEngine.settingsChanged({ ...harness.settings, rememberSubtitleOffset: true });

        expect(harness.playbackEngine.lastSubtitleOffset).toBe(375);
        expect(harness.playbackEngine.currentSubtitleOffset).toBe(0);
    });

    it('returns the confirmed timestamp from seek and undefined when a seek does not complete', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 10_000,
            durationMs: 30_000,
            subtitles: [subtitle],
        });
        try {
            let resolveFirst!: (completion: InternalSeekCompletion) => void;
            harness.driver.internalSeekCompletionPromise = new Promise((resolve) => {
                resolveFirst = resolve;
            });
            const firstSeek = harness.playbackEngine.seek(13_000);

            harness.driver.internalSeekCompletionPromise = undefined;
            harness.driver.internalSeekCompletion = 'completed';
            const secondSeek = harness.playbackEngine.seek(16_000);
            resolveFirst('cancelled');

            expect(await firstSeek).toBeUndefined();
            expect(await secondSeek).toBe(16_000);
        } finally {
            harness.playbackEngine.unbind();
        }
    });

    it('returns the clamped timestamp from seek when unbound', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1_000,
            durationMs: 20_000,
            subtitles: [],
            bind: false,
        });
        expect(harness.driver.bound).toBe(false);
        expect(await harness.playbackEngine.seek(-2_000)).toBe(0);
        expect(await harness.playbackEngine.seek(25_000)).toBe(20_000);
    });

    it.each([true, false])(
        'initializes and resets the live offset with remembering %s',
        async (rememberSubtitleOffset) => {
            const harness = await makePlaybackEngine([PlayMode.normal], {
                subtitles: [],
                settings: { lastSubtitleOffset: 375, rememberSubtitleOffset },
            });
            try {
                expect(harness.playbackEngine.currentSubtitleOffset).toBe(rememberSubtitleOffset ? 375 : 0);
                harness.playbackEngine.subtitlesChanged([subtitle], { sources: [] });
                await flushPlaybackInitialization();
                expect(harness.subtitleOffsets.at(-1)).toBe(rememberSubtitleOffset ? 375 : 0);
                harness.playbackEngine.subtitleOffsetChanged(-250, { notifyPlayer: false });
                expect(harness.playbackEngine.currentSubtitleOffset).toBe(-250);
                harness.playbackEngine.subtitlesChanged([], { sources: [] });
                expect(harness.playbackEngine.currentSubtitleOffset).toBe(rememberSubtitleOffset ? -250 : 0);
                harness.playbackEngine.subtitlesChanged([subtitle], { sources: [] });
                await flushPlaybackInitialization();
                expect(harness.subtitleOffsets.at(-1)).toBe(rememberSubtitleOffset ? -250 : 0);
            } finally {
                harness.playbackEngine.unbind();
            }
        }
    );

    it('retains engine-owned playback modes when settings updates echo stale modes', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal]);

        harness.playbackEngine.togglePlaybackMode(PlayMode.repeat);
        harness.playbackEngine.settingsChanged({ ...harness.settings, lastPlaybackModes: [PlayMode.normal] });

        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.repeat]));
        expect(harness.savedSettings).toEqual([{ lastPlaybackModes: [PlayMode.repeat] }]);
    });

    it('owns and persists rapid auto-pause resume mode transitions', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause]);

        const notifications = [
            harness.playbackEngine.cycleAutoPauseResumeMode(),
            harness.playbackEngine.cycleAutoPauseResumeMode(),
            harness.playbackEngine.cycleAutoPauseResumeMode(),
        ];

        expect(harness.savedSettings).toEqual([
            { autoPauseResumeMode: AutoPauseResumeMode.fixed },
            { autoPauseResumeMode: AutoPauseResumeMode.subtitleLength },
            { autoPauseResumeMode: AutoPauseResumeMode.manual },
        ]);
        expect(notifications.map((notification) => notification?.valueLocKey)).toEqual([
            'settings.autoPauseResumeModeFixed',
            'settings.autoPauseResumeModeSubtitleLength',
            'settings.autoPauseResumeModeManual',
        ]);
    });

    it('owns and persists subtitle visibility transitions', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause]);

        const hiddenDuringPlayback = harness.playbackEngine.toggleSubtitleVisibility();
        const whileManuallyPaused = harness.playbackEngine.toggleSubtitleVisibility();
        const alwaysVisible = harness.playbackEngine.toggleSubtitleVisibility();

        expect(harness.savedSettings).toEqual([
            { subtitleVisibility: SubtitleVisibility.whilePaused },
            { subtitleVisibility: SubtitleVisibility.whileManuallyPaused },
            { subtitleVisibility: SubtitleVisibility.whenDue },
        ]);
        expect([
            hiddenDuringPlayback?.valueLocKey,
            whileManuallyPaused?.valueLocKey,
            alwaysVisible?.valueLocKey,
        ]).toEqual([
            'settings.subtitleVisibilityWhilePaused',
            'settings.subtitleVisibilityWhileManuallyPaused',
            'settings.subtitleVisibilityWhenDue',
        ]);
    });

    it('keeps automatic pauses audio-only while revealing subtitles on other pauses', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 1500,
            subtitles: [subtitle],
            settings: {
                subtitleVisibility: SubtitleVisibility.whileManuallyPaused,
                autoPausePreference: AutoPausePreference.atEnd,
            },
        });

        await harness.driver.time(1500);
        expect(harness.playbackStates.at(-1)?.hiddenSubtitleIndexes).toEqual([0]);
        await harness.driver.time(1999);
        harness.driver.callbacks.onPlaybackPaused();
        expect(harness.pauses).toEqual([1999]);
        expect(harness.playbackStates.at(-1)?.hiddenSubtitleIndexes).toEqual([0]);

        await harness.driver.start();
        harness.driver.isPaused = true;
        harness.driver.callbacks.onPlaybackPaused();
        expect(harness.playbackStates.at(-1)?.hiddenSubtitleIndexes).toBeUndefined();
    });

    it('does not change the engine-owned offset when settings are refreshed', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settings: { lastSubtitleOffset: 375, rememberSubtitleOffset: false },
        });

        harness.playbackEngine.subtitleOffsetChanged(250, { notifyPlayer: false });
        harness.playbackEngine.settingsChanged({
            ...harness.settings,
            lastSubtitleOffset: -500,
            rememberSubtitleOffset: false,
        });

        expect(harness.playbackEngine.lastSubtitleOffset).toBe(0);
        expect(harness.playbackEngine.currentSubtitleOffset).toBe(250);
        expect(harness.subtitleOffsets).toEqual([0, 250]);
        expect(harness.savedSettings).toEqual([{ lastSubtitleOffset: 250 }]);
    });

    it('uses and updates the legacy local offset when app integration is unavailable', async () => {
        localStorage.setItem('offset', '375');
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            appIntegration: false,
            settings: { rememberSubtitleOffset: true, lastSubtitleOffset: 900 },
        });

        expect(harness.playbackEngine.lastSubtitleOffset).toBe(375);

        harness.playbackEngine.subtitleOffsetChanged(250, { notifyPlayer: false });

        expect(harness.playbackEngine.currentSubtitleOffset).toBe(250);
        expect(localStorage.getItem('offset')).toBe('250');
        expect(harness.savedSettings).toEqual([]);
    });

    it('publishes the offset when binding', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settings: { lastSubtitleOffset: 375, playbackRate: 1.4 },
        });

        harness.playbackEngine.bind();

        expect(harness.playbackRates).toEqual([1.4]);
        expect(harness.subtitleOffsets).toEqual([375]);
        expect(harness.playbackEngine.currentSubtitleOffset).toBe(375);
        expect(harness.subtitleOffsetOptions).toEqual([{ offset: 375, notifyPlayer: false, key: 'subtitle-offset' }]);
        expect(harness.initialPlaybackSettings).toEqual([
            {
                autoHideDuration: 6000,
                playbackRate: 1.4,
                recipeName: null,
                subtitleOffset: 375,
                playbackModeTransition: {
                    modes: new Set([PlayMode.normal]),
                    added: new Set(),
                    removed: new Set(),
                },
                notifications: {
                    offsetAndRate: [
                        { type: 'message', message: '+375 ms' },
                        {
                            type: 'translation',
                            notification: {
                                key: 'playback-rate',
                                locKey: 'info.playbackRate',
                                replacements: { rate: '1.4' },
                            },
                        },
                    ],
                },
            },
        ]);
    });

    it('applies and announces remembered fast-forward when subtitles arrive', async () => {
        const harness = await makePlaybackEngine([PlayMode.fastForward], {
            timestampMs: 0,
            subtitles: [],
            settings: {
                playbackRate: 1.4,
                fastForwardModePlaybackRate: 2.7,
                lastSubtitleOffset: 375,
                rememberSubtitleOffset: true,
            },
        });

        harness.playbackEngine.subtitlesChanged([], { sources: [] });

        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.normal]));
        expect(harness.playbackRates).toEqual([1.4]);

        harness.playbackEngine.subtitlesChanged([subtitle], { sources: [] });
        expect(harness.playbackRates.at(-1)).toBe(2.7);
        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.fastForward]));
        expect(harness.initialPlaybackSettings.at(-1)).toMatchObject({
            subtitleOffset: 375,
            notifications: {
                offsetAndRate: [
                    { type: 'message', message: '+375 ms' },
                    {
                        type: 'translation',
                        notification: {
                            locKey: 'info.fastForwardPlaybackRate',
                            replacements: { rate: '2.7' },
                        },
                    },
                ],
            },
        });
    });

    it('publishes the active fast-forward rate when binding', async () => {
        const harness = await makePlaybackEngine([PlayMode.fastForward], {
            timestampMs: 0,
            subtitles: [subtitle],
            settings: { fastForwardModePlaybackRate: 2.7 },
        });

        expect(harness.initialPlaybackSettings.at(-1)).toMatchObject({
            playbackRate: 2.7,
            notifications: {
                offsetAndRate: [
                    {
                        type: 'translation',
                        notification: {
                            key: 'playback-rate',
                            locKey: 'info.fastForwardPlaybackRate',
                            replacements: { rate: '2.7' },
                        },
                    },
                ],
            },
        });
        expect(harness.playbackRates.at(-1)).toBe(2.7);
    });

    it('formats playback rate notifications without trailing zeros', () => {
        expect(formatPlaybackRateNotification(1, 'info.playbackRate')).toEqual({
            key: 'playback-rate',
            locKey: 'info.playbackRate',
            replacements: { rate: '1' },
        });
        expect(formatPlaybackRateNotification(1.1, 'info.playbackRate')).toEqual({
            key: 'playback-rate',
            locKey: 'info.playbackRate',
            replacements: { rate: '1.1' },
        });
        expect(formatPlaybackRateNotification(1.05, 'info.playbackRate')).toEqual({
            key: 'playback-rate',
            locKey: 'info.playbackRate',
            replacements: { rate: '1.05' },
        });
    });

    it('refreshes the plan duration before binding', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settingsReady: false,
        });
        harness.driver.durationMsReads = 0;
        harness.setDuration(12_000);

        harness.resolveSettings(harness.settings);
        await Promise.resolve();
        await Promise.resolve();

        expect(harness.driver.durationMsReads).toBeGreaterThan(0);
    });

    it('does not bind after unbinding invalidates a pending settings load', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settingsReady: false,
        });

        harness.playbackEngine.bind();
        harness.playbackEngine.unbind();
        harness.resolveSettings(harness.settings);
        await Promise.resolve();
        await Promise.resolve();

        expect(harness.driver.bindCalls).toBe(1);
        expect(harness.driver.bound).toBe(false);
        expect(harness.initialPlaybackSettings).toEqual([]);
        expect(harness.savedSettings).toEqual([]);
    });

    it('reinitializes settings when binding again after an invalidated settings load', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settingsReady: false,
        });

        harness.playbackEngine.bind();
        harness.playbackEngine.unbind();
        harness.resolveSettings(harness.settings);
        await flushPlaybackInitialization();

        harness.playbackEngine.bind();
        await flushPlaybackInitialization();

        expect(harness.driver.bound).toBe(true);
        expect(harness.driver.bindCalls).toBe(2);
    });

    it('starts from the current time when binding after time has elapsed', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 0,
            subtitles: [subtitle],
            settings: { autoPausePreference: AutoPausePreference.atStart },
            settingsReady: false,
            emitInitialDiscontinuity: true,
        });
        harness.driver.timestampMs = 1500;

        harness.resolveSettings(harness.settings);
        await flushPlaybackInitialization();
        await harness.driver.time(2000);

        expect(harness.pauses).toEqual([]);
        expect(harness.showing.at(-1)).toEqual([]);
    });

    it('uses playback settings loaded before ready instead of preserving constructor settings', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitleWithLongEnd],
            durationMs: 70_000,
            settingsReady: false,
            bind: true,
            settings: { rememberPlaybackModes: false, lastPlaybackPositions: [] },
            playbackPositionKeys: ['video.mp4'],
        });
        const loadedSettings = {
            ...harness.settings,
            rememberPlaybackModes: true,
            lastPlaybackModes: [PlayMode.repeat],
            playbackRate: 1.4,
            lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }],
            lastSubtitleOffset: 375,
            rememberSubtitleOffset: true,
        };

        harness.resolveSettings(loadedSettings);
        await flushPlaybackInitialization();

        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.repeat]));
        expect(harness.playbackRates).toContain(1.4);
        expect(harness.initialPlaybackSettings.at(-1)?.subtitleOffset).toBe(375);
        expect(harness.playbackPositionChanges).toEqual([63_000]);
    });

    it('preserves every engine-owned playback setting across a post-ready settings change', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 2500,
            subtitles: [subtitle],
            settings: {
                rememberPlaybackRate: true,
                rememberPlaybackModes: true,
                rememberSubtitleOffset: true,
                lastPlaybackPositions: [],
                playbackRate: 1,
                fastForwardModePlaybackRate: 2,
            },
        });

        harness.playbackEngine.playbackRateChanged(1.7);
        harness.playbackEngine.togglePlaybackMode(PlayMode.fastForward);
        harness.playbackEngine.bind();
        harness.playbackEngine.playbackRateChanged(3.1);
        harness.playbackEngine.togglePlaybackMode(PlayMode.repeat);
        harness.playbackEngine.subtitleOffsetChanged(250, { notifyPlayer: false });

        const staleSettings = {
            ...harness.settings,
            playbackRate: 1,
            fastForwardModePlaybackRate: 2,
            lastPlaybackModes: [PlayMode.normal],
            lastPlaybackPositions: [],
            lastSubtitleOffset: 0,
        };
        harness.playbackEngine.settingsChanged(staleSettings);

        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.fastForward, PlayMode.repeat]));
        expect(harness.playbackEngine.lastSubtitleOffset).toBe(250);

        harness.playbackEngine.togglePlaybackMode(PlayMode.normal);
        expect(harness.playbackRates.at(-1)).toBe(1.7);
        harness.playbackEngine.togglePlaybackMode(PlayMode.fastForward);
        expect(harness.playbackRates.at(-1)).toBe(3.1);
    });

    it('owns playback modes and rebuilds behavior from AsbplayerSettings', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], { timestampMs: 1500 });

        harness.playbackEngine.togglePlaybackMode(PlayMode.repeat);
        await harness.driver.time(1999);

        expect(harness.modeChanges.at(-1)).toMatchObject({
            modes: new Set([PlayMode.repeat]),
            added: new Set([PlayMode.repeat]),
            removed: new Set([PlayMode.normal]),
        });
        expect(harness.savedSettings.at(-1)).toEqual({ lastPlaybackModes: [PlayMode.repeat] });
        expect(harness.seeks).toEqual([1000]);
    });

    it('keeps playback modes normal when disabled', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat], {
            timestampMs: 0,
            subtitles: [subtitle],
            playbackModesDisabled: true,
        });

        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.normal]));
        expect(harness.initialPlaybackSettings.at(-1)?.playbackModeTransition).toEqual({
            modes: new Set([PlayMode.normal]),
            added: new Set(),
            removed: new Set(),
        });

        harness.playbackEngine.togglePlaybackMode(PlayMode.repeat);

        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.normal]));
        expect(harness.modeChanges).toEqual([]);
    });

    it('keeps the session inactive until its owner binds it', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat], {
            subtitles: [],
            bind: false,
            settings: { playbackRate: 1.25 },
        });
        harness.playbackEngine.subtitlesChanged([subtitle], { sources: [] });
        harness.playbackEngine.settingsChanged({ ...harness.settings, playbackRate: 1.4 });

        expect(harness.driver.bound).toBe(false);
        expect(harness.playbackRates).toEqual([]);
        expect(harness.playbackEngine.adjustPlaybackRate(0.1)).toBeUndefined();

        harness.playbackEngine.bind();
        expect(harness.driver.frameTimingEnabled).toBe(true);
        expect(harness.playbackRates.at(-1)).toBe(1.4);
        harness.playbackEngine.unbind();
        harness.playbackEngine.settingsChanged(harness.settings);
        expect(harness.driver.bound).toBe(false);
    });

    it('keeps rate and seek completion available while subtitles come and go', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], { subtitles: [] });
        const { playbackEngine, driver } = harness;
        expect(driver.frameTimingEnabled).toBe(false);
        expect(playbackEngine.adjustPlaybackRate(0.25)?.playbackRate).toBe(1.25);
        await playbackEngine.seek(2_000);
        expect(harness.seeks).toEqual([2_000]);
        expect(driver.expectedInternalSeekCalls).toBe(1);
        playbackEngine.togglePlaybackMode(PlayMode.repeat);
        expect(playbackEngine.playbackModes).toEqual(new Set([PlayMode.normal]));

        playbackEngine.subtitlesChanged([subtitle], { sources: [] });
        expect(driver.frameTimingEnabled).toBe(true);
        expect(driver.playbackRate()).toBe(1.25);
        expect(harness.initialPlaybackSettings.at(-1)?.notifications.offsetAndRate).toEqual([]);
        playbackEngine.togglePlaybackMode(PlayMode.repeat);
        playbackEngine.subtitlesChanged([], { sources: [] });
        expect(driver.frameTimingEnabled).toBe(false);
        expect(driver.unbindCalls).toBe(0);
        expect(driver.bindCalls).toBe(1);
        expect(playbackEngine.playbackModes).toEqual(new Set([PlayMode.normal]));
        expect(playbackEngine.adjustPlaybackRate(0.25)?.playbackRate).toBe(1.5);
        playbackEngine.unbind();
    });

    it('does not report a playback-mode reset when subtitles were already empty', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat], { timestampMs: 0, subtitles: [] });

        harness.playbackEngine.subtitlesChanged([], { sources: [] });

        expect(harness.modeChanges).toEqual([]);
    });

    it('reports a playback-mode reset when loaded subtitles are cleared', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat]);

        harness.playbackEngine.subtitlesChanged([], { sources: [] });

        expect(harness.modeChanges).toEqual([
            {
                modes: new Set([PlayMode.normal]),
                added: new Set([PlayMode.normal]),
                removed: new Set([PlayMode.repeat]),
            },
        ]);
    });

    it('rebuilds the plan after settings load before subtitles arrive', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [],
            settingsReady: false,
            settings: { playbackRate: 1.4 },
        });

        const initialPlan = (harness.playbackEngine as unknown as { plan: { playbackRate: number } }).plan;
        expect(initialPlan.playbackRate).toBe(defaultSettings.playbackRate);

        harness.resolveSettings(harness.settings);
        await flushPlaybackInitialization();
        const plan = (harness.playbackEngine as unknown as { plan: { playbackRate: number } }).plan;
        expect(plan.playbackRate).toBe(harness.settings.playbackRate);
    });

    it('binds media immediately and enables subtitle timing once settings are ready', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settingsReady: false,
        });

        harness.playbackEngine.bind();

        expect(harness.driver.bound).toBe(true);
        expect(harness.driver.frameTimingEnabled).toBe(false);
        expect(harness.playbackRates).toEqual([]);

        harness.playbackEngine.settingsChanged(harness.settings);
        harness.resolveSettings(harness.settings);
        await flushPlaybackInitialization();

        expect(harness.driver.frameTimingEnabled).toBe(true);
        expect(harness.driver.bindCalls).toBe(1);
        harness.playbackEngine.unbind();
    });

    it('retries the settings read when an update arrives during initialization', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settingsReady: false,
            bind: true,
        });

        harness.playbackEngine.settingsChanged({ ...harness.settings, playbackRate: 1.5 });
        harness.resolveSettings(harness.settings);
        await flushPlaybackInitialization();

        expect(harness.initialPlaybackSettings.at(-1)?.playbackRate).toBe(harness.settings.playbackRate);
    });

    it('retries initialization when the profile changes before settings are ready', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settingsReady: false,
            bind: true,
            profile: 'old-profile',
        });

        harness.setProfile('new-profile');
        harness.playbackEngine.profileChanged('new-profile');
        harness.resolveSettings(harness.settings);
        await flushPlaybackInitialization();

        expect(harness.driver.bound).toBe(true);
        expect(harness.driver.bindCalls).toBe(1);
    });

    it('restores remembered positions when settings load without changing the playback plan', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitleWithLongEnd],
            durationMs: 70_000,
            settingsReady: false,
            bind: true,
            playbackPositionKeys: ['video.mp4'],
            settings: { lastPlaybackPositions: [] },
        });

        harness.resolveSettings({
            ...harness.settings,
            lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }],
        });
        await flushPlaybackInitialization();

        expect(harness.playbackPositionChanges).toEqual([63_000]);
    });

    it('unbinds timing only once', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal]);

        harness.playbackEngine.bind();
        harness.playbackEngine.unbind();
        harness.playbackEngine.unbind();

        expect(harness.driver.unbindCalls).toBe(1);
        expect(harness.savedSettings).toHaveLength(1);
    });

    it('reinitializes on a profile change without persisting the previous profile', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitleWithLongEnd],
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
            profile: 'old-profile',
            settings: {
                lastPlaybackPositions: [{ fileName: 'video.mp4', position: 61_000 }],
            },
        });

        harness.driver.discontinuity(0);
        harness.driver.discontinuity(62_000);
        harness.setProfile('new-profile');
        harness.playbackEngine.profileChanged('new-profile');
        expect(harness.driver.bound).toBe(true);
        expect(harness.driver.frameTimingEnabled).toBe(false);
        await flushPlaybackSaves();

        expect(harness.savedSettings).toEqual([]);
        expect(harness.playbackPositionChanges).toEqual([61_000, undefined, 61_000]);
        expect(harness.driver.bound).toBe(true);
        expect(harness.driver.bindCalls).toBe(1);
        expect(harness.driver.unbindCalls).toBe(0);
    });

    it('applies a zero subtitle offset when rebinding', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            profile: 'old-profile',
            settings: {
                rememberSubtitleOffset: true,
                lastSubtitleOffset: 250,
            },
        });

        harness.setProviderSettings({
            ...harness.settings,
            lastSubtitleOffset: 0,
        });
        harness.setProfile('new-profile');
        harness.playbackEngine.profileChanged('new-profile');
        await flushPlaybackInitialization();

        expect(harness.subtitleOffsets.at(-1)).toBe(0);
    });

    it('clears a pending repeat across a profile change when the new profile also repeats', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause, PlayMode.repeat], {
            timestampMs: 0,
            subtitles: [subtitle],
            profile: 'old-profile',
            settings: {
                autoPausePreference: AutoPausePreference.atEnd,
                rememberPlaybackModes: true,
                lastPlaybackModes: [PlayMode.autoPause, PlayMode.repeat],
                repeatCountPreference: 2,
            },
        });

        await harness.driver.time(subtitle.end);
        expect(harness.pauses).toEqual([subtitle.end]);
        const seeksBeforeProfileChange = [...harness.seeks];

        harness.setProfile('new-profile');
        harness.playbackEngine.profileChanged('new-profile');
        await flushPlaybackInitialization();

        await harness.driver.start();
        expect(harness.seeks).toEqual(seeksBeforeProfileChange);
    });

    it('publishes the current playback settings when unbinding', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitleWithLongEnd],
            settings: {
                rememberPlaybackRate: true,
                rememberSubtitleOffset: true,
                lastPlaybackPositions: [],
                playbackRate: 1,
                fastForwardModePlaybackRate: 2,
            },
            playbackPositionKeys: ['video.mp4'],
            durationMs: 70_000,
        });

        harness.playbackEngine.bind();
        harness.playbackEngine.playbackRateChanged(1.5);
        harness.playbackEngine.togglePlaybackMode(PlayMode.repeat);
        harness.playbackEngine.subtitleOffsetChanged(250, { notifyPlayer: false });
        harness.driver.discontinuity(0);
        harness.driver.discontinuity(63_000);
        await flushPlaybackSaves();

        const savesBeforeUnbind = harness.savedSettings.length;
        harness.playbackEngine.unbind();
        await flushPlaybackSaves();

        expect(harness.savedSettings.slice(savesBeforeUnbind)).toEqual([
            {
                playbackRate: 1.5,
                fastForwardModePlaybackRate: 2,
                lastPlaybackModes: [PlayMode.repeat],
                lastSubtitleOffset: 250,
                rememberPlaybackRate: true,
            },
        ]);
        expect(harness.savedSettings).toContainEqual({
            lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }],
        });
        expect(isSaveOnlySettings(harness.savedSettings.find((settings) => settings.rememberPlaybackRate)!)).toBe(
            false
        );
    });

    it('does not overwrite newer playback positions when unbinding', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
        });

        harness.driver.discontinuity(0);
        harness.driver.discontinuity(63_000);
        await flushPlaybackSaves();
        harness.setProviderSettings({
            ...harness.settings,
            lastPlaybackPositions: [
                { fileName: 'video.mp4', position: 63_000 },
                { fileName: 'other.mp4', position: 64_000 },
            ],
        });

        const savesBeforeUnbind = harness.savedSettings.length;
        harness.playbackEngine.unbind();
        await flushPlaybackSaves();

        expect(
            harness.savedSettings
                .slice(savesBeforeUnbind)
                .some((settings) => settings.lastPlaybackPositions !== undefined)
        ).toBe(false);
        expect(harness.providerPositions()).toEqual([
            { fileName: 'video.mp4', position: 63_000 },
            { fileName: 'other.mp4', position: 64_000 },
        ]);
    });

    it('preserves a pending resume position when unbinding before resumption', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitleWithLongEnd],
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
            settings: {
                lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }],
            },
        });

        harness.playbackEngine.unbind();
        await flushPlaybackSaves();

        expect(harness.providerPositions()).toEqual([{ fileName: 'video.mp4', position: 63_000 }]);
    });

    it('shows remembered enabled modes when binding', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat]);

        harness.playbackEngine.bind();

        expect(harness.initialPlaybackSettings.at(-1)?.playbackModeTransition).toEqual({
            modes: new Set([PlayMode.repeat]),
            added: new Set([PlayMode.repeat]),
            removed: new Set([PlayMode.normal]),
        });
    });

    it('keeps visible subtitles stable when an unrelated setting changes', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], { timestampMs: 1500 });
        const showingCount = harness.showing.length;

        harness.playbackEngine.settingsChanged({ ...harness.settings, language: 'ja' });

        expect(harness.showing).toHaveLength(showingCount);
    });

    it('publishes a new state when only showing subtitles change', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], { timestampMs: 1500, subtitles: [subtitle] });
        harness.playbackEngine.bind();

        harness.playbackEngine.subtitlesChanged([{ ...subtitle, start: 2000, end: 3000 }], {
            sources: [],
        });

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 1500,
            showingSubtitleIndexes: [],
            paused: false,
        });
    });

    it('publishes changing invisible placeholders as showing membership changes within an overlap group', async () => {
        const firstTrack = { ...subtitle, end: 5000, originalEnd: 5000, track: 0, index: 0 };
        const secondTrack = {
            ...secondSubtitle,
            start: 3000,
            originalStart: 3000,
            end: 4000,
            originalEnd: 4000,
            track: 1,
            index: 1,
        };
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1500,
            subtitles: [firstTrack, secondTrack],
        });

        harness.playbackEngine.bind();

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 1500,
            showingSubtitleIndexes: [0],
            invisibleSubtitleIndexes: [1],
            paused: false,
        });

        await harness.driver.time(3500);

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 3500,
            showingSubtitleIndexes: [0, 1],
            paused: false,
        });

        await harness.driver.time(4500);

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 4500,
            showingSubtitleIndexes: [0],
            invisibleSubtitleIndexes: [1],
            paused: false,
        });
    });

    it('stops rendering layout placeholders when subtitles become hidden', async () => {
        const firstTrack = { ...subtitle, end: 5000, originalEnd: 5000, track: 0, index: 0 };
        const secondTrack = {
            ...secondSubtitle,
            start: 3000,
            originalStart: 3000,
            end: 4000,
            originalEnd: 4000,
            track: 1,
            index: 1,
        };
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1500,
            subtitles: [firstTrack, secondTrack],
            paused: true,
            settings: { subtitleVisibility: SubtitleVisibility.whilePaused },
        });

        harness.playbackEngine.bind();

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 1500,
            showingSubtitleIndexes: [0],
            invisibleSubtitleIndexes: [1],
            paused: true,
        });

        await harness.driver.start();

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 1500,
            showingSubtitleIndexes: [0],
            invisibleSubtitleIndexes: [1],
            hiddenSubtitleIndexes: [0, 1],
            paused: false,
        });
    });

    it('retains a live playback rate across every post-ready settings change', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1500,
            subtitles: [subtitle],
            settings: { rememberPlaybackRate: true },
        });
        harness.playbackEngine.bind();
        harness.playbackEngine.playbackRateChanged(1.7);
        const rateChangeCount = harness.playbackRates.length;

        harness.playbackEngine.settingsChanged({ ...harness.settings, playbackRate: 1, language: 'ja' });

        expect(harness.playbackRates).toHaveLength(rateChangeCount);
        expect(harness.playbackRates.at(-1)).toBe(1.7);
    });

    it('saves keybind playback-rate changes', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1500,
            subtitles: [subtitle],
            settings: { rememberPlaybackRate: true },
        });

        harness.playbackEngine.playbackRateChanged(1.7);

        expect(harness.savedSettings).toContainEqual({ playbackRate: 1.7 });
    });

    it('owns and persists subtitle offset changes', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1500,
            subtitles: [subtitle],
            settings: { rememberSubtitleOffset: true },
        });

        harness.playbackEngine.subtitleOffsetChanged(-7000, { notifyPlayer: true });

        expect(harness.subtitleOffsets).toEqual([0, -7000]);
        expect(harness.savedSettings).toContainEqual({ lastSubtitleOffset: -7000 });
    });

    it('does not rebuild the plan when the duration is unchanged', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal]);
        harness.driver.durationMsReads = 0;

        harness.playbackEngine.durationChanged(6000);
        expect(harness.driver.durationMsReads).toBe(0);

        harness.setDuration(7000);
        harness.playbackEngine.durationChanged(7000);
        expect(harness.driver.durationMsReads).toBe(1);
    });

    it('reconciles persistent state through a user discontinuity', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal]);
        harness.playbackEngine.bind();

        harness.driver.discontinuity(1500);

        expect(harness.showing.at(-1)).toEqual([subtitle]);
    });

    it('publishes the paused timestamp and showing indexes as one state', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1500,
            subtitles: [subtitle],
            paused: true,
        });
        harness.playbackEngine.bind();

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 1500,
            showingSubtitleIndexes: [0],
            paused: true,
        });
    });

    it('publishes state for a non-standard seek callback', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], { timestampMs: 1500, subtitles: [subtitle] });
        harness.playbackEngine.bind();

        harness.playbackEngine.seeked(2500);

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 2500,
            showingSubtitleIndexes: [],
            paused: false,
        });
    });

    it('publishes the corrected subtitle state after an auto-pause boundary', async () => {
        const firstSubtitle = { ...subtitle, start: 0, end: 1000, originalStart: 0, originalEnd: 1000 };
        const nextSubtitle = {
            ...subtitle,
            start: 1100,
            end: 2000,
            originalStart: 1100,
            originalEnd: 2000,
            index: 1,
        };
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 500,
            subtitles: [firstSubtitle, nextSubtitle],
        });

        await harness.driver.time(1200);

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 999,
            showingSubtitleIndexes: [0],
            paused: true,
        });
    });

    it('does not publish transient post-boundary state when pause is reported during auto-pause correction', async () => {
        const firstSubtitle = { ...subtitle, start: 0, end: 1000, originalStart: 0, originalEnd: 1000 };
        const nextSubtitle = {
            ...subtitle,
            start: 1100,
            end: 2000,
            originalStart: 1100,
            originalEnd: 2000,
            index: 1,
        };
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 500,
            subtitles: [firstSubtitle, nextSubtitle],
            notifyPauseSynchronously: true,
        });
        harness.playbackStates.length = 0;

        await harness.driver.time(1200);

        expect(harness.playbackStates).toEqual([
            {
                timestampMs: 999,
                showingSubtitleIndexes: [0],
                paused: true,
            },
        ]);
    });

    it('reconciles a pause that arrives during an unrelated in-flight update', async () => {
        let resolveSeek!: () => void;
        const seekFinished = new Promise<void>((resolve) => {
            resolveSeek = resolve;
        });
        const harness = await makePlaybackEngine([PlayMode.condensed, PlayMode.fastForward], {
            timestampMs: 1500,
            subtitles: [subtitle, secondSubtitle],
            seek: async () => seekFinished,
        });
        harness.playbackEngine.bind();
        harness.playbackStates.length = 0;

        const update = harness.driver.time(2000);
        harness.driver.timestampMs = 4500;
        harness.driver.isPaused = true;
        harness.driver.callbacks.onPlaybackPaused();
        expect(harness.playbackStates).toEqual([]);

        resolveSeek();
        await update;

        expect(harness.playbackRates.at(-1)).toBe(1);
        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 4500,
            showingSubtitleIndexes: [1],
            paused: true,
        });
    });

    it('does not publish an intermediate state when the plan changes during an in-flight update', async () => {
        let resolveSeek!: () => void;
        const seekFinished = new Promise<void>((resolve) => {
            resolveSeek = resolve;
        });
        const harness = await makePlaybackEngine([PlayMode.condensed, PlayMode.fastForward], {
            timestampMs: 1500,
            subtitles: [subtitle, secondSubtitle],
            seek: async () => seekFinished,
        });
        harness.playbackEngine.bind();
        harness.playbackStates.length = 0;

        const update = harness.driver.time(2000);
        harness.playbackEngine.togglePlaybackMode(PlayMode.normal);
        expect(harness.playbackStates).toEqual([]);

        resolveSeek();
        await update;

        expect(harness.playbackRates.at(-1)).toBe(1);
        expect(harness.playbackStates).toEqual([
            {
                timestampMs: 2000,
                showingSubtitleIndexes: [],
                paused: false,
            },
        ]);
    });

    it('preserves internal repeat state when its discontinuity arrives', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat], { timestampMs: 1500 });
        harness.playbackEngine.bind();

        await harness.driver.time(1999);
        harness.driver.discontinuity(1000);
        await harness.driver.time(1999);

        expect(harness.seeks).toEqual([1000, 1000]);
    });

    it('resumes through the adapter after a condensed seek', async () => {
        const harness = await makePlaybackEngine([PlayMode.condensed], {
            timestampMs: 1500,
            subtitles: [subtitle, secondSubtitle],
        });
        harness.playbackEngine.bind();

        await harness.driver.time(2000);

        expect(harness.seeks).toEqual([3999]);
        expect(harness.plays).toEqual([3999]);
    });

    it('rebuilds playback boundaries from the subtitles provided by the media owner', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 500,
            subtitles: [subtitle],
            settings: { autoPausePreference: AutoPausePreference.atStart },
        });

        harness.playbackEngine.subtitlesChanged([{ ...subtitle, start: 2000, end: 3000 }], {
            sources: [],
        });
        await harness.driver.time(1500);
        expect(harness.pauses).toEqual([]);

        await harness.driver.time(2000);
        expect(harness.pauses).toEqual([2000]);
    });

    it('uses timing-driver time and engine correction tolerance for auto-pause seeks', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], { timestampMs: 1500 });

        await harness.driver.time(2100);

        expect(harness.pauses).toEqual([2100]);
        expect(harness.seeks).toEqual([1999]);
    });

    it('auto-pauses without correcting the timestamp when correction is disabled', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 1500,
            subtitles: [subtitle],
            autoPauseCorrectionDisabled: true,
        });

        await harness.driver.time(2100);

        expect(harness.pauses).toEqual([2100]);
        expect(harness.seeks).toEqual([]);
        expect(harness.driver.expectedInternalSeekCalls).toBe(0);
        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 2100,
            showingSubtitleIndexes: [0],
            paused: true,
        });

        await harness.driver.start();

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 2100,
            showingSubtitleIndexes: [],
            paused: false,
        });
    });

    it('preserves layout placeholders from the auto-pause timestamp when correction is disabled', async () => {
        const first = { ...subtitle, index: 0 };
        const connecting = {
            ...subtitle,
            start: 1500,
            originalStart: 1500,
            end: 2500,
            originalEnd: 2500,
            track: 1,
            index: 1,
        };
        const expired = {
            ...subtitle,
            start: 1600,
            originalStart: 1600,
            end: 1800,
            originalEnd: 1800,
            track: 2,
            index: 2,
        };
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 1500,
            subtitles: [first, connecting, expired],
            autoPauseCorrectionDisabled: true,
        });

        await harness.driver.time(3100);

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 3100,
            showingSubtitleIndexes: [0, 1],
            invisibleSubtitleIndexes: [2],
            paused: true,
        });
    });

    it('releases the automatic-pause subtitle snapshot on a user seek', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 1500,
            subtitles: [subtitle],
            autoPauseCorrectionDisabled: true,
        });

        await harness.driver.time(2100);
        harness.playbackEngine.seeked(3000);

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 3000,
            showingSubtitleIndexes: [],
            paused: true,
        });
    });

    it('publishes the released automatic-pause subtitle snapshot when a user seek is canceled', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 1500,
            subtitles: [subtitle],
            autoPauseCorrectionDisabled: true,
        });

        await harness.driver.time(2100);
        harness.playbackEngine.seekStarted();
        harness.playbackEngine.seekCanceled();

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 2100,
            showingSubtitleIndexes: [],
            paused: true,
        });
    });

    it('releases the automatic-pause subtitle snapshot when subtitles are replaced', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 1500,
            subtitles: [subtitle],
            autoPauseCorrectionDisabled: true,
        });

        await harness.driver.time(2100);
        harness.playbackEngine.subtitlesChanged([secondSubtitle], { sources: [] });

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 2100,
            showingSubtitleIndexes: [],
            paused: true,
        });
    });

    it.each([false, true])(
        'preserves the auto-pause boundary when annotations change the plan: %s',
        async (changePlan) => {
            const config = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks[0].dictionaryPlaybackConfig));
            config.autoPause.onStatuses[1].enabled = true;
            const annotated: IndexedSubtitleModel = {
                ...subtitle,
                text: 'word',
                tokenization: { tokens: [{ pos: [0, 4], states: [], status: 1, readings: [] }] },
            };
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                timestampMs: 1500,
                subtitles: [annotated],
                autoPauseCorrectionDisabled: true,
                settings: {
                    dictionaryTracks: [
                        { ...defaultSettings.dictionaryTracks[0], dictionaryPlaybackConfig: config },
                        ...defaultSettings.dictionaryTracks.slice(1),
                    ],
                },
            });
            await harness.driver.time(2100);
            expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([0]);

            const updated: IndexedSubtitleModel = {
                ...annotated,
                tokenization: { tokens: [{ pos: [0, 4], states: [], status: changePlan ? 5 : 1, readings: [] }] },
            };
            harness.playbackEngine.subtitlesChanged([updated], { sources: [], timingChanged: false });
            await harness.driver.time(2100);

            expect(harness.playbackStates.at(-1)).toEqual({
                timestampMs: 2100,
                showingSubtitleIndexes: [0],
                paused: true,
            });
            harness.driver.isPaused = false;
            await harness.driver.callbacks.onPlaybackStarted();
            expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([]);
            harness.playbackEngine.unbind();
        }
    );

    it.each([false, true])(
        'preserves a queued repeat when later annotations change the plan (adaptive repeat: %s)',
        async (adaptiveRepeat) => {
            const config = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks[0].dictionaryPlaybackConfig));
            config.autoPause.onStatuses[1].enabled = true;
            config.repeat.onStatuses[1].enabled = adaptiveRepeat;
            const annotated: IndexedSubtitleModel = {
                ...subtitle,
                tokenization: { tokens: [{ pos: [0, 8], states: [], status: 1, readings: [] }] },
            };
            const later: IndexedSubtitleModel = {
                ...secondSubtitle,
                tokenization: { tokens: [{ pos: [0, 8], states: [], status: 5, readings: [] }] },
            };
            const harness = await makePlaybackEngine([PlayMode.autoPause, PlayMode.repeat], {
                timestampMs: 1500,
                subtitles: [annotated, later],
                settings: {
                    autoPausePreference: AutoPausePreference.atStartAndEnd,
                    repeatCountPreference: 1,
                    dictionaryTracks: [
                        { ...defaultSettings.dictionaryTracks[0], dictionaryPlaybackConfig: config },
                        ...defaultSettings.dictionaryTracks.slice(1),
                    ],
                },
            });

            await harness.driver.time(1999);
            expect(harness.driver.isPaused).toBe(true);
            // The extension updates annotations while retaining subtitle object references.
            later.tokenization!.tokens[0].status = 1;
            harness.playbackEngine.subtitlesChanged([annotated, later], {
                sources: [],
                timingChanged: false,
            });
            await harness.driver.start();

            expect(harness.seeks).toEqual([1000]);
            harness.driver.discontinuity(1000);
            await harness.driver.time(1000);
            expect(harness.pauses).toHaveLength(1);
            await harness.driver.time(1999);
            await harness.driver.start();
            expect(harness.seeks).toEqual([1000]);
            harness.playbackEngine.unbind();
        }
    );

    it('publishes the released automatic-pause subtitle snapshot for an equivalent subtitle replacement', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 1500,
            subtitles: [subtitle],
            autoPauseCorrectionDisabled: true,
        });

        await harness.driver.time(2100);
        harness.playbackEngine.subtitlesChanged([{ ...subtitle }], { sources: [] });

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 2100,
            showingSubtitleIndexes: [],
            paused: true,
        });
    });

    it('preserves an empty subtitle snapshot from the intended automatic-pause timestamp', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 1500,
            subtitles: [subtitle, secondSubtitle],
            autoPauseCorrectionDisabled: true,
            settings: { subtitleTriggerEndOffset: 500 },
        });

        await harness.driver.time(4100);

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 4100,
            showingSubtitleIndexes: [],
            paused: true,
        });
    });

    it('releases the automatic-pause subtitle snapshot when subtitle visibility changes', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 1500,
            subtitles: [subtitle],
            autoPauseCorrectionDisabled: true,
        });

        await harness.driver.time(2100);
        harness.playbackEngine.toggleSubtitleVisibility();

        expect(harness.playbackStates.at(-1)).toEqual({
            timestampMs: 2100,
            showingSubtitleIndexes: [],
            paused: true,
        });
    });

    it('clears the internal marker when a seek fails', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat], {
            timestampMs: 1500,
            subtitles: [subtitle],
            seek: async () => {
                throw new Error('seek failed');
            },
        });

        await expect(harness.driver.time(2100)).rejects.toThrow('seek failed');

        expect(harness.driver.expectedInternalSeekCalls).toBe(1);
        expect(harness.driver.cancelExpectedInternalSeekCalls).toBe(1);
    });

    it('cancels an internal seek that never reports completion', async () => {
        vi.useFakeTimers();
        const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const harness = await makePlaybackEngine([PlayMode.repeat], { timestampMs: 1500 });
            harness.driver.internalSeekCompletionPromise = new Promise(() => {});

            const update = harness.driver.time(2100);
            await vi.advanceTimersByTimeAsync(10_000);
            await update;

            expect(harness.driver.cancelExpectedInternalSeekCalls).toBe(1);
            expect(warning).toHaveBeenCalledWith(
                expect.stringContaining('[asbplayer][playback/seek]'),
                'Internal seek did not complete before the watchdog timeout',
                expect.objectContaining({ targetTimestampMs: 1000, timeoutMs: 10_000 })
            );
        } finally {
            warning.mockRestore();
            vi.useRealTimers();
        }
    });

    it('does not persist the target of a cancelled internal seek', async () => {
        const seekTargets: number[] = [];
        const subtitleAtOneMinute = {
            ...subtitle,
            start: 61_000,
            end: 62_000,
            originalStart: 61_000,
            originalEnd: 62_000,
        };
        const harness = await makePlaybackEngine([PlayMode.repeat], {
            timestampMs: 61_500,
            subtitles: [subtitleAtOneMinute],
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
            seek: async (targetTimestampMs) => {
                seekTargets.push(targetTimestampMs);
            },
        });
        harness.driver.internalSeekCompletion = 'cancelled';

        await harness.driver.time(61_999);

        expect(seekTargets).toEqual([61_000]);
        expect(harness.savedSettings).toEqual([]);
    });

    it('does not produce non-finite seeks when duration is unavailable', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause], {
            timestampMs: 1500,
            subtitles: [subtitle],
            durationMs: Number.NaN,
        });
        harness.playbackEngine.bind();

        await harness.driver.time(2100);

        expect(harness.seeks).toEqual([1999]);
    });

    it('restores engine-owned remembered modes when settings enable mode remembering', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settings: {
                rememberPlaybackModes: false,
                lastPlaybackModes: [PlayMode.repeat],
            },
        });
        harness.playbackEngine.settingsChanged({
            ...harness.settings,
            rememberPlaybackModes: true,
            lastPlaybackModes: [PlayMode.normal],
        });

        expect(harness.modeChanges.at(-1)).toEqual({
            modes: new Set([PlayMode.repeat]),
            added: new Set([PlayMode.repeat]),
            removed: new Set([PlayMode.normal]),
        });
        expect(harness.savedSettings).toEqual([]);
    });

    it('defers remembered modes until binding when settings change before subtitles load', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [],
            settings: {
                rememberPlaybackModes: false,
                lastPlaybackModes: [PlayMode.repeat],
            },
        });

        harness.playbackEngine.settingsChanged({
            ...harness.settings,
            rememberPlaybackModes: true,
            lastPlaybackModes: [PlayMode.repeat],
        });

        expect(harness.modeChanges).toEqual([]);
        expect(harness.initialPlaybackSettings.at(-1)?.playbackModeTransition.modes).toEqual(
            new Set([PlayMode.normal])
        );

        harness.playbackEngine.subtitlesChanged([subtitle], { sources: [] });

        expect(harness.initialPlaybackSettings.at(-1)?.playbackModeTransition).toEqual({
            modes: new Set([PlayMode.repeat]),
            added: new Set([PlayMode.repeat]),
            removed: new Set([PlayMode.normal]),
        });
    });

    it('does not persist automatic mode resets while remembering is disabled', async () => {
        const resetHarness = await makePlaybackEngine([PlayMode.repeat]);
        resetHarness.playbackEngine.settingsChanged({ ...resetHarness.settings, rememberPlaybackModes: false });
        resetHarness.playbackEngine.subtitlesChanged([], { sources: [] });

        expect(resetHarness.savedSettings).toEqual([]);

        const unloadingHarness = await makePlaybackEngine([PlayMode.normal]);
        unloadingHarness.playbackEngine.togglePlaybackMode(PlayMode.repeat);
        unloadingHarness.playbackEngine.subtitlesChanged([], { sources: [] });

        expect(unloadingHarness.savedSettings).toContainEqual({ lastPlaybackModes: [PlayMode.repeat] });

        const suppressedHarness = await makePlaybackEngine([PlayMode.repeat]);
        suppressedHarness.playbackEngine.playbackModesSuppressedChanged(true);

        expect(suppressedHarness.savedSettings).toEqual([]);

        suppressedHarness.playbackEngine.togglePlaybackMode(PlayMode.normal);
        expect(suppressedHarness.modeChanges.at(-1)?.modes).toEqual(new Set([PlayMode.normal]));
    });

    it('restores remembered playback modes when subtitles are loaded again', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat]);

        harness.playbackEngine.subtitlesChanged([], { sources: [] });
        harness.playbackEngine.subtitlesChanged([subtitle], { sources: [] });

        expect(harness.initialPlaybackSettings.at(-1)?.playbackModeTransition.modes).toEqual(
            new Set([PlayMode.repeat])
        );
        expect(harness.driver.bound).toBe(true);
    });

    it('initializes the media rate as part of binding', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal]);
        const setPlaybackRate = vi.fn();
        const rebound = new PlaybackEngine({
            settingsProvider: {
                getAll: async () => harness.settings,
                getSingle: async () => harness.settings.lastPlaybackPositions,
                activeProfile: async () => undefined,
            } as unknown as SettingsProvider,
            appIntegration: true,
            autoPauseCorrectionDisabled: false,
            guardBackgroundPlayback: false,
            subtitles: [subtitle],
            sources: [],
            playbackModesDisabled: false,
            playbackModesSuppressed: false,
            playbackPositionKeys: [],
            timingDriver: new FakeTimingDriver(),
            callbacks: {
                selectToken: () => false,
                clearAutoPauseTokenSelection: () => {},
                pause: () => {},
                play: async () => {},
                seek: async () => {},
                setMuted: () => {},
                setPlaybackRate,
                setSubtitleOffset: () => {},
                playbackStateChanged: () => {},
                playbackPositionChanged: () => {},
                saveSettings: () => {},
                recipeChanged: () => {},
                settingChangeBlocked: () => {},
                playbackModesChanged: () => {},
                initialPlaybackSettingsChanged: () => {},
                onError: () => {},
            },
        });

        expect(setPlaybackRate).not.toHaveBeenCalled();
        setPlaybackRate.mockClear();
        await flushPlaybackInitialization();
        rebound.bind();
        expect(setPlaybackRate).toHaveBeenCalledWith(harness.settings.playbackRate);
    });

    it('reinitializes the media rate when rebinding an unchanged plan', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal]);

        harness.playbackEngine.unbind();
        harness.driver.playbackRateValue = 0.5;

        harness.playbackEngine.bind();

        expect(harness.driver.playbackRateValue).toBe(harness.settings.playbackRate);
    });

    it('forces 1x playback rate while modes are suppressed and restores normal, fast-forward, and recipe rates cleanly', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1500,
            subtitles: [subtitle],
            settings: { playbackRate: 1.5, rememberPlaybackRate: true, playbackRateNotificationEnabled: true },
        });
        harness.playbackEngine.bind();
        await flushPlaybackInitialization();
        expect(harness.driver.playbackRateValue).toBe(1.5);

        harness.playbackEngine.playbackModesSuppressedChanged(true);
        expect(harness.driver.playbackRateValue).toBe(1);

        // Rate-change observations and adjustments during suppression must not overwrite or notify.
        expect(harness.playbackEngine.playbackRateChanged(1)).toBeUndefined();
        expect(harness.playbackEngine.adjustPlaybackRate(0.2)).toBeUndefined();
        expect(harness.savedSettings).toEqual([]);

        harness.playbackEngine.playbackModesSuppressedChanged(false);
        expect(harness.driver.playbackRateValue).toBe(1.5);
        expect(harness.playbackEngine.playbackRateChanged(1.5)).toMatchObject({ notify: false, playbackRate: 1.5 });
        expect(harness.savedSettings).toEqual([]);

        // Active recipe rate is also temporarily forced to 1x during suppression and restored afterward without blocking.
        const lockedRecipe = {
            name: 'Locked',
            playbackModes: [PlayMode.normal],
            settings: { playbackRate: 0.8 },
        };
        harness.playbackEngine.settingsChanged({ ...harness.settings, recipes: [lockedRecipe], activeRecipeId: 0 });
        expect(harness.driver.playbackRateValue).toBe(0.8);

        harness.playbackEngine.playbackModesSuppressedChanged(true);
        expect(harness.driver.playbackRateValue).toBe(1);
        expect(harness.playbackEngine.playbackRateChanged(1)).toBeUndefined();
        // Speed hotkeys during suppression with an active recipe must be ignored silently, not flagged as recipe-blocked.
        expect(harness.playbackEngine.adjustPlaybackRate(0.2)).toBeUndefined();
        expect(harness.blockedSettings).toEqual([]);
        // External rate mutations during suppression must be snapped back to 1x.
        harness.driver.playbackRateValue = 1.75;
        expect(harness.playbackEngine.playbackRateChanged(1.75)).toBeUndefined();
        expect(harness.driver.playbackRateValue).toBe(1);
        expect(harness.blockedSettings).toEqual([]);

        harness.playbackEngine.playbackModesSuppressedChanged(false);
        expect(harness.driver.playbackRateValue).toBe(0.8);
        expect(harness.blockedSettings).toEqual([]);
        expect(harness.savedSettings).toEqual([]);
        harness.playbackEngine.unbind();
    });

    it('updates and remembers the normal plan rate while fast-forward is enabled but inactive', async () => {
        const harness = await makePlaybackEngine([PlayMode.fastForward], {
            timestampMs: 1500,
            subtitles: [subtitle],
            settings: { rememberPlaybackRate: true },
        });
        harness.playbackEngine.bind();

        expect(harness.playbackEngine.adjustPlaybackRate(0.4)!.playbackRate).toBe(1.4);

        expect(harness.playbackRates.at(-1)).toBe(1.4);
        expect(harness.savedSettings).toContainEqual({ playbackRate: 1.4 });
        expect(harness.savedSettings).not.toContainEqual({ fastForwardModePlaybackRate: 1.4 });
    });

    it('only requests a notification when a playback rate setting changes', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal]);

        expect(harness.playbackEngine.adjustPlaybackRate(0.4)!.notify).toBe(true);
        expect(harness.playbackEngine.adjustPlaybackRate(0)!.notify).toBe(false);
    });

    it('rounds playback rates to thousandths and clamps them below the minimum', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settings: { rememberPlaybackRate: true },
        });
        harness.playbackEngine.bind();

        expect(harness.playbackEngine.playbackRateChanged(1.23456)!.playbackRate).toBe(1.235);
        expect(harness.playbackEngine.adjustPlaybackRate(-2)!.playbackRate).toBe(0.0625);
        expect(harness.playbackEngine.playbackRateChanged(6.789)!.playbackRate).toBe(6.789);
        expect(harness.playbackRates.slice(-3)).toEqual([1.235, 0.0625, 6.789]);
        expect(harness.savedSettings.slice(-3)).toEqual([
            { playbackRate: 1.235 },
            { playbackRate: 0.0625 },
            { playbackRate: 6.789 },
        ]);
    });

    it.each([PlayMode.normal, PlayMode.fastForward])(
        'caps playback rate changes and adjustments in mode %s',
        async (mode) => {
            const harness = await makePlaybackEngine([mode], {
                timestampMs: 2500,
                settings: { rememberPlaybackRate: true },
            });
            try {
                expect(harness.playbackEngine.playbackRateChanged(20)!.playbackRate).toBe(16);
                expect(harness.driver.playbackRateValue).toBe(16);
                expect(harness.savedSettings.at(-1)).toEqual(
                    mode === PlayMode.fastForward ? { fastForwardModePlaybackRate: 16 } : { playbackRate: 16 }
                );
                expect(harness.playbackEngine.adjustPlaybackRate(1)!.playbackRate).toBe(16);
                expect(harness.playbackEngine.adjustPlaybackRate(-1)!.playbackRate).toBe(15);
                expect(harness.playbackEngine.adjustPlaybackRate(2)!.playbackRate).toBe(16);
                expect(harness.playbackRates.every((rate) => rate <= 16)).toBe(true);
            } finally {
                harness.playbackEngine.unbind();
            }
        }
    );

    it('updates and remembers the active fast-forward rate when remembering is enabled', async () => {
        const harness = await makePlaybackEngine([PlayMode.fastForward], {
            timestampMs: 2500,
            subtitles: [subtitle],
            settings: { rememberPlaybackRate: true },
        });
        harness.playbackEngine.bind();

        expect(harness.playbackEngine.adjustPlaybackRate(1)!.playbackRate).toBe(3);

        expect(harness.playbackRates.at(-1)).toBe(3);
        expect(harness.savedSettings).toContainEqual({ fastForwardModePlaybackRate: 3 });
        expect(harness.savedSettings).not.toContainEqual({ playbackRate: 3 });
    });

    it('updates the active fast-forward rate when the applied media rate is stale', async () => {
        const harness = await makePlaybackEngine([PlayMode.fastForward], {
            timestampMs: 0,
            subtitles: [subtitle],
            settings: { rememberPlaybackRate: true },
        });
        harness.playbackEngine.bind();
        harness.driver.timestampMs = 2500;

        expect(harness.playbackEngine.adjustPlaybackRate(1)!.playbackRate).toBe(3);

        expect(harness.playbackRates.at(-1)).toBe(3);
        expect(harness.savedSettings).toContainEqual({ fastForwardModePlaybackRate: 3 });
        expect(harness.savedSettings).not.toContainEqual({ playbackRate: 3 });
    });

    it('keeps assigning custom native rate changes to fast-forward', async () => {
        const harness = await makePlaybackEngine([PlayMode.fastForward], {
            timestampMs: 2500,
            subtitles: [subtitle],
            settings: { rememberPlaybackRate: true },
        });
        harness.playbackEngine.bind();

        harness.playbackEngine.playbackRateChanged(3.1);
        harness.playbackEngine.playbackRateChanged(3.2);

        expect(harness.savedSettings).toEqual([
            { fastForwardModePlaybackRate: 3.1 },
            { fastForwardModePlaybackRate: 3.2 },
        ]);
    });

    it('does not remember the active fast-forward rate when remembering is disabled', async () => {
        const harness = await makePlaybackEngine([PlayMode.fastForward], {
            timestampMs: 2500,
            subtitles: [subtitle],
            settings: { rememberPlaybackRate: false },
        });
        harness.playbackEngine.bind();

        expect(harness.playbackEngine.adjustPlaybackRate(1)!.playbackRate).toBe(3);

        expect(harness.savedSettings).not.toContainEqual({ fastForwardModePlaybackRate: 3 });
    });

    it('does not persist changed playback rates when unbinding with remembering disabled', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            settings: { rememberPlaybackRate: false },
        });
        harness.playbackEngine.bind();

        harness.playbackEngine.playbackRateChanged(1.7);
        harness.playbackEngine.unbind();

        expect(harness.savedSettings.at(-1)).not.toHaveProperty('playbackRate');
        expect(harness.savedSettings.at(-1)).not.toHaveProperty('fastForwardModePlaybackRate');
    });

    it('always saves the current position, even when remembering is disabled', async () => {
        vi.useFakeTimers();
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1_000,
            subtitles: [subtitleWithLongEnd],
            playbackPositionKeys: ['first.srt', 'second.srt'],
        });

        harness.playbackEngine.bind();
        await harness.driver.time(61_000);
        vi.advanceTimersByTime(10_000);
        await flushPlaybackSaves();

        expect(harness.savedSettings).toContainEqual({
            lastPlaybackPositions: [
                { fileName: 'first.srt', position: 61_000 },
                { fileName: 'second.srt', position: 61_000 },
            ],
        });
        vi.useRealTimers();
    });

    it('saves on the ten-second interval when the current time changed', async () => {
        vi.useFakeTimers();
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitleWithLongEnd],
            playbackPositionKeys: ['video.mp4'],
        });

        harness.playbackEngine.bind();
        await harness.driver.time(61_000);
        vi.advanceTimersByTime(9_999);
        expect(harness.savedSettings).toHaveLength(0);

        await harness.driver.time(69_000);
        vi.advanceTimersByTime(1);
        await flushPlaybackSaves();
        expect(harness.savedSettings.at(-1)).toEqual({
            lastPlaybackPositions: [{ fileName: 'video.mp4', position: 69_000 }],
        });
        vi.useRealTimers();
    });

    it('offers a remembered position for explicit resumption', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1_000,
            subtitles: [subtitleWithLongEnd],
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
            settings: {
                lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }],
            },
        });

        harness.playbackEngine.bind();
        await Promise.resolve();
        expect(harness.seeks).toEqual([]);
        expect(harness.playbackPositionChanges).toEqual([63_000]);

        await harness.playbackEngine.resumePlaybackPosition();
        expect(harness.seeks).toEqual([1_000]);
        expect(harness.plays).toHaveLength(1);
        expect(harness.playbackPositionChanges).toEqual([63_000, undefined]);

        expect(harness.playbackPositionChanges).toEqual([63_000, undefined]);
    });

    it('uses the maximum subtitle end when restoring a remembered position', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1_000,
            subtitles: [subtitle, subtitleWithLongEnd],
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
            settings: {
                lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }],
            },
        });

        harness.playbackEngine.bind();

        expect(harness.playbackPositionChanges).toEqual([63_000]);
        expect(harness.savedSettings).toEqual([]);
    });

    it('recalculates the maximum subtitle end when subtitles change', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1_000,
            subtitles: [],
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
            settings: {
                lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }],
            },
        });

        harness.playbackEngine.subtitlesChanged([subtitle, subtitleWithLongEnd], { sources: [] });

        expect(harness.playbackPositionChanges).toEqual([63_000]);
        expect(harness.savedSettings).toEqual([]);
    });

    it('does not resume a remembered position when playback starts normally', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1_000,
            subtitles: [subtitleWithLongEnd],
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
            settings: {
                lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }],
            },
        });

        harness.playbackEngine.bind();
        await Promise.resolve();
        await harness.driver.start();

        expect(harness.seeks).toEqual([]);
        expect(harness.playbackPositionChanges).toEqual([63_000]);
    });

    it('offers the lowest position across all restore keys only once per key set', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1_000,
            subtitles: [subtitleWithLongEnd],
            durationMs: 70_000,
            settings: {
                lastPlaybackPositions: [
                    { fileName: 'second.srt', position: 68_000 },
                    { fileName: 'first.srt', position: 63_000 },
                ],
            },
        });

        harness.playbackEngine.bind();
        harness.playbackEngine.playbackPositionKeysChanged(['first.srt', 'second.srt'], { isNewSource: true });
        expect(harness.playbackPositionChanges).toEqual([63_000]);
    });

    it('keeps a remembered position beyond the received prefix of an incomplete subtitle source', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [],
            bind: false,
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
            settings: { lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }] },
        });
        harness.playbackEngine.subtitlesChanged([subtitle], {
            sources: [{ track: 0, loadId: 'stream', name: 'stream.ass', status: 'loading' }],
        });
        harness.playbackEngine.bind();
        await flushPlaybackSaves();
        expect(harness.savedSettings).toEqual([]);
        expect(harness.playbackPositionChanges).toEqual([63_000]);
        harness.playbackEngine.unbind();
    });

    it.each(['later cue', 'completion', 'failure'] as const)(
        'settles a requested progressive resume on %s',
        async (event) => {
            const harness = await makePlaybackEngine([PlayMode.normal], {
                timestampMs: 0,
                paused: true,
                subtitles: [],
                durationMs: 90_000,
                playbackPositionKeys: ['video.mp4'],
                settings: { lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }] },
            });
            harness.playbackEngine.subtitlesChanged([subtitle], {
                sources: [{ track: 0, loadId: 'stream', name: 'stream.ass', status: 'loading' }],
            });
            await harness.playbackEngine.resumePlaybackPosition();
            expect(harness.seeks).toEqual([]);
            expect(harness.plays).toEqual([]);

            // Merely reaching a cue containing the position does not establish coverage beyond it.
            const coveringCue = { ...subtitle, start: 62_000, end: 64_000, index: 1 };
            harness.playbackEngine.subtitlesChanged([subtitle, coveringCue], {
                sources: [{ track: 0, loadId: 'stream', name: 'stream.ass', status: 'loading' }],
            });
            await flushPlaybackSaves();
            expect(harness.seeks).toEqual([]);

            const laterCue = { ...subtitle, start: 65_000, end: 66_000, index: 2 };
            harness.playbackEngine.subtitlesChanged(
                event === 'later cue' ? [subtitle, coveringCue, laterCue] : [subtitle, coveringCue],
                {
                    sources: [
                        {
                            track: 0,
                            loadId: 'stream',
                            name: 'stream.ass',
                            status: event === 'failure' ? 'failed' : event === 'completion' ? 'complete' : 'loading',
                        },
                    ],
                }
            );
            await flushPlaybackSaves();
            expect(harness.seeks).toEqual(event === 'failure' ? [] : [coveringCue.start]);
            expect(harness.plays).toHaveLength(event === 'failure' ? 0 : 1);
            harness.playbackEngine.unbind();
        }
    );

    it.each([true, false])(
        'resumes after a partial failure only when surviving subtitles reach the position (%s)',
        async (coversPosition) => {
            const harness = await makePlaybackEngine([PlayMode.normal], {
                timestampMs: 0,
                paused: true,
                subtitles: [],
                bind: false,
                durationMs: 90_000,
                playbackPositionKeys: ['video.mp4'],
                settings: { lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }] },
            });
            const surviving = { track: 0, loadId: 'embedded', name: 'embedded.srt', status: 'loading' as const };
            const failing = { track: 1, loadId: 'external', name: 'external.srt', status: 'loading' as const };
            const failedCue = { ...subtitle, track: 1, start: 61_000, end: 68_000, index: 1 };
            harness.playbackEngine.subtitlesChanged([subtitle, failedCue], { sources: [surviving, failing] });
            harness.playbackEngine.bind();
            await harness.playbackEngine.resumePlaybackPosition();
            expect(harness.seeks).toEqual([]);

            const failed = { ...failing, status: 'failed' as const };
            harness.playbackEngine.subtitlesChanged([subtitle, failedCue], { sources: [surviving, failed] });
            expect(harness.playbackPositionChanges).toEqual([63_000]);
            expect(harness.seeks).toEqual([]);

            const survivingCue = { ...subtitle, start: 62_000, end: coversPosition ? 64_000 : 62_500, index: 2 };
            harness.playbackEngine.subtitlesChanged([subtitle, failedCue, survivingCue], {
                sources: [{ ...surviving, status: 'complete' }, failed],
            });
            await flushPlaybackSaves();
            expect(harness.playbackPositionChanges).toEqual([63_000, undefined]);
            expect(harness.seeks).toEqual(coversPosition ? [survivingCue.start] : []);
            expect(harness.plays).toHaveLength(coversPosition ? 1 : 0);
            harness.playbackEngine.unbind();
        }
    );

    it.each(['coverage', 'clear', 'failure', 'unbind', 'replacement'] as const)(
        'preserves a resume across an empty loading prefix and handles %s',
        async (event) => {
            const harness = await makePlaybackEngine([PlayMode.normal], {
                timestampMs: 0,
                paused: true,
                subtitles: [],
                durationMs: 90_000,
                playbackPositionKeys: ['video.mp4'],
                settings: { lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }] },
            });
            const source = { track: 0, loadId: 'stream', name: 'stream.ass', status: 'loading' as const };
            harness.playbackEngine.subtitlesChanged([subtitle], { sources: [source] });
            await harness.playbackEngine.resumePlaybackPosition();
            harness.playbackEngine.subtitlesChanged([], { sources: [{ ...source, loadId: 'reparsed' }] });
            expect(harness.seeks).toEqual([]);

            if (event === 'clear') {
                harness.playbackEngine.subtitlesChanged([], { sources: [] });
            } else if (event === 'failure') {
                harness.playbackEngine.subtitlesChanged([], { sources: [{ ...source, status: 'failed' }] });
            } else if (event === 'unbind') {
                harness.playbackEngine.unbind();
            } else if (event === 'replacement') {
                harness.playbackEngine.playbackPositionKeysChanged(['other.mp4'], { isNewSource: true });
            }

            harness.playbackEngine.subtitlesChanged([{ ...subtitle, start: 65_000, end: 66_000 }], {
                sources: [{ ...source, loadId: 'reparsed' }],
            });
            await flushPlaybackSaves();
            const shouldResume = event === 'coverage' || event === 'clear';
            expect(harness.seeks).toEqual(shouldResume ? [63_000] : []);
            expect(harness.plays).toHaveLength(shouldResume ? 1 : 0);
            harness.playbackEngine.unbind();
        }
    );

    it.each(['complete', 'loading'] as const)(
        'waits for every loading track before resuming with a %s companion track',
        async (companionStatus) => {
            const harness = await makePlaybackEngine([PlayMode.normal], {
                timestampMs: 0,
                paused: true,
                subtitles: [],
                durationMs: 90_000,
                playbackPositionKeys: ['video.mp4'],
                settings: { lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }] },
            });
            const sources = [
                { track: 0, loadId: 'primary', name: 'primary.ass', status: 'loading' as const },
                { track: 1, loadId: 'companion', name: 'companion.ass', status: companionStatus },
            ];
            const primaryCue = { ...subtitle, start: 62_000, end: 64_000, index: 0 };
            const companionCue = { ...subtitle, track: 1, start: 80_000, end: 81_000, index: 1 };
            harness.playbackEngine.subtitlesChanged([primaryCue, companionCue], { sources });
            await harness.playbackEngine.resumePlaybackPosition();
            expect(harness.seeks).toEqual([]);
            expect(harness.plays).toEqual([]);

            const laterPrimaryCue = { ...subtitle, start: 65_000, end: 66_000, index: 1 };
            harness.playbackEngine.subtitlesChanged([primaryCue, laterPrimaryCue, { ...companionCue, index: 2 }], {
                sources,
            });
            await flushPlaybackSaves();
            expect(harness.seeks).toEqual([primaryCue.start]);
            expect(harness.plays).toHaveLength(1);
            harness.playbackEngine.unbind();
        }
    );

    it('allows an ordinary seek beyond the progressive subtitle prefix', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            subtitles: [],
            durationMs: 90_000,
        });
        harness.playbackEngine.subtitlesChanged([subtitle], {
            sources: [{ track: 0, loadId: 'stream', name: 'stream.ass', status: 'loading' }],
        });
        await harness.playbackEngine.seek(63_000);
        expect(harness.seeks).toEqual([63_000]);
        harness.playbackEngine.unbind();
    });

    it.each(['no subtitle source', 'empty track', 'removed track'] as const)(
        'restores a local video at the saved media time with %s',
        async (source) => {
            const harness = await makePlaybackEngine([PlayMode.normal], {
                subtitles: [],
                durationMs: 120_000,
                playbackPositionKeys: ['video.mp4'],
                settings: { lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }] },
            });
            const track = { track: 0, loadId: 'file', name: 'subtitle.srt', status: 'complete' as const };
            if (source === 'removed track') {
                harness.playbackEngine.subtitlesChanged([subtitle], { sources: [track] });
            }
            harness.playbackEngine.subtitlesChanged([], { sources: source === 'empty track' ? [track] : [] });
            expect(harness.playbackPositionChanges).toEqual([63_000]);

            await harness.playbackEngine.resumePlaybackPosition();

            expect(harness.seeks).toEqual([63_000]);
            expect(harness.plays).toEqual([63_000]);
            harness.playbackEngine.unbind();
        }
    );

    it('removes a remembered position past 95% and the last subtitle end', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            durationMs: 65_000,
            playbackPositionKeys: ['video.mp4'],
            settings: {
                lastPlaybackPositions: [{ fileName: 'video.mp4', position: 63_000 }],
            },
        });

        harness.playbackEngine.bind();
        await Promise.resolve();
        await flushPlaybackSaves();

        expect(harness.savedSettings).toEqual([{ lastPlaybackPositions: [] }]);
        expect(harness.playbackPositionChanges).toEqual([]);
    });

    it('saves on pause and seek discontinuities', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 62_000,
            subtitles: [subtitleWithLongEnd],
            playbackPositionKeys: ['video.mp4'],
        });

        harness.playbackEngine.bind();
        harness.driver.discontinuity(62_000);
        harness.driver.callbacks.onPlaybackPaused();
        await flushPlaybackSaves();
        expect(harness.savedSettings.at(-1)).toEqual({
            lastPlaybackPositions: [{ fileName: 'video.mp4', position: 62_000 }],
        });

        harness.driver.discontinuity(64_000);
        await flushPlaybackSaves();
        expect(harness.savedSettings.at(-1)).toEqual({
            lastPlaybackPositions: [{ fileName: 'video.mp4', position: 64_000 }],
        });
    });

    it('saves the first user discontinuity after binding', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitleWithLongEnd],
            playbackPositionKeys: ['video.mp4'],
            settingsReady: false,
            bind: true,
            emitInitialDiscontinuity: true,
        });

        harness.resolveSettings(harness.settings);
        await Promise.resolve();
        await Promise.resolve();
        harness.driver.discontinuity(62_000);
        await flushPlaybackSaves();

        expect(harness.savedSettings).toContainEqual({
            lastPlaybackPositions: [{ fileName: 'video.mp4', position: 62_000 }],
        });
    });

    it('accepts settings refreshes without preserving stale local playback positions', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
            settingsReady: false,
            emitInitialDiscontinuity: true,
        });
        harness.resolveSettings(harness.settings);
        await flushPlaybackInitialization();
        harness.driver.discontinuity(62_000);
        await flushPlaybackSaves();

        harness.playbackEngine.settingsChanged({ ...harness.settings, lastPlaybackPositions: [] });
        harness.playbackEngine.playbackPositionKeysChanged(['other-video.mp4'], { isNewSource: true });
        harness.playbackEngine.playbackPositionKeysChanged(['video.mp4'], { isNewSource: true });

        expect(harness.playbackPositionChanges).toEqual([]);
    });

    it('accepts remembered positions for other playback owners during a settings refresh', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitleWithLongEnd],
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
            settingsReady: false,
            bind: true,
            emitInitialDiscontinuity: true,
        });
        harness.resolveSettings(harness.settings);
        await flushPlaybackInitialization();
        harness.driver.discontinuity(62_000);

        harness.playbackEngine.settingsChanged({
            ...harness.settings,
            lastPlaybackPositions: [{ fileName: 'other-video.mp4', position: 63_000 }],
        });
        harness.playbackEngine.playbackPositionKeysChanged(['other-video.mp4'], { isNewSource: true });

        expect(harness.playbackPositionChanges).toEqual([63_000]);
    });

    it('removes remembered positions when the current position is below 30 seconds', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            playbackPositionKeys: ['video.mp4'],
            settings: {
                lastPlaybackPositions: [
                    { fileName: 'video.mp4', position: 90_000 },
                    { fileName: 'other-video.mp4', position: 120_000 },
                ],
            },
        });

        harness.playbackEngine.bind();
        harness.driver.callbacks.onPlaybackPaused();
        await flushPlaybackSaves();

        expect(harness.savedSettings.at(-1)).toEqual({
            lastPlaybackPositions: [{ fileName: 'other-video.mp4', position: 120_000 }],
        });
    });

    it('removes an existing sub-30-second position instead of offering it for resumption', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitle],
            playbackPositionKeys: ['video.mp4'],
            settings: {
                lastPlaybackPositions: [{ fileName: 'video.mp4', position: 29_999 }],
            },
        });

        harness.playbackEngine.bind();
        await Promise.resolve();
        await flushPlaybackSaves();

        expect(harness.savedSettings).toEqual([{ lastPlaybackPositions: [] }]);
        expect(harness.playbackPositionChanges).toEqual([]);
    });

    it('resumes from the start of a subtitle when the remembered position is inside it', async () => {
        const subtitleAtOneMinute = {
            ...subtitle,
            start: 61_000,
            end: 62_000,
            originalStart: 61_000,
            originalEnd: 62_000,
        };
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 0,
            subtitles: [subtitleAtOneMinute],
            durationMs: 70_000,
            playbackPositionKeys: ['video.mp4'],
            settings: {
                lastPlaybackPositions: [{ fileName: 'video.mp4', position: 61_500 }],
            },
        });

        harness.playbackEngine.bind();
        await Promise.resolve();
        await harness.playbackEngine.resumePlaybackPosition();

        expect(harness.seeks).toEqual([61_000]);
        expect(harness.plays).toHaveLength(1);
    });

    it('keeps a frozen end-pause subtitle hidden until its repeat starts when pause correction is disabled', async () => {
        const harness = await makePlaybackEngine([PlayMode.autoPause, PlayMode.repeat], {
            autoPauseCorrectionDisabled: true,
            settings: { repeatCountPreference: 1, repeatsBeforeShowingSubtitles: 1 },
        });
        try {
            await harness.driver.time(2020);
            expect(harness.playbackStates.at(-1)).toMatchObject({
                paused: true,
                showingSubtitleIndexes: [0],
                hiddenSubtitleIndexes: [0],
            });

            await harness.driver.start();
            harness.driver.discontinuity(1000);
            expect(harness.seeks).toEqual([1000]);
            expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([0]);
            expect(harness.playbackStates.at(-1)?.hiddenSubtitleIndexes).toBeUndefined();
        } finally {
            harness.playbackEngine.unbind();
        }
    });

    it.each([
        {
            visibility: SubtitleVisibility.whenDue,
            repeatsBeforeShowingSubtitles: 1,
            firstPauseHidden: false,
            repeatPlayingHidden: false,
        },
        {
            visibility: SubtitleVisibility.whilePaused,
            repeatsBeforeShowingSubtitles: 1,
            firstPauseHidden: false,
            repeatPlayingHidden: true,
        },
        {
            visibility: SubtitleVisibility.whileManuallyPaused,
            repeatsBeforeShowingSubtitles: 1,
            firstPauseHidden: false,
            repeatPlayingHidden: true,
        },
        {
            visibility: SubtitleVisibility.whilePaused,
            repeatsBeforeShowingSubtitles: 0,
            firstPauseHidden: false,
            repeatPlayingHidden: true,
        },
    ])(
        'applies repeat suppression within $visibility with threshold $repeatsBeforeShowingSubtitles',
        async ({ visibility, repeatsBeforeShowingSubtitles, firstPauseHidden, repeatPlayingHidden }) => {
            const translation = { ...subtitle, track: 1, index: 1, text: 'translation' };
            const harness = await makePlaybackEngine([PlayMode.repeat], {
                timestampMs: 1500,
                subtitles: [subtitle, translation],
                settings: { repeatCountPreference: 1, repeatsBeforeShowingSubtitles, subtitleVisibility: visibility },
            });

            await harness.driver.time(1500);
            expect(harness.playbackStates.at(-1)?.hiddenSubtitleIndexes).toEqual([0, 1]);
            harness.driver.isPaused = true;
            harness.driver.callbacks.onPlaybackPaused();
            expect(harness.playbackStates.at(-1)?.hiddenSubtitleIndexes).toEqual(firstPauseHidden ? [0, 1] : undefined);

            await harness.driver.start();
            await harness.driver.time(1999);
            harness.driver.discontinuity(1000);
            await harness.driver.time(1500);
            expect(harness.playbackStates.at(-1)?.hiddenSubtitleIndexes).toEqual(
                repeatPlayingHidden ? [0, 1] : undefined
            );
            harness.driver.isPaused = true;
            harness.driver.callbacks.onPlaybackPaused();
            expect(harness.playbackStates.at(-1)?.hiddenSubtitleIndexes).toBeUndefined();
        }
    );

    const resumingAutoPauseSettings = {
        autoPauseResumeMode: AutoPauseResumeMode.subtitleLength,
        subtitleVisibility: SubtitleVisibility.whilePaused,
        autoPauseMinimumDurationMs: 500,
        autoPauseMaximumDurationMs: 2000,
        autoPauseTimePerCharacterMs: 100,
        autoPauseResumeDelayMs: 300,
        autoPausePreference: AutoPausePreference.atStart,
    };

    it('reads, hides, then resumes when auto-pause resumes by subtitle length', async () => {
        vi.useFakeTimers();

        try {
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                timestampMs: 500,
                subtitles: [subtitle],
                settings: resumingAutoPauseSettings,
            });

            await harness.driver.time(1000, 1000);

            expect(harness.pauses).toEqual([1000]);
            expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([0]);

            vi.advanceTimersByTime(subtitle.text.length * 100);

            expect(harness.playbackStates.at(-1)).toMatchObject({
                showingSubtitleIndexes: [0],
                hiddenSubtitleIndexes: [0],
            });
            expect(harness.plays).toEqual([]);

            vi.advanceTimersByTime(300);

            expect(harness.plays).toEqual([1000]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps the automatic reading phase when the media reports its pause synchronously', async () => {
        vi.useFakeTimers();

        try {
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                timestampMs: 500,
                subtitles: [subtitle],
                settings: resumingAutoPauseSettings,
                notifyPauseSynchronously: true,
            });

            await harness.driver.time(1000, 1000);
            expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([0]);

            vi.advanceTimersByTime(subtitle.text.length * 100);
            expect(harness.playbackStates.at(-1)).toMatchObject({
                showingSubtitleIndexes: [0],
                hiddenSubtitleIndexes: [0],
            });

            vi.advanceTimersByTime(300);
            expect(harness.plays).toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('keeps a resuming pause alive through an auto-pause correction seek', async () => {
        vi.useFakeTimers();

        try {
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                timestampMs: 500,
                subtitles: [subtitle],
                settings: resumingAutoPauseSettings,
            });

            // Overshooting the block start makes the executor correct the position with an internal
            // seek, which the media reports back as a discontinuity.
            await harness.driver.time(1200);
            harness.driver.discontinuity(harness.driver.timestampMs);

            expect(harness.pauses).toHaveLength(1);
            expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([0]);

            vi.advanceTimersByTime(subtitle.text.length * 100 + 300);

            expect(harness.plays).toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('cancels automatic resume when an auto-pause correction misses by more than three seconds', async () => {
        vi.useFakeTimers();

        try {
            const lateSubtitle = {
                ...subtitle,
                start: 60_000,
                end: 61_000,
                originalStart: 60_000,
                originalEnd: 61_000,
            };
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                timestampMs: 59_500,
                subtitles: [lateSubtitle],
                settings: resumingAutoPauseSettings,
                durationMs: 70_000,
            });

            await harness.driver.time(60_200);
            harness.driver.discontinuity(0);
            vi.advanceTimersByTime(10_000);

            expect(harness.plays).toEqual([]);
            expect(harness.driver.paused()).toBe(true);
            expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([]);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each([
        ['reading phase', 400],
        ['resume-delay phase', subtitle.text.length * 100],
    ])('cancels automatic resume when a user seek starts during the %s', async (_phase, seekAfterMs) => {
        vi.useFakeTimers();

        try {
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                timestampMs: 500,
                subtitles: [subtitle],
                settings: resumingAutoPauseSettings,
            });
            harness.playbackEngine.bind();

            await harness.driver.time(1000, 1000);
            vi.advanceTimersByTime(seekAfterMs);
            harness.playbackEngine.seekStarted();
            vi.advanceTimersByTime(10_000);

            expect(harness.plays).toEqual([]);
            expect(harness.driver.paused()).toBe(true);
            expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([0]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('restores paused subtitle visibility and releases the snapshot when automatic resume fails', async () => {
        vi.useFakeTimers();

        try {
            const error = new Error('play failed');
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                timestampMs: 1500,
                subtitles: [subtitle],
                autoPauseCorrectionDisabled: true,
                settings: {
                    ...resumingAutoPauseSettings,
                    autoPausePreference: AutoPausePreference.atEnd,
                },
                play: () => Promise.reject(error),
            });
            harness.playbackEngine.bind();

            await harness.driver.time(2100);
            vi.advanceTimersByTime(subtitle.text.length * 100);
            expect(harness.playbackStates.at(-1)).toMatchObject({
                showingSubtitleIndexes: [0],
                hiddenSubtitleIndexes: [0],
            });

            await vi.advanceTimersByTimeAsync(300);

            expect(harness.driver.paused()).toBe(true);
            expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([]);
            expect(harness.errors).toEqual([error]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('restores paused subtitle visibility and releases the snapshot when auto-pause is disabled', async () => {
        vi.useFakeTimers();

        try {
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                timestampMs: 1500,
                subtitles: [subtitle],
                autoPauseCorrectionDisabled: true,
                settings: {
                    ...resumingAutoPauseSettings,
                    autoPausePreference: AutoPausePreference.atEnd,
                },
            });

            await harness.driver.time(2100);
            vi.advanceTimersByTime(subtitle.text.length * 100);
            expect(harness.playbackStates.at(-1)).toMatchObject({
                showingSubtitleIndexes: [0],
                hiddenSubtitleIndexes: [0],
            });

            harness.playbackEngine.togglePlaybackMode(PlayMode.autoPause);

            expect(harness.driver.paused()).toBe(true);
            expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([]);
            vi.advanceTimersByTime(300);
            expect(harness.plays).toEqual([]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('leaves auto-pause waiting for the user by default', async () => {
        vi.useFakeTimers();

        try {
            const harness = await makePlaybackEngine([PlayMode.autoPause], {
                timestampMs: 500,
                subtitles: [subtitle],
                settings: { autoPausePreference: AutoPausePreference.atStart },
            });

            await harness.driver.time(1000, 1000);
            vi.advanceTimersByTime(60_000);

            expect(harness.pauses).toEqual([1000]);
            expect(harness.plays).toEqual([]);
            expect(harness.playbackStates.at(-1)?.showingSubtitleIndexes).toEqual([0]);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('progressive gap actions', () => {
    it.each([PlayMode.condensed, PlayMode.fastForward])(
        'bounds %s by a loading track even when a complete companion has later cues',
        async (mode) => {
            const harness = await makePlaybackEngine([mode], { subtitles: [], settings: { seekableTracks: 3 } });
            const cues = [
                makeSubtitle(1000, 2000, 0, { track: 0, source: { loadId: 'loading', cueId: 0 } }),
                makeSubtitle(4000, 5000, 1, { track: 1, source: { loadId: 'complete', cueId: 0 } }),
            ];
            const sources = [
                { track: 0, loadId: 'loading', name: 'primary.ass', status: 'loading' as const },
                { track: 1, loadId: 'complete', name: 'companion.srt', status: 'complete' as const },
            ];
            try {
                harness.playbackEngine.subtitlesChanged(cues, { sources });
                await flushPlaybackInitialization();
                await harness.driver.time(2100);
                expect(harness.seeks).toEqual([]);
                expect(harness.driver.playbackRateValue).toBe(1);

                harness.playbackEngine.subtitlesChanged(
                    [...cues, makeSubtitle(5500, 6000, 2, { track: 0, source: { loadId: 'loading', cueId: 1 } })],
                    { sources }
                );
                await harness.driver.time(2100);
                if (mode === PlayMode.condensed) expect(harness.seeks).toEqual([3999]);
                else expect(harness.driver.playbackRateValue).toBeGreaterThan(1);
            } finally {
                harness.playbackEngine.unbind();
            }
        }
    );

    it.each([PlayMode.condensed, PlayMode.fastForward])(
        'keeps %s off until an empty pending track completes',
        async (mode) => {
            const harness = await makePlaybackEngine([mode], { subtitles: [], settings: { seekableTracks: 3 } });
            const cues = [makeSubtitle(4000, 5000, 0, { track: 1 })];
            const sources = [
                { track: 0, loadId: 'pending', name: 'primary.ass', status: 'loading' as const },
                { track: 1, loadId: 'complete', name: 'companion.srt', status: 'complete' as const },
            ];
            try {
                harness.playbackEngine.subtitlesChanged(cues, { sources });
                await flushPlaybackInitialization();
                await harness.driver.time(100);
                expect(harness.seeks).toEqual([]);
                expect(harness.driver.playbackRateValue).toBe(1);

                harness.playbackEngine.subtitlesChanged(cues, {
                    sources: sources.map((source) => ({ ...source, status: 'complete' as const })),
                });
                await harness.driver.time(100);
                if (mode === PlayMode.condensed) expect(harness.seeks).toEqual([3999]);
                else expect(harness.driver.playbackRateValue).toBeGreaterThan(1);
            } finally {
                harness.playbackEngine.unbind();
            }
        }
    );

    it('does not let an unseekable pending track block gap actions', async () => {
        const harness = await makePlaybackEngine([PlayMode.condensed], {
            subtitles: [],
            settings: { seekableTracks: 1 },
        });
        try {
            harness.playbackEngine.subtitlesChanged([makeSubtitle(4000, 5000, 0)], {
                sources: [
                    { track: 0, loadId: 'complete', name: 'selected.srt', status: 'complete' },
                    { track: 1, loadId: 'pending', name: 'unseekable.ass', status: 'loading' },
                ],
            });
            await flushPlaybackInitialization();
            await harness.driver.time(100);
            expect(harness.seeks).toEqual([3999]);
        } finally {
            harness.playbackEngine.unbind();
        }
    });
});

describe('recipe playback', () => {
    const recipe = { name: 'Reading', playbackModes: [PlayMode.autoPause], settings: { playbackRate: 0.8 } };

    it('applies a selected recipe only while the session has cues', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            subtitles: [],
            settings: { recipes: [recipe], activeRecipeId: 0, playbackRate: 1.25 },
        });
        const { playbackEngine, driver } = harness;

        expect(harness.initialPlaybackSettings.at(-1)?.recipeName).toBeNull();
        expect(driver.playbackRate()).toBe(1.25);
        expect(playbackEngine.adjustPlaybackRate(0.25)?.playbackRate).toBe(1.5);

        playbackEngine.subtitlesChanged([subtitle], { sources: [] });
        expect(harness.initialPlaybackSettings.at(-1)?.recipeName).toBe(recipe.name);
        expect(driver.playbackRate()).toBe(0.8);

        playbackEngine.subtitlesChanged([], { sources: [] });
        expect(playbackEngine.playbackModes).toEqual(new Set([PlayMode.normal]));
        expect(driver.playbackRate()).toBe(1.5);
        expect(playbackEngine.adjustPlaybackRate(0.25)?.playbackRate).toBe(1.75);
        playbackEngine.unbind();
    });

    it('uses recipe pause selection and restores the underlying selection when disabled', async () => {
        vi.useFakeTimers();
        const dictionaryTracks = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
        dictionaryTracks[0].dictionaryPlaybackConfig.selectOnPause.onStatuses[5].enabled = true;
        const selected: number[] = [];
        const harness = await makePlaybackEngine([PlayMode.normal], {
            timestampMs: 1500,
            subtitles: [
                {
                    ...subtitle,
                    text: 'one two',
                    tokenization: {
                        tokens: [
                            { pos: [0, 3], states: [], status: 5, readings: [] },
                            { pos: [4, 7], states: [], status: 1, readings: [] },
                        ],
                    },
                },
            ],
            settings: { dictionaryTracks },
            selectToken: ({ tokenStart }) => {
                selected.push(tokenStart);
                return true;
            },
        });
        try {
            const recipeTracks = JSON.parse(JSON.stringify(dictionaryTracks));
            recipeTracks[0].dictionaryPlaybackConfig.selectOnPause.onStatuses[5].enabled = false;
            recipeTracks[0].dictionaryPlaybackConfig.selectOnPause.onStatuses[1].enabled = true;
            const settings = {
                ...harness.settings,
                recipes: [
                    { ...recipe, playbackModes: [PlayMode.normal], settings: { dictionaryTracks: recipeTracks } },
                ],
                activeRecipeId: 0,
            };
            harness.playbackEngine.settingsChanged(settings);
            harness.driver.isPaused = true;
            harness.driver.callbacks.onPlaybackPaused();
            vi.advanceTimersByTime(200);
            expect(selected).toEqual([4]);

            await harness.driver.start();
            harness.playbackEngine.settingsChanged({ ...settings, activeRecipeId: null });
            harness.driver.isPaused = true;
            harness.driver.callbacks.onPlaybackPaused();
            vi.advanceTimersByTime(200);
            expect(selected).toEqual([4, 0]);
        } finally {
            harness.playbackEngine.unbind();
            vi.useRealTimers();
        }
    });

    it('returns the authoritative recipe rate for media observations and blocked user changes', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            settings: { playbackRate: 1.3, rememberPlaybackRate: true },
        });
        harness.playbackEngine.bind();
        await flushPlaybackInitialization();
        harness.playbackEngine.settingsChanged({ ...harness.settings, recipes: [recipe], activeRecipeId: 0 });
        expect(harness.playbackEngine.playbackRateChanged(0.8)).toMatchObject({ notify: false, playbackRate: 0.8 });
        expect(harness.blockedSettings).toEqual([]);

        harness.driver.playbackRateValue = 1.6;
        expect(harness.playbackEngine.playbackRateChanged(1.6, { notifyBlocked: true })).toMatchObject({
            notify: false,
            playbackRate: 0.8,
        });
        expect(harness.driver.playbackRate()).toBe(0.8);
        expect(harness.blockedSettings).toEqual(['settings.playbackRate']);
        expect(harness.savedSettings).toEqual([]);

        harness.playbackEngine.settingsChanged({ ...harness.settings, activeRecipeId: null });
        expect(harness.playbackEngine.playbackRateChanged(harness.driver.playbackRate())).toMatchObject({
            notify: false,
            playbackRate: 1.3,
        });
        harness.playbackEngine.unbind();
    });

    it('reports recipe-controlled fast-forward and dialogue rates as playback advances', async () => {
        const harness = await makePlaybackEngine([PlayMode.normal], {
            settings: {
                recipes: [
                    {
                        name: 'Gaps',
                        playbackModes: [PlayMode.fastForward],
                        settings: { playbackRate: 0.8, fastForwardModePlaybackRate: 3 },
                    },
                ],
                activeRecipeId: 0,
            },
        });
        harness.playbackEngine.bind();
        await flushPlaybackInitialization();
        for (const [timestampMs, playbackRate] of [
            [1500, 0.8],
            [2500, 3],
        ]) {
            await harness.driver.time(timestampMs);
            expect(harness.driver.playbackRate()).toBe(playbackRate);
            expect(harness.playbackEngine.playbackRateChanged(playbackRate)).toMatchObject({
                notify: false,
                playbackRate,
            });
        }
        expect(harness.blockedSettings).toEqual([]);
        expect(harness.savedSettings).toEqual([]);
        harness.playbackEngine.unbind();
    });

    it('initializes recipe modes and rates and reports the recipe without saving overrides on teardown', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat], {
            settings: {
                playbackRate: 1.3,
                rememberPlaybackRate: true,
                recipes: [recipe],
                activeRecipeId: 0,
            },
        });
        harness.playbackEngine.bind();
        await flushPlaybackInitialization();
        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.autoPause]));
        expect(harness.driver.playbackRate()).toBe(0.8);
        expect(harness.initialPlaybackSettings[0].recipeName).toBe('Reading');
        harness.playbackEngine.unbind();
        expect(
            harness.savedSettings.some(
                (saved) =>
                    saved.playbackRate !== undefined ||
                    saved.lastPlaybackModes !== undefined ||
                    saved.fastForwardModePlaybackRate !== undefined
            )
        ).toBe(false);
    });

    it('restores the live rate and modes after selecting, switching, and disabling recipes', async () => {
        const second = { name: 'Listening', playbackModes: [PlayMode.normal], settings: { playbackRate: 1.5 } };
        const harness = await makePlaybackEngine([PlayMode.normal]);
        harness.playbackEngine.bind();
        await flushPlaybackInitialization();
        harness.playbackEngine.playbackRateChanged(1.2);
        harness.playbackEngine.togglePlaybackMode(PlayMode.repeat);
        const settings = { ...harness.settings, recipes: [recipe, second], activeRecipeId: 0 };
        const previousModeNotifications = harness.modeChanges.length;
        harness.playbackEngine.settingsChanged(settings);
        expect(harness.driver.playbackRate()).toBe(0.8);
        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.autoPause]));
        harness.playbackEngine.settingsChanged({ ...settings, activeRecipeId: 1 });
        expect(harness.driver.playbackRate()).toBe(1.5);
        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.normal]));
        harness.playbackEngine.settingsChanged({ ...settings, activeRecipeId: null });
        expect(harness.driver.playbackRate()).toBe(1.2);
        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.repeat]));
        expect(harness.recipeChanges).toEqual(['Reading', 'Listening', null]);
        expect(harness.modeChanges).toHaveLength(previousModeNotifications);
    });

    it('uses the new profile baseline when an initially active recipe is disabled', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat]);
        harness.playbackEngine.bind();
        await flushPlaybackInitialization();
        harness.playbackEngine.settingsChanged(harness.settings);
        const settings = {
            ...harness.settings,
            recipes: [recipe],
            activeRecipeId: 0,
            playbackRate: 1.4,
            lastPlaybackModes: [PlayMode.condensed],
        };
        harness.setProviderSettings(settings);
        harness.setProfile('other');
        harness.playbackEngine.profileChanged('other');
        await flushPlaybackInitialization();
        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.autoPause]));
        harness.playbackEngine.settingsChanged({ ...settings, activeRecipeId: null });
        expect(harness.driver.playbackRate()).toBe(1.4);
        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.condensed]));
    });

    it.each([true, false])(
        'restores underlying modes after selecting a recipe before subtitles load with remembering %s',
        async (rememberPlaybackModes) => {
            const harness = await makePlaybackEngine([PlayMode.repeat], {
                subtitles: [],
                settings: { rememberPlaybackModes },
            });
            await flushPlaybackInitialization();
            try {
                harness.playbackEngine.settingsChanged(harness.settings);
                const settings = { ...harness.settings, recipes: [recipe], activeRecipeId: 0 };
                harness.playbackEngine.settingsChanged(settings);
                harness.playbackEngine.subtitlesChanged([subtitle], { sources: [] });
                expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.autoPause]));

                harness.playbackEngine.settingsChanged({ ...settings, activeRecipeId: null });

                expect(harness.playbackEngine.playbackModes).toEqual(
                    new Set([rememberPlaybackModes ? PlayMode.repeat : PlayMode.normal])
                );
            } finally {
                harness.playbackEngine.unbind();
            }
        }
    );

    it('restores remembered modes after selecting a recipe while subtitles are cleared', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat]);
        await flushPlaybackInitialization();
        try {
            harness.playbackEngine.subtitlesChanged([], { sources: [] });
            const settings = { ...harness.settings, recipes: [recipe], activeRecipeId: 0 };
            harness.playbackEngine.settingsChanged(settings);
            harness.playbackEngine.subtitlesChanged([subtitle], { sources: [] });
            expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.autoPause]));

            harness.playbackEngine.settingsChanged({ ...settings, activeRecipeId: null });

            expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.repeat]));
        } finally {
            harness.playbackEngine.unbind();
        }
    });

    it('blocks conflicting commands and preserves underlying settings across unrelated updates', async () => {
        const harness = await makePlaybackEngine([PlayMode.repeat], {
            settings: {
                playbackRate: 1.3,
                rememberPlaybackRate: true,
                recipes: [recipe],
                activeRecipeId: 0,
            },
        });
        harness.playbackEngine.bind();
        await flushPlaybackInitialization();
        harness.playbackEngine.togglePlaybackMode(PlayMode.fastForward);
        harness.playbackEngine.adjustPlaybackRate(0.2);
        harness.playbackEngine.cycleAutoPauseResumeMode();
        harness.playbackEngine.toggleSubtitleVisibility();
        harness.playbackEngine.settingsChanged({ ...harness.settings, language: 'ja' });
        expect(harness.driver.playbackRate()).toBe(0.8);
        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.autoPause]));
        expect(harness.blockedSettings).toEqual([
            'settings.playbackModes',
            'settings.playbackRate',
            'settings.autoPauseResumeMode',
            'settings.subtitleVisibility',
        ]);
        expect(harness.savedSettings).toEqual([]);
        harness.playbackEngine.settingsChanged({ ...harness.settings, activeRecipeId: null });
        expect(harness.driver.playbackRate()).toBe(1.3);
        expect(harness.playbackEngine.playbackModes).toEqual(new Set([PlayMode.repeat]));
    });
});

describe('external audio playback', () => {
    let video: HTMLVideoElement;
    let audio: HTMLAudioElement;
    let videoPaused: boolean;
    let audioPaused: boolean;
    let ready: number;
    let end: number;
    let duration: number;
    let engine: PlaybackEngine<IndexedSubtitleModel>;
    let initialSubtitles: IndexedSubtitleModel[];
    let initialized: boolean;
    let onPlaybackError: Mock<(error: unknown) => void>;
    let requestPlayback: ((paused: boolean) => void) | undefined;
    let videoVisible: boolean;
    const createEngine = (
        getAll: SettingsProvider['getAll'] = async () => ({
            ...defaultSettings,
            lastPlaybackPositions: [{ fileName: 'video.mp4', position: 61_000 }],
        })
    ) =>
        new PlaybackEngine<IndexedSubtitleModel>({
            settingsProvider: {
                getAll,
                getSingle: async () => [],
                activeProfile: async () => undefined,
            } as unknown as SettingsProvider,
            appIntegration: true,
            autoPauseCorrectionDisabled: false,
            guardBackgroundPlayback: true,
            subtitles: initialSubtitles,
            sources: [],
            playbackModesDisabled: false,
            playbackModesSuppressed: false,
            playbackPositionKeys: ['video.mp4'],
            videoIsVisible: () => videoVisible,
            timingDriver: new VideoFrameTimingDriver(
                {
                    paused: () => video.paused,
                    currentTimeMs: () => video.currentTime * 1000,
                    ready: () => video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA,
                    preservesPitch: () => video.preservesPitch,
                    volume: () => video.volume,
                    muted: () => video.muted,
                    subscribePlaybackRequests: (onRequest) => {
                        requestPlayback = onRequest;
                        return () => {
                            requestPlayback = undefined;
                        };
                    },
                    durationMs: () => video.duration * 1000,
                    playbackRate: () => video.playbackRate,
                    hasVideoTrack: () => false,
                    frameTimestampMs: () => undefined,
                    externalSeekEvents: false,
                    requestVideoFrameCallback: () => 0,
                    cancelVideoFrameCallback: () => {},
                    addEventListener: (type, listener) => video.addEventListener(type, listener),
                    removeEventListener: (type, listener) => video.removeEventListener(type, listener),
                },
                {
                    onPlay: () => {},
                    onPause: () => {},
                    onEnded: () => {},
                    onSeeked: () => {},
                    onPlaybackRateChanged: () => {},
                    onDurationChanged: () => {},
                    onError: () => {},
                }
            ),
            callbacks: {
                pause: () => video.pause(),
                play: () => video.play(),
                seek: async (timestampMs) => {
                    video.currentTime = timestampMs / 1000;
                    // HTMLMediaElement seeking is a browser boundary absent from jsdom.
                    queueMicrotask(() => {
                        video.dispatchEvent(new Event('seeking'));
                        video.dispatchEvent(new Event('seeked'));
                    });
                },
                selectToken: () => false,
                clearAutoPauseTokenSelection: () => {},
                setMuted: (muted) => {
                    video.muted = muted;
                },
                setPlaybackRate: (rate) => {
                    video.playbackRate = rate;
                },
                setSubtitleOffset: () => {},
                playbackStateChanged: () => {},
                playbackPositionChanged: () => {},
                saveSettings: () => {},
                recipeChanged: () => {},
                settingChangeBlocked: () => {},
                playbackModesChanged: () => {},
                initialPlaybackSettingsChanged: () => {},
                onError: (error) => {
                    onPlaybackError(error);
                },
            },
        });
    const settle = async (operation: () => unknown) => {
        await operation();
        for (let index = 0; index < 10; index++) await Promise.resolve();
    };
    beforeEach(() => {
        initialized = false;
        onPlaybackError = vi.fn((error) => {
            throw error;
        });
        video = document.createElement('video');
        audio = document.createElement('audio');
        videoPaused = false;
        audioPaused = true;
        videoVisible = true;
        ready = HTMLMediaElement.HAVE_NOTHING;
        end = 0;
        duration = NaN;
        initialSubtitles = [];
        localStorage.clear();
        Object.defineProperties(video, {
            paused: { get: () => videoPaused },
            readyState: { value: HTMLMediaElement.HAVE_ENOUGH_DATA },
        });
        Object.defineProperties(audio, {
            paused: { get: () => audioPaused },
            readyState: { get: () => ready },
            duration: { get: () => duration },
            buffered: { get: () => ({ length: end > 0 ? 1 : 0, start: () => 0, end: () => end }) },
        });
        vi.spyOn(video, 'play').mockImplementation(async () => {
            videoPaused = false;
            video.dispatchEvent(new Event('play'));
        });
        vi.spyOn(video, 'pause').mockImplementation(() => {
            if (videoPaused) return;
            videoPaused = true;
            queueMicrotask(() => video.dispatchEvent(new Event('pause')));
        });
        vi.spyOn(audio, 'play').mockImplementation(async () => {
            audioPaused = false;
        });
        vi.spyOn(audio, 'pause').mockImplementation(() => {
            audioPaused = true;
        });
    });
    afterEach(async () => {
        if (initialized) await settle(() => engine.unbind());
        vi.restoreAllMocks();
        vi.useRealTimers();
    });
    const render = async ({ source = 'blob:stream', active = true, onError = () => {} } = {}) => {
        await settle(() => {
            if (!initialized) {
                engine = createEngine();
                initialized = true;
                engine.bind();
            }
            engine.externalAudioChanged({ element: audio, source, active, onError });
        });
    };
    const available = async (seconds: number) => {
        end = seconds;
        ready = HTMLMediaElement.HAVE_FUTURE_DATA;
        await settle(async () => audio.dispatchEvent(new Event('canplay')));
    };

    it('accepts playback requests and cleans up converted audio while settings load', async () => {
        let resolveSettings!: (settings: AsbplayerSettings) => void;
        const settings = new Promise<AsbplayerSettings>((resolve) => {
            resolveSettings = resolve;
        });
        engine = createEngine(() => settings);
        initialized = true;
        videoPaused = true;
        ready = HTMLMediaElement.HAVE_ENOUGH_DATA;
        duration = 120;
        end = 120;
        engine.externalAudioChanged({
            element: audio,
            source: 'blob:audio',
            active: true,
            onError: onPlaybackError,
        });
        expect(video.muted).toBe(false);

        engine.bind();
        expect(video.muted).toBe(true);
        expect(audio.getAttribute('src')).toBe('blob:audio');
        expect(requestPlayback).toBeDefined();
        await settle(() => requestPlayback?.(false));
        expect(videoPaused).toBe(false);
        await settle(() => requestPlayback?.(true));
        expect(videoPaused).toBe(true);

        engine.unbind();
        expect(video.muted).toBe(false);
        expect(audio.getAttribute('src')).toBeNull();
        expect(requestPlayback).toBeUndefined();

        await settle(() => resolveSettings(defaultSettings));
        expect(requestPlayback).toBeUndefined();
        expect(video.muted).toBe(false);
    });

    it('holds video during startup, resumes with audio, and holds both during an audio stall', async () => {
        await render();
        expect(videoPaused).toBe(true);
        expect(video.muted).toBe(true);
        await available(10);
        expect(videoPaused).toBe(false);
        expect(audioPaused).toBe(false);
        ready = HTMLMediaElement.HAVE_CURRENT_DATA;
        await settle(async () => audio.dispatchEvent(new Event('waiting')));
        expect(videoPaused).toBe(true);
        expect(audioPaused).toBe(true);
        await available(20);
        expect(videoPaused).toBe(false);
        expect(audioPaused).toBe(false);
    });

    it('respects an explicit pause while buffering instead of resuming playback later', async () => {
        await render();
        requestPlayback!(true);
        await available(10);
        expect(videoPaused).toBe(true);
        expect(audioPaused).toBe(true);
    });

    it('lets the browser resume video held for converted audio but not video paused on request', async () => {
        vi.useFakeTimers();
        const setVideoVisible = (visible: boolean) => {
            videoVisible = visible;
            engine.visibilityChanged();
        };
        const browserPlay = async () => {
            videoPaused = false;
            await settle(() => video.dispatchEvent(new Event('play')));
        };
        await render();
        await available(10);
        expect(videoPaused).toBe(false);
        expect(audioPaused).toBe(false);

        // The converted audio's clock stands still while the video plays, as when iOS leaves its play pending.
        for (let step = 0; step < 5; step++) {
            video.currentTime += 0.25;
            await settle(() => vi.advanceTimersByTime(250));
        }
        expect(videoPaused).toBe(true);
        expect(audioPaused).toBe(false);

        setVideoVisible(false);
        await browserPlay();
        setVideoVisible(true);
        expect(videoPaused).toBe(false);

        await settle(() => requestPlayback?.(true));
        expect(videoPaused).toBe(true);
        setVideoVisible(false);
        await browserPlay();
        setVideoVisible(true);
        expect(videoPaused).toBe(true);
    });

    it('allows retrying converted audio when the browser blocks autoplay', async () => {
        const onError = vi.fn();
        await render({ onError });
        vi.mocked(audio.play).mockRejectedValueOnce(new DOMException('Gesture required', 'NotAllowedError'));
        await available(10);
        expect(videoPaused).toBe(true);
        expect(audioPaused).toBe(true);
        expect(video.muted).toBe(true);
        expect(onError).not.toHaveBeenCalled();

        await settle(() => requestPlayback!(false));
        expect(videoPaused).toBe(false);
        expect(audioPaused).toBe(false);
        expect(onError).not.toHaveBeenCalled();
    });

    it('resumes after an internal audio hold without reporting the interrupted video play as an error', async () => {
        await render();
        onPlaybackError.mockImplementation(() => {});
        let rejectPlay!: (error: unknown) => void;
        vi.mocked(video.play).mockImplementationOnce(() => {
            const pending = new Promise<void>((_resolve, reject) => {
                rejectPlay = reject;
            });
            videoPaused = false;
            video.dispatchEvent(new Event('play'));
            return pending;
        });
        await settle(() => requestPlayback!(false));
        expect(videoPaused).toBe(true);

        // The browser may deliver the old rejection after the controller has already resumed playback.
        await available(10);
        await settle(() => rejectPlay(new DOMException('Interrupted by pause', 'AbortError')));
        expect(onPlaybackError).not.toHaveBeenCalled();
        expect(videoPaused).toBe(false);
        expect(audioPaused).toBe(false);
    });

    it.each(['AbortError', 'NotAllowedError', 'NotSupportedError'])(
        'still reports a video %s when no engine pause interrupted the play request',
        async (name) => {
            await render({ active: false });
            onPlaybackError.mockImplementation(() => {});
            const error = new DOMException('Playback failed', name);
            vi.mocked(video.play).mockRejectedValueOnce(error);
            await settle(() => requestPlayback!(false));
            expect(onPlaybackError).toHaveBeenCalledWith(error);
        }
    );

    it('keeps converted audio active when subtitle playback is disabled', async () => {
        initialSubtitles = [makeSubtitle(0, 120_000, 0)];
        await render();
        await available(10);
        await settle(async () => engine.subtitlesChanged([], { sources: [] }));
        expect(video.muted).toBe(true);
        expect(audioPaused).toBe(false);
        ready = HTMLMediaElement.HAVE_CURRENT_DATA;
        await settle(async () => audio.dispatchEvent(new Event('waiting')));
        expect(videoPaused).toBe(true);
        await available(20);
        expect(videoPaused).toBe(false);
        expect(audioPaused).toBe(false);
    });

    it('restores video muting and stops buffering recovery when the engine is unbound', async () => {
        vi.useFakeTimers();
        await render();
        await settle(async () => engine.unbind());
        expect(video.muted).toBe(false);
        await available(10);
        await settle(async () => vi.advanceTimersByTime(1_000));
        expect(videoPaused).toBe(true);
        expect(audioPaused).toBe(true);
    });

    it('applies engine seek commands without clamping to the current audio buffer', async () => {
        await render();
        await available(10);
        await settle(async () => engine.seek(60_000));
        expect(video.currentTime).toBe(60);
        await settle(async () => engine.seek(5_000));
        expect(video.currentTime).toBe(5);
    });

    it('waits for audio buffering after resuming a remembered position', async () => {
        initialSubtitles = [makeSubtitle(60_000, 65_000, 0)];
        await render();
        await available(10);
        await settle(async () => {
            await engine.resumePlaybackPosition();
            video.dispatchEvent(new Event('seeking'));
            video.dispatchEvent(new Event('seeked'));
        });
        expect(video.currentTime).toBe(60);
        expect(videoPaused).toBe(true);
        await available(30);
        expect(video.currentTime).toBe(60);
        expect(videoPaused).toBe(true);
        await available(70);
        expect(video.currentTime).toBe(60);
        expect(audio.currentTime).toBe(60);
        expect(videoPaused).toBe(false);
    });

    it('preserves play intent across source replacement and restores muting on detach', async () => {
        await render();
        await render({ source: 'blob:finished' });
        await available(180);
        expect(videoPaused).toBe(false);
        expect(audioPaused).toBe(false);
        await render({ active: false });
        expect(video.muted).toBe(false);
        expect(audioPaused).toBe(true);
    });

    it('waits without a streaming source and resumes audio at the retained position', async () => {
        video.currentTime = 60;
        await render({ source: '' });
        expect(videoPaused).toBe(true);
        expect(video.currentTime).toBe(60);
        await render({ source: 'blob:finished' });
        await available(180);
        expect(video.currentTime).toBe(60);
        expect(audio.currentTime).toBe(60);
        expect(videoPaused).toBe(false);
        expect(audioPaused).toBe(false);
    });

    it('ignores stale sync rate changes delivered after rate sync resets to 1', async () => {
        vi.useFakeTimers();
        await render();
        await available(30);
        video.playbackRate = 1.5;
        engine.playbackRateChanged(1.5);
        video.dispatchEvent(new Event('ratechange'));
        expect(audio.playbackRate).toBe(1.5);

        // Advance past startup settle with both clocks moving so stall detection stays quiet.
        for (let step = 1; step <= 12; ++step) {
            video.currentTime = step * 0.25;
            audio.currentTime = step * 0.25;
            vi.advanceTimersByTime(250);
        }
        video.currentTime = 3.25;
        audio.currentTime = 3.55;
        vi.advanceTimersByTime(250);
        const nudgedRate = video.playbackRate;
        expect(nudgedRate).not.toBe(1.5);

        // Reset sync via pause before the browser delivers the async ratechange for nudgedRate.
        videoPaused = true;
        video.dispatchEvent(new Event('pause'));
        expect(video.playbackRate).toBe(1.5);

        // Deliver the stale ratechange for nudgedRate while video.playbackRate is already back at 1.5.
        expect(engine.playbackRateChanged(nudgedRate)).toBeUndefined();
        expect(video.playbackRate).toBe(1.5);
        expect(audio.playbackRate).toBe(1.5);
    });

    it('synchronizes volume, rate and pitch through video observations', async () => {
        await render();
        await available(10);
        video.volume = 0.4;
        video.playbackRate = 1.5;
        video.preservesPitch = false;
        video.dispatchEvent(new Event('volumechange'));
        video.dispatchEvent(new Event('ratechange'));
        expect([audio.volume, audio.playbackRate, audio.preservesPitch]).toEqual([0.4, 1.5, false]);
    });

    it.each([false, true])(
        'preserves the original muted=%s state through converted audio playback, source changes and detach',
        async (muted) => {
            video.muted = muted;
            video.volume = 0.6;
            await render();
            expect(video.muted).toBe(true);
            expect([audio.muted, audio.volume]).toEqual([muted, 0.6]);
            await available(10);

            video.volume = 0.4;
            await settle(() => video.dispatchEvent(new Event('volumechange')));
            expect([audio.muted, audio.volume]).toEqual([muted, 0.4]);

            await render({ source: 'blob:finished' });
            await available(180);
            expect(audioPaused).toBe(false);
            expect([audio.muted, audio.volume]).toEqual([muted, 0.4]);

            await render({ active: false });
            expect(video.muted).toBe(muted);
            expect(audioPaused).toBe(true);
        }
    );
});
