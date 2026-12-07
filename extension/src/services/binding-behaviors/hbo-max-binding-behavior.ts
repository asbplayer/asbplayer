import { DefaultPageBindingBehavior } from '@project/extension/src/services/binding-behaviors/page-binding-behavior';

export class HboMaxBindingBehavior extends DefaultPageBindingBehavior {
    override readonly name = 'hboMax';

    override get seekRoute(): string {
        return 'hbo-player-api';
    }

    override async seek(video: HTMLMediaElement, timestampMs: number): Promise<void> {
        const handled = !video.dispatchEvent(
            new CustomEvent('asbplayer-hbo-max-seek', {
                detail: timestampMs,
                bubbles: true,
                composed: true,
                cancelable: true,
            })
        );
        if (!handled) {
            // Avoid the extra nudge seek on HBO even when the player API is unavailable.
            video.currentTime = timestampMs / 1000;
        }
    }
}
