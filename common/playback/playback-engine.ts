import { formatAsSignedMs, normalizePlaybackRate } from '@project/common/util';
import PlaybackModeController, {
    playbackModesFromSettings,
} from '@project/common/playback/controllers/playback-mode-controller';
import AutoPauseController, {
    formatAutoPauseResumeModeNotification,
    nextAutoPauseResumeMode,
} from '@project/common/playback/controllers/auto-pause-controller';
import SubtitleVisibilityController, {
    formatSubtitleVisibilityNotification,
    nextSubtitleVisibility,
} from '@project/common/playback/controllers/subtitle-visibility-controller';
import type { PlayModeTransition } from '@project/common/playback/controllers/playback-mode-controller';
import type { AutoPauseResumeModeNotification } from '@project/common/playback/controllers/auto-pause-controller';
import type { SubtitleVisibilityNotification } from '@project/common/playback/controllers/subtitle-visibility-controller';

import { activeRecipe, settingsWithActiveRecipe, defaultSettings } from '@project/common/settings';
import { isTrackSeekable } from '@project/common/util/bitset';
import type { AsbplayerSettings, SettingsProvider } from '@project/common/settings';

import { PlayMode } from '@project/common/model';
import { indexCuesByKey, subtitleKey } from '@project/common/subtitle-reader/subtitle-stream';
import type { SubtitleSourceState, SubtitleSourceStatus } from '@project/common/subtitle-reader/subtitle-stream';
import type { IndexedSubtitleModel, PlaybackState } from '@project/common';

import { asbError, asbTrace, asbWarn } from '@project/common/util/log';

import {
    buildPlaybackPlan,
    playbackPlansEqual,
    playbackPlanCorrectionToleranceMs,
} from '@project/common/playback/plan/playback-plan';
import type { PlaybackPlan } from '@project/common/playback/plan/playback-plan';

import PlaybackPlanExecutor, {
    maximumInternalSeekMismatchMs,
} from '@project/common/playback/plan/playback-plan-executor';
import type {
    PlaybackPlanExecutorCallbacks,
    PlaybackTimelineTransitionCause,
} from '@project/common/playback/plan/playback-plan-executor';

import PlaybackPositionController from '@project/common/playback/controllers/playback-position-controller';
import PlaybackStateController from '@project/common/playback/controllers/playback-state-controller';
import TokenSelectionController from '@project/common/playback/controllers/token-selection-controller';
import ExternalAudioController from '@project/common/playback/controllers/external-audio-controller';
import BackgroundPlaybackController from '@project/common/playback/controllers/background-playback-controller';
import PlaybackAudio from '@project/common/playback/media/playback-audio';
import type { PlaybackAudioSource } from '@project/common/playback/media/playback-audio';
import type {
    MediaBufferPlan,
    MediaBufferPlanQuery,
    VideoPlaybackEvent,
    VideoPlaybackState,
} from '@project/common/playback/media/media';
import type { TokenSelectionControllerCallbacks } from '@project/common/playback/controllers/token-selection-controller';
import type { TimingDriver } from '@project/common/playback/media/timing-driver';
import { CachedLocalStorage } from '@project/common/util/cached-local-storage';

const internalSeekWatchdogMs = 10_000;
const subtitleOffsetStorageKey = 'offset';
const initialPlaybackSettingsAutoHideDurationMs = 6000;
const playbackRateMismatchTolerance = 0.01;
const videoSyncRateComparisonEpsilon = 1e-6;
const subtitleOffsetNotificationKey = 'subtitle-offset';

const playbackPlanTraceDetails = <T extends IndexedSubtitleModel>(plan: PlaybackPlan<T>) => ({
    durationMs: plan.timelineSubtitles.durationMs,
    displaySubtitleCount: plan.timelineSubtitles.displaySubtitles.length,
    timelineBlockCount: plan.timelineSubtitles.blocks.length,
    playbackRate: plan.playbackRate,
    condensed: plan.condensed !== undefined,
    fastForwardPlaybackRate: plan.fastForward?.playbackRate,
    autoPauseResumeMode: plan.autoPause?.resume.mode,
    subtitleVisibility: plan.subtitleVisibility,
});

const playbackModeTransitionTraceDetails = ({ modes, added, removed }: PlayModeTransition) => ({
    modes: [...modes],
    added: [...added],
    removed: [...removed],
});

const playbackRateNotificationKey = 'playback-rate';

export interface PlaybackRateNotification {
    readonly key: typeof playbackRateNotificationKey;
    readonly locKey: string;
    readonly replacements: { readonly rate: string };
}

export function formatPlaybackRateNotification(playbackRate: number, locKey: string): PlaybackRateNotification {
    return {
        key: playbackRateNotificationKey,
        locKey,
        replacements: {
            rate: String(Number(playbackRate.toFixed(2))),
        },
    };
}

type Localizer = (locKey: string, replacements?: Record<string, unknown>) => string;

export const formatRecipeNotification = (name: string | null) => ({
    key: 'recipe',
    text: (localize: Localizer) =>
        localize('recipes.notification', { name: name ?? localize('pauseOnHoverMode.disabled') }),
});

export const formatRecipeSettingLockedNotification = (settingLocKey: string) => ({
    key: 'recipe-setting-locked',
    text: (localize: Localizer) => localize('recipes.settingLocked', { setting: localize(settingLocKey) }),
});

export interface SubtitleOffsetOptions {
    readonly notifyPlayer: boolean;
}

export interface InitialPlaybackSettings {
    readonly autoHideDuration: number;
    readonly playbackRate: number;
    readonly subtitleOffset: number;
    readonly playbackModeTransition: PlayModeTransition;
    readonly notifications: InitialPlaybackSettingsNotifications;
    readonly recipeName: string | null;
}

export type InitialPlaybackNotification =
    | { readonly type: 'message'; readonly message: string }
    | { readonly type: 'translation'; readonly notification: PlaybackRateNotification };

export interface InitialPlaybackSettingsNotifications {
    readonly offsetAndRate: InitialPlaybackNotification[];
}

type PlaybackRateSetting = 'playbackRate' | 'fastForwardModePlaybackRate';

interface ExternalAudioSource extends PlaybackAudioSource {
    readonly active: boolean;
    readonly onError: (error: unknown) => void;
}

export interface PlaybackEngineCallbacks {
    readonly pause: () => void;
    readonly selectToken: TokenSelectionControllerCallbacks['selectToken'];
    readonly clearAutoPauseTokenSelection: () => void;
    readonly play: () => Promise<void>;
    readonly seek: (timestampMs: number) => Promise<void>;
    readonly setPlaybackRate: (playbackRate: number) => void;
    readonly setMuted: (muted: boolean) => void;
    readonly setSubtitleOffset: (
        offset: number,
        options: SubtitleOffsetOptions,
        notificationKey: typeof subtitleOffsetNotificationKey
    ) => void;
    readonly playbackStateChanged: (state: PlaybackState) => void;
    readonly playbackPositionChanged: (position: number | undefined, ready: boolean) => void;
    readonly saveSettings: (settings: Partial<AsbplayerSettings>) => void;
    readonly recipeChanged: (name: string | null, transition: PlayModeTransition) => void;
    readonly settingChangeBlocked: (settingLocKey: string) => void;
    readonly playbackModesChanged: (transition: PlayModeTransition) => void;
    readonly initialPlaybackSettingsChanged: (settings: InitialPlaybackSettings) => void;
    readonly onError: (error: unknown) => void;
}

export interface PlaybackEngineOptions<T extends IndexedSubtitleModel> {
    readonly settingsProvider: SettingsProvider;
    readonly appIntegration: boolean;
    readonly autoPauseCorrectionDisabled: boolean;
    /**
     * Undoes the playback changes iOS makes on its own around a visibility change, which the owner reports
     * through visibilityChanged.
     */
    readonly guardBackgroundPlayback: boolean;
    readonly subtitles: readonly T[];
    readonly sources: readonly SubtitleSourceState[];
    readonly playbackModesDisabled: boolean;
    readonly playbackModesSuppressed: boolean;
    readonly playbackPositionKeys: readonly string[];
    readonly callbacks: PlaybackEngineCallbacks;
    readonly timingDriver: TimingDriver;
    /**
     * Whether the video is on screen. Converted audio drift is left uncorrected while it is not.
     * Media adapters without converted audio or a background playback guard can omit it.
     */
    readonly videoIsVisible?: () => boolean;
}

