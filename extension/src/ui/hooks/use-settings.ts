import { asbError } from '@project/common/log';
import type { AsbplayerSettings } from '@project/common/settings';
import { SettingsLoader, SettingsProvider } from '@project/common/settings';
import { ExtensionSettingsStorage } from '@project/extension/src/services/extension-settings-storage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSettingsProfileContext } from '@project/common/ui/hooks/use-settings-profile-context';
import { DictionaryProvider } from '@project/common/dictionary-db';
import { ExtensionDictionaryStorage } from '@/services/extension-dictionary-storage';
import { notifySettingsUpdated, useSettingsUpdates } from '@project/extension/src/ui/hooks/use-settings-updates';

export const useSettings = () => {
    const dictionaryProvider = useMemo<DictionaryProvider>(
        () => new DictionaryProvider(new ExtensionDictionaryStorage()),
        []
    );
    const settingsProvider = useMemo<SettingsProvider>(() => new SettingsProvider(new ExtensionSettingsStorage()), []);
    const [settings, setSettings] = useState<AsbplayerSettings>();
    const settingsLoader = useMemo(
        () =>
            new SettingsLoader(settingsProvider, setSettings, (error) => {
                asbError('settings', 'Failed to load settings:', error);
            }),
        [settingsProvider]
    );
    const refreshSettings = useCallback(() => settingsLoader.load(), [settingsLoader]);

    useEffect(() => {
        refreshSettings();
    }, [refreshSettings]);

    useEffect(() => {
        const listener = (request: { message?: { command?: string } }) => {
            if (request?.message?.command === 'settings-updated') refreshSettings();
        };
        browser.runtime.onMessage.addListener(listener);
        return () => browser.runtime.onMessage.removeListener(listener);
    }, [refreshSettings]);

    const onSettingsChanged = useSettingsUpdates(settingsLoader, setSettings);

    const handleProfileChanged = useCallback(() => {
        refreshSettings();
        notifySettingsUpdated();
    }, [refreshSettings]);

    const profileContext = useSettingsProfileContext({
        dictionaryProvider,
        settingsProvider,
        onProfileChanged: handleProfileChanged,
    });

    return { dictionaryProvider, settings, onSettingsChanged, profileContext };
};
