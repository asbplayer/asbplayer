import SettingsTextField from '@project/common/ui/components/SettingsTextField';
import NumericSettingInput from '@project/common/ui/components/NumericSettingInput';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TableContainer from '@mui/material/TableContainer';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableRowWithHoverEffect from '@project/common/ui/components/TableRowWithHoverEffect';
import TableCell from '@mui/material/TableCell';
import SwitchLabelWithHoverEffect from '@project/common/ui/components/SwitchLabelWithHoverEffect';
import { useTranslation } from 'react-i18next';
import type { AsbplayerSettings, Page, PageSettings, YoutubePage } from '@project/common/settings';
import { SubtitleListPreference } from '@project/common/settings';
import Paper from '@mui/material/Paper';
import { matchingBuiltInPageKey, pageMetadata } from '@project/common/pages';
import Badge from '@mui/material/Badge';
import IconButton from '@mui/material/IconButton';
import LanguageIcon from '@mui/icons-material/Language';
import TuneIcon from '@mui/icons-material/Tune';
import type { PageConfigMap } from '@project/common/ui/components/SettingsForm';
import { useMemo, useState } from 'react';
import PageSettingsForm from '@project/common/ui/components/PageSettingsForm';
import GenericPagesSettingsForm from '@project/common/ui/components/GenericPagesSettingsForm';
import SettingsSection from '@project/common/ui/components/SettingsSection';
import type { GlobalStateProvider } from '@project/common/global-state';
import useGenericPages from '@project/common/ui/hooks/use-generic-pages';

const pageSettingsHasModifications = (page: Page) => {
    return (
        page.overrides !== undefined ||
        page.additionalHosts !== undefined ||
        (page as YoutubePage).targetLanguages !== undefined
    );
};

const sortedPageKeys = (pageConfigs: PageConfigMap) =>
    Object.keys(pageConfigs)
        .filter((key): key is keyof PageSettings => key in pageMetadata) // Can happen if extension supports more pages than this version of the app
        .sort((a, b) => pageMetadata[a].title.localeCompare(pageMetadata[b].title));

interface Props {
    settings: AsbplayerSettings;
    onSettingChanged: <K extends keyof AsbplayerSettings>(key: K, value: AsbplayerSettings[K]) => Promise<void>;
    onSettingsChanged: (settings: Partial<AsbplayerSettings>) => void;
    insideApp?: boolean;
    extensionSupportsOverlay?: boolean;
    extensionSupportsPageSettings?: boolean;
    extensionSupportsExtendedPageSettings: boolean;
    extensionSupportsAnimatedImageCapture?: boolean;
    pageConfigs?: PageConfigMap;
    globalStateProvider: GlobalStateProvider;
}

