import type {
    ExtensionToVideoCommand,
    RequestPlaybackStateMessage,
    RequestPlaybackStateResponse,
} from '@project/common';
import { requestFromTab } from '@project/extension/src/services/messaging';

export const requestPlaybackStateFromVideoElement = async (
    tabId: number,
    src: string
): Promise<RequestPlaybackStateResponse | undefined> => {
    const requestPlaybackStateCommand: ExtensionToVideoCommand<RequestPlaybackStateMessage> = {
        sender: 'asbplayer-extension-to-video',
        src,
        message: { command: 'request-playback-state' },
    };

    try {
        const response: RequestPlaybackStateResponse | undefined = await requestFromTab(
            tabId,
            requestPlaybackStateCommand
        );
        return response ?? undefined;
    } catch {
        // Targeting a non-active/discarded tab can fail
        return undefined;
    }
};
