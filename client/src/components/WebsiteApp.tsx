import type { Fetcher } from '@project/common';
import { useChromeExtension } from '@project/common/app/ui/hooks/use-chrome-extension';
import RootApp from '@project/client/src/components/RootApp';
import { useEffect, useMemo } from 'react';
import { AppExtensionDictionaryStorage } from '@project/common/app/services/app-extension-dictionary-storage';
import { AppExtensionSettingsStorage } from '@project/common/app/services/app-extension-settings-storage';
import { AppExtensionGlobalStateProvider } from '@project/common/app/services/app-extension-global-state-provider';
import { mobileSubtitleSettings, SettingsProvider } from '@project/common/settings';
import { isMobile } from 'react-device-detect';
import { configureLogProvider, LogProvider } from '@project/common/util/log';
import { LocalDictionaryStorage } from '@project/client/src/local-dictionary-storage';
import { LocalSettingsStorage } from '@project/client/src/local-settings-storage';
import { LocalLogStorage } from '@project/client/src/local-log-storage';
import { AppExtensionLogStorage } from '@project/common/app/services/app-extension-log-storage';
import { webAudioTranscodeHost, webSubtitleHost, webVideoRemuxHost } from '@project/client/src/services/ffmpeg';
import { subscribeToFileLaunches } from '@project/client/src/pwa/subscribe-to-file-launches';

interface Props {
    origin: string;
    logoUrl: string;
    fetcher: Fetcher;
}

// The player moves subtitles clear of its controls when they appear, so no offset is needed.
const mobileSubtitleDefaults = { ...mobileSubtitleSettings, subtitlePositionOffset: 0, topSubtitlePositionOffset: 0 };

const WebsiteApp = (props: Props) => {
    const extension = useChromeExtension({ component: 'application' });
    const useLocalSettings = !extension.supportsAppIntegration;
    const settingsStorage = useMemo(() => {
        return useLocalSettings ? new LocalSettingsStorage() : new AppExtensionSettingsStorage(extension);
    }, [extension, useLocalSettings]);
    useEffect(() => {
        if (extension.version) window.plausible?.('extension_version', { props: { version: extension.version } });
    }, [extension.version]);
    const settingsProvider = useMemo(
        () => new SettingsProvider(settingsStorage, useLocalSettings && isMobile ? mobileSubtitleDefaults : undefined),
        [settingsStorage, useLocalSettings]
    );
    const logStorage = useMemo(() => {
        if (extension.supportsLogs) return new AppExtensionLogStorage(extension);
        return new LocalLogStorage();
    }, [extension]);
    const logProvider = useMemo(() => new LogProvider(logStorage), [logStorage]);
    useEffect(() => {
        void configureLogProvider(logProvider);
    }, [logProvider]);
    const dictionaryStorage = useMemo(() => {
        if (extension.supportsDictionary) return new AppExtensionDictionaryStorage(extension);
        return new LocalDictionaryStorage(settingsProvider);
    }, [extension, settingsProvider]);
    const globalStateProvider = useMemo(() => new AppExtensionGlobalStateProvider(extension), [extension]);
    return (
        <RootApp
            {...props}
            extension={extension}
            dictionaryStorage={dictionaryStorage}
            settingsStorage={settingsStorage}
            settingsProvider={settingsProvider}
            globalStateProvider={globalStateProvider}
            logProvider={logProvider}
            audioTranscodeHost={webAudioTranscodeHost}
            videoRemuxHost={webVideoRemuxHost}
            subtitleHost={webSubtitleHost}
            subscribeToFileLaunches={subscribeToFileLaunches}
        />
    );
};

export default WebsiteApp;
