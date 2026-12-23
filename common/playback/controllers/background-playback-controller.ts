import type { VideoPlaybackEvent, VideoPlaybackState } from '@project/common/playback/media/media';
import { asbTrace } from '@project/common/util/log';

// iOS changes playback 100–300 ms before the installed app reports a visibility change.
const visibilityChangeWindowMs = 1_000;

interface BackgroundPlaybackControllerCallbacks {
    readonly videoState: () => VideoPlaybackState;
    readonly videoIsVisible: () => boolean;
    readonly play: () => Promise<void>;
    readonly pause: () => void;
}

/**
 * Undoes playback changes the browser makes on its own around a visibility change: one resume when it pauses
 * the video just before the video goes out of view, and one pause when it resumes a video that was
 * deliberately paused just before the video comes back into view. A pause for buffering is expected to end,
 * so the browser resuming it is kept.
 */
export default class BackgroundPlaybackController {
    private commandedPause?: { readonly forBuffering: boolean };
    private commandedPlay = false;
    private lastPauseDeliberate = false;
    private wasVisible: boolean;
    private browserPauseAtMs?: number;
    private browserPlayAtMs?: number;

    constructor(
        private readonly enabled: boolean,
        private readonly callbacks: BackgroundPlaybackControllerCallbacks
    ) {
        this.wasVisible = callbacks.videoIsVisible();
    }

    bind(): void {
        this.wasVisible = this.callbacks.videoIsVisible();
        this.browserPauseAtMs = undefined;
        this.browserPlayAtMs = undefined;
        this.commandedPause = undefined;
        this.commandedPlay = false;
        this.lastPauseDeliberate = false;
    }

    pauseCommanded({ forBuffering }: { readonly forBuffering: boolean }): void {
        if (!this.callbacks.videoState().paused) this.commandedPause = { forBuffering };
        else if (!forBuffering) this.lastPauseDeliberate = true;
    }

    playCommanded(): void {
        if (this.callbacks.videoState().paused) this.commandedPlay = true;
    }

    /** A rejected play() fires no event to consume the command, so the next play would be taken as commanded. */
    playFailed(): void {
        this.commandedPlay = false;
    }

    videoEvent(event: VideoPlaybackEvent): void {
        switch (event) {
            case 'pause': {
                const commandedPause = this.commandedPause;
                this.commandedPause = undefined;
                this.commandedPlay = false;
                this.browserPlayAtMs = undefined;
                this.lastPauseDeliberate = !!commandedPause && !commandedPause.forBuffering;
                // Check visibility as of the last visibilitychange: WebKit can flip document.hidden before dispatching
                // `pause` and queue `visibilitychange` 100–300 ms later.
                this.browserPauseAtMs = commandedPause || !this.wasVisible ? undefined : performance.now();
                break;
            }
            case 'ended':
                this.browserPauseAtMs = undefined;
                break;
            case 'play': {
                const commanded = this.commandedPlay;
                this.commandedPlay = false;
                this.browserPauseAtMs = undefined;
                this.browserPlayAtMs =
                    !commanded && this.lastPauseDeliberate && !this.wasVisible ? performance.now() : undefined;
                break;
            }
        }
    }

    visibilityChanged(): void {
        const visible = this.callbacks.videoIsVisible();
        const previouslyVisible = this.wasVisible;
        this.wasVisible = visible;
        if (!this.enabled) return;
        const pauseAtMs = this.browserPauseAtMs;
        const playAtMs = this.browserPlayAtMs;
        this.browserPauseAtMs = undefined;
        this.browserPlayAtMs = undefined;
        if (!visible) {
            if (pauseAtMs !== undefined) {
                this.resumeAfterBrowserPause(pauseAtMs);
            } else if (this.callbacks.videoState().paused) {
                asbTrace('playback/background', 'Skipped background resume on going hidden', {
                    previouslyVisible,
                    lastPauseDeliberate: this.lastPauseDeliberate,
                });
            }
        } else if (playAtMs !== undefined) {
            this.pauseAfterBrowserPlay(playAtMs);
        }
    }

    private resumeAfterBrowserPause(pauseAtMs: number): void {
        if (!this.callbacks.videoState().paused) return;
        const sincePauseMs = Math.round(performance.now() - pauseAtMs);
        if (sincePauseMs > visibilityChangeWindowMs) {
            asbTrace('playback/background', 'Browser pause was too long before going hidden to undo', {
                sincePauseMs,
            });
            return;
        }
        asbTrace('playback/background', 'Resuming after the browser paused video on going hidden', {
            sincePauseMs,
        });
        this.callbacks.play().then(
            () =>
                asbTrace('playback/background', 'Background resume finished', {
                    paused: this.callbacks.videoState().paused,
                }),
            (error: unknown) => asbTrace('playback/background', 'Background resume rejected', { error })
        );
    }

    private pauseAfterBrowserPlay(playAtMs: number): void {
        if (this.callbacks.videoState().paused) return;
        const sincePlayMs = Math.round(performance.now() - playAtMs);
        if (sincePlayMs > visibilityChangeWindowMs) {
            asbTrace('playback/background', 'Browser play was too long before becoming visible to undo', {
                sincePlayMs,
            });
            return;
        }
        asbTrace('playback/background', 'Pausing after the browser resumed a paused video on becoming visible', {
            sincePlayMs,
        });
        this.callbacks.pause();
    }
}
