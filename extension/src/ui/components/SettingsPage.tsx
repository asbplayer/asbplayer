import project from '@project/common/project';
import type { CardModel } from '@project/common';
import { HttpFetcher } from '@project/common';
import { useCallback, useMemo } from 'react';
import { makeStyles } from '@mui/styles';
import { useTranslation } from 'react-i18next';
import Box from '@mui/material/Box';
import SettingsForm from '@project/common/ui/components/SettingsForm';
import { isFirefoxBuild } from '@project/extension/src/services/build-flags';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import { useCommandKeyBinds } from '@project/extension/src/ui/hooks/use-command-key-binds';
import { useLocalFontFamilies } from '@project/common/ui/hooks';
import { useI18n } from '@project/extension/src/ui/hooks/use-i18n';
import Paper from '@mui/material/Paper';
import { Anki } from '@project/common/integrations/anki';
import { useSupportedLanguages } from '@project/extension/src/ui/hooks/use-supported-languages';
import SettingsProfileSelectMenu from '@project/common/ui/components/SettingsProfileSelectMenu';
import type { AsbplayerSettings, Profile } from '@project/common/settings';
import { testCard } from '@project/common/settings';
import { useTheme } from '@mui/material/styles';
import type { Theme } from '@mui/material/styles';
import { settingsPageConfigs } from '@/services/pages';
import { openExtensionShortcuts } from '@/services/extension-shortcuts';
import type { DictionaryProvider } from '@project/common/dictionary-db';
import type { LogProvider } from '@project/common/util/log';
import type { GlobalStateProvider } from '@project/common/global-state';
import { useLocationHash } from '@project/common/ui/hooks/use-location-hash';
import useMediaQuery from '@mui/material/useMediaQuery';

const useStyles = makeStyles<Theme>((theme) => ({
    root: {
        '& .MuiDialog-paper': {
            height: '100dvh',
        },
    },
    content: {
        maxHeight: '100%',
    },
    profilesContainer: {
        paddingLeft: theme.spacing(4),
        paddingRight: theme.spacing(4),
    },
}));

const noOp = () => {};

interface Props {
    dictionaryProvider: DictionaryProvider;
    logProvider: LogProvider;
    globalStateProvider: GlobalStateProvider;
    settings: AsbplayerSettings;
    onSettingsChanged: (settings: Partial<AsbplayerSettings>) => void;
    profiles: Profile[];
    activeProfile?: string;
    inTutorial?: boolean;
    inAnnotationTutorial?: boolean;
    onAnnotationTutorialSeen?: () => void;
    onNewProfile: (name: string) => void;
    onRemoveProfile: (name: string) => void;
    onSetActiveProfile: (name: string | undefined) => void;
}

const extensionTestCard: () => Promise<CardModel> = () => {
    return testCard({
        imageUrl: browser.runtime.getURL('/assets/test-card.jpeg'),
        audioUrl: browser.runtime.getURL('/assets/test-card.mp3'),
    });
};

const SettingsPage = ({
    dictionaryProvider,
    logProvider,
    globalStateProvider,
    settings,
    inTutorial,
    inAnnotationTutorial,
    onAnnotationTutorialSeen,
    onSettingsChanged,
    ...profileContext
}: Props) => {
    const { t } = useTranslation();
    const theme = useTheme();
    const anki = useMemo(
        () => (settings === undefined ? undefined : new Anki(settings, new HttpFetcher())),
        [settings]
    );
    const classes = useStyles();

    const {
        updateLocalFontsPermission,
        updateLocalFonts,
        localFontsAvailable,
        localFontsPermission,
        localFontFamilies,
    } = useLocalFontFamilies();
    const handleUnlockLocalFonts = useCallback(() => {
        updateLocalFontsPermission();
        updateLocalFonts();
    }, [updateLocalFontsPermission, updateLocalFonts]);

    const commands = useCommandKeyBinds();

    const { initialized: i18nInitialized } = useI18n({ language: settings?.language ?? project.defaultLanguage });
    const { supportedLanguages } = useSupportedLanguages();

    const { hash: scrollToId } = useLocationHash();
    const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));

    if (!settings || !anki || !commands || !i18nInitialized) {
        return null;
    }

    return (
        <Paper square style={{ height: '100dvh' }}>
            <Dialog open fullScreen={fullScreen} maxWidth="md" fullWidth className={classes.root} onClose={noOp}>
                <DialogTitle>{t('settings.title')}</DialogTitle>
                <DialogContent className={classes.content}>
                    <SettingsForm
                        anki={anki}
                        extensionInstalled
                        extensionVersion={browser.runtime.getManifest().version}
                        extensionSupportsAppIntegration
                        extensionSupportsOverlay
                        extensionSupportsSidePanel
                        extensionSupportsOrderableAnkiFields
                        extensionSupportsTrackSpecificSettings
                        extensionSupportsSubtitlesWidthSetting
                        extensionSupportsSubtitlesWidthInPixels
                        extensionSupportsPauseOnHover
                        extensionSupportsPlaybackEngine
                        extensionSupportsAutoPauseResume
                        extensionSupportsExportCardBind
                        extensionSupportsPageSettings
                        extensionSupportsExtendedPageSettings
                        extensionSupportsAnimatedImageCapture={!isFirefoxBuild}
                        extensionSupportsDictionary
                        extensionSupportsDictionaryBrowser
                        extensionSupportsDictionaryWaniKani
                        extensionSupportsDictionaryMatchAcrossScripts
                        extensionSupportsSeekableTrackSetting
                        extensionSupportsAutoCopyableTrackSetting
                        extensionSupportsDictionaryTokenStatusDisplayAlpha
                        supportsDictionaryPlayback
                        extensionSupportsDictionaryYomitanMecab
                        extensionSupportsSubtitleTrackSelectorInWebApp
                        extensionSupportsSubtitleListCustomization
                        extensionSupportsUpdateLastWithSameSubtitleText
                        extensionSupportsUpdateLastSentenceWithSameSubtitleText
                        extensionSupportsCustomFieldTemplates
                        chromeKeyBinds={commands}
                        onOpenChromeExtensionShortcuts={openExtensionShortcuts}
                        onSettingsChanged={onSettingsChanged}
                        dictionaryProvider={dictionaryProvider}
                        logProvider={logProvider}
                        settings={settings}
                        profiles={profileContext.profiles}
                        activeProfile={profileContext.activeProfile}
                        pageConfigs={settingsPageConfigs}
                        globalStateProvider={globalStateProvider}
                        localFontsAvailable={localFontsAvailable}
                        localFontsPermission={localFontsPermission}
                        localFontFamilies={localFontFamilies}
                        supportedLanguages={supportedLanguages}
                        onUnlockLocalFonts={handleUnlockLocalFonts}
                        inTutorial={inTutorial}
                        inAnnotationTutorial={inAnnotationTutorial}
                        onAnnotationTutorialSeen={onAnnotationTutorialSeen}
                        testCard={extensionTestCard}
                        scrollToId={scrollToId}
                        settingsHref={browser.runtime.getURL('/options.html')}
                    />
                </DialogContent>
                <Box style={{ marginBottom: theme.spacing(2) }} className={classes.profilesContainer}>
                    <SettingsProfileSelectMenu {...profileContext} />
                </Box>
            </Dialog>
        </Paper>
    );
};

export default SettingsPage;
