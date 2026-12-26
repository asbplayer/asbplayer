import { mediaBufferedStartToleranceMs } from '@project/common/playback/media/media';
import type {
    AudioPlaybackEvent,
    AudioPlaybackSettings,
    AudioPlaybackState,
    VideoPlaybackEvent,
    VideoPlaybackState,
} from '@project/common/playback/media/media';
import { asbError, asbTrace, asbWarn } from '@project/common/util/log';

const seekSyncThresholdMs = 60;
const audioFinishedToleranceMs = 150;
const playableAheadMarginMs = 50;
const playSyncThresholdMs = 250;
const softSyncThresholdMs = 200;
const softSyncClearMs = 50;
const softSyncSettleMs = 500;
const videoSyncRateCooldownMs = 1_500;
const videoSyncRateStallWindowMs = 1_000;
const videoSyncRateWorsenToleranceMs = 150;
const audioResumeWaitMinMs = 150;
const audioResumeWaitMaxMs = 500;
const hardSeekThresholdMs = 750;
const hardSeekCooldownMs = 1_500;
const videoStallToleranceMs = 5;
const videoSyncRateAdjustment = 0.1;
const minPlaybackRateFloor = 0.1;
const driftCheckIntervalMs = 250;
// An iOS installed web app paused in the background for about 5 s cannot start audio from Now Playing until it is
// opened again (https://bugs.webkit.org/show_bug.cgi?id=243258). Converted audio's play() stays pending or its clock
// stands still, and audio the video plays itself does not start either. Setting navigator.audioSession.type to
// 'playback' and sending Now Playing actions straight to the player instead of through the parent relay did not
// help. Keeping audio playing while paused might, at the cost of battery and other apps' audio. So rather than let
// the muted video run ahead silently, it is held until the audio clock moves.
const audioStartTimeoutMs = 1_000;

interface ExternalAudioControllerCallbacks {
    readonly videoState: () => VideoPlaybackState;
    readonly videoIsVisible: () => boolean;
    readonly audioState: () => AudioPlaybackState;
    readonly play: () => Promise<void>;
    readonly pause: () => void;
    readonly playAudio: () => Promise<boolean>;
    readonly pauseAudio: () => void;
    readonly seekAudio: (timestampMs: number) => void;
    readonly audioSettingsChanged: (settings: AudioPlaybackSettings) => void;
    readonly videoSyncRateChanged: (factor: number) => void;
    readonly onError: (error: unknown) => void;
}

type HoldState = 'none' | 'buffering' | 'audio-start';

/** Coordinates on-demand external audio using media state and engine callbacks, without browser elements or events. */
export default class ExternalAudioController {
    private active = false;
    private bound = false;
    private holdState: HoldState = 'none';
    private internallyPausing = false;
    private videoWaiting = false;
    private playbackFailureLogged = false;
    private audioClock?: { readonly timeMs: number; readonly stillSinceMs: number };
    private generation = 0;
    private lastAudioDiscontinuityAtMs?: number;
    private lastVideoSyncRateChangeAtMs?: number;
    private lastObservedVideoTimeMs?: number;
    private videoSyncRateFactor = 1;
    private videoSyncRateBaselineAbsDriftMs?: number;
    private videoSyncRateDisabled = false;
    private interval?: ReturnType<typeof setInterval>;

    constructor(private readonly callbacks: ExternalAudioControllerCallbacks) {}

    private trace(message: string, details?: unknown): void {
        asbTrace('audio/controller', message, {
            active: this.active,
            bound: this.bound,
            generation: this.generation,
            video: this.callbacks.videoState(),
            audio: this.callbacks.audioState(),
            holdState: this.holdState,
            internallyPausing: this.internallyPausing,
            videoWaiting: this.videoWaiting,
            videoSyncRateFactor: this.videoSyncRateFactor,
            videoSyncRateDisabled: this.videoSyncRateDisabled,
            details,
        });
    }

