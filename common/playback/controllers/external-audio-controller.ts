import { clampAudioSeekMs } from '@project/common/audio-transcode/streaming-audio';
import type { PlaybackSeekOptions } from '@project/common/playback/playback-engine';
import type {
    AudioPlaybackEvent,
    AudioPlaybackSettings,
    AudioPlaybackState,
    VideoPlaybackEvent,
    VideoPlaybackState,
} from '@project/common/playback/media/media';
import { asbError, asbTrace, asbWarn } from '@project/common/util/log';

const driftToleranceMs = 150;
const resyncThresholdMs = 500;
const driftCheckIntervalMs = 250;
const seekToleranceMs = 25;
// An iOS installed web app paused in the background for about 5 s cannot start audio from Now Playing until it is
// opened again (https://bugs.webkit.org/show_bug.cgi?id=243258). Converted audio's play() stays pending or its clock
// stands still, and audio the video plays itself does not start either. Setting navigator.audioSession.type to
// 'playback' and sending Now Playing actions straight to the player instead of through the parent relay did not
// help. Keeping audio playing while paused might, at the cost of battery and other apps' audio. So rather than let
// the muted video run ahead silently, it is held until the audio clock moves.
const audioStartTimeoutMs = 1_000;

export interface ExternalAudioTrack {
    readonly active: boolean;
    readonly streaming: boolean;
}

interface ExternalAudioControllerCallbacks {
    readonly videoState: () => VideoPlaybackState;
    readonly videoIsVisible: () => boolean;
    readonly audioState: () => AudioPlaybackState;
    readonly play: () => Promise<void>;
    readonly pause: () => void;
    readonly seek: (timestampMs: number) => Promise<void>;
    readonly playAudio: () => Promise<boolean>;
    readonly pauseAudio: () => void;
    readonly seekAudio: (timestampMs: number) => void;
    readonly audioSettingsChanged: (settings: AudioPlaybackSettings) => void;
    readonly onError: (error: unknown) => void;
}

/** Coordinates external audio using media state and engine callbacks, without browser elements or events. */
export default class ExternalAudioController {
    private track: ExternalAudioTrack = { active: false, streaming: false };
    private bound = false;
    private resumeAfterBuffering = false;
    private internallyPausing = false;
    private pendingPositionMs?: number;
    private videoWaiting = false;
    private playbackFailureLogged = false;
    private initialAudioSeekPending = true;
    private audioStartPending = false;
    private audioClock?: { readonly timeMs: number; readonly stillSinceMs: number };
    private generation = 0;
    private interval?: ReturnType<typeof setInterval>;

    constructor(private readonly callbacks: ExternalAudioControllerCallbacks) {}

    private trace(message: string, details?: unknown): void {
        asbTrace('audio/controller', message, {
            track: { active: this.track.active, streaming: this.track.streaming },
            bound: this.bound,
            generation: this.generation,
            video: this.callbacks.videoState(),
            audio: this.callbacks.audioState(),
            resumeAfterBuffering: this.resumeAfterBuffering,
            internallyPausing: this.internallyPausing,
            pendingPositionMs: this.pendingPositionMs,
            videoWaiting: this.videoWaiting,
            initialAudioSeekPending: this.initialAudioSeekPending,
            audioStartPending: this.audioStartPending,
            details,
        });
    }

    bind(): void {
        if (this.bound) return;
        this.bound = true;
        this.initialAudioSeekPending = true;
        this.attach();
    }

    unbind(): void {
        this.bound = false;
        ++this.generation;
        clearInterval(this.interval);
        this.interval = undefined;
        this.callbacks.pauseAudio();
        this.resumeAfterBuffering = false;
        this.internallyPausing = false;
        this.audioStartPending = false;
    }

    trackChanged(track: ExternalAudioTrack): void {
        ++this.generation;
        this.track = track;
        this.initialAudioSeekPending = true;
        this.trace('Converted audio track changed');
        this.playbackFailureLogged = false;
        this.videoWaiting = false;
        clearInterval(this.interval);
        this.interval = undefined;
        this.audioStartPending = false;
        if (!track.active) {
            this.resumeAfterBuffering = false;
            this.internallyPausing = false;
        }
        if (this.bound) this.attach();
    }

    pauseRequested(): void {
        this.resumeAfterBuffering = false;
        if (!this.audioStartPending) return;
        this.audioStartPending = false;
        this.callbacks.pauseAudio();
    }

