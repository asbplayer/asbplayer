import type { SubtitleHost } from '@project/common/embedded-subtitles/subtitle-source';
import { asbError } from '@project/common/log';
import type { Fetcher } from '@project/common';
import type { AsbplayerSettings, SettingsProvider } from '@project/common/settings';
import { isSaveOnlySettings, SettingsLoader } from '@project/common/settings';
import { useCallback, useEffect, useMemo, useState } from 'react';
import App from '@project/client/src/components/App';
import type { AppSettingsStorage } from '@project/common/app/services/app-settings-storage';
import { useSettingsProfileContext } from '@project/common/ui/hooks/use-settings-profile-context';
import type ChromeExtension from '@project/common/app/services/chrome-extension';
import type { GlobalState, GlobalStateProvider } from '@project/common/global-state';
import type { DictionaryStorage } from '@project/common/dictionary-db';
import { DictionaryProvider } from '@project/common/dictionary-db';
import type { LogProvider } from '@project/common/log';
import type { AudioTranscodeHost } from '@project/common/audio-transcode';
import type { SubscribeToFileLaunches } from '@project/common/media-sources';

interface Props {
    origin: string;
    logoUrl: string;
    fetcher: Fetcher;
    dictionaryStorage: DictionaryStorage;
    settingsStorage: AppSettingsStorage;
    settingsProvider: SettingsProvider;
    globalStateProvider: GlobalStateProvider;
    extension: ChromeExtension;
    logProvider: LogProvider;
    audioTranscodeHost: AudioTranscodeHost;
    subtitleHost: SubtitleHost;
    subscribeToFileLaunches: SubscribeToFileLaunches;
}

const RootApp = ({
    extension,
    origin,
    logoUrl,
    dictionaryStorage,
    settingsStorage,
    settingsProvider,
    globalStateProvider,
    fetcher,
    logProvider,
    audioTranscodeHost,
    subtitleHost,
    subscribeToFileLaunches,
}: Props) => {
    const dictionaryProvider = useMemo(() => new DictionaryProvider(dictionaryStorage), [dictionaryStorage]);
    const [settings, setSettings] = useState<AsbplayerSettings>();
    const [globalState, setGlobalState] = useState<GlobalState>();
    const settingsLoader = useMemo(
        () =>
            new SettingsLoader(settingsProvider, setSettings, (error) => {
                asbError('app/settings', 'Failed to load settings:', error);
            }),
        [settingsProvider]
    );

    const refreshSettings = useCallback(() => settingsLoader.load(), [settingsLoader]);

    useEffect(() => {
        refreshSettings();
    }, [refreshSettings]);

    const handleSettingsChanged = useCallback(
        async (settings: Partial<AsbplayerSettings>) => {
            // Save-only settings are not shown, so loads need not wait for them
            if (isSaveOnlySettings(settings)) {
                await settingsProvider.set(settings);
                return;
            }

            setSettings((s) => ({ ...s!, ...settings }));
            await settingsLoader.save(settings);
        },
        [settingsProvider, settingsLoader]
    );

    const handleProfileChanged = useCallback(() => {
        refreshSettings();
    }, [refreshSettings]);
    const { refreshProfileContext, ...profilesContext } = useSettingsProfileContext({
        dictionaryProvider,
        settingsProvider,
        onProfileChanged: handleProfileChanged,
    });

    useEffect(() => {
        return settingsStorage.onSettingsUpdated(() => {
            refreshSettings();
            refreshProfileContext();
        });
    }, [extension, refreshProfileContext, refreshSettings, settingsStorage]);

    useEffect(() => {
        void globalStateProvider
            .getAll()
            .then(setGlobalState)
            .catch((error) => {
                asbError('app/state', 'Failed to load global state:', error);
            });
    }, [globalStateProvider]);

    const handleGlobalStateChanged = useCallback(
        (state: Partial<GlobalState>) => {
            setGlobalState((s) => {
                if (s === undefined) {
                    return undefined;
                }

                return { ...s, ...state };
            });
            void globalStateProvider.set(state).catch((error) => {
                asbError('app/state', 'Failed to save global state:', error);
            });
        },
        [globalStateProvider]
    );

    if (settings === undefined) {
        return null;
    }

    return (
        <App
            origin={origin}
            logoUrl={logoUrl}
            dictionaryProvider={dictionaryProvider}
            logProvider={logProvider}
            audioTranscodeHost={audioTranscodeHost}
            subtitleHost={subtitleHost}
            subscribeToFileLaunches={subscribeToFileLaunches}
            settingsProvider={settingsProvider}
            settings={settings}
            globalState={globalState}
            extension={extension}
            fetcher={fetcher}
            onSettingsChanged={handleSettingsChanged}
            profile={profilesContext.activeProfile}
            onGlobalStateChanged={handleGlobalStateChanged}
            {...profilesContext}
        />
    );
};

export default RootApp;
