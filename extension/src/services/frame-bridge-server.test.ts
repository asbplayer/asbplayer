import { expect, it, vi } from 'vitest';
import FrameBridgeServer from '@project/extension/src/services/frame-bridge-server';
import Bridge from '@project/extension/src/ui/bridge';

it('keeps the bridge while cached and disconnects it on a permanent page hide', () => {
    const bridge = new Bridge();
    const server = new FrameBridgeServer(bridge);
    const post = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => {});
    try {
        server.bind();
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
        bridge.sendMessageFromServer({ command: 'cancel' });
        expect(post).toHaveBeenCalledTimes(1);
        window.dispatchEvent(new PageTransitionEvent('pagehide'));
        bridge.sendMessageFromServer({ command: 'cancel' });
        expect(post).toHaveBeenCalledTimes(1);
    } finally {
        server.unbind();
        post.mockRestore();
    }
});