/**
 * Owns playback settings, plan lifecycle, timing, and discontinuity policy for a media adapter.
 * The caller owns the media controls and supplies them through callbacks. The media owners can
 * also notify of certain events through methods as well. Generally, PlaybackEngine should own
 * controlling the media and attaching to their related events. However things such as 'canplay' or
 * workarounds for certain sites should live outside this class to not complicate its responsibilities.
 *
 * Binding/VideoPlayer/Player
 * ├── Clock (VideoPlayer/Player)
 * └── PlaybackEngine
 *     ├── VideoFrameTimingDriver (Player: AnimationFrameTimingDriver)
 *     │   └── TimingUpdateQueue
 *     ├── PlaybackStateController
 *     ├── PlaybackModeController
 *     ├── PlaybackPositionController
 *     ├── AutoPauseController
 *     ├── SubtitleVisibilityController
 *     ├── TokenSelectionController
 *     ├── ExternalAudioController
 *     ├── BackgroundPlaybackController
 *     ├── PlaybackAudio
 *     ├── PlaybackPlan
 *     └── PlaybackPlanExecutor
 *         ├── PlaybackTimeline
 *         │   └── PlaybackTimelineCompiler
 *         ├── PlaybackTimelineRunner
 *         │   └── PlaybackTimelineCursor
 *         └── PlaybackTimelineLookaheadCursor
 */
export default class PlaybackEngine<T extends IndexedSubtitleModel> {
    private settings: AsbplayerSettings;
    private underlyingSettings: AsbplayerSettings = defaultSettings;
    private underlyingPlaybackModes?: Set<PlayMode>;
    private readonly appIntegration: boolean;
    private readonly autoPauseCorrectionDisabled: boolean;
    private readonly subtitleOffsetStorage = new CachedLocalStorage();
    private subtitleOffset = 0;
    private subtitles: readonly T[];
    private lastSubtitleEndMs?: number;
    private subtitleSources: readonly SubtitleSourceState[];
    private settingsReady = false;
    private sessionOpen = false;
    private playbackModesSuppressed: boolean;
    private plan: PlaybackPlan<T>;
    private readonly playbackModeController: PlaybackModeController;
    private readonly executor: PlaybackPlanExecutor<T>;
    private readonly callbacks: PlaybackEngineCallbacks;
    private readonly timingDriver: TimingDriver;
    private readonly playbackPositionController: PlaybackPositionController<T>;
    private readonly autoPauseController: AutoPauseController;
    private readonly subtitleVisibilityController: SubtitleVisibilityController;
    private readonly playbackStateController: PlaybackStateController<T>;
    private readonly tokenSelectionController: TokenSelectionController;
    private readonly externalAudioController: ExternalAudioController;
    private readonly backgroundPlaybackController: BackgroundPlaybackController;
    private readonly playbackAudio: PlaybackAudio;
    private externalAudioActive = false;
    private videoSyncRateFactor = 1;
    private readonly pendingSyncVideoRates: number[] = [];
    private externalAudioError: (error: unknown) => void;
    private originalMuted?: boolean;
    private autoPauseTimestampMs?: number;
    private readonly settingsProvider: SettingsProvider;
    private unbindOperationId = 0;
    private pauseOperationId = 0;
    private settingsChangedOperationId = 0;
    private lastProfile?: string;
    private settingsInitialization?: {
        readonly unbindOperationId: number;
        readonly promise: Promise<void>;
    };