    clampSeekMs(timestampMs: number, { restorePlaybackPosition = false }: PlaybackSeekOptions = {}): number {
        if (this.track.active && this.track.streaming) {
            if (restorePlaybackPosition) {
                this.pendingPositionMs = timestampMs;
            } else {
                timestampMs = clampAudioSeekMs(timestampMs, this.callbacks.audioState().buffered);
                this.pendingPositionMs = undefined;
            }
        }
        return timestampMs;
    }

    videoEvent(event: VideoPlaybackEvent): void {
        if (!this.bound || !this.track.active) return;
        switch (event) {
            case 'play':
            case 'playing':
                this.play();
                break;
            case 'pause':
            case 'ended':
                if (!this.audioStartPending) this.callbacks.pauseAudio(); // A hold keeps the pending audio play.
                if (this.internallyPausing) this.internallyPausing = false;
                else this.resumeAfterBuffering = false;
                break;
            case 'seeking': {
                const timestampMs = this.callbacks.videoState().currentTimeMs;
                // Media clocks round timestamps, and seekWithNudge can advance the requested position slightly.
                const restoringPosition =
                    this.pendingPositionMs !== undefined &&
                    Math.abs(this.pendingPositionMs - timestampMs) <= seekToleranceMs;
                if (this.track.streaming && !restoringPosition) {
                    const targetMs = clampAudioSeekMs(timestampMs, this.callbacks.audioState().buffered);
                    if (Math.abs(targetMs - timestampMs) > seekToleranceMs) {
                        void this.callbacks.seek(targetMs).catch((error: unknown) => this.callbacks.onError(error));
                    }
                    this.pendingPositionMs = undefined;
                }
                this.synchronizeTime({ seeking: true });
                break;
            }
            case 'seeked':
                this.synchronizeTime({ seeking: true });
                if (!this.callbacks.videoState().paused) this.play();
                break;
            case 'waiting':
                this.videoWaiting = true;
                this.callbacks.pauseAudio();
                break;
            case 'canplay':
                this.videoWaiting = false;
                this.canPlay();
                break;
            case 'ratechange':
            case 'volumechange':
                this.callbacks.audioSettingsChanged(this.callbacks.videoState());
                break;
        }
    }

    audioEvent(event: AudioPlaybackEvent): void {
        if (!this.bound || !this.track.active) return;
        if (event === 'waiting') {
            if (!this.audioFinished()) this.pauseForAudio();
        } else {
            this.canPlay();
        }
    }

    audioError(error: unknown): void {
        if (!this.bound || !this.track.active) return;
        this.pauseForAudio();
        this.resumeAfterBuffering = false;
        asbError('audio/playback', 'Converted audio media error', { error });
        this.callbacks.onError(error);
    }

    private attach(): void {
        if (!this.track.active) return;
        this.pendingPositionMs = this.track.streaming ? this.callbacks.videoState().currentTimeMs : undefined;
        this.callbacks.audioSettingsChanged(this.callbacks.videoState());
        this.synchronizeTime({ seeking: false });
        if (!this.callbacks.videoState().paused) this.play();
        else if (this.resumeAfterBuffering) this.canPlay();
        this.interval = setInterval(() => this.correctDrift(), driftCheckIntervalMs);
    }

    private audioFinished(): boolean {
        const audio = this.callbacks.audioState();
        const timestampMs = this.callbacks.videoState().currentTimeMs;
        return (
            !this.track.streaming &&
            audio.attached &&
            Number.isFinite(audio.durationMs) &&
            (timestampMs >= audio.durationMs || (audio.ended && timestampMs >= audio.durationMs - driftToleranceMs))
        );
    }

    private playable(): boolean {
        if (this.audioFinished()) return true;
        const audio = this.callbacks.audioState();
        if (!audio.attached || !audio.ready) return false;
        if (!this.track.streaming) return true;
        const timestampMs = this.callbacks.videoState().currentTimeMs;
        return audio.buffered.end > timestampMs + 50 && audio.buffered.start <= timestampMs + 20;
    }

