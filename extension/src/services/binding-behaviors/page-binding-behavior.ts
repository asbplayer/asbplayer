import { seekWithNudge } from '@project/common/util';
import { asbError } from '@project/common/util/log';

export interface PageBindingBehaviorCallbacks {
    onSeekStarted(): void;
    onSeeked(timestampMs: number): void;
    onSeekCanceled(): void;
}

export interface PageBindingBehavior {
    readonly name: string;
    readonly externalSeekEvents: boolean;
    readonly autoPauseCorrectionDisabled: boolean;
    readonly videoChangeDebounceMs: number;
    readonly playbackRoute: string;
    readonly seekRoute: string;
    bind(callbacks: PageBindingBehaviorCallbacks): void;
    unbind(): void;
    /**
     * Returns content playback time in milliseconds. Sites that stitch ads, pre-rolls, or
     * other clips into the same `<video>` stream shift both `video.currentTime` and
     * `requestVideoFrameCallback`'s `mediaTime` away from subtitle timestamps. Overriding
     * `seek`/`play`/`pause` alone does not fix timing, so override both `currentTimeMs` and
     * `frameTimestampMs` from the player's content clock (see `DisneyPlusBindingBehavior`).
     */
    currentTimeMs(video: HTMLMediaElement): number;
    /**
     * Overrides `requestVideoFrameCallback`'s `metadata.mediaTime` when the `<video>` timeline
     * does not match content time (for example, on streams with stitched ads or pre-rolls).
     * Return `undefined` to use `metadata.mediaTime`.
     */
    frameTimestampMs(video: HTMLMediaElement, now: number): number | undefined;
    onPlaybackRateChanged(playbackRate: number): void;
    onVideoChanged(): void;
    seek(video: HTMLMediaElement, timestampMs: number): Promise<void>;
    play(video: HTMLMediaElement): Promise<void>;
    pause(video: HTMLMediaElement): void;
    url(start: number, end?: number): string;
}

export class DefaultPageBindingBehavior implements PageBindingBehavior {
    readonly name: string = 'default';
    readonly externalSeekEvents: boolean = false;
    readonly autoPauseCorrectionDisabled: boolean = false;
    readonly videoChangeDebounceMs: number = 0;

    get playbackRoute(): string {
        return 'video-element';
    }

    get seekRoute(): string {
        return 'video-element';
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    bind(_callbacks: PageBindingBehaviorCallbacks): void {}

    unbind(): void {}

    currentTimeMs(video: HTMLMediaElement): number {
        return video.currentTime * 1000;
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    frameTimestampMs(_video: HTMLMediaElement, _now: number): number | undefined {
        return undefined;
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    onPlaybackRateChanged(_playbackRate: number): void {}

    onVideoChanged(): void {}

    async seek(video: HTMLMediaElement, timestampMs: number): Promise<void> {
        seekWithNudge(video, timestampMs / 1000);
    }

    async play(video: HTMLMediaElement): Promise<void> {
        try {
            await video.play();
        } catch {
            // Ignore exception

            if (video.readyState !== HTMLMediaElement.HAVE_ENOUGH_DATA) {
                // Deal with Amazon Prime player pausing in the middle of play, without loss of generality
                return new Promise((resolve, reject) => {
                    const listener = () => {
                        void (async () => {
                            const retries = 3;

                            for (let i = 0; i < retries; ++i) {
                                try {
                                    await video.play();
                                    break;
                                } catch (ex2) {
                                    asbError('video/binding', ex2);
                                }
                            }

                            resolve(undefined);
                            video.removeEventListener('canplay', listener);
                        })().catch(reject);
                    };

                    video.addEventListener('canplay', listener);
                });
            }
        }
    }

    pause(video: HTMLMediaElement): void {
        video.pause();
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    url(_start: number, _end?: number): string {
        return window.location !== window.parent.location ? document.referrer : document.location.href;
    }
}