    private resetTransientState(clearBufferingResume: boolean): void {
        clearInterval(this.interval);
        this.interval = undefined;
        this.videoWaiting = false;
        this.audioClock = undefined;
        this.lastObservedVideoTimeMs = undefined;
        this.lastAudioDiscontinuityAtMs = undefined;
        this.videoSyncRateBaselineAbsDriftMs = undefined;
        this.setVideoSyncRateFactor(1);
        this.lastVideoSyncRateChangeAtMs = undefined;
        this.videoSyncRateDisabled = false;
        if (clearBufferingResume) {
            this.holdState = 'none';
            this.internallyPausing = false;
        } else if (this.holdState === 'audio-start') {
            this.holdState = 'buffering';
        }
    }

    bind(): void {
        if (this.bound) return;
        this.bound = true;
        this.attach();
    }

    unbind(): void {
        this.bound = false;
        ++this.generation;
        this.callbacks.pauseAudio();
        this.resetTransientState(true);
    }

    trackChanged(active: boolean): void {
        ++this.generation;
        this.active = active;
        this.trace('Converted audio track changed');
        this.playbackFailureLogged = false;
        this.resetTransientState(!active);
        if (this.bound) this.attach();
    }

    pauseRequested(): void {
        const wasHoldingForAudioStart = this.holdState === 'audio-start';
        this.holdState = 'none';
        if (!wasHoldingForAudioStart) return;
        this.audioClock = undefined;
        this.callbacks.pauseAudio();
    }

    videoEvent(event: VideoPlaybackEvent): void {
        if (!this.bound || !this.active) return;
        switch (event) {
            case 'play':
            case 'playing':
                this.play();
                break;
            case 'pause':
            case 'ended':
                this.lastObservedVideoTimeMs = undefined;
                this.setVideoSyncRateFactor(1);
                this.applyAudioSettings();
                // An audio-start hold keeps the pending audio play and its stillness clock intact.
                if (this.holdState !== 'audio-start') {
                    this.audioClock = undefined;
                    this.callbacks.pauseAudio();
                }
                if (this.internallyPausing) {
                    this.internallyPausing = false;
                } else {
                    this.holdState = 'none';
                    if (event === 'pause' && !this.callbacks.audioState().seeking) this.synchronizeTime('pause'); // Pre-align paused audio so resume avoids a seek stall.
                }
                break;
            case 'seeking':
                this.lastObservedVideoTimeMs = undefined;
                this.synchronizeTime('seeking');
                break;
            case 'seeked': {
                this.lastObservedVideoTimeMs = undefined;
                const audio = this.callbacks.audioState();
                const driftMs = Math.abs(audio.currentTimeMs - this.callbacks.videoState().currentTimeMs);
                if (audio.paused || (!audio.seeking && driftMs > hardSeekThresholdMs)) this.synchronizeTime('seeked');
                if (!this.callbacks.videoState().paused) this.play();
                break;
            }
            case 'waiting':
                this.videoWaiting = true;
                this.audioClock = undefined;
                this.lastObservedVideoTimeMs = undefined;
                this.setVideoSyncRateFactor(1);
                this.callbacks.pauseAudio();
                break;
            case 'canplay':
                this.videoWaiting = false;
                this.canPlay();
                break;
            case 'ratechange':
            case 'volumechange':
                this.applyAudioSettings();
                break;
        }
    }

    audioEvent(event: AudioPlaybackEvent): void {
        if (!this.bound || !this.active) return;
        if (event === 'waiting') {
            if (!this.audioFinished()) this.pauseForAudio();
        } else {
            this.canPlay();
        }
    }

    audioError(error: unknown): void {
        if (!this.bound || !this.active) return;
        this.pauseForAudio();
        this.holdState = 'none';
        asbError('audio/playback', 'Converted audio media error', { error });
        this.callbacks.onError(error);
    }

    private attach(): void {
        if (!this.active) return;
        this.applyAudioSettings();
        this.synchronizeTime('attach');
        if (!this.callbacks.videoState().paused) this.play();
        else if (this.holdState !== 'none') this.canPlay();
        this.interval = setInterval(() => this.correctDrift(), driftCheckIntervalMs);
    }

