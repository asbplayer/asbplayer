import type { IndexedSubtitleModel } from '@project/common';
import type { AsbplayerSettings, SettingsProvider, PlaybackPosition } from '@project/common/settings';
import { asbTrace } from '@project/common/util/log';

export const minimumPlaybackPositionMs = 30_000;
const playbackCompletionFraction = 0.95;
export const playbackPositionSaveIntervalMs = 10_000;
export const maxPlaybackPositions = 25;

export interface PlaybackPositionRememberSettings {
    readonly lastPlaybackPositions: PlaybackPosition[];
}

export const playbackPositionFromSettings = (
    { lastPlaybackPositions }: PlaybackPositionRememberSettings,
    fileNames: readonly string[]
): number | undefined => {
    let position: number | undefined;
    for (const playbackPosition of lastPlaybackPositions) {
        if (!fileNames.includes(playbackPosition.fileName) || !Number.isFinite(playbackPosition.position)) continue;
        if (position === undefined || playbackPosition.position < position) position = playbackPosition.position;
    }
    return position;
};

export const upsertPlaybackPositions = (
    lastPlaybackPositions: readonly PlaybackPosition[],
    fileNames: readonly string[],
    position: number
): PlaybackPosition[] => {
    const updatedPlaybackPositions = lastPlaybackPositions.slice();
    for (let index = fileNames.length - 1; index >= 0; index--) {
        const fileName = fileNames[index];
        const existing = updatedPlaybackPositions.findIndex((p) => p.fileName === fileName);
        if (existing !== -1) updatedPlaybackPositions.splice(existing, 1);
        updatedPlaybackPositions.unshift({ fileName, position });
        if (updatedPlaybackPositions.length > maxPlaybackPositions) updatedPlaybackPositions.pop();
    }
    return updatedPlaybackPositions;
};

export interface PlaybackPositionControllerCallbacks<T extends IndexedSubtitleModel> {
    readonly saveSettings: (settings: Partial<AsbplayerSettings>) => void;
    readonly playbackPositionChanged: (position: number | undefined, ready: boolean) => void;
    readonly seek: (timestampMs: number) => Promise<void>;
    readonly play: () => Promise<void>;
    readonly showingSubtitlesAt: (timestampMs: number) => readonly T[];
    readonly onError: (error: unknown) => void;
}

export interface PlaybackPositionControllerOptions<T extends IndexedSubtitleModel> {
    readonly playbackPositionKeys: readonly string[];
    readonly currentTimeMs: () => number;
    readonly durationMs: () => number;
    readonly subtitlesLoading: () => boolean;
    readonly lastSubtitleEndMs: () => number | undefined;
    readonly subtitlesReadyAt: (timestampMs: number) => boolean;
    readonly subtitlesFailedAt: (timestampMs: number) => boolean;
    readonly settingsProvider: SettingsProvider;
    readonly callbacks: PlaybackPositionControllerCallbacks<T>;
}

/** Controller for managing playback positions for resume on next session. */
export default class PlaybackPositionController<T extends IndexedSubtitleModel> {
    private settings?: AsbplayerSettings;
    private readonly currentTimeMs: () => number;
    private readonly durationMs: () => number;
    private readonly subtitlesLoading: () => boolean;
    private readonly lastSubtitleEndMs: () => number | undefined;
    private readonly subtitlesReadyAt: (timestampMs: number) => boolean;
    private readonly subtitlesFailedAt: (timestampMs: number) => boolean;
    private readonly settingsProvider: SettingsProvider;
    private readonly callbacks: PlaybackPositionControllerCallbacks<T>;
    private restoreKeys: readonly string[];
    private lastSavedTimestampMs?: number;
    private hasOfferedRestorePosition = false;
    private pendingTimestampMs?: number;
    private resumeRequested = false; // The user accepted the offer before subtitle coverage was ready.
    private resumeReady = true; // Last announced readiness; repeated cue batches must not reopen the offer.
    private resumeOperationId = 0;
    private skipInitialDiscontinuity = true;
    private bound = false;
    private playbackPositionSaveTimer?: ReturnType<typeof setInterval>;
    private saveOperation: Promise<void> = Promise.resolve();
    private saveOperationId = 0;

