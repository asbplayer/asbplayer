import { renderMobileVideoOverlay } from '@/ui/mobile-video-overlay';
import { configureExtensionLogProvider } from '@/services/extension-log-provider';

configureExtensionLogProvider();

const params = new URLSearchParams(location.search);

window.addEventListener('load', () => {
    const root = document.getElementById('root')!;
    const anchor = params.get('anchor');

    const scrollBufferDiv = document.createElement('div');
    scrollBufferDiv.className = 'asbplayer-mobile-video-overlay-scroll-buffer';

    // Pin the scrollport to the video-facing iframe edge so resizing the iframe
    // for tooltips/popovers never drags the toolbar away from that edge.
    document.body.style.position = 'fixed';
    document.body.style.left = '0';
    document.body.style.right = '0';

    // Add div above or below the overlay to support scrolling the overlay out of view
    if (anchor === 'bottom') {
        root.style.bottom = '0px';
        document.body.style.bottom = '0';
        document.body.prepend(scrollBufferDiv);
    } else {
        root.style.top = '0px';
        document.body.style.top = '0';
        document.body.appendChild(scrollBufferDiv);
    }

    void renderMobileVideoOverlay(root);
});
