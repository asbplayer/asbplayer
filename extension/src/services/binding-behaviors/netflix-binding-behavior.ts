import { asbTrace } from '@project/common/util/log';
import { DefaultPageBindingBehavior } from '@project/extension/src/services/binding-behaviors/page-binding-behavior';
import type { PageBindingBehaviorCallbacks } from '@project/extension/src/services/binding-behaviors/page-binding-behavior';

export class NetflixBindingBehavior extends DefaultPageBindingBehavior {
    override readonly name = 'netflix';

    private _enabled = false;
    private _enabledListener?: EventListener;
    private _seekCancelledListener?: EventListener;

    override get playbackRoute(): string {
        return this._enabled ? 'netflix' : super.playbackRoute;
    }

    override get seekRoute(): string {
        return this._enabled ? 'netflix' : super.seekRoute;
    }

    override bind(callbacks: PageBindingBehaviorCallbacks): void {
        this.unbind();

        this._enabledListener = (e: Event) => {
            this._enabled = Boolean((e as CustomEvent).detail);
        };
        document.addEventListener('asbplayer-netflix-enabled', this._enabledListener);

        this._seekCancelledListener = () => {
            if (!this._enabled) return;
            asbTrace('playback/binding', 'Observed Netflix seek cancellation');
            callbacks.onSeekCanceled();
        };
        document.addEventListener('asbplayer-netflix-seek-cancelled', this._seekCancelledListener);

        document.dispatchEvent(new CustomEvent('asbplayer-query-netflix'));
    }

    override unbind(): void {
        if (this._enabledListener) {
            document.removeEventListener('asbplayer-netflix-enabled', this._enabledListener);
            this._enabledListener = undefined;
        }
        if (this._seekCancelledListener) {
            document.removeEventListener('asbplayer-netflix-seek-cancelled', this._seekCancelledListener);
            this._seekCancelledListener = undefined;
        }
        this._enabled = false;
    }

    override async seek(video: HTMLMediaElement, timestampMs: number): Promise<void> {
        if (!this._enabled) {
            return super.seek(video, timestampMs);
        }

        document.dispatchEvent(
            new CustomEvent('asbplayer-netflix-seek', {
                detail: timestampMs,
            })
        );
    }

    override async play(video: HTMLMediaElement): Promise<void> {
        if (!this._enabled) {
            return super.play(video);
        }

        return new Promise((resolve) => {
            const listener = () => {
                video.removeEventListener('play', listener);
                video.removeEventListener('playing', listener);
                resolve(undefined);
            };

            video.addEventListener('play', listener);
            video.addEventListener('playing', listener);
            document.dispatchEvent(new CustomEvent('asbplayer-netflix-play'));
            if (!video.paused) listener();
        });
    }

    override pause(video: HTMLMediaElement): void {
        if (!this._enabled) {
            super.pause(video);
            return;
        }

        document.dispatchEvent(new CustomEvent('asbplayer-netflix-pause'));
    }
}
