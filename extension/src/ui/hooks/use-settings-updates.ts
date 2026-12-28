import { useCallback } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { Command, SettingsUpdatedMessage } from '@project/common';
import type { AsbplayerSettings, SettingsLoader } from '@project/common/settings';
import { asbError } from '@project/common/log';
import { send } from '@project/extension/src/services/messaging';

export const notifySettingsUpdated = (): void => {
    const command: Command<SettingsUpdatedMessage> = {
        sender: 'asbplayer-settings',
        message: { command: 'settings-updated' },
    };
    send(command);
};

export const useSettingsUpdates = (
    settingsLoader: Pick<SettingsLoader, 'save'>,
    setSettings: Dispatch<SetStateAction<AsbplayerSettings | undefined>>
) =>
    useCallback(
        (change: Partial<AsbplayerSettings>) => {
            setSettings((previous) => previous && { ...previous, ...change });
            void settingsLoader
                .save(change)
                .then(notifySettingsUpdated)
                .catch((error) => asbError('settings', 'Failed to save settings:', error));
        },
        [settingsLoader, setSettings]
    );
