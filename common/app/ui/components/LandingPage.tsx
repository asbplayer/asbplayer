import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { makeStyles } from '@mui/styles';
import gt from 'semver/functions/gt';
import Box from '@mui/material/Box';
import Fade from '@mui/material/Fade';
import Paper from '@mui/material/Paper';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type ChromeExtension from '@project/common/app/services/chrome-extension';
import { alpha, useTheme } from '@mui/material/styles';
import type { VideoTabModel } from '@project/common';
import VideoElementSelector from '@project/common/app/ui/components/VideoElementSelector';
import LoadSubtitlesIcon from '@project/common/ui/components/LoadSubtitlesIcon';
import RestoreIcon from '@mui/icons-material/Restore';
import NoWrapButton from '@project/common/ui/components/NoWrapButton';

const useStyles = makeStyles({
    background: {
        position: 'absolute',
        inset: 0,
        zIndex: 100,
        textAlign: 'center',
    },
    browseLink: {
        cursor: 'pointer',
    },
});

interface Props {
    extension: ChromeExtension;
    latestExtensionVersion: string;
    extensionUrl?: string;
    mobileGuideUrl?: string;
    loading: boolean;
    dragging: boolean;
    videoElements: VideoTabModel[];
    canRestoreLastSession: boolean;
    onFileSelector: React.MouseEventHandler<HTMLAnchorElement> &
        React.MouseEventHandler<HTMLSpanElement> &
        React.MouseEventHandler<HTMLLabelElement>;
    onVideoElementSelected: (videoElement: VideoTabModel) => void;
    onRestoreLastSession: () => void;
    onOpenSubtitleTrackSelector: () => void;
}

export default function LandingPage({
    extension,
    latestExtensionVersion,
    extensionUrl,
    mobileGuideUrl,
    loading,
    dragging,
    videoElements,
    canRestoreLastSession,
    onFileSelector,
    onVideoElementSelected,
    onRestoreLastSession,
    onOpenSubtitleTrackSelector,
}: Props) {
    const { t } = useTranslation();
    const classes = useStyles();
    const extensionUpdateAvailable = extension.version && gt(latestExtensionVersion, extension.version);
    const theme = useTheme();
    const showVideoElementSelector =
        extension.supportsLandingPageStreamingVideoElementSelector && videoElements.length > 0;
    let buttonCount = 1;
    if (canRestoreLastSession) {
        buttonCount++;
    }
    if (showVideoElementSelector) {
        buttonCount++;
    }

    return (
        <Paper square className={classes.background}>
            <Fade in={!loading && !dragging} timeout={500}>
                <Box
                    sx={{
                        height: '100%',
                        display: 'flex',
                        flexDirection: 'column',
                        overflowY: 'auto',
                        overscrollBehaviorY: 'contain',
                    }}
                >
                    <Box
                        sx={{
                            my: 'auto',
                            py: 2,
                            paddingLeft: 'calc(16px + env(safe-area-inset-left))',
                            paddingRight: 'calc(16px + env(safe-area-inset-right))',
                        }}
                    >
                        <Typography variant="h6">
                            <Trans
                                i18nKey="landing.cta"
                                components={{
                                    1: (
                                        <Link
                                            className={classes.browseLink}
                                            onClick={onFileSelector}
                                            color="primary"
                                            component="label"
                                        />
                                    ),
                                }}
                            />
                            {extensionUrl && !extension.installed && (
                                <>
                                    <br />
                                    <Trans
                                        i18nKey="landing.extensionNotInstalled"
                                        components={{
                                            1: (
                                                <Link
                                                    color="primary"
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    href={extensionUrl}
                                                />
                                            ),
                                        }}
                                    />
                                </>
                            )}
                            {extensionUrl && extensionUpdateAvailable && (
                                <>
                                    <br />
                                    <Trans
                                        i18nKey="landing.extensionUpdateAvailable"
                                        components={{
                                            1: (
                                                <Link
                                                    color="primary"
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    href={extensionUrl}
                                                />
                                            ),
                                        }}
                                    />
                                </>
                            )}
                        </Typography>
                        {mobileGuideUrl && (
                            <Box
                                sx={{
                                    display: 'flex',
                                    justifyContent: 'center',
                                    mt: 2,
                                    px: 2,
                                }}
                            >
                                <Box
                                    sx={{
                                        maxWidth: 420,
                                        width: '100%',
                                        px: 2,
                                        py: 1,
                                        borderRadius: 2,
                                        backgroundColor: alpha(theme.palette.primary.main, 0.12),
                                        border: `1px solid ${alpha(theme.palette.primary.main, 0.35)}`,
                                    }}
                                >
                                    <Typography variant="body2">
                                        <Trans
                                            i18nKey="landing.mobileGuide"
                                            components={{
                                                1: (
                                                    <Link
                                                        color="primary"
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        href={mobileGuideUrl}
                                                    />
                                                ),
                                            }}
                                        />
                                    </Typography>
                                </Box>
                            </Box>
                        )}
                    </Box>
                    <Box
                        sx={{
                            flexShrink: 0,
                            padding: 1.5,
                            paddingBottom: 'calc(12px + env(safe-area-inset-bottom))',
                            paddingLeft: 'calc(12px + env(safe-area-inset-left))',
                            paddingRight: 'calc(12px + env(safe-area-inset-right))',
                        }}
                    >
                        <Box
                            sx={{
                                display: 'grid',
                                gridTemplateColumns: { xs: '1fr', md: `repeat(${buttonCount}, 1fr)` },
                                gap: 1.5,
                            }}
                        >
                            <NoWrapButton
                                variant="outlined"
                                color="primary"
                                startIcon={<LoadSubtitlesIcon fontSize="small" />}
                                onClick={onOpenSubtitleTrackSelector}
                                fullWidth
                            >
                                {t('action.loadSubtitles')}
                            </NoWrapButton>
                            {canRestoreLastSession && (
                                <NoWrapButton
                                    variant="outlined"
                                    color="primary"
                                    startIcon={<RestoreIcon />}
                                    onClick={onRestoreLastSession}
                                    fullWidth
                                >
                                    {t('landing.restoreLastSession')}
                                </NoWrapButton>
                            )}
                            {showVideoElementSelector && (
                                <VideoElementSelector
                                    videoElements={videoElements}
                                    onVideoElementSelected={onVideoElementSelected}
                                />
                            )}
                        </Box>
                    </Box>
                </Box>
            </Fade>
        </Paper>
    );
}