    constructor({
        settingsProvider,
        appIntegration,
        autoPauseCorrectionDisabled,
        guardBackgroundPlayback,
        subtitles,
        sources,
        playbackModesDisabled,
        playbackModesSuppressed,
        playbackPositionKeys,
        callbacks,
        timingDriver,
        videoIsVisible = () => true,
    }: PlaybackEngineOptions<T>) {
        asbTrace('playback/lifecycle', 'Creating playback engine', {
            appIntegration,
            autoPauseCorrectionDisabled,
            playbackModesDisabled,
            playbackModesSuppressed,
            playbackPositionKeyCount: playbackPositionKeys.length,
            subtitleCount: subtitles.length,
        });
        this.settings = defaultSettings;
        this.appIntegration = appIntegration;
        this.autoPauseCorrectionDisabled = autoPauseCorrectionDisabled;
        this.settingsProvider = settingsProvider;
        this.subtitles = subtitles;
        this.subtitleSources = sources;
        this.lastSubtitleEndMs = this.calculateLastSubtitleEndMs();
        this.playbackModesSuppressed = playbackModesSuppressed;
        this.playbackModeController = new PlaybackModeController(new Set([PlayMode.normal]), playbackModesDisabled);
        this.callbacks = callbacks;
        this.externalAudioError = callbacks.onError;
        this.timingDriver = timingDriver;
        this.playbackAudio = new PlaybackAudio({
            onEvent: (event) => this.externalAudioController.audioEvent(event),
            onError: (error) => this.externalAudioController.audioError(error),
        });
        this.externalAudioController = new ExternalAudioController({
            videoState: () => this.videoPlaybackState(),
            videoIsVisible,
            audioState: () => this.playbackAudio.state(),
            play: () => this.play(),
            pause: () => this.pause({ forBuffering: true }),
            playAudio: () => this.playbackAudio.play(),
            pauseAudio: () => this.playbackAudio.pause(),
            seekAudio: (timestampMs) => this.playbackAudio.seek(timestampMs),
            audioSettingsChanged: (settings) =>
                this.playbackAudio.settingsChanged({
                    ...settings,
                    playbackRate: this.basePlaybackRate(settings.playbackRate),
                    muted: this.originalMuted ?? settings.muted,
                }),
            videoSyncRateChanged: (factor) => this.applyVideoSyncRateFactor(factor),
            onError: (error) => this.externalAudioError(error),
        });
        this.backgroundPlaybackController = new BackgroundPlaybackController(guardBackgroundPlayback, {
            videoState: () => this.videoPlaybackState(),
            videoIsVisible,
            play: () => this.play(),
            pause: () => this.pause(),
        });
        this.plan = this.buildPlan();
        this.subtitleVisibilityController = new SubtitleVisibilityController({
            automaticallyPaused: () => this.autoPauseController.automaticallyPaused,
            visibilityChanged: () => {
                if (!this.timingDriver.bound) return;
                asbTrace('playback/subtitles', 'Subtitle visibility state changed', {
                    subtitlesVisible: this.subtitleVisibilityController.subtitlesVisible,
                    timestampMs: this.timingDriver.currentTimeMs(),
                });
                this.playbackStateController.notify(this.timingDriver.currentTimeMs(), { force: true });
            },
        });
        this.autoPauseController = new AutoPauseController({
            play: () => this.play(),
            resumeDelayStarted: () => this.subtitleVisibilityController.autoPauseResumeDelayStarted(),
            autoResumeFailed: () => {
                this.tokenSelectionController.cancel();
                const snapshotCleared = this.clearAutoPauseTimestamp();
                asbTrace('playback/auto-pause', 'Automatic playback resume failed', {
                    snapshotCleared,
                    timestampMs: this.timingDriver.currentTimeMs(),
                });
                this.subtitleVisibilityController.autoPauseCancelled({ paused: this.timingDriver.paused() });
                if (snapshotCleared && this.timingDriver.bound) {
                    this.playbackStateController.notify(this.timingDriver.currentTimeMs(), { force: false });
                }
            },
            onError: (error) => {
                asbTrace('playback/error', 'Auto-pause controller error', { error });
                callbacks.onError(error);
            },
        });
        this.autoPauseController.replacePlan(this.plan.autoPause?.resume);
        this.subtitleVisibilityController.replacePlan(this.plan.subtitleVisibility, {
            paused: this.timingDriver.paused(),
        });

        const executorCallbacks: PlaybackPlanExecutorCallbacks<T> = {
            play: () => this.play(),
            paused: () => this.timingDriver.paused(),
            pause: ({ timestampMs, playbackModeSubtitlesAtPause }) => {
                this.autoPauseTimestampMs = timestampMs;
                this.autoPauseController.autoPaused(playbackModeSubtitlesAtPause);
                this.subtitleVisibilityController.autoPaused();
                this.pause();
                this.tokenSelectionController.autoPaused(timestampMs);
                void this.playbackPositionController.savePlaybackPosition(this.timingDriver.currentTimeMs());
            },
            seek: async (targetTimestampMs) => {
                await this.seek(targetTimestampMs);
            },
            setPlaybackRate: (playbackRate) => {
                if (!this.playbackSettingsActive || !Number.isFinite(playbackRate)) return;
                const targetPlaybackRate = playbackRate * this.videoSyncRateFactor;
                if (this.videoSyncRateFactor !== 1) this.recordPendingSyncVideoRate(targetPlaybackRate);
                this.callbacks.setPlaybackRate(targetPlaybackRate);
                const actualPlaybackRate = this.timingDriver.playbackRate();
                if (
                    actualPlaybackRate !== undefined &&
                    (!Number.isFinite(actualPlaybackRate) ||
                        Math.abs(actualPlaybackRate - targetPlaybackRate) > playbackRateMismatchTolerance)
                ) {
                    asbWarn('playback/rate', 'Playback rate command was not respected', {
                        requestedPlaybackRate: targetPlaybackRate,
                        actualPlaybackRate,
                    });
                }
                asbTrace('playback/rate', 'Applied playback plan rate command', {
                    actualPlaybackRate,
                    requestedPlaybackRate: targetPlaybackRate,
                    timestampMs: this.timingDriver.currentTimeMs(),
                });
            },
            correctAutoPause: async (targetTimestampMs) => {
                return this.correctTimestamp(targetTimestampMs, 'pause-correction');
            },
        };
        this.executor = new PlaybackPlanExecutor(this.plan, this.timingDriver.currentTimeMs(), executorCallbacks);
        this.tokenSelectionController = new TokenSelectionController(this.plan.tokenSelection, {
            paused: () => this.timingDriver.paused(),
            automaticallyPaused: () => this.autoPauseController.automaticallyPaused,
            subtitlesVisible: () => this.subtitleVisibilityController.subtitlesVisible,
            showingSubtitlesAt: (timestampMs) => this.executor.showingSubtitlesAt(timestampMs),
            hideSubtitlesForRepeatAt: (timestampMs) => this.executor.hideSubtitlesForRepeatAt(timestampMs),
            selectToken: callbacks.selectToken,
            clearPauseTokenSelection: callbacks.clearAutoPauseTokenSelection,
        });
        this.playbackPositionController = new PlaybackPositionController({
            playbackPositionKeys,
            currentTimeMs: () => this.timingDriver.currentTimeMs(),
            lastSubtitleEndMs: () => this.lastSubtitleEndMs,
            durationMs: () => this.timingDriver.durationMs(),
            subtitlesLoading: () => this.playbackPositionSubtitleStatus() === 'loading',
            subtitlesReadyAt: (timestampMs) => this.subtitlesReadyAt(timestampMs),
            subtitlesFailedAt: (timestampMs) => this.subtitlesFailedAt(timestampMs),
            callbacks: {
                saveSettings: callbacks.saveSettings,
                playbackPositionChanged: callbacks.playbackPositionChanged,
                seek: async (timestampMs) => {
                    await this.seek(timestampMs);
                },
                play: () => this.play(),
                showingSubtitlesAt: (timestampMs) =>
                    this.executor
                        .showingSubtitlesAt(timestampMs)
                        .filter(({ track }) => !this.subtitleTrackFailed(track)),
                onError: (error) => {
                    asbTrace('playback/error', 'Playback position controller error', { error });
                    callbacks.onError(error);
                },
            },
            settingsProvider,
        });
        this.playbackStateController = new PlaybackStateController({
            paused: () => this.timingDriver.paused(),
            automaticallyPaused: () => this.autoPauseController.automaticallyPaused,
            showingSubtitlesAt: (timestampMs) =>
                this.executor.showingSubtitlesAt(this.autoPauseTimestampMs ?? timestampMs),
            subtitlesVisible: () => this.subtitleVisibilityController.subtitlesVisible,
            hiddenSubtitleIndexesAt: (timestampMs) =>
                this.executor.hiddenSubtitleIndexesAt(this.autoPauseTimestampMs ?? timestampMs),
            hideSubtitlesForRepeatAt: (timestampMs) =>
                this.executor.hideSubtitlesForRepeatAt(this.autoPauseTimestampMs ?? timestampMs),
            invisibleSubtitlesAt: (timestampMs) =>
                this.executor.invisibleSubtitlesAt(this.autoPauseTimestampMs ?? timestampMs),
            playbackStateChanged: callbacks.playbackStateChanged,
            now: () => performance.now(),
        });
        this.timingDriver.setCallbacks({
            onTime: async (currentTimestampMs, { lookaheadTimestampMs }) => {
                const playbackStateLock = this.playbackStateController.lock(); // This update can trigger a lot of events
                try {
                    await this.executor.update(currentTimestampMs, { lookaheadTimestampMs });
                } finally {
                    this.playbackStateController.unlockAndNotify(playbackStateLock, this.timingDriver.currentTimeMs(), {
                        force: false,
                    });
                }
            },
            onPlaybackPaused: () => {
                const timestampMs = this.timingDriver.currentTimeMs();
                asbTrace('playback/state', 'Playback paused', {
                    playbackRate: this.timingDriver.playbackRate(),
                    timestampMs,
                });
                if (!this.settingsReady) return;
                this.subtitleVisibilityController.playbackPaused();
                this.playbackPositionController.playbackPaused();
                this.playbackStateController.reconcileAndNotify(
                    timestampMs,
                    (reconcileTimestampMs) => {
                        this.executor.reconcileAt(reconcileTimestampMs, { forcePlaybackRate: false });
                    },
                    { force: true }
                );
                this.tokenSelectionController.playbackPaused(timestampMs);
            },
            onSeekStarted: (cause) => this.seekStartedWithCause(cause),
            onDiscontinuity: (currentTimestampMs) => {
                this.playbackPositionController.discontinuity(currentTimestampMs);
                if (!this.settingsReady) return;
                const { cause } = this.executor.handleDiscontinuity(currentTimestampMs);
                if (cause !== 'internal-seek') {
                    asbTrace('playback/seek', 'Playback discontinuity handled', {
                        cause,
                        timestampMs: currentTimestampMs,
                    });
                    this.tokenSelectionController.seekStarted();
                    this.clearAutoPauseTimestamp();
                    this.autoPauseController.userSeeked();
                    this.subtitleVisibilityController.userSeeked({ paused: this.timingDriver.paused() });
                }
                this.playbackStateController.notify(currentTimestampMs, { force: true });
                if (cause !== 'internal-seek') this.tokenSelectionController.seeked(currentTimestampMs);
            },
            onCancel: (options) => this.executor.cancelPendingOperations(options),
            onPlaybackStarted: async () => {
                asbTrace('playback/state', 'Playback started', {
                    playbackRate: this.timingDriver.playbackRate(),
                    timestampMs: this.timingDriver.currentTimeMs(),
                });
                if (!this.settingsReady) return;
                this.clearAutoPauseTimestamp();
                this.tokenSelectionController.playbackStarted();
                this.autoPauseController.playbackStarted();
                this.subtitleVisibilityController.playbackStarted();
                await this.executor.playbackStarted();
                this.playbackStateController.notify(this.timingDriver.currentTimeMs(), { force: true });
            },
            onError: (error) => {
                asbTrace('playback/error', 'Playback timing error', { error });
                callbacks.onError(error);
            },
        });
        this.initializeSettings();
        asbTrace('playback/lifecycle', 'Created playback engine', {
            settingsReady: this.settingsReady,
            plan: playbackPlanTraceDetails(this.plan),
        });
    }

    private initializeSettings(): void {
        if (this.settingsReady) return;
        const unbindOperationId = this.unbindOperationId;
        if (this.settingsInitialization?.unbindOperationId === unbindOperationId) return;
        asbTrace('playback/settings', 'Starting playback settings initialization', {
            unbindOperationId,
        });
        const promise = this.loadSettings(unbindOperationId);
        this.settingsInitialization = { unbindOperationId, promise };
        void promise.finally(() => {
            if (this.settingsInitialization?.promise === promise) this.settingsInitialization = undefined;
        });
    }

    private async loadSettings(unbindOperationId: number): Promise<void> {
        try {
            while (true) {
                const settingsChangedOperationId = this.settingsChangedOperationId;
                const settings = await this.settingsProvider.getAll();
                const activeProfile = await this.settingsProvider.activeProfile();
                const profile = activeProfile?.name;
                if (settingsChangedOperationId !== this.settingsChangedOperationId) {
                    asbTrace(
                        'playback/settings',
                        'Retrying playback settings initialization after a concurrent update',
                        {
                            requestedSettingsChangedOperationId: settingsChangedOperationId,
                            currentSettingsChangedOperationId: this.settingsChangedOperationId,
                        }
                    );
                    continue;
                }
                if (unbindOperationId !== this.unbindOperationId) {
                    asbTrace('playback/settings', 'Discarding playback settings initialization after teardown', {
                        unbindOperationId,
                        currentUnbindOperationId: this.unbindOperationId,
                    });
                    return;
                }
                this.underlyingPlaybackModes = undefined;
                this.underlyingSettings = settings;
                this.settings = settings;
                this.lastProfile = profile;
                this.settingsReady = true;
                asbTrace('playback/settings', 'Playback settings initialized', {
                    activeRecipeId: settings.activeRecipeId,
                    lastPlaybackModes: settings.lastPlaybackModes,
                    profile,
                    settingsChangedOperationId,
                });
                if (this.sessionOpen) this.initializePlaybackSettings({ sessionStart: true });
                else this.rebuildPlan();
                this.playbackPositionController.settingsChanged(settings);
                return;
            }
        } catch (error) {
            asbTrace('playback/error', 'Playback settings initialization failed', { error });
            this.callbacks.onError(error);
        }
    }

    /** Uses the live offset during playback and the startup preference before subtitles are bound. */
    get currentSubtitleOffset(): number {
        return this.subtitleFeaturesEnabled ? this.subtitleOffset : this.lastSubtitleOffset;
    }

