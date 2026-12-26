import { useEffect, useMemo, useState } from 'react';
import type ChromeExtension from '@project/common/app/services/chrome-extension';
import { AppExtensionSettingsStorage } from '@project/common/app/services/app-extension-settings-storage';
import { mobileSubtitleSettings, SettingsProvider } from '@project/common/settings';
import type { AsbplayerSettings } from '@project/common/settings';
import { asbError } from '@project/common/util/log';
import { LocalSettingsStorage } from '@project/client/src/local-settings-storage';
import { isMobile } from 'react-device-detect';

// The player moves subtitles clear of its controls when they appear, so no offset is needed.
export const mobileSubtitleDefaults = {
    ...mobileSubtitleSettings,
    subtitlePositionOffset: 0,
    topSubtitlePositionOffset: 0,
};

export const useAppSettingsProvider = (extension: ChromeExtension) => {
    const useLocalSettings = !extension.supportsAppIntegration;
    const settingsStorage = useMemo(
        () => (useLocalSettings ? new LocalSettingsStorage() : new AppExtensionSettingsStorage(extension)),
        [extension, useLocalSettings]
    );
    const settingsProvider = useMemo(
        () => new SettingsProvider(settingsStorage, useLocalSettings && isMobile ? mobileSubtitleDefaults : undefined),
        [settingsStorage, useLocalSettings]
    );
    return { settingsStorage, settingsProvider };
};

export const useAppSetting = <K extends keyof AsbplayerSettings>(
    extension: ChromeExtension,
    key: K
): AsbplayerSettings[K] | undefined => {
    const { settingsStorage, settingsProvider } = useAppSettingsProvider(extension);
    const [value, setValue] = useState<AsbplayerSettings[K]>();

    useEffect(() => {
        let active = true;
        const refresh = () => {
            void settingsProvider
                .getSingle(key)
                .then((setting) => {
                    if (active) {
                        setValue(setting);
                    }
                })
                .catch((error) => {
                    if (active) {
                        asbError('settings', `Failed to load setting ${String(key)}:`, error);
                    }
                });
        };
        refresh();
        const unsubscribe = settingsStorage.onSettingsUpdated(refresh);
        return () => {
            active = false;
            unsubscribe();
        };
    }, [settingsProvider, settingsStorage, key]);

    return value;
};
