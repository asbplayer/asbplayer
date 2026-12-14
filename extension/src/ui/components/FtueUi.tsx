import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import { Trans, useTranslation } from 'react-i18next';
import ThemeProvider from '@mui/material/styles/ThemeProvider';
import CssBaseline from '@mui/material/CssBaseline';
import Paper from '@mui/material/Paper';
import { useI18n } from '@project/extension/src/ui/hooks/use-i18n';
import { createTheme } from '@project/common/ui/theme';
import { asbError } from '@project/common/util/log';
import { makeStyles } from '@mui/styles';
import CenteredGridContainer from '@project/extension/src/ui/components/CenteredGridContainer';
import CenteredGridItem from '@project/extension/src/ui/components/CenteredGridItem';
import React, { useEffect, useState } from 'react';
import Tutorial from '@project/extension/src/ui/components/Tutorial';
import { ExtensionSettingsStorage } from '@/services/extension-settings-storage';
import { SettingsProvider, supportedLanguages } from '@project/common/settings';
import type { PaletteMode } from '@mui/material/styles';
import { docsUrl, toAppLanguage } from '@project/common/util/project';

const useStyles = makeStyles({
    container: {
        scrollSnapType: 'y mandatory',
        width: '100dvw',
        height: '100dvh',
        overflowY: 'scroll',
    },
    child: {
        scrollSnapAlign: 'center',
        width: '100dvw',
        height: '100dvh',
    },
});

const WelcomeMessage: React.FC<{ className: string; lang: string }> = ({ className, lang }) => {
    const { t } = useTranslation();

    return (
        <CenteredGridContainer className={className} direction="column">
            <CenteredGridItem>
                <img style={{ width: 75 }} src={browser.runtime.getURL('/icon/image.png')} />
            </CenteredGridItem>
            <CenteredGridItem>
                <Typography variant="h5">{t('ftue.welcome')}</Typography>
            </CenteredGridItem>
            <CenteredGridItem>
                <Typography variant="h6">
                    <Trans
                        i18nKey="ftue.welcomeBody2"
                        components={[
                            <Link
                                key={0}
                                color="primary"
                                target="_blank"
                                rel="noreferrer"
                                href={docsUrl(lang, 'docs/intro')}
                            >
                                readme
                            </Link>,
                        ]}
                    />
                </Typography>
            </CenteredGridItem>
        </CenteredGridContainer>
    );
};

const settingsProvider = new SettingsProvider(new ExtensionSettingsStorage());

const useLangParam = () => {
    const [lang, setLang] = useState<string>();
    useEffect(() => setLang(new URLSearchParams(window.location.search).get('lang') ?? undefined), []);
    return lang;
};

const FtueUi = () => {
    const [themeType, setThemeType] = useState<PaletteMode>('dark');
    const theme = createTheme(themeType);
    const langParam = useLangParam();
    const language = langParam ?? toAppLanguage(browser.i18n.getUILanguage(), supportedLanguages);
    const { initialized: i18Initialized } = useI18n({ language });
    const classes = useStyles();
    const [showTutorial, setShowTutorial] = useState<boolean>(false);
    const [hideWelcomePanel, setHideWelcomePanel] = useState<boolean>(false);

    const handleContainerRef = (elm: HTMLDivElement | null) => {
        if (!elm) {
            return;
        }

        elm.onscrollend = () => {
            if (elm.scrollTop > (window.innerHeight * 3) / 4) {
                setHideWelcomePanel(true);
                setShowTutorial(true);
            }
        };
    };

    useEffect(() => {
        void settingsProvider
            .getSingle('themeType')
            .then(setThemeType)
            .catch((error) => asbError('ftue', 'Failed to load the theme setting:', error));
    }, []);

    if (!i18Initialized) {
        return null;
    }

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Paper ref={handleContainerRef} className={classes.container} square>
                {!hideWelcomePanel && <WelcomeMessage className={classes.child} lang={language} />}
                <Tutorial show={showTutorial} className={classes.child} lang={language} />
            </Paper>
        </ThemeProvider>
    );
};

export default FtueUi;