    private setVideoSyncRateFactor(factor: number, driftMs?: number): void {
        if (this.videoSyncRateFactor === factor) return;
        const previousVideoSyncRateFactor = this.videoSyncRateFactor;
        this.videoSyncRateFactor = factor;
        this.videoSyncRateBaselineAbsDriftMs = factor === 1 || driftMs === undefined ? undefined : Math.abs(driftMs);
        // Only record timestamps for active sync nudges (or clearing after an active nudge); pause/waiting/seek resets
        // must not look like a recent nudge that caused a stall on resume.
        this.lastVideoSyncRateChangeAtMs = factor !== 1 || driftMs !== undefined ? performance.now() : undefined;
        this.callbacks.videoSyncRateChanged(factor);
        if (driftMs !== undefined) {
            this.trace('Adjusting muted video playback rate to sync with audio', {
                driftMs,
                previousVideoSyncRateFactor,
                videoSyncRateFactor: factor,
            });
        }
    }

    private applyAudioSettings(): void {
        this.callbacks.audioSettingsChanged(this.callbacks.videoState());
    }

    private audioFinished(): boolean {
        const audio = this.callbacks.audioState();
        const timestampMs = this.callbacks.videoState().currentTimeMs;
        return (
            audio.attached &&
            Number.isFinite(audio.durationMs) &&
            (timestampMs >= audio.durationMs ||
                (audio.ended && timestampMs >= audio.durationMs - audioFinishedToleranceMs))
        );
    }

    private playable(): boolean {
        if (this.audioFinished()) return true;
        const audio = this.callbacks.audioState();
        if (!audio.attached || !audio.ready) return false;
        const timestampMs = this.callbacks.videoState().currentTimeMs;
        return (
            audio.buffered.endMs > timestampMs + playableAheadMarginMs &&
            audio.buffered.startMs <= timestampMs + mediaBufferedStartToleranceMs
        );
    }

    private seekAudio(timestampMs: number, reason: string): void {
        this.lastAudioDiscontinuityAtMs = performance.now();
        this.setVideoSyncRateFactor(1);
        this.applyAudioSettings();
        this.trace('Synchronizing converted audio timestamp', {
            reason,
            driftMs: this.callbacks.audioState().currentTimeMs - timestampMs,
            targetMs: timestampMs,
        });
        this.callbacks.seekAudio(timestampMs);
        // A seek is not the audio clock moving on its own, so it keeps the time the clock has stood still.
        if (this.audioClock) {
            this.audioClock = { ...this.audioClock, timeMs: this.callbacks.audioState().currentTimeMs };
        }
    }

    private synchronizeTime(reason: string, thresholdMs = seekSyncThresholdMs): void {
        const audio = this.callbacks.audioState();
        const timestampMs = this.callbacks.videoState().currentTimeMs;
        if (this.audioFinished()) {
            this.callbacks.pauseAudio();
            return;
        }
        if (audio.hasMetadata && Math.abs(audio.currentTimeMs - timestampMs) > thresholdMs) {
            this.seekAudio(timestampMs, reason);
        }
    }

    /** Returns how long the audio clock has stood still, measured across calls and restarted when it moves. */
    private audioClockStillMs(): number {
        const timeMs = this.callbacks.audioState().currentTimeMs;
        const nowMs = performance.now();
        if (this.audioClock?.timeMs !== timeMs) this.audioClock = { timeMs, stillSinceMs: nowMs };
        return nowMs - this.audioClock.stillSinceMs;
    }

    private holdForAudioStart(): void {
        this.trace('Holding video until converted audio starts');
        this.holdState = 'audio-start';
        this.internallyPausing = true;
        this.callbacks.pause();
    }

    private pauseForAudio(): void {
        if (this.holdState === 'audio-start') this.holdState = 'buffering';
        this.audioClock = undefined;
        this.lastObservedVideoTimeMs = undefined;
        if (!this.callbacks.videoState().paused) {
            this.trace('Holding video for converted audio');
            this.holdState = 'buffering';
            this.internallyPausing = true;
            this.callbacks.pause();
        }
        this.callbacks.pauseAudio();
    }