    get lastSubtitleOffset(): number {
        if (!this.settings.rememberSubtitleOffset) return 0;
        if (this.appIntegration) return this.settings.lastSubtitleOffset;
        const value = this.subtitleOffsetStorage.get(subtitleOffsetStorageKey);
        return value === null ? 0 : Number(value);
    }

    get playbackModes(): Set<PlayMode> {
        return this.playbackModeController.playModes;
    }

    private initialPlaybackSettingsNotifications({
        playbackRate,
        fastForwarding,
        subtitleOffset,
        showPlaybackRate,
    }: {
        readonly playbackRate: number;
        readonly fastForwarding: boolean;
        readonly subtitleOffset: number;
        readonly showPlaybackRate: boolean;
    }): InitialPlaybackSettingsNotifications {
        const offsetAndRate: InitialPlaybackNotification[] = [];
        if (subtitleOffset !== 0) offsetAndRate.push({ type: 'message', message: formatAsSignedMs(subtitleOffset) });
        if (showPlaybackRate && this.settings.playbackRateNotificationEnabled && playbackRate !== 1) {
            offsetAndRate.push({
                type: 'translation',
                notification: formatPlaybackRateNotification(
                    playbackRate,
                    fastForwarding ? 'info.fastForwardPlaybackRate' : 'info.playbackRate'
                ),
            });
        }
        return {
            offsetAndRate,
        };
    }

    private get playbackSettingsActive(): boolean {
        return this.sessionOpen && this.settingsReady;
    }

    private get subtitleFeaturesEnabled(): boolean {
        return this.playbackSettingsActive && this.subtitles.length > 0;
    }

    private get recipe() {
        return this.subtitleFeaturesEnabled ? activeRecipe(this.settings) : undefined;
    }

    bind(): void {
        if (!this.settingsReady) this.initializeSettings();
        if (this.sessionOpen) return;
        this.sessionOpen = true;
        this.playbackStateController.bind();
        this.timingDriver.bind(this.onVideoPlaybackEvent);
        this.playbackAudio.bind();
        this.backgroundPlaybackController.bind();
        this.updateOriginalAudioMuting();
        this.externalAudioController.bind();
        this.timingDriver.onDurationChange();
        if (this.settingsReady) this.initializePlaybackSettings({ sessionStart: true });
        this.playbackPositionController.bind();
    }

    private initializePlaybackSettings({ sessionStart }: { readonly sessionStart: boolean }): void {
        if (this.subtitleFeaturesEnabled) this.settings = settingsWithActiveRecipe(this.underlyingSettings);
        const recipe = this.recipe;
        const playbackModeTransition = this.playbackModeController.setModes(this.recipePlaybackModes());
        const previousPlaybackRate = this.executor.playbackRate;
        const initializePlaybackRate = sessionStart || recipe !== undefined;
        this.rebuildPlan({ initializePlaybackRate });

        const subtitleOffset = this.subtitleFeaturesEnabled ? this.lastSubtitleOffset : 0;
        if (this.subtitleFeaturesEnabled) {
            this.subtitleOffset = subtitleOffset;
            this.callbacks.setSubtitleOffset(subtitleOffset, { notifyPlayer: false }, subtitleOffsetNotificationKey);
        }
        const playbackRate = this.executor.playbackRate;
        const notifications = this.initialPlaybackSettingsNotifications({
            playbackRate,
            fastForwarding: this.executor.isFastForwarding,
            subtitleOffset,
            showPlaybackRate: initializePlaybackRate || playbackRate !== previousPlaybackRate,
        });
        this.callbacks.initialPlaybackSettingsChanged({
            autoHideDuration: initialPlaybackSettingsAutoHideDurationMs,
            playbackRate,
            subtitleOffset,
            playbackModeTransition,
            notifications,
            recipeName: recipe?.name ?? null,
        });
        this.timingDriver.setFrameTimingEnabled(this.subtitleFeaturesEnabled);
        this.playbackStateController.notify(this.timingDriver.currentTimeMs(), { force: true });
    }

    unbind(): void {
        ++this.unbindOperationId;
        if (!this.sessionOpen) return;

        const recipe = this.recipe;
        const saveSettings = this.settingsReady;
        this.externalAudioController.unbind();
        this.pendingSyncVideoRates.length = 0;
        this.sessionOpen = false;
        this.playbackAudio.unbind();
        this.timingDriver.unbind();
        this.restoreOriginalAudioMuting();
        this.playbackPositionController.unbind();
        if (saveSettings) {
            // Playback positions are persisted separately by PlaybackPositionController.
            this.callbacks.saveSettings({
                ...(!recipe ? { lastPlaybackModes: this.settings.lastPlaybackModes } : {}),
                ...(this.appIntegration ? { lastSubtitleOffset: this.settings.lastSubtitleOffset } : {}),
                rememberPlaybackRate: this.underlyingSettings.rememberPlaybackRate,
                ...(this.settings.rememberPlaybackRate && !recipe
                    ? {
                          playbackRate: this.settings.playbackRate,
                          fastForwardModePlaybackRate: this.settings.fastForwardModePlaybackRate,
                      }
                    : {}),
            });
        }
        if (!recipe) this.underlyingSettings = this.settings;
        this.resetPlaybackSettings();
        asbTrace('playback/lifecycle', 'Playback engine unbound', { saveSettings });
    }

    profileChanged(profile?: string): void {
        if (this.lastProfile === profile) return;
        asbTrace('playback/settings', 'Playback profile changed', {
            previousProfile: this.lastProfile,
            profile,
        });
        ++this.unbindOperationId;
        ++this.settingsChangedOperationId;
        this.settingsReady = false;
        this.timingDriver.setFrameTimingEnabled(false);
        this.playbackPositionController.profileChanged();
        this.resetPlaybackSettings();
        this.initializeSettings();
    }

    private resetPlaybackSettings(): void {
        this.tokenSelectionController.cancel('teardown');
        this.clearAutoPauseTimestamp();
        this.autoPauseController.cancel();
        this.subtitleVisibilityController.cancel();
        this.settings = this.underlyingSettings;
        this.underlyingPlaybackModes = undefined;
        this.playbackModeController.setModes(new Set([PlayMode.normal]));
        this.rebuildPlan();
    }

    private subtitleTrackFailed(track: number): boolean {
        return this.subtitleSources.some((source) => source.track === track && source.status === 'failed');
    }

    private calculateLastSubtitleEndMs(): number | undefined {
        if (this.subtitleSources.some(({ status }) => status === 'loading')) return;
        let endMs: number | undefined;
        for (const subtitle of this.subtitles) {
            if (!this.subtitleTrackFailed(subtitle.track)) endMs = Math.max(endMs ?? -Infinity, subtitle.end);
        }
        return endMs;
    }

    settingsChanged(settings: AsbplayerSettings): void {
        this.tokenSelectionController.cancel();
        ++this.settingsChangedOperationId;
        if (!this.settingsReady) {
            asbTrace('playback/settings', 'Deferring playback settings update until initialization completes', {
                settingsChangedOperationId: this.settingsChangedOperationId,
            });
            return;
        }
        if (!this.sessionOpen) {
            this.underlyingSettings = settings;
            this.settings = settings;
            this.playbackPositionController.settingsChanged(settings);
            this.rebuildPlan();
            return;
        }
        const rememberPlaybackModesNow =
            !this.settings.rememberPlaybackModes && settings.rememberPlaybackModes && this.subtitleFeaturesEnabled;
        asbTrace('playback/settings', 'Applying playback settings update', {
            bound: this.timingDriver.bound,
            rememberPlaybackModesNow,
            settingsChangedOperationId: this.settingsChangedOperationId,
        });
        // PlaybackEngine is the single source of truth for these settings and may not push updates to the settings from outside.
        // For playbackRate, this has a side effect of ignoring changes in the UI for the current playback. This is acceptable and
        // means that playback rate in the UI is for init only, live playback rate changes must be through other means.
        const previousRecipeId = this.settings.activeRecipeId;
        const previousRecipe = this.recipe;
        if (!previousRecipe) {
            this.underlyingSettings = this.settings;
            this.underlyingPlaybackModes = this.subtitleFeaturesEnabled
                ? this.playbackModeController.playModes
                : undefined;
        }
        this.underlyingSettings = {
            ...settings,
            playbackRate: this.underlyingSettings.playbackRate,
            fastForwardModePlaybackRate: this.underlyingSettings.fastForwardModePlaybackRate,
            lastPlaybackModes: this.underlyingSettings.lastPlaybackModes,
            ...(this.appIntegration ? { lastSubtitleOffset: this.settings.lastSubtitleOffset } : {}),
        };
        this.settings = this.subtitleFeaturesEnabled
            ? settingsWithActiveRecipe(this.underlyingSettings)
            : this.underlyingSettings;
        const recipe = this.recipe;
        const recipeChanged = JSON.stringify(previousRecipe) !== JSON.stringify(recipe);
        if (recipeChanged) {
            const modes = recipe
                ? new Set(recipe.playbackModes)
                : (this.underlyingPlaybackModes ?? playbackModesFromSettings(this.underlyingSettings));
            const transition = this.playbackModeController.setModes(modes);
            const planChanged = this.rebuildPlan({ initializePlaybackRate: true });
            asbTrace('playback/recipe', 'Playback recipe changed', {
                previousRecipeId,
                activeRecipeId: this.settings.activeRecipeId,
                previousRecipeName: previousRecipe?.name ?? null,
                recipeName: recipe?.name ?? null,
                recipeSettingKeys: Object.keys(recipe?.settings ?? {}),
                modeTransition: playbackModeTransitionTraceDetails(transition),
                planChanged,
            });
            this.callbacks.recipeChanged(recipe?.name ?? null, transition);
        }
        this.playbackPositionController.settingsChanged(settings);
        if (recipeChanged) return;
        if (rememberPlaybackModesNow && !recipe) {
            this.applyPlaybackModeTransition(this.playbackModeController.setModes(this.recipePlaybackModes()), {
                savePlaybackModes: false,
                rebuildWhenUnchanged: true,
            });
        } else {
            this.rebuildPlan();
        }
    }