    private synchronizeTime({ seeking }: { readonly seeking: boolean }): void {
        const audio = this.callbacks.audioState();
        const video = this.callbacks.videoState();
        const timestampMs = video.currentTimeMs;
        if (this.audioFinished()) {
            this.callbacks.pauseAudio();
            return;
        }
        // With the video hidden, drift is not visible but a corrective seek is audible. Synchronization resumes
        // when the video is visible again.
        const audioOnlyPlayback =
            !this.track.streaming && !this.initialAudioSeekPending && !audio.paused && !this.callbacks.videoIsVisible();
        if (audioOnlyPlayback && !seeking) return;
        if (this.track.streaming) {
            if (audio.buffered.start > timestampMs || audio.buffered.end <= timestampMs) return;
            this.pendingPositionMs = undefined;
        }
        // iOS can advance a completed Blob's audio clock without audible output until its first seek.
        // Initialize it once at an advancing video position, independently of the drift tolerance.
        const initialSeek =
            this.initialAudioSeekPending && !this.track.streaming && video.ready && !video.paused && timestampMs > 0;
        if (audio.hasMetadata && (Math.abs(audio.currentTimeMs - timestampMs) > driftToleranceMs || initialSeek)) {
            if (initialSeek) this.trace('Initializing completed audio playback with a seek', { timestampMs });
            this.callbacks.seekAudio(timestampMs);
            this.initialAudioSeekPending = false;
            // A seek is not the audio clock moving on its own, so it keeps the time the clock has stood still.
            if (this.audioClock) {
                this.audioClock = { ...this.audioClock, timeMs: this.callbacks.audioState().currentTimeMs };
            }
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
        this.audioStartPending = true;
        this.resumeAfterBuffering = true;
        this.internallyPausing = true;
        this.callbacks.pause();
    }

    private pauseForAudio(): void {
        this.audioStartPending = false;
        if (!this.callbacks.videoState().paused) {
            this.trace('Holding video for converted audio');
            this.resumeAfterBuffering = true;
            this.internallyPausing = true;
            this.callbacks.pause();
        }
        this.callbacks.pauseAudio();
    }

    private playAudio(): void {
        if (this.audioFinished()) return;
        const generation = this.generation;
        void this.callbacks.playAudio().then(
            (played) => {
                if (generation === this.generation && played) this.playbackFailureLogged = false;
            },
            (error: unknown) => {
                if (generation !== this.generation) return;
                this.pauseForAudio();
                this.resumeAfterBuffering = false;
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
        this.audioStartPending = false;
        this.audioClock = undefined;
        this.synchronizeTime({ seeking: false });
        if (!this.playable()) {
            this.pauseForAudio();
            return;
        }
        this.resumeAfterBuffering = false;
        this.playAudio();
    }

    private canPlay(): void {
        if (this.callbacks.videoState().ready) this.videoWaiting = false;
        this.synchronizeTime({ seeking: false });
        if (this.resumeAfterBuffering && !this.audioStartPending && this.playable() && !this.videoWaiting) {
            this.trace('Converted audio available; resuming video');
            this.resumeAfterBuffering = false;
            void this.callbacks
                .play()
                .catch((error: unknown) => asbWarn('audio/playback', 'Could not resume video', { error }));
        } else if (!this.callbacks.videoState().paused && this.playable() && !this.videoWaiting) {
            this.playAudio();
        }
    }

    private correctDrift(): void {
        this.callbacks.audioSettingsChanged(this.callbacks.videoState());
        if (this.resumeAfterBuffering) {
            // Resume once the audio clock moves, or recover as from buffering if the audio stopped trying to play.
            const audio = this.callbacks.audioState();
            if (this.audioStartPending && (audio.paused || audio.currentTimeMs !== this.audioClock?.timeMs)) {
                this.audioStartPending = false;
            }
            this.canPlay();
            return;
        }
        if (this.callbacks.videoState().paused || this.videoWaiting) return;
        if (!this.playable()) {
            this.pauseForAudio();
            return;
        }
        if (
            !this.audioFinished() &&
            !this.callbacks.audioState().paused &&
            this.audioClockStillMs() >= audioStartTimeoutMs
        ) {
            this.holdForAudioStart();
            return;
        }
        const driftMs = Math.abs(this.callbacks.audioState().currentTimeMs - this.callbacks.videoState().currentTimeMs);
        if (driftMs > driftToleranceMs || (!this.track.streaming && this.initialAudioSeekPending)) {
            this.synchronizeTime({ seeking: false });
        }
        if (driftMs > resyncThresholdMs || this.callbacks.audioState().paused) this.playAudio();
    }
}