    private playAudio(): void {
        if (this.audioFinished()) return;
        this.lastAudioDiscontinuityAtMs = performance.now();
        const generation = this.generation;
        void this.callbacks.playAudio().then(
            (played) => {
                if (generation === this.generation && played) this.playbackFailureLogged = false;
            },
            (error: unknown) => {
                if (generation !== this.generation) return;
                this.pauseForAudio();
                this.holdState = 'none';
                if (error instanceof Error && error.name === 'NotAllowedError') return;
                if (this.playbackFailureLogged) return;
                this.playbackFailureLogged = true;
                asbWarn('audio/playback', 'Could not play converted audio', { error });
                this.callbacks.onError(error);
            }
        );
    }

    private play(): void {
        this.videoWaiting = false;
        this.audioClock = undefined;
        this.lastObservedVideoTimeMs = undefined;
        const audio = this.callbacks.audioState();
        if (audio.paused && !audio.seeking) this.synchronizeTime('play', playSyncThresholdMs);
        if (!this.playable()) {
            this.pauseForAudio();
            return;
        }
        this.holdState = 'none';
        if (audio.paused) this.playAudio();
    }

    private canPlay(): void {
        const video = this.callbacks.videoState();
        if (video.ready) this.videoWaiting = false;
        const audio = this.callbacks.audioState();
        if (this.audioFinished()) {
            this.callbacks.pauseAudio();
        } else if (!audio.seeking && audio.paused) {
            this.synchronizeTime('canplay');
        }
        if (this.holdState === 'buffering' && this.playable() && !this.videoWaiting) {
            this.trace('Converted audio available; resuming video');
            this.holdState = 'none';
            void this.callbacks
                .play()
                .catch((error: unknown) => asbWarn('audio/playback', 'Could not resume video', { error }));
        } else if (!video.paused && this.playable() && !this.videoWaiting && audio.paused) {
            this.playAudio();
        }
    }

    private correctDrift(): void {
        if (this.holdState !== 'none') {
            this.lastObservedVideoTimeMs = undefined;
            this.applyAudioSettings();
            // Resume once the audio clock moves, or recover as from buffering if the audio stopped trying to play.
            const audio = this.callbacks.audioState();
            if (this.holdState === 'audio-start' && (audio.paused || audio.currentTimeMs !== this.audioClock?.timeMs)) {
                this.holdState = 'buffering';
            }
            this.canPlay();
            return;
        }
        const video = this.callbacks.videoState();
        if (video.paused || this.videoWaiting) {
            this.audioClock = undefined;
            this.lastObservedVideoTimeMs = undefined;
            this.setVideoSyncRateFactor(1);
            this.applyAudioSettings();
            return;
        }
        if (!this.playable()) {
            this.setVideoSyncRateFactor(1);
            this.pauseForAudio();
            return;
        }
        if (this.audioFinished()) {
            this.audioClock = undefined;
            this.lastObservedVideoTimeMs = undefined;
            this.setVideoSyncRateFactor(1);
            this.applyAudioSettings();
            this.callbacks.pauseAudio();
            return;
        }
        // With the video hidden its clock is unreliable and drift is not visible, but a corrective seek is audible.
        // Synchronization resumes when the video is visible again; seeks are still followed.
        const videoVisible = this.callbacks.videoIsVisible();
        const previousVideoTimeMs = videoVisible ? this.lastObservedVideoTimeMs : undefined;
        this.lastObservedVideoTimeMs = videoVisible ? video.currentTimeMs : undefined;
        const now = performance.now();
        // Native video elements (e.g. iOS AVPlayer on blob MP4s) can freeze silently without firing `waiting`.
        // Hold audio until the video clock moves again instead of nudging playbackRate or hard-seeking into a stall.
        if (
            previousVideoTimeMs !== undefined &&
            Math.abs(video.currentTimeMs - previousVideoTimeMs) < videoStallToleranceMs
        ) {
            const recentRateChange =
                this.videoSyncRateFactor !== 1 ||
                (this.lastVideoSyncRateChangeAtMs !== undefined &&
                    now - this.lastVideoSyncRateChangeAtMs <= videoSyncRateStallWindowMs);
            if (!this.videoSyncRateDisabled && recentRateChange) {
                this.videoSyncRateDisabled = true;
                this.trace('Disabling muted video rate sync after video clock stalled', {
                    videoCurrentTimeMs: video.currentTimeMs,
                });
            }
            this.setVideoSyncRateFactor(1);
            this.applyAudioSettings();
            this.audioClock = undefined;
            if (!this.callbacks.audioState().paused) {
                this.trace('Pausing converted audio while video clock is stalled', {
                    videoCurrentTimeMs: video.currentTimeMs,
                });
                this.callbacks.pauseAudio();
            }
            return;
        }
        const audio = this.callbacks.audioState();
        const driftMs = audio.currentTimeMs - video.currentTimeMs; // negative means audio lags behind video
        if (audio.paused) {
            this.audioClock = undefined; // The clock only counts as standing still while the audio is trying to play.
            // After a brief video stall, paused audio is often slightly ahead of video. Let video catch up instead of
            // seeking audio backwards, which replays audio and incurs iOS ManagedMediaSource seek latency.
            const catchUpMs = driftMs / Math.max(video.playbackRate, minPlaybackRateFloor);
            if (videoVisible && driftMs > audioResumeWaitMinMs && catchUpMs <= audioResumeWaitMaxMs) return;
            if (Math.abs(driftMs) > playSyncThresholdMs) this.seekAudio(video.currentTimeMs, 'audio-paused');
            this.playAudio();
            return;
        }
        if (audio.seeking) {
            this.audioClock = undefined;
            return;
        }
        if (this.audioClockStillMs() >= audioStartTimeoutMs) {
            this.holdForAudioStart();
            return;
        }
        if (!videoVisible) {
            this.setVideoSyncRateFactor(1);
            this.applyAudioSettings();
            return;
        }

        this.syncPlaybackDrift(video.currentTimeMs, driftMs, now);
    }

