import { DefaultPageBindingBehavior } from '@project/extension/src/services/binding-behaviors/page-binding-behavior';

export class YouTubeBindingBehavior extends DefaultPageBindingBehavior {
    override readonly name = 'youtube';

    override url(start: number, end?: number): string {
        const toSeconds = (ms: number) => Math.floor(ms / 1000);
        const videoId = new URLSearchParams(window.location.search).get('v');

        if (videoId !== null) {
            const embedUrl = `https://www.youtube.com/embed/${videoId}?start=${toSeconds(start)}&autoplay=1`;
            return end === undefined ? embedUrl : `${embedUrl}&end=${toSeconds(end)}`;
        }

        return super.url(start, end);
    }
}