    playbackPositionKeysChanged(playbackPositionKeys: readonly string[], options: { isNewSource: boolean }): void {
        asbTrace('playback/position', 'Playback position keys changed', {
            isNewSource: options.isNewSource,
            keyCount: playbackPositionKeys.length,
        });
        this.playbackPositionController.playbackPositionKeysChanged(playbackPositionKeys, options);
    }

    /** Failed tracks can have partial cues. Only surviving tracks can satisfy resume. */
    private playbackPositionSubtitleStatus(): SubtitleSourceStatus {
        if (this.subtitleSources.some(({ status }) => status === 'loading')) return 'loading';
        if (this.lastSubtitleEndMs === undefined && this.subtitleSources.some(({ status }) => status === 'failed')) {
            return 'failed';
        }
        return 'complete';
    }

    private subtitlesFailedAt(timestampMs: number): boolean {
        return (
            this.playbackPositionSubtitleStatus() !== 'loading' &&
            this.subtitleSources.some(({ status }) => status === 'failed') &&
            (this.lastSubtitleEndMs === undefined || timestampMs >= this.lastSubtitleEndMs)
        );
    }

    private subtitlesReadyAt(timestampMs: number): boolean {
        if (this.playbackPositionSubtitleStatus() === 'failed') return false;
        const pendingTracks = new Set(
            this.subtitleSources.filter((source) => source.status === 'loading').map((source) => source.track)
        );
        for (let index = this.subtitles.length - 1; index >= 0 && pendingTracks.size; --index) {
            const cue = this.subtitles[index];
            if (cue.start <= timestampMs) break;
            pendingTracks.delete(cue.track);
        }
        return pendingTracks.size === 0;
    }

    subtitlesChanged(
        subtitles: readonly T[],
        {
            timingChanged = true,
            sources,
        }: {
            readonly timingChanged?: boolean;
            readonly sources: readonly SubtitleSourceState[];
        }
    ): void {
        const preserveTokenSelection = this.tokenSelectionController.subtitlesChanged(this.subtitles, subtitles);
        const previousSubtitleCount = this.subtitles.length;
        const hadSubtitles = previousSubtitleCount > 0;
        const previousRecipe = this.recipe;
        const byKey = indexCuesByKey(subtitles);
        const existingTimingUnchanged =
            this.subtitles.length > 0 &&
            this.subtitles.every((old) => {
                const cue = old.source && byKey.get(subtitleKey(old));
                return cue && cue.start === old.start && cue.end === old.end;
            });
        const snapshotCleared = timingChanged && !existingTimingUnchanged && this.clearAutoPauseTimestamp();
        this.subtitles = subtitles;
        this.subtitleSources = sources;
        this.lastSubtitleEndMs = this.calculateLastSubtitleEndMs();
        asbTrace('playback/subtitles', 'Playback subtitles changed', {
            hadSubtitles,
            newSubtitleCount: subtitles.length,
            previousSubtitleCount,
            snapshotCleared,
            timingChanged,
        });
        if (this.playbackSettingsActive) {
            if (!hadSubtitles && subtitles.length > 0) {
                this.underlyingSettings = this.settings;
                this.initializePlaybackSettings({ sessionStart: false });
            } else if (hadSubtitles && !subtitles.length) {
                this.timingDriver.setFrameTimingEnabled(false);
                this.clearAutoPauseTimestamp();
                this.autoPauseController.cancel();
                this.subtitleVisibilityController.cancel();
                this.tokenSelectionController.cancel();
                if (previousRecipe) this.settings = this.underlyingSettings;
                this.underlyingPlaybackModes = undefined;
                const transition = this.playbackModeController.setModes(new Set([PlayMode.normal]));
                this.rebuildPlan({ initializePlaybackRate: previousRecipe !== undefined });
                if (transition.added.size || transition.removed.size) this.callbacks.playbackModesChanged(transition);
                this.playbackStateController.notify(this.timingDriver.currentTimeMs(), { force: true });
            } else if (hadSubtitles) {
                const planChanged = this.rebuildPlan({ preserveTokenSelection });
                if (planChanged && !timingChanged) this.reevaluatePausedSelection();
                if (!planChanged && snapshotCleared) {
                    this.playbackStateController.notify(this.timingDriver.currentTimeMs(), { force: false });
                }
            }
        }
        this.playbackPositionController.subtitlesChanged();
    }

    private reevaluatePausedSelection(): void {
        if (!this.timingDriver.bound) return;
        this.tokenSelectionController.reevaluatePausedSelection(
            this.autoPauseTimestampMs ?? this.timingDriver.currentTimeMs()
        );
    }

    private recipePlaybackModes(): Set<PlayMode> {
        const recipe = this.recipe;
        if (!this.subtitleFeaturesEnabled) return new Set([PlayMode.normal]);
        return recipe ? new Set(recipe.playbackModes) : playbackModesFromSettings(this.settings);
    }

    private recipeBlocks(
        settingLocKey: string,
        {
            action,
            requestedValue,
            notifyBlocked = true,
        }: { readonly action: string; readonly requestedValue?: number; readonly notifyBlocked?: boolean }
    ): boolean {
        const recipe = this.recipe;
        if (!recipe) return false;
        if (action !== 'change-playback-rate' || requestedValue !== this.executor.playbackRate || notifyBlocked) {
            asbTrace('playback/recipe', 'Setting change blocked by playback recipe', {
                activeRecipeId: this.settings.activeRecipeId,
                recipeName: recipe.name,
                settingLocKey,
                action,
                requestedValue,
            });
        }
        if (notifyBlocked) this.callbacks.settingChangeBlocked(settingLocKey);
        return true;
    }

    playbackRateChanged(
        playbackRate: number,
        { notifyBlocked = false }: { readonly notifyBlocked?: boolean } = {}
    ):
        | {
              readonly notify: boolean;
              /** Effective media rate, including adaptive interpolation. */
              readonly playbackRate: number;
              readonly notification: PlaybackRateNotification;
          }
        | undefined {
        if (!this.playbackSettingsActive) {
            asbTrace('playback/rate', 'Ignoring playback rate change before playback settings are active', {
                playbackRate,
            });
            return;
        }
        const pendingSyncIndex = this.pendingSyncVideoRates.findIndex(
            (rate) => Math.abs(playbackRate - rate) < videoSyncRateComparisonEpsilon
        );
        if (pendingSyncIndex !== -1) {
            const observedRate = this.timingDriver.playbackRate();
            const isStaleSyncEvent =
                this.videoSyncRateFactor !== 1 ||
                (observedRate !== undefined && Math.abs(observedRate - playbackRate) >= videoSyncRateComparisonEpsilon);
            if (isStaleSyncEvent) {
                this.pendingSyncVideoRates.splice(pendingSyncIndex, 1);
                return;
            }
            this.pendingSyncVideoRates.length = 0;
        }
        if (
            this.videoSyncRateFactor !== 1 &&
            Math.abs(playbackRate - this.executor.playbackRate * this.videoSyncRateFactor) <
                videoSyncRateComparisonEpsilon
        ) {
            return;
        }
        if (this.playbackModesSuppressed) {
            asbTrace('playback/rate', 'Ignoring playback rate change while playback modes are suppressed', {
                playbackRate,
                expectedPlaybackRate: this.executor.playbackRate,
            });
            if (
                Math.abs(
                    (this.timingDriver.playbackRate() ?? 0) - this.executor.playbackRate * this.videoSyncRateFactor
                ) >= videoSyncRateComparisonEpsilon
            ) {
                this.executor.reconcileAt(this.timingDriver.currentTimeMs(), { forcePlaybackRate: true });
            }
            return;
        }
        if (this.recipe) {
            this.recipeBlocks('settings.playbackRate', {
                action: 'change-playback-rate',
                requestedValue: playbackRate,
                notifyBlocked,
            });
            if (
                Math.abs(
                    (this.timingDriver.playbackRate() ?? 0) - this.executor.playbackRate * this.videoSyncRateFactor
                ) >= videoSyncRateComparisonEpsilon
            ) {
                this.executor.reconcileAt(this.timingDriver.currentTimeMs(), { forcePlaybackRate: true });
            }
            const setting = this.playbackRateSetting();
            return {
                notify: false,
                playbackRate: this.executor.playbackRate,
                notification: formatPlaybackRateNotification(
                    this.settings[setting],
                    setting === 'fastForwardModePlaybackRate' ? 'info.fastForwardPlaybackRate' : 'info.playbackRate'
                ),
            };
        }
        const setting = this.playbackRateSetting();
        if (playbackRate === this.executor.playbackRate) {
            return this.updatePlaybackRateSetting(setting, this.settings[setting]);
        }
        return this.updatePlaybackRateSetting(setting, playbackRate);
    }

