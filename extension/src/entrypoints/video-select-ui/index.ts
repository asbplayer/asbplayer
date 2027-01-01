import FrameBridgeServer from '@/services/frame-bridge-server';
import { renderVideoSelectModeUi } from '@/ui/video-select';

export default defineUnlistedScript(() => {
    window.addEventListener('load', () => {
        const root = document.getElementById('root')!;
        const loc = JSON.parse(document.getElementById('loc')!.innerHTML);
        const bridge = renderVideoSelectModeUi(root, loc.lang, loc.strings);
        new FrameBridgeServer(bridge).bind();
    });
});