    constructor({
        playbackPositionKeys,
        currentTimeMs,
        durationMs,
        subtitlesLoading,
        lastSubtitleEndMs,
        subtitlesReadyAt,
        subtitlesFailedAt,
        settingsProvider,
        callbacks,
    }: PlaybackPositionControllerOptions<T>) {
        this.restoreKeys = this.normalizePlaybackPositionKeys(playbackPositionKeys);
        this.currentTimeMs = currentTimeMs;
        this.durationMs = durationMs;
        this.subtitlesLoading = subtitlesLoading;
        this.lastSubtitleEndMs = lastSubtitleEndMs;
        this.subtitlesReadyAt = subtitlesReadyAt;
        this.subtitlesFailedAt = subtitlesFailedAt;
        this.settingsProvider = settingsProvider;
        this.callbacks = callbacks;
    }

    bind(): void {
        if (this.bound) return;
        this.bound = true;
        this.updateSaveTimer();
        this.restorePlaybackPosition();
    }

    unbind(): void {
        this.bound = false;
        this.updateSaveTimer();
        this.dismissPlaybackPosition();
        this.hasOfferedRestorePosition = false;
        this.lastSavedTimestampMs = undefined;
        this.skipInitialDiscontinuity = true;
    }

    private updateSaveTimer(): void {
        if (this.bound && this.settings && this.restoreKeys.length > 0) {
            this.playbackPositionSaveTimer ??= setInterval(() => {
                void this.savePlaybackPosition(this.currentTimeMs());
            }, playbackPositionSaveIntervalMs);
        } else if (this.playbackPositionSaveTimer !== undefined) {
            clearInterval(this.playbackPositionSaveTimer);
            this.playbackPositionSaveTimer = undefined;
        }
    }

    cancelPendingSaves(): void {
        ++this.saveOperationId;
    }

    profileChanged(): void {
        asbTrace('playback/position', 'Resetting playback position controller for profile change');
        this.cancelPendingSaves();
        this.settings = undefined;
        this.updateSaveTimer();
        this.dismissPlaybackPosition();
        this.hasOfferedRestorePosition = false;
        this.lastSavedTimestampMs = undefined;
    }

    settingsChanged(settings: AsbplayerSettings): void {
        this.settings = settings;
        this.updateSaveTimer();
        asbTrace('playback/position', 'Updated playback position settings');
        this.restorePlaybackPosition();
    }

    playbackPositionKeysChanged(
        playbackPositionKeys: readonly string[],
        { isNewSource }: { isNewSource: boolean }
    ): void {
        const restoreKeys = this.normalizePlaybackPositionKeys(playbackPositionKeys);
        if (isNewSource) {
            this.resumeRequested = false;
            ++this.resumeOperationId;
        }
        if (this.samePlaybackPositionKeys(this.restoreKeys, restoreKeys)) return;

        asbTrace('playback/position', 'Changed playback position restore keys', {
            isNewSource,
            keyCount: restoreKeys.length,
        });
        if (isNewSource || !restoreKeys.length) {
            this.dismissPlaybackPosition();
            this.hasOfferedRestorePosition = false;
        }
        this.restoreKeys = restoreKeys;
        this.updateSaveTimer();
        this.lastSavedTimestampMs = undefined;
        this.restorePlaybackPosition();
    }

    playbackPaused(): void {
        void this.savePlaybackPosition(this.currentTimeMs());
    }

    discontinuity(timestampMs: number): void {
        if (this.skipInitialDiscontinuity) {
            this.skipInitialDiscontinuity = false;
            return;
        }
        void this.savePlaybackPosition(timestampMs);
    }