    private playbackRateSetting(): PlaybackRateSetting {
        return this.executor.isFastForwarding || this.executor.comprehensionControlled
            ? 'fastForwardModePlaybackRate'
            : 'playbackRate';
    }

    private updatePlaybackRateSetting(
        setting: PlaybackRateSetting,
        playbackRate: number
    ): ReturnType<typeof this.playbackRateChanged> {
        const locKey = setting === 'fastForwardModePlaybackRate' ? 'info.fastForwardPlaybackRate' : 'info.playbackRate';
        const notification = formatPlaybackRateNotification(this.settings[setting], locKey);
        const normalizedPlaybackRate = normalizePlaybackRate(playbackRate);
        if (normalizedPlaybackRate === undefined || normalizedPlaybackRate === this.settings[setting]) {
            asbTrace('playback/rate', 'Ignoring unchanged or invalid playback rate', {
                normalizedPlaybackRate,
                requestedPlaybackRate: playbackRate,
                setting,
            });
            if (
                Math.abs(
                    (this.timingDriver.playbackRate() ?? 0) - this.executor.playbackRate * this.videoSyncRateFactor
                ) >= videoSyncRateComparisonEpsilon
            ) {
                this.executor.reconcileAt(this.timingDriver.currentTimeMs(), { forcePlaybackRate: true });
            }
            return { notify: false, playbackRate: this.executor.playbackRate, notification };
        }
        const previousPlaybackRate = this.settings[setting];
        this.settings = { ...this.settings, [setting]: normalizedPlaybackRate };
        const planChanged = this.rebuildPlan();
        asbTrace('playback/rate', 'Playback rate changed', {
            comprehensionControlled: this.executor.comprehensionControlled,
            effectivePlaybackRate: this.executor.playbackRate,
            fastForwarding: this.executor.isFastForwarding,
            planChanged,
            previousPlaybackRate,
            requestedPlaybackRate: playbackRate,
            setting,
            playbackRate: normalizedPlaybackRate,
        });
        if (!planChanged) {
            return {
                notify: false,
                playbackRate: this.executor.playbackRate,
                notification: formatPlaybackRateNotification(this.settings[setting], locKey),
            };
        }
        if (this.settings.rememberPlaybackRate) {
            this.callbacks.saveSettings({ [setting]: normalizedPlaybackRate });
        }
        return {
            notify: this.settings.playbackRateNotificationEnabled,
            playbackRate: this.executor.playbackRate,
            notification: formatPlaybackRateNotification(normalizedPlaybackRate, locKey),
        };
    }

    subtitleOffsetChanged(offset: number, options: SubtitleOffsetOptions): void {
        if (!this.subtitleFeaturesEnabled) {
            asbTrace('playback/subtitles', 'Ignoring subtitle offset change without active subtitles', { offset });
            return;
        }
        asbTrace('playback/subtitles', 'Subtitle offset changed', {
            appIntegration: this.appIntegration,
            notifyPlayer: options.notifyPlayer,
            offset,
        });
        this.subtitleOffset = offset;
        if (this.appIntegration) {
            this.settings = { ...this.settings, lastSubtitleOffset: offset };
            this.underlyingSettings = { ...this.underlyingSettings, lastSubtitleOffset: offset };
            this.callbacks.saveSettings({ lastSubtitleOffset: offset });
        } else {
            this.subtitleOffsetStorage.set(subtitleOffsetStorageKey, String(offset));
        }
        this.callbacks.setSubtitleOffset(offset, options, subtitleOffsetNotificationKey);
        this.playbackStateController.notify(this.timingDriver.currentTimeMs(), { force: true });
    }

    adjustPlaybackRate(delta: number): ReturnType<typeof this.playbackRateChanged> {
        if (!this.playbackSettingsActive) {
            asbTrace('playback/rate', 'Ignoring playback rate adjustment before playback settings are active', {
                delta,
            });
            return;
        }
        if (this.playbackModesSuppressed) {
            asbTrace('playback/rate', 'Ignoring playback rate adjustment while playback modes are suppressed', {
                delta,
            });
            return;
        }
        if (this.recipeBlocks('settings.playbackRate', { action: 'adjust-playback-rate', requestedValue: delta })) {
            return;
        }
        const setting = this.playbackRateSetting();
        const playbackRate = this.settings[setting];
        const locKey = setting === 'fastForwardModePlaybackRate' ? 'info.fastForwardPlaybackRate' : 'info.playbackRate';
        if (!delta || !Number.isFinite(delta)) {
            asbTrace('playback/rate', 'Ignoring invalid playback rate adjustment', {
                currentPlaybackRate: playbackRate,
                delta,
            });
            return {
                notify: false,
                playbackRate: this.executor.playbackRate,
                notification: formatPlaybackRateNotification(playbackRate, locKey),
            };
        }
        return this.updatePlaybackRateSetting(setting, playbackRate + delta);
    }

    durationChanged(durationMs: number): void {
        if (!this.settingsReady) return;
        const previousDurationMs = this.plan.timelineSubtitles.durationMs;
        if (!Number.isFinite(durationMs) || durationMs === previousDurationMs) {
            asbTrace('playback/plan', 'Ignoring unchanged or invalid duration change', {
                durationMs,
                previousDurationMs,
            });
            return;
        }
        asbTrace('playback/plan', 'Playback duration changed', { durationMs, previousDurationMs });
        this.rebuildPlan();
        this.playbackPositionController.subtitlesChanged();
    }

    playbackModesSuppressedChanged(suppressed: boolean): void {
        if (this.playbackModesSuppressed === suppressed) {
            asbTrace('playback/mode', 'Ignoring unchanged playback mode suppression', { suppressed });
            return;
        }
        asbTrace('playback/mode', 'Playback mode suppression changed', {
            previousSuppressed: this.playbackModesSuppressed,
            suppressed,
        });
        this.playbackModesSuppressed = suppressed;
        this.rebuildPlan({ initializePlaybackRate: true });
    }

    togglePlaybackMode(targetMode: PlayMode): void {
        if (
            this.recipeBlocks('settings.playbackModes', { action: 'toggle-playback-mode', requestedValue: targetMode })
        ) {
            return;
        }
        if (!this.subtitleFeaturesEnabled) {
            asbTrace('playback/mode', 'Ignoring playback mode toggle without active subtitles', { targetMode });
            return;
        }
        const transition = this.playbackModeController.transition(targetMode);
        this.applyPlaybackModeTransition(transition, { savePlaybackModes: true, rebuildWhenUnchanged: false });
    }

    cycleAutoPauseResumeMode(): AutoPauseResumeModeNotification | undefined {
        if (this.recipeBlocks('settings.autoPauseResumeMode', { action: 'cycle-auto-pause-resume-mode' })) return;
        if (!this.subtitleFeaturesEnabled) {
            asbTrace('playback/auto-pause', 'Ignoring auto-pause resume mode change without active subtitles');
            return;
        }
        const autoPauseResumeMode = nextAutoPauseResumeMode(this.settings.autoPauseResumeMode);
        this.settings = { ...this.settings, autoPauseResumeMode };
        const planChanged = this.rebuildPlan();
        this.callbacks.saveSettings({ autoPauseResumeMode });
        asbTrace('playback/auto-pause', 'Auto-pause resume mode changed', {
            autoPauseResumeMode,
            planChanged,
        });
        return formatAutoPauseResumeModeNotification(autoPauseResumeMode);
    }

