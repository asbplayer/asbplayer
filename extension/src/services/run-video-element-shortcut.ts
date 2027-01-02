import type { ExtensionToVideoCommand, RunShortcutMessage, RunShortcutResponse } from '@project/common';
import type { KeyBindName } from '@project/common/settings';
import { requestFromTab } from '@project/extension/src/services/messaging';

export const runVideoElementShortcut = async (tabId: number, src: string, shortcut: KeyBindName): Promise<boolean> => {
    const runShortcutCommand: ExtensionToVideoCommand<RunShortcutMessage> = {
        sender: 'asbplayer-extension-to-video',
        src,
        message: { command: 'run-shortcut', shortcut },
    };

    try {
        const response: RunShortcutResponse | undefined = await requestFromTab(tabId, runShortcutCommand);
        return response?.executed ?? false;
    } catch {
        // Targeting a non-active/discarded tab can fail
        return false;
    }
};