    savePlaybackPosition(timestampMs: number): Promise<void> {
        if (!this.settings) return Promise.resolve();
        const restoreKeys = this.restoreKeys;
        if (!restoreKeys.length || !Number.isFinite(timestampMs)) {
            return Promise.resolve();
        }

        const belowMinimum = timestampMs < minimumPlaybackPositionMs;
        if (belowMinimum && this.pendingTimestampMs !== undefined) return Promise.resolve();
        if (belowMinimum || this.playbackCompletedAt(timestampMs)) {
            this.lastSavedTimestampMs = timestampMs;
            return this.removeRememberedPlaybackPositions();
        }

        if (this.lastSavedTimestampMs === timestampMs) return Promise.resolve();
        this.lastSavedTimestampMs = timestampMs;
        this.settings = {
            ...this.settings,
            lastPlaybackPositions: upsertPlaybackPositions(
                this.settings.lastPlaybackPositions,
                restoreKeys,
                Math.max(0, timestampMs)
            ),
        };
        return this.enqueueLastPlaybackPositions((lastPlaybackPositions) =>
            upsertPlaybackPositions(lastPlaybackPositions, restoreKeys, Math.max(0, timestampMs))
        );
    }

    dismissPlaybackPosition(): void {
        this.resumeRequested = false;
        ++this.resumeOperationId;
        if (this.pendingTimestampMs === undefined) return;
        asbTrace('playback/position', 'Dismissed remembered playback position', {
            timestampMs: this.pendingTimestampMs,
        });
        this.pendingTimestampMs = undefined;
        this.callbacks.playbackPositionChanged(undefined, true);
    }

    subtitlesChanged(): void {
        const position = this.pendingTimestampMs;
        if (position === undefined) {
            this.restorePlaybackPosition();
            return;
        }
        if (this.subtitlesFailedAt(position)) {
            this.dismissPlaybackPosition();
            return;
        }
        if (this.playbackCompletedAt(position)) {
            this.dismissPlaybackPosition();
            void this.removeRememberedPlaybackPositions();
            return;
        }
        const ready = this.subtitlesReadyAt(position);
        if (this.resumeRequested && ready) {
            void this.resumePlaybackPosition().catch(this.callbacks.onError);
        } else if (ready !== this.resumeReady) {
            this.resumeReady = ready;
            this.callbacks.playbackPositionChanged(position, ready);
        }
    }

    async resumePlaybackPosition(): Promise<void> {
        const position = this.pendingTimestampMs;
        if (position === undefined) return;
        if (!this.subtitlesReadyAt(position)) {
            this.resumeRequested = true;
            return;
        }

        asbTrace('playback/position', 'Resuming remembered playback position from controller', {
            timestampMs: position,
        });
        this.dismissPlaybackPosition();
        const operationId = this.resumeOperationId;
        const subtitle = this.callbacks.showingSubtitlesAt(position)[0];
        const targetTimestampMs = subtitle?.start ?? position;
        asbTrace('playback/position', 'Seeking to remembered playback position', { targetTimestampMs });
        await this.callbacks.seek(targetTimestampMs);
        if (operationId === this.resumeOperationId) await this.callbacks.play();
    }

    private normalizePlaybackPositionKeys(keys: readonly string[]): string[] {
        return [...new Set(keys.filter((key) => key.trim().length > 0))].sort();
    }

    private samePlaybackPositionKeys(first: readonly string[], second: readonly string[]): boolean {
        return first.length === second.length && first.every((key, index) => key === second[index]);
    }