    private syncPlaybackDrift(videoCurrentTimeMs: number, driftMs: number, nowMs: number): void {
        const absDriftMs = Math.abs(driftMs);
        // Some native players (e.g. iOS AVPlayer on blob MP4s) jump instead of smoothly scaling playbackRate.
        // If nudging video rate makes drift materially worse, disable rate sync for this track and fall back to seeks.
        if (
            this.videoSyncRateFactor !== 1 &&
            this.videoSyncRateBaselineAbsDriftMs !== undefined &&
            absDriftMs > this.videoSyncRateBaselineAbsDriftMs + videoSyncRateWorsenToleranceMs
        ) {
            this.videoSyncRateDisabled = true;
            this.trace('Disabling muted video rate sync after drift worsened', {
                driftMs,
                baselineAbsDriftMs: this.videoSyncRateBaselineAbsDriftMs,
                videoSyncRateFactor: this.videoSyncRateFactor,
            });
            this.setVideoSyncRateFactor(1, driftMs);
        }

        const sinceDiscontinuityMs =
            this.lastAudioDiscontinuityAtMs === undefined ? Infinity : nowMs - this.lastAudioDiscontinuityAtMs;
        if (absDriftMs > hardSeekThresholdMs && sinceDiscontinuityMs >= hardSeekCooldownMs) {
            this.seekAudio(videoCurrentTimeMs, 'large-drift');
            return;
        }
        const overshot = (this.videoSyncRateFactor < 1 && driftMs > 0) || (this.videoSyncRateFactor > 1 && driftMs < 0);
        const rateCooldownElapsed =
            this.lastVideoSyncRateChangeAtMs === undefined ||
            nowMs - this.lastVideoSyncRateChangeAtMs >= videoSyncRateCooldownMs;
        if (absDriftMs < softSyncClearMs || overshot) {
            this.setVideoSyncRateFactor(1, driftMs);
        } else if (
            !this.videoSyncRateDisabled &&
            absDriftMs > softSyncThresholdMs &&
            sinceDiscontinuityMs >= softSyncSettleMs &&
            rateCooldownElapsed
        ) {
            // Audio lags video (drift < 0) -> slow muted video slightly; audio leads -> speed muted video up.
            this.setVideoSyncRateFactor(
                driftMs < 0 ? 1 - videoSyncRateAdjustment : 1 + videoSyncRateAdjustment,
                driftMs
            );
        }
    }
}