    toggleSubtitleVisibility(): SubtitleVisibilityNotification | undefined {
        if (this.recipeBlocks('settings.subtitleVisibility', { action: 'toggle-subtitle-visibility' })) return;
        if (!this.subtitleFeaturesEnabled) {
            asbTrace('playback/subtitles', 'Ignoring subtitle visibility toggle without active subtitles');
            return;
        }
        const subtitleVisibility = nextSubtitleVisibility(this.settings.subtitleVisibility);
        this.settings = { ...this.settings, subtitleVisibility };
        const planChanged = this.rebuildPlan();
        this.callbacks.saveSettings({ subtitleVisibility });
        asbTrace('playback/subtitles', 'Subtitle visibility changed', {
            planChanged,
            subtitleVisibility,
        });
        return formatSubtitleVisibilityNotification(subtitleVisibility);
    }

    dismissPlaybackPosition(): void {
        asbTrace('playback/position', 'Dismissing remembered playback position');
        this.playbackPositionController.dismissPlaybackPosition();
    }

    async resumePlaybackPosition(): Promise<void> {
        asbTrace('playback/position', 'Resuming remembered playback position');
        try {
            await this.playbackPositionController.resumePlaybackPosition();
            asbTrace('playback/position', 'Handled remembered playback position request', {
                timestampMs: this.timingDriver.currentTimeMs(),
            });
        } catch (error) {
            asbError('playback/error', 'Failed to resume remembered playback position', { error });
            throw error;
        }
    }

    /** Reports a discontinuity from a non-standard media adapter, such as Disney+'s page-script seek event. */
    seeked(timestampMs: number): void {
        if (!this.timingDriver.bound) return;
        if (this.timingDriver.externalSeekEvents) {
            asbTrace('playback/seek', 'Received external seek completion', { timestampMs });
            this.timingDriver.externalSeeked!(timestampMs);
            return;
        }
        const { cause } = this.executor.handleDiscontinuity(timestampMs);
        if (cause !== 'internal-seek') {
            this.tokenSelectionController.seekStarted();
            this.clearAutoPauseTimestamp();
            this.autoPauseController.userSeeked();
            this.subtitleVisibilityController.userSeeked({ paused: this.timingDriver.paused() });
        }
        this.playbackStateController.notify(timestampMs, { force: true });
        if (cause !== 'internal-seek') this.tokenSelectionController.seeked(timestampMs);
    }

    /** Reports that a seek operation has started from a non-standard media adapter, such as Disney+'s page-script seek event. */
    seekStarted(): void {
        if (!this.timingDriver.bound) return;
        if (this.timingDriver.externalSeekEvents) {
            asbTrace('playback/seek', 'Received external seek start');
            this.timingDriver.externalSeekStarted!();
            return;
        }
        asbTrace('playback/seek', 'Received seek start');
        this.seekStartedWithCause('user-seek');
        this.executor.cancelPendingOperations({ preserveExpectedDiscontinuity: false });
    }

    private seekStartedWithCause(cause: PlaybackTimelineTransitionCause): void {
        if (!this.settingsReady || cause === 'internal-seek') return;
        this.tokenSelectionController.seekStarted();
        const snapshotCleared = this.clearAutoPauseTimestamp();
        this.autoPauseController.userSeeked();
        this.subtitleVisibilityController.userSeeked({ paused: this.timingDriver.paused() });
        if (snapshotCleared && this.timingDriver.bound) {
            this.playbackStateController.notify(this.timingDriver.currentTimeMs(), { force: false });
        }
    }

    /** Reports that a seek operation has been canceled from a non-standard media adapter, such as Disney+'s page-script seek event. */
    seekCanceled(): void {
        if (!this.timingDriver.bound) return;
        if (this.timingDriver.externalSeekEvents) {
            asbTrace('playback/seek', 'Received external seek cancellation');
            this.timingDriver.externalSeekCanceled!();
            return;
        }
        asbTrace('playback/seek', 'Received seek cancellation');
        this.timingDriver.cancelExpectedInternalSeek();
        this.executor.cancelPendingOperations({ preserveExpectedDiscontinuity: false });
    }

    private buildPlan(): PlaybackPlan<T> {
        const displaySubtitles = this.subtitles;
        const effectiveModes =
            this.playbackModesSuppressed || this.subtitles.length === 0
                ? new Set([PlayMode.normal])
                : this.playbackModeController.playModes;

        return buildPlaybackPlan({
            sources: this.subtitleSources.filter((source) =>
                isTrackSeekable(this.settings.seekableTracks, source.track)
            ),
            subtitles: displaySubtitles.filter((subtitle) =>
                isTrackSeekable(this.settings.seekableTracks, subtitle.track)
            ),
            displaySubtitles,
            durationMs: this.timingDriver.durationMs(),
            playModes: effectiveModes,
            autoPausePreference: this.settings.autoPausePreference,
            subtitleTriggerStartOffset: this.settings.subtitleTriggerStartOffset,
            subtitleTriggerEndOffset: this.settings.subtitleTriggerEndOffset,
            subtitleTriggerGapEndOffset: this.settings.subtitleTriggerGapEndOffset,
            subtitleTriggerGapStartOffset: this.settings.subtitleTriggerGapStartOffset,
            repeatCountPreference: this.settings.repeatCountPreference,
            repeatsBeforeShowingSubtitles: this.settings.repeatsBeforeShowingSubtitles,
            condensedPlaybackMinimumSkipIntervalMs: this.settings.streamingCondensedPlaybackMinimumSkipIntervalMs,
            playbackRate: this.playbackModesSuppressed ? 1 : this.settings.playbackRate,
            fastForwardModePlaybackRate: this.settings.fastForwardModePlaybackRate,
            fastForwardPlaybackMinimumSkipIntervalMs: this.settings.fastForwardPlaybackMinimumSkipIntervalMs,
            autoPauseResumeMode: this.settings.autoPauseResumeMode,
            autoPauseResumeDelayMs: this.settings.autoPauseResumeDelayMs,
            autoPauseFixedDurationMs: this.settings.autoPauseFixedDurationMs,
            autoPauseMinimumDurationMs: this.settings.autoPauseMinimumDurationMs,
            autoPauseMaximumDurationMs: this.settings.autoPauseMaximumDurationMs,
            autoPauseTimePerCharacterMs: this.settings.autoPauseTimePerCharacterMs,
            subtitleVisibility: this.settings.subtitleVisibility,
            dictionaryTracks: this.settings.dictionaryTracks,
        });
    }

    /**
     * We prefer simply rebuilding the plan unconditionally rather than trying to optimize for specific cases.
     * It takes <1ms to build thus completely negligible. Any runtime check that can be encoded as a part of
     * the plan or timeline should as rebuilding to update them is always preferred. It also serves to simplify
     * the overall logic by reducing runtime checks.
     */
    private rebuildPlan(
        options: { readonly initializePlaybackRate?: boolean; readonly preserveTokenSelection?: boolean } = {}
    ): boolean {
        const plan = this.buildPlan();
        const planChanged = !playbackPlansEqual(this.plan, plan);
        asbTrace('playback/plan', 'Rebuilt playback plan', {
            currentTimestampMs: this.timingDriver.bound ? this.timingDriver.currentTimeMs() : undefined,
            initializePlaybackRate: options.initializePlaybackRate === true,
            plan: playbackPlanTraceDetails(plan),
            planChanged,
            playbackModes: [...this.playbackModeController.playModes],
            playbackModesSuppressed: this.playbackModesSuppressed,
        });
        if (planChanged) {
            const subtitleVisibilityChanged = this.plan.subtitleVisibility !== plan.subtitleVisibility;
            this.plan = plan;
            const autoPauseResumeChanged = this.autoPauseController.replacePlan(this.plan.autoPause?.resume);
            if (autoPauseResumeChanged || subtitleVisibilityChanged) this.clearAutoPauseTimestamp();
            this.subtitleVisibilityController.replacePlan(this.plan.subtitleVisibility, {
                paused: this.timingDriver.paused(),
            });
            if (autoPauseResumeChanged) {
                this.subtitleVisibilityController.autoPauseCancelled({ paused: this.timingDriver.paused() });
            }
            this.executor.replacePlan(this.plan, this.timingDriver.currentTimeMs(), {
                forcePlaybackRate: options.initializePlaybackRate,
            });
            this.tokenSelectionController.replacePlan(this.plan.tokenSelection, {
                preservePending: options.preserveTokenSelection ?? false,
            });
            if (this.playbackSettingsActive) {
                this.playbackStateController.notify(this.timingDriver.currentTimeMs(), { force: true });
            }
        } else if (options.initializePlaybackRate) {
            this.executor.initializePlaybackRate(this.timingDriver.currentTimeMs());
        }
        return planChanged;
    }

    private clearAutoPauseTimestamp(): boolean {
        if (this.autoPauseTimestampMs === undefined) return false;
        this.autoPauseTimestampMs = undefined;
        return true;
    }