    private removeRememberedPlaybackPositions(): Promise<void> {
        if (!this.settings) return Promise.resolve();
        const restoreKeys = this.restoreKeys;
        const lastPlaybackPositions = this.settings.lastPlaybackPositions.filter(
            ({ fileName }) => !restoreKeys.includes(fileName)
        );
        if (lastPlaybackPositions.length === this.settings.lastPlaybackPositions.length) return Promise.resolve();
        asbTrace('playback/position', 'Removing remembered playback positions', {
            restoreKeyCount: restoreKeys.length,
        });
        this.settings = {
            ...this.settings,
            lastPlaybackPositions,
        };
        return this.enqueueLastPlaybackPositions((lastPlaybackPositions) =>
            lastPlaybackPositions.filter(({ fileName }) => !restoreKeys.includes(fileName)).length ===
            lastPlaybackPositions.length
                ? [...lastPlaybackPositions]
                : lastPlaybackPositions.filter(({ fileName }) => !restoreKeys.includes(fileName))
        );
    }

    /**
     * Serializes this controller's position updates and reads the latest persisted positions before each write so
     * concurrent playback owners can preserve positions written before their read. The read/modify/write sequence is
     * is hard to make globally atomic, so this is best-effort and may result in dropped updates if multiple owners
     * write at the same time. Considering the frequency of writes, this approach balances consistency with complexity.
     */
    private enqueueLastPlaybackPositions(
        update: (lastPlaybackPositions: readonly PlaybackPosition[]) => PlaybackPosition[]
    ): Promise<void> {
        const saveOperationId = this.saveOperationId;
        this.saveOperation = this.saveOperation
            .catch(() => undefined)
            .then(async () => {
                if (saveOperationId !== this.saveOperationId || !this.settings) return;
                const existingPositions = await this.settingsProvider.getSingle('lastPlaybackPositions');
                if (saveOperationId !== this.saveOperationId || !this.settings) return;
                const lastPlaybackPositions = update(existingPositions);
                if (
                    lastPlaybackPositions.length === existingPositions.length &&
                    lastPlaybackPositions.every((position, index) => position === existingPositions[index])
                ) {
                    return;
                }
                this.settings = { ...this.settings, lastPlaybackPositions };
                this.callbacks.saveSettings({ lastPlaybackPositions });
            });
        void this.saveOperation.catch((error) => {
            asbTrace('playback/error', 'Failed to persist playback positions', { error });
            this.callbacks.onError(error);
        });
        return this.saveOperation;
    }

    private restorePlaybackPosition(): void {
        if (!this.settings) return;
        if (!this.restoreKeys.length || !this.bound || this.hasOfferedRestorePosition) {
            return;
        }

        const position = playbackPositionFromSettings(this.settings, this.restoreKeys);
        if (position !== undefined && this.subtitlesFailedAt(position)) return;
        this.hasOfferedRestorePosition = true;
        if (position === undefined) {
            asbTrace('playback/position', 'No remembered playback position found', {
                restoreKeyCount: this.restoreKeys.length,
            });
            return;
        }
        if (position < minimumPlaybackPositionMs) {
            asbTrace('playback/position', 'Discarding remembered playback position below restore threshold', {
                position,
            });
            void this.removeRememberedPlaybackPositions();
            return;
        }
        if (this.playbackCompletedAt(position)) {
            asbTrace('playback/position', 'Discarding remembered position near playback end', { position });
            void this.removeRememberedPlaybackPositions();
            return;
        }

        this.pendingTimestampMs = position;
        this.resumeReady = this.subtitlesReadyAt(position);
        asbTrace('playback/position', 'Offered remembered playback position', { position });
        this.callbacks.playbackPositionChanged(position, this.resumeReady);
    }

    private playbackCompletedAt(timestampMs: number): boolean {
        const durationMs = this.durationMs();
        if (!Number.isFinite(durationMs) || durationMs <= 0 || timestampMs < durationMs * playbackCompletionFraction) {
            return false;
        }
        if (this.subtitlesLoading()) return false;
        const lastSubtitleEndMs = this.lastSubtitleEndMs();
        return lastSubtitleEndMs === undefined || timestampMs >= lastSubtitleEndMs;
    }
}
