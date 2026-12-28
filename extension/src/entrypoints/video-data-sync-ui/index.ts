import FrameBridgeServer from '@/services/frame-bridge-server';
import { renderVideoDataSyncUi } from '@/ui/video-data-sync';

export default defineUnlistedScript(() => {
    window.addEventListener('load', () => {
        const root = document.getElementById('root')!;
        const loc = JSON.parse(document.getElementById('loc')!.innerHTML);
        const bridge = renderVideoDataSyncUi(root, loc.lang, loc.strings);
        new FrameBridgeServer(bridge).bind();
    });
});
