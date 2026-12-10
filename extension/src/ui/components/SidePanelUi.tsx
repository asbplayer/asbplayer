import { useEffect, useMemo, useState } from 'react';
import SidePanel from '@project/extension/src/ui/components/SidePanel';
import { createTheme } from '@project/common/ui/theme';
import { asbError } from '@project/common/util/log';
import type { AsbplayerSettings } from '@project/common/settings';
import { SettingsProvider } from '@project/common/settings';
import { ExtensionSettingsStorage } from '@project/extension/src/services/extension-settings-storage';
import type { ExtensionMessage } from '@project/common/app';
import { useChromeExtension } from '@project/common/app/ui/hooks/use-chrome-extension';
import ThemeProvider from '@mui/material/styles/ThemeProvider';
import CssBaseline from '@mui/material/CssBaseline';
import Paper from '@mui/material/Paper';
import { StyledEngineProvider } from '@mui/material/styles';
import { DictionaryProvider } from '@project/common/dictionary-db';
import { ExtensionDictionaryStorage } from '@/services/extension-dictionary-storage';
import { useSettingsUpdates } from '@project/extension/src/ui/hooks/use-settings-updates';

const dictionaryProvider = new DictionaryProvider(new ExtensionDictionaryStorage());
const settingsProvider = new SettingsProvider(new ExtensionSettingsStorage());

const SidePanelUi = () => {
    const [settings, setSettings] = useState<AsbplayerSettings>();
    const extension = useChromeExtension({ component: 'sidePanel' });
    const theme = useMemo(() => settings && createTheme(settings.themeType), [settings]);

    const onSettingsChanged = useSettingsUpdates(settingsProvider, setSettings);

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

    if (!settings || theme === undefined) {
        return null;
    }

    return (
        <StyledEngineProvider injectFirst>
            <ThemeProvider theme={theme}>
                <CssBaseline />
                <Paper square style={{ width: '100%', height: '100%' }}>
                    <SidePanel
                        dictionaryProvider={dictionaryProvider}
                        settingsProvider={settingsProvider}
                        settings={settings}
                        onSettingsChanged={onSettingsChanged}
                        extension={extension}
                    />
                </Paper>
            </ThemeProvider>
        </StyledEngineProvider>
    );
};

export default SidePanelUi;
