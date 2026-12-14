import { v4 as uuidv4 } from 'uuid';
import { asbTrace } from '@project/common/util/log';
import InterpolatedContentClock from '@project/extension/src/services/interpolated-content-clock';
import { DefaultPageBindingBehavior } from '@project/extension/src/services/binding-behaviors/page-binding-behavior';
import type { PageBindingBehaviorCallbacks } from '@project/extension/src/services/binding-behaviors/page-binding-behavior';

interface DisneyPlaybackEventDetail {
    readonly timestampMs: number;
    readonly advancing?: boolean;
    readonly requestId?: string;
}

interface DisneyPendingSeek {
    readonly requestId: string;
    readonly resolve: () => void;
}

const disneyPlusSeekTimeoutMs = 10_000;

export class DisneyPlusBindingBehavior extends DefaultPageBindingBehavior {
    override readonly name = 'disneyPlus';
    override readonly externalSeekEvents = true;
    override readonly autoPauseCorrectionDisabled = true;
    override readonly videoChangeDebounceMs = 1000;

    private readonly _clock = new InterpolatedContentClock();
    private readonly _pendingSeeks = new Map<string, DisneyPendingSeek>();
    private _timeListener?: EventListener;
    private _seekStartedListener?: EventListener;
    private _seekedListener?: EventListener;
    private _seekCancelledListener?: EventListener;

    override get playbackRoute(): string {
        return 'disney-plus';
    }

    override get seekRoute(): string {
        return 'disney-plus';
    }

    override bind(callbacks: PageBindingBehaviorCallbacks): void {
        this.unbind();

        this._timeListener = (e: Event) => {
            const detail = (e as CustomEvent<DisneyPlaybackEventDetail>).detail;
            if (detail === undefined || !Number.isFinite(detail.timestampMs)) return;
            this._updateClock(detail);
        };
        document.addEventListener('asbplayer-disney-plus-time', this._timeListener);

        this._seekStartedListener = (e: Event) => {
            const detail = (e as CustomEvent<DisneyPlaybackEventDetail>).detail;
            if (detail === undefined || !Number.isFinite(detail.timestampMs)) return;
            this._updateClock(detail);
            asbTrace('playback/binding', 'Observed Disney+ seek start', {
                timestampMs: detail.timestampMs,
                hasRequestId: detail.requestId !== undefined,
            });
            callbacks.onSeekStarted();
        };
        document.addEventListener('asbplayer-disney-plus-seek-started', this._seekStartedListener);

        this._seekedListener = (e: Event) => {
            const detail = (e as CustomEvent<DisneyPlaybackEventDetail>).detail;
            if (detail === undefined || !Number.isFinite(detail.timestampMs)) return;
            this._updateClock(detail);
            asbTrace('playback/binding', 'Observed Disney+ seek completion', {
                timestampMs: detail.timestampMs,
                hasRequestId: detail.requestId !== undefined,
            });
            callbacks.onSeeked(detail.timestampMs);
            if (detail.requestId !== undefined) {
                const pending = this._pendingSeeks.get(detail.requestId);
                if (pending !== undefined) {
                    this._pendingSeeks.delete(detail.requestId);
                    pending.resolve();
                }
            }
        };
        document.addEventListener('asbplayer-disney-plus-seeked', this._seekedListener);

        this._seekCancelledListener = (e: Event) => {
            const requestId = (e as CustomEvent<string>).detail;
            const pending = this._pendingSeeks.get(requestId);
            if (pending === undefined) return;
            asbTrace('playback/binding', 'Cancelled pending Disney+ seek', { hasRequestId: true });
            callbacks.onSeekCanceled();
            this._pendingSeeks.delete(requestId);
            pending.resolve();
        };
        document.addEventListener('asbplayer-disney-plus-seek-cancelled', this._seekCancelledListener);
    }

    override unbind(): void {
        if (this._timeListener) {
            document.removeEventListener('asbplayer-disney-plus-time', this._timeListener);
            this._timeListener = undefined;
        }

        if (this._seekStartedListener) {
            document.removeEventListener('asbplayer-disney-plus-seek-started', this._seekStartedListener);
            this._seekStartedListener = undefined;
        }

        if (this._seekedListener) {
            document.removeEventListener('asbplayer-disney-plus-seeked', this._seekedListener);
            this._seekedListener = undefined;
        }

        if (this._seekCancelledListener) {
            document.removeEventListener('asbplayer-disney-plus-seek-cancelled', this._seekCancelledListener);
            this._seekCancelledListener = undefined;
        }

        this._cancelPendingSeeks();
    }

    override currentTimeMs(video: HTMLMediaElement): number {
        return this._timeAt(video, performance.now());
    }

    override frameTimestampMs(video: HTMLMediaElement, now: number): number {
        return this._timeAt(video, now);
    }

    override onPlaybackRateChanged(playbackRate: number): void {
        this._clock.updateRate(playbackRate, performance.now());
    }

    override onVideoChanged(): void {
        this._clock.reset();
    }

    override async seek(_video: HTMLMediaElement, timestampMs: number): Promise<void> {
        // Disney+ ignores direct video.currentTime writes; drive the player API
        // instead. detail is absolute content time in milliseconds.
        const requestId = uuidv4();
        await new Promise<void>((resolve) => {
            const timeout = setTimeout(() => {
                const pending = this._pendingSeeks.get(requestId);
                if (pending === undefined) return;
                this._pendingSeeks.delete(requestId);
                document.dispatchEvent(new CustomEvent('asbplayer-disney-plus-seek-cancelled', { detail: requestId }));
                asbTrace('playback/binding', 'Disney+ seek timed out', { clampedTimestampMs: timestampMs });
                resolve();
            }, disneyPlusSeekTimeoutMs);
            this._pendingSeeks.set(requestId, {
                requestId,
                resolve: () => {
                    clearTimeout(timeout);
                    resolve();
                },
            });
            document.dispatchEvent(
                new CustomEvent('asbplayer-disney-plus-seek', {
                    detail: { requestId, timestampMs },
                })
            );
        });
    }

    override async play(video: HTMLMediaElement): Promise<void> {
        document.dispatchEvent(new CustomEvent('asbplayer-disney-plus-play'));

        // If already playing, the play/playing events won't fire, so resolve immediately
        // to avoid hanging (e.g. during mining where the video is already playing).
        if (!video.paused) {
            return;
        }

        return new Promise((resolve) => {
            const listener = () => {
                video.removeEventListener('play', listener);
                video.removeEventListener('playing', listener);
                resolve(undefined);
            };

            video.addEventListener('play', listener);
            video.addEventListener('playing', listener);
        });
    }

    override pause(): void {
        document.dispatchEvent(new CustomEvent('asbplayer-disney-plus-pause'));
    }

    private _timeAt(video: HTMLMediaElement, performanceTime: number): number {
        return this._clock.hasAnchor ? this._clock.timeAt(performanceTime) : video.currentTime * 1000;
    }

    private _updateClock(detail: DisneyPlaybackEventDetail): void {
        const now = performance.now();
        this._clock.updateAnchor(detail.timestampMs, now);
        if (detail.advancing !== undefined) this._clock.updateAdvancing(detail.advancing, now);
    }

    private _cancelPendingSeeks(): void {
        for (const [requestId, pending] of this._pendingSeeks) {
            document.dispatchEvent(new CustomEvent('asbplayer-disney-plus-seek-cancelled', { detail: requestId }));
            if (this._pendingSeeks.delete(requestId)) pending.resolve();
        }
    }
}
