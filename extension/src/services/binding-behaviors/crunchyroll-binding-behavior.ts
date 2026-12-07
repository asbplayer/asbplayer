import { DefaultPageBindingBehavior } from '@project/extension/src/services/binding-behaviors/page-binding-behavior';

export class CrunchyrollBindingBehavior extends DefaultPageBindingBehavior {
    override readonly name = 'crunchyroll';

    override get seekRoute(): string {
        return 'crunchyroll';
    }

    override async seek(video: HTMLMediaElement, timestampMs: number): Promise<void> {
        // Crunchyroll stalls on backward video.currentTime writes. The page script cancels the event if it seeked.
        const handled = !document.dispatchEvent(
            new CustomEvent('asbplayer-crunchyroll-seek', { detail: timestampMs / 1000, cancelable: true })
        );
        if (!handled) {
            await super.seek(video, timestampMs);
        }
    }
}