const StreamingVideoSettingsTab: React.FC<Props> = ({
    settings,
    onSettingChanged,
    onSettingsChanged,
    insideApp,
    extensionSupportsOverlay,
    extensionSupportsPageSettings,
    extensionSupportsExtendedPageSettings,
    extensionSupportsAnimatedImageCapture,
    pageConfigs,
    globalStateProvider,
}) => {
    const { t } = useTranslation();
    const {
        streamingSubtitleListPreference,
        streamingEnableOverlay,
        streamingDisplaySubtitles,
        streamingRecordMedia,
        streamingTakeScreenshot,
        streamingCleanScreenshot,
        streamingCropScreenshot,
        streamingMediaFragmentFormat,
        streamingAnimatedImageFps,
        streamingAnimatedImageQuality,
        streamingSubsDragAndDrop,
        streamingAutoSync,
        streamingAutoSyncPromptOnFailure,
        streamingAppUrl,
        streamingPages,
    } = settings;
    const [pageSettingsFormKey, setPageSettingsFormKey] = useState<keyof PageSettings>('netflix');
    const [pageSettingsFormOpen, setPageSettingsFormOpen] = useState<boolean>(false);
    const [genericPagesFormOpen, setGenericPagesFormOpen] = useState<boolean>(false);
    const showAllOtherSites = Boolean(extensionSupportsExtendedPageSettings && pageConfigs);
    const {
        pages: genericPages,
        updatePage: handleGenericPageChanged,
        removePage: handleGenericPageRemoved,
    } = useGenericPages(showAllOtherSites ? globalStateProvider : undefined);

    const genericPagesHasModifications = useMemo(() => {
        if (!pageConfigs || !genericPages) return false;
        return Object.keys(genericPages).some(
            (host) => matchingBuiltInPageKey(host, pageConfigs, streamingPages) === undefined
        );
    }, [genericPages, pageConfigs, streamingPages]);

    return (
        <>
            {extensionSupportsPageSettings && pageConfigs && pageSettingsFormKey && (
                <PageSettingsForm
                    open={pageSettingsFormOpen}
                    pageKey={pageSettingsFormKey}
                    page={settings.streamingPages[pageSettingsFormKey]}
                    hasModifications={pageSettingsHasModifications(settings.streamingPages[pageSettingsFormKey])}
                    defaultPageConfig={pageConfigs[pageSettingsFormKey]}
                    extensionSupportsExtendedPageSettings={extensionSupportsExtendedPageSettings}
                    onClose={() => setPageSettingsFormOpen(false)}
                    onPageChanged={(key, page) =>
                        onSettingsChanged({ streamingPages: { ...streamingPages, [key]: page } })
                    }
                />
            )}
            {showAllOtherSites && pageConfigs && (
                <GenericPagesSettingsForm
                    open={genericPagesFormOpen}
                    loaded={genericPages !== undefined}
                    pages={genericPages ?? {}}
                    pageConfigs={pageConfigs}
                    streamingPages={streamingPages}
                    onClose={() => setGenericPagesFormOpen(false)}
                    onPageChanged={handleGenericPageChanged}
                    onPageRemoved={handleGenericPageRemoved}
                />
            )}
            <Stack spacing={1}>
                <SettingsSection>{t('settings.appIntegration')}</SettingsSection>
                <SwitchLabelWithHoverEffect
                    control={
                        <Switch
                            checked={streamingSubtitleListPreference !== SubtitleListPreference.noSubtitleList}
                            onChange={() =>
                                onSettingChanged(
                                    'streamingSubtitleListPreference',
                                    streamingSubtitleListPreference === SubtitleListPreference.noSubtitleList
                                        ? SubtitleListPreference.app
                                        : SubtitleListPreference.noSubtitleList
                                )
                            }
                        />
                    }
                    label={t('extension.settings.openSubtitleList')}
                    labelPlacement="start"
                />
                {!insideApp && (
                    <SettingsTextField
                        color="primary"
                        fullWidth
                        label={t('extension.settings.asbplayerUrl')}
                        value={streamingAppUrl}
                        onChange={(e) => onSettingChanged('streamingAppUrl', e.target.value)}
                    />
                )}
                <SettingsSection>{t('settings.ui')}</SettingsSection>
                {extensionSupportsOverlay && (
                    <SwitchLabelWithHoverEffect
                        control={
                            <Switch
                                checked={streamingEnableOverlay}
                                onChange={(e) => onSettingChanged('streamingEnableOverlay', e.target.checked)}
                            />
                        }
                        label={t('extension.settings.enableOverlay')}
                        labelPlacement="start"
                    />
                )}
                <SwitchLabelWithHoverEffect
                    control={
                        <Switch
                            checked={streamingDisplaySubtitles}
                            onChange={(e) => onSettingChanged('streamingDisplaySubtitles', e.target.checked)}
                        />
                    }
                    label={t('extension.settings.displaySubtitles')}
                    labelPlacement="start"
                />
                <SettingsSection>{t('settings.mining')}</SettingsSection>
                <SwitchLabelWithHoverEffect
                    control={
                        <Switch
                            checked={streamingRecordMedia}
                            onChange={(e) => onSettingChanged('streamingRecordMedia', e.target.checked)}
                        />
                    }
                    label={t('extension.settings.recordAudio')}
                    labelPlacement="start"
                />
                <SwitchLabelWithHoverEffect
                    control={
                        <Switch
                            checked={streamingTakeScreenshot}
                            onChange={(e) => onSettingChanged('streamingTakeScreenshot', e.target.checked)}
                        />
                    }
                    label={t('extension.settings.takeScreenshot')}
                    labelPlacement="start"
                />
                <SwitchLabelWithHoverEffect
                    control={
                        <Switch
                            checked={streamingCleanScreenshot}
                            onChange={(e) => onSettingChanged('streamingCleanScreenshot', e.target.checked)}
                        />
                    }
                    label={t('extension.settings.cleanScreenshot')}
                    labelPlacement="start"
                />
                <SwitchLabelWithHoverEffect
                    control={
                        <Switch
                            checked={streamingCropScreenshot}
                            onChange={(e) => onSettingChanged('streamingCropScreenshot', e.target.checked)}
                        />
                    }
                    label={t('extension.settings.cropScreenshot')}
                    labelPlacement="start"
                />
                {extensionSupportsAnimatedImageCapture && (
                    <TextField
                        select
                        fullWidth
                        label={t('settings.mediaFragmentCaptureFormat')}
                        value={streamingMediaFragmentFormat}
                        onChange={(event) =>
                            onSettingChanged(
                                'streamingMediaFragmentFormat',
                                event.target.value as AsbplayerSettings['streamingMediaFragmentFormat']
                            )
                        }
                    >
                        <MenuItem value="jpeg">{t('settings.mediaFragmentFormatScreenshot')}</MenuItem>
                        <MenuItem value="webp">{t('settings.mediaFragmentFormatAnimatedWebp')}</MenuItem>
                    </TextField>
                )}
                {extensionSupportsAnimatedImageCapture && streamingMediaFragmentFormat === 'webp' && (
                    <>
                        <NumericSettingInput
                            label={t('settings.animatedImageFps')}
                            fullWidth
                            value={streamingAnimatedImageFps}
                            color="primary"
                            integerOnly
                            onValueChange={(value) => void onSettingChanged('streamingAnimatedImageFps', value)}
                            slotProps={{
                                htmlInput: {
                                    min: 1,
                                    max: 60,
                                    step: 1,
                                },
                                input: {
                                    endAdornment: <InputAdornment position="end">fps</InputAdornment>,
                                },
                            }}
                        />
                        <NumericSettingInput
                            label={t('settings.animatedImageQuality')}
                            fullWidth
                            value={streamingAnimatedImageQuality}
                            color="primary"
                            onValueChange={(value) => void onSettingChanged('streamingAnimatedImageQuality', value)}
                            slotProps={{
                                htmlInput: {
                                    min: 0.1,
                                    max: 1,
                                    step: 0.05,
                                },
                            }}
                        />
                    </>
                )}
                <SettingsSection>{t('settings.subtitles')}</SettingsSection>
                <SwitchLabelWithHoverEffect
                    control={
                        <Switch
                            checked={streamingSubsDragAndDrop}
                            onChange={(e) => onSettingChanged('streamingSubsDragAndDrop', e.target.checked)}
                        />
                    }
                    label={t('extension.settings.dragAndDrop')}
                    labelPlacement="start"
                />
                <SwitchLabelWithHoverEffect
                    control={
                        <Switch
                            checked={streamingAutoSync}
                            onChange={(e) => onSettingChanged('streamingAutoSync', e.target.checked)}
                        />
                    }
                    label={t('extension.settings.autoLoadDetectedSubs')}
                    labelPlacement="start"
                />
                <SwitchLabelWithHoverEffect
                    control={
                        <Switch
                            checked={streamingAutoSyncPromptOnFailure}
                            onChange={(e) => onSettingChanged('streamingAutoSyncPromptOnFailure', e.target.checked)}
                        />
                    }
                    label={t('extension.settings.autoLoadDetectedSubsFailure')}
                    labelPlacement="start"
                />
                {pageConfigs && (
                    <>
                        <SettingsSection>{t('settings.pages')}</SettingsSection>
                        {showAllOtherSites && (
                            <>
                                <SwitchLabelWithHoverEffect
                                    control={
                                        <Switch
                                            checked={settings.streamingLimitVideoDetection}
                                            onChange={(e) =>
                                                onSettingChanged('streamingLimitVideoDetection', e.target.checked)
                                            }
                                        />
                                    }
                                    label={t('extension.settings.pages.limitVideoDetection')}
                                    labelPlacement="start"
                                />
                                <Typography variant="body2" color="text.secondary">
                                    {t('extension.settings.pages.limitVideoDetectionHelp')}{' '}
                                    <Link
                                        component="button"
                                        variant="inherit"
                                        onClick={() => setGenericPagesFormOpen(true)}
                                    >
                                        {t('extension.settings.pages.manageSites')}
                                    </Link>
                                </Typography>
                            </>
                        )}
                        <TableContainer variant="outlined" component={Paper} style={{ height: 'auto' }}>
                            <Table>
                                <TableBody>
                                    {sortedPageKeys(pageConfigs).map((key) => {
                                        const pageKey = key;
                                        const metadata = pageMetadata[pageKey];
                                        const page = settings.streamingPages[pageKey];

                                        return (
                                            <TableRowWithHoverEffect
                                                key={key}
                                                onClick={() => {
                                                    setPageSettingsFormKey(pageKey);
                                                    setPageSettingsFormOpen(true);
                                                }}
                                            >
                                                <TableCell
                                                    sx={{
                                                        width: 48,
                                                        background: `url(${pageConfigs[pageKey].faviconUrl})`,
                                                        backgroundRepeat: 'no-repeat',
                                                        backgroundPosition: '75%',
                                                        backgroundSize: 24,
                                                    }}
                                                />
                                                <TableCell align="left">{metadata.title}</TableCell>
                                                <TableCell align="right">
                                                    <Badge
                                                        invisible={!pageSettingsHasModifications(page)}
                                                        color="warning"
                                                        badgeContent=" "
                                                        variant="dot"
                                                    >
                                                        <IconButton>
                                                            <TuneIcon />
                                                        </IconButton>
                                                    </Badge>
                                                </TableCell>
                                            </TableRowWithHoverEffect>
                                        );
                                    })}
                                    {showAllOtherSites && (
                                        <TableRowWithHoverEffect
                                            key="all-other-sites"
                                            onClick={() => setGenericPagesFormOpen(true)}
                                        >
                                            <TableCell
                                                sx={{
                                                    width: 48,
                                                    p: 0,
                                                }}
                                            >
                                                <LanguageIcon
                                                    sx={{
                                                        fontSize: 24,
                                                        display: 'block',
                                                        ml: '18px',
                                                        mr: '6px',
                                                    }}
                                                />
                                            </TableCell>
                                            <TableCell align="left">
                                                {t('extension.settings.pages.allOtherSites')}
                                            </TableCell>
                                            <TableCell align="right">
                                                <Badge
                                                    invisible={!genericPagesHasModifications}
                                                    color="warning"
                                                    badgeContent=" "
                                                    variant="dot"
                                                >
                                                    <IconButton>
                                                        <TuneIcon />
                                                    </IconButton>
                                                </Badge>
                                            </TableCell>
                                        </TableRowWithHoverEffect>
                                    )}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    </>
                )}
            </Stack>
        </>
    );
};

export default StreamingVideoSettingsTab;
