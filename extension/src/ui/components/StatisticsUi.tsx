import project from '@project/common/project';
import { ExtensionDictionaryStorage } from '@/services/extension-dictionary-storage';
import { ExtensionSettingsStorage } from '@/services/extension-settings-storage';
import type { ExtensionMessage } from '@project/common/app';
import { useChromeExtension } from '@project/common/app/ui/hooks/use-chrome-extension';
import Statistics from '@project/common/ui/components/Statistics';
import { DictionaryProvider } from '@project/common/dictionary-db';
import type { AsbplayerSettings } from '@project/common/settings';
import { SettingsProvider } from '@project/common/settings';
import { createTheme } from '@project/common/ui/theme';
import { asbError } from '@project/common/log';
import { useI18n } from '@project/extension/src/ui/hooks/use-i18n';
import Paper from '@mui/material/Paper';
import ThemeProvider from '@mui/material/styles/ThemeProvider';
import CssBaseline from '@mui/material/CssBaseline';
import { useEffect, useCallback, useMemo } from 'react';
import { uiTabRegistry, useLastMediaId, useMediaId } from '@project/extension/src/ui/hooks/use-media-id';
import type { Command, OpenStatisticsOverlayMessage } from '@project/common';
import { useCurrentTabId } from '@project/extension/src/ui/hooks/use-current-tab-id';
import { send } from '@project/extension/src/services/messaging';

const dictionaryProvider = new DictionaryProvider(new ExtensionDictionaryStorage());
const settingsProvider = new SettingsProvider(new ExtensionSettingsStorage());

const StatisticsUi = () => {
    const [settings, setSettings] = useState<AsbplayerSettings>();
    const theme = useMemo(() => settings && createTheme(settings.themeType), [settings]);
    const extension = useChromeExtension({ component: 'statisticsPopup' });

    useEffect(() => {
        void settingsProvider
            .getAll()
            .then(setSettings)
            .catch((error) => asbError('settings', 'Failed to load extension settings:', error));
    }, []);

    useEffect(() => {
        return extension.subscribe((message: ExtensionMessage) => {
            if (message.data.command === 'settings-updated') {
                void settingsProvider
                    .getAll()
                    .then(setSettings)
                    .catch((error) => asbError('settings', 'Failed to load extension settings:', error));
            }
        });
    }, [extension]);

    const handleViewAnnotationSettings = useCallback(async () => {
        await browser.tabs.create({
            url: `${browser.runtime.getURL('/options.html')}#annotation`,
            active: true,
        });
        window.close();
    }, []);
    const handleOpenStatisticsOverlay = useCallback((mediaId: string) => {
        const command: Command<OpenStatisticsOverlayMessage> = {
            sender: 'asbplayerv2',
            message: {
                command: 'open-statistics-overlay',
                mediaId,
                force: true,
            },
        };
        send(command);
    }, []);
    const currentTabId = useCurrentTabId({ currentWindowOnly: false });
    const currentMediaIdWithSubtitles = useMediaId({
        whereAsbplayer: (a) => a.tab?.id === currentTabId,
        whereVideoElement: (v) => v.id === currentTabId,
    });
    const fallbackMediaIdWithSubtitles = useLastMediaId();
    const mediaIdWithSubtitles = currentMediaIdWithSubtitles ?? fallbackMediaIdWithSubtitles;

    const { initialized: i18nInitialized } = useI18n({ language: settings?.language ?? project.defaultLanguage });

    if (!settings || theme === undefined || !i18nInitialized) {
        return null;
    }

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Paper square sx={{ display: 'flex', width: '100vw', height: '100dvh', overflowY: 'scroll' }}>
                <Statistics
                    mediaId={mediaIdWithSubtitles}
                    dictionaryProvider={dictionaryProvider}
                    settings={settings}
                    hasSubtitles={mediaIdWithSubtitles !== undefined}
                    contentPadding={1}
                    onSeekWasRequested={uiTabRegistry.focusTabForMediaId}
                    onMineWasRequested={uiTabRegistry.focusTabForMediaId}
                    onViewAnnotationSettings={handleViewAnnotationSettings}
                    onOpenOverlay={handleOpenStatisticsOverlay}
                    sx={{ m: 2, width: '100%', flexGrow: 1 }}
                />
            </Paper>
        </ThemeProvider>
    );
};

export default StatisticsUi;