    private applyPlaybackModeTransition(
        transition: PlayModeTransition,
        options: { readonly savePlaybackModes: boolean; readonly rebuildWhenUnchanged: boolean }
    ): void {
        asbTrace('playback/mode', 'Applying playback mode transition', {
            ...playbackModeTransitionTraceDetails(transition),
            rebuildWhenUnchanged: options.rebuildWhenUnchanged,
            savePlaybackModes: options.savePlaybackModes,
        });
        if (!transition.added.size && !transition.removed.size) {
            if (options.rebuildWhenUnchanged) this.rebuildPlan();
            return;
        }
        this.rebuildPlan();
        if (options.savePlaybackModes) {
            const lastPlaybackModes = [...transition.modes];
            this.settings = { ...this.settings, lastPlaybackModes };
            this.callbacks.saveSettings({ lastPlaybackModes });
        }
        this.callbacks.playbackModesChanged(transition);
    }

    externalAudioChanged(source: ExternalAudioSource): void {
        this.externalAudioActive = source.active;
        this.externalAudioError = source.onError;
        this.playbackAudio.sourceChanged({
            element: source.element,
            source: source.active ? source.source : undefined,
        });
        if (this.sessionOpen) this.updateOriginalAudioMuting();
        this.externalAudioController.trackChanged(source.active);
    }

    bufferPlan(currentTimeMs: number, query: MediaBufferPlanQuery): MediaBufferPlan {
        return this.executor.bufferPlan(currentTimeMs, query);
    }

    private basePlaybackRate(observedRate: number): number {
        if (this.videoSyncRateFactor === 1) return observedRate;
        return this.playbackSettingsActive ? this.executor.playbackRate : observedRate / this.videoSyncRateFactor;
    }

    private recordPendingSyncVideoRate(targetRate: number): void {
        if (!this.pendingSyncVideoRates.some((rate) => Math.abs(rate - targetRate) < videoSyncRateComparisonEpsilon)) {
            this.pendingSyncVideoRates.push(targetRate);
        }
    }

    private applyVideoSyncRateFactor(factor: number): void {
        if (this.videoSyncRateFactor === factor) return;
        const baseRate = this.basePlaybackRate(this.timingDriver.playbackRate() ?? 1);
        this.videoSyncRateFactor = factor;
        if (Number.isFinite(baseRate) && baseRate > 0) {
            const targetRate = baseRate * factor;
            if (factor !== 1) this.recordPendingSyncVideoRate(targetRate);
            this.callbacks.setPlaybackRate(targetRate);
        }
    }

    private videoPlaybackState(): VideoPlaybackState {
        return this.timingDriver.mediaState();
    }

    private updateOriginalAudioMuting(): void {
        if (!this.externalAudioActive) {
            this.restoreOriginalAudioMuting();
            return;
        }
        this.originalMuted ??= this.videoPlaybackState().muted;
        this.callbacks.setMuted(true);
    }

    private restoreOriginalAudioMuting(): void {
        if (this.originalMuted === undefined) return;
        this.callbacks.setMuted(this.originalMuted);
        this.originalMuted = undefined;
    }

    private readonly onVideoPlaybackEvent = (event: VideoPlaybackEvent): void => {
        if (event === 'pause-requested') {
            this.pause();
        } else if (event === 'play-requested') {
            void this.play().catch((error: unknown) => this.callbacks.onError(error));
        } else {
            this.externalAudioController.videoEvent(event);
            this.backgroundPlaybackController.videoEvent(event);
            if (event === 'ended') this.playbackPositionController.playbackPaused();
        }
    };

    /** Notifies that the page was hidden or shown. */
    visibilityChanged(): void {
        if (this.sessionOpen) this.backgroundPlaybackController.visibilityChanged();
    }

    private pause({ forBuffering = false }: { readonly forBuffering?: boolean } = {}): void {
        if (!forBuffering) this.externalAudioController.pauseRequested();
        this.backgroundPlaybackController.pauseCommanded({ forBuffering });
        ++this.pauseOperationId;
        this.callbacks.pause();
    }

    private async play(): Promise<void> {
        const pauseOperationId = this.pauseOperationId;
        this.backgroundPlaybackController.playCommanded();
        try {
            await this.callbacks.play();
        } catch (error) {
            this.backgroundPlaybackController.playFailed();
            if (error instanceof Error && error.name === 'AbortError' && pauseOperationId !== this.pauseOperationId) {
                asbTrace('playback/player', 'Video play interrupted by a requested pause', { error });
                return;
            }
            throw error;
        }
    }

    /** Returns the confirmed timestamp after seeking, or undefined if the seek did not complete. */
    async seek(timestampMs: number): Promise<number | undefined> {
        const targetTimestampMs = this.clampTimestamp(timestampMs);
        if (targetTimestampMs !== timestampMs) {
            asbTrace('playback/seek', 'Clamped seek target', {
                requestedTimestampMs: timestampMs,
                targetTimestampMs,
            });
        }
        return this.performSeek(targetTimestampMs, 'seek');
    }

    private async correctTimestamp(
        timestampMs: number,
        warningCommand: 'pause-correction'
    ): Promise<{ seekIssued: boolean }> {
        if (this.autoPauseCorrectionDisabled) return { seekIssued: false };
        const targetTimestampMs = this.clampTimestamp(timestampMs);
        if (Math.abs(this.timingDriver.currentTimeMs() - targetTimestampMs) < playbackPlanCorrectionToleranceMs) {
            return { seekIssued: false };
        }
        await this.performSeek(targetTimestampMs, warningCommand);
        return { seekIssued: true };
    }

    private async performSeek(
        targetTimestampMs: number,
        warningCommand: 'seek' | 'pause-correction'
    ): Promise<number | undefined> {
        if (!this.timingDriver.bound) {
            await this.callbacks.seek(targetTimestampMs);
            return this.timingDriver.currentTimeMs();
        }
        if (warningCommand === 'seek') {
            asbTrace('playback/seek', 'Starting internal seek', {
                currentTimestampMs: this.timingDriver.currentTimeMs(),
                targetTimestampMs,
            });
        }
        const seekCompletion = this.timingDriver.beginInternalSeek();
        let watchdogHandle: ReturnType<typeof setTimeout> | undefined;
        const watchdog = new Promise<'cancelled'>((resolve) => {
            watchdogHandle = setTimeout(() => {
                asbTrace('playback/seek', 'Internal seek watchdog timed out', {
                    targetTimestampMs,
                    timeoutMs: internalSeekWatchdogMs,
                });
                asbWarn('playback/seek', 'Internal seek did not complete before the watchdog timeout', {
                    targetTimestampMs,
                    timeoutMs: internalSeekWatchdogMs,
                });
                this.timingDriver.cancelExpectedInternalSeek();
                resolve('cancelled');
            }, internalSeekWatchdogMs);
        });
        try {
            await this.callbacks.seek(targetTimestampMs);
            const completion = await Promise.race([seekCompletion, watchdog]);
            if (completion !== 'completed') {
                asbTrace('playback/seek', 'Internal seek did not complete', {
                    completion,
                    targetTimestampMs,
                });
                return;
            }
            this.warnIfTimestampMismatch(warningCommand, targetTimestampMs);
            const actualTimestampMs = this.timingDriver.currentTimeMs();
            const playbackPositionTimestampMs =
                Math.abs(actualTimestampMs - targetTimestampMs) > maximumInternalSeekMismatchMs
                    ? actualTimestampMs
                    : targetTimestampMs;
            void this.playbackPositionController.savePlaybackPosition(playbackPositionTimestampMs);
            if (warningCommand === 'seek') {
                asbTrace('playback/seek', 'Finished internal seek', {
                    actualTimestampMs,
                    playbackPositionTimestampMs,
                    targetTimestampMs,
                });
            }
            return actualTimestampMs;
        } catch (error) {
            asbTrace('playback/error', 'Internal seek failed', { error, targetTimestampMs, warningCommand });
            this.timingDriver.cancelExpectedInternalSeek();
            throw error;
        } finally {
            if (watchdogHandle !== undefined) clearTimeout(watchdogHandle);
        }
    }

    private warnIfTimestampMismatch(command: 'seek' | 'pause-correction', targetTimestampMs: number): void {
        const actualTimestampMs = this.timingDriver.currentTimeMs();
        const frameTimeMs = this.timingDriver.frameTimeMs();
        if (frameTimeMs <= 0 || Math.abs(actualTimestampMs - targetTimestampMs) <= frameTimeMs / 2) return;
        asbTrace('playback/seek', `${command} timestamp mismatch`, {
            actualTimestampMs,
            frameTimeMs,
            targetTimestampMs,
        });
        asbWarn('playback/seek', `${command} command has a timestamp mismatch`, {
            targetTimestampMs,
            actualTimestampMs,
            frameTimeMs,
        });
    }

    private clampTimestamp(timestampMs: number): number {
        if (!Number.isFinite(timestampMs)) return 0;
        const durationMs = this.timingDriver.durationMs();
        if (!Number.isFinite(durationMs)) return Math.max(0, timestampMs);
        return Math.max(0, Math.min(durationMs, timestampMs));
    }
}
