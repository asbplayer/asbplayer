import type { Fetcher } from '@project/common';
import { useChromeExtension } from '@project/common/app/ui/hooks/use-chrome-extension';
import RootApp from '@project/client/src/components/RootApp';
import { useEffect, useMemo } from 'react';
import { AppExtensionDictionaryStorage } from '@project/common/app/services/app-extension-dictionary-storage';
import { AppExtensionGlobalStateProvider } from '@project/common/app/services/app-extension-global-state-provider';
import { configureLogProvider, LogProvider } from '@project/common/util/log';
import { LocalDictionaryStorage } from '@project/client/src/local-dictionary-storage';
import { LocalLogStorage } from '@project/client/src/local-log-storage';
import { useAppSettingsProvider } from '@project/client/src/hooks/use-app-settings';
import { AppExtensionLogStorage } from '@project/common/app/services/app-extension-log-storage';
import { webAudioTranscodeHost, webSubtitleHost } from '@project/client/src/services/ffmpeg';
import { subscribeToFileLaunches } from '@project/client/src/pwa/subscribe-to-file-launches';

interface Props {
    origin: string;
    logoUrl: string;
    fetcher: Fetcher;
}

const WebsiteApp = (props: Props) => {
    const extension = useChromeExtension({ component: 'application' });
    useEffect(() => {
        if (extension.version) window.plausible?.('extension_version', { props: { version: extension.version } });
    }, [extension.version]);
    const { settingsStorage, settingsProvider } = useAppSettingsProvider(extension);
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
            subtitleHost={webSubtitleHost}
            subscribeToFileLaunches={subscribeToFileLaunches}
        />
    );
};

export default WebsiteApp;
