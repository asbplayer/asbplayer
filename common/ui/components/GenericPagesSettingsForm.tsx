import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CloseIcon from '@mui/icons-material/Close';
import TuneIcon from '@mui/icons-material/Tune';
import type { GenericPageConfig, GenericParseType } from '@project/common/global-state';
import { normalizeGenericPageHost } from '@project/common/global-state/generic-pages';
import type { MutablePageConfig, PageSettings } from '@project/common/settings';
import type { PageConfigMap } from '@project/common/ui/components/SettingsForm';
import { matchingBuiltInPageKey, pageMetadata } from '@project/common/pages';
import useConfirmation from '@project/common/ui/hooks/use-confirmation';
import SwitchLabelWithHoverEffect from '@project/common/ui/components/SwitchLabelWithHoverEffect';
import PageIntegrationFields from '@project/common/ui/components/PageIntegrationFields';
import SettingsTextField from '@project/common/ui/components/SettingsTextField';
import TableRowWithHoverEffect from '@project/common/ui/components/TableRowWithHoverEffect';

export interface GenericPagesSettingsFormProps {
    open: boolean;
    loaded: boolean;
    pages: Record<string, GenericPageConfig>;
    pageConfigs: PageConfigMap;
    streamingPages: PageSettings;
    onClose: () => void;
    onPageChanged: (host: string, config: GenericPageConfig) => void;
    onPageRemoved: (host: string) => void;
}

const GenericPagesSettingsForm = ({
    open,
    loaded,
    pages,
    pageConfigs,
    streamingPages,
    onClose,
    onPageChanged,
    onPageRemoved,
}: GenericPagesSettingsFormProps) => {
    const { t } = useTranslation();
    const [editingHost, setEditingHost] = useState<string>();
    const [hasChanges, setHasChanges] = useState(false);
    const [newHostInput, setNewHostInput] = useState('');
    const [newHostError, setNewHostError] = useState<string>();

    const sortedHosts = useMemo(() => Object.keys(pages).sort((a, b) => a.localeCompare(b)), [pages]);
    const editingConfig = editingHost ? pages[editingHost] : undefined;
    const editingBuiltInKey = editingHost
        ? matchingBuiltInPageKey(editingHost, pageConfigs, streamingPages)
        : undefined;

    const {
        confirming: confirmingDelete,
        confirm: confirmDelete,
        reset: resetDeleteConfirmation,
    } = useConfirmation(() => {
        if (!editingHost) return;
        const hostToDelete = editingHost;
        setEditingHost(undefined);
        setHasChanges(false);
        onPageRemoved(hostToDelete);
    });

    useEffect(() => {
        if (!open) {
            setEditingHost(undefined);
            setHasChanges(false);
            setNewHostInput('');
            setNewHostError(undefined);
            resetDeleteConfirmation();
        }
    }, [open, resetDeleteConfirmation]);

    const openEditor = (host: string, changed: boolean) => {
        resetDeleteConfirmation();
        setEditingHost(host);
        setHasChanges(changed);
    };

    const closeEditor = () => {
        resetDeleteConfirmation();
        setEditingHost(undefined);
        setHasChanges(false);
    };

    const validateNewHost = (rawInput: string) => {
        const normalizedHost = normalizeGenericPageHost(rawInput);
        if (!normalizedHost) return { error: t('extension.settings.pages.invalidHost') };

        const builtInKey = matchingBuiltInPageKey(normalizedHost, pageConfigs, streamingPages);
        if (builtInKey) {
            return {
                error: t('extension.settings.pages.handledByBuiltInIntegration', {
                    site: pageMetadata[builtInKey].title,
                }),
            };
        }

        return { host: normalizedHost };
    };

    const handleAddHost = () => {
        if (!loaded) return;
        const result = validateNewHost(newHostInput);
        if (result.error || !result.host) {
            setNewHostError(result.error);
            return;
        }

        setNewHostInput('');
        setNewHostError(undefined);
        if (result.host in pages) {
            openEditor(result.host, false);
            return;
        }

        onPageChanged(result.host, { parse: 'base' });
        openEditor(result.host, true);
    };

    const updateEditingConfig = (nextConfig: GenericPageConfig) => {
        if (!editingHost) return;
        setHasChanges(true);
        onPageChanged(editingHost, nextConfig);
    };

    const handleParseChange = (parse: GenericParseType) => {
        if (!editingConfig) return;
        updateEditingConfig({ ...editingConfig, parse });
    };

    const handleFieldChange = <K extends keyof MutablePageConfig>(key: K, value: MutablePageConfig[K]) => {
        if (!editingConfig) return;
        if (key === 'searchShadowRootsForVideoElements') {
            // Left unset, it follows the detection mode, which only searches shadow roots in aggressive mode
            const followsMode = value === (editingConfig.parse === 'aggressive');
            updateEditingConfig({
                ...editingConfig,
                searchShadowRootsForVideoElements: followsMode ? undefined : !!value,
            });
            return;
        }

        // Cleared text fields and switched off options are left out of storage
        updateEditingConfig({ ...editingConfig, [key]: value || undefined });
    };

    if (editingHost && editingConfig) {
        const genericEnabled = editingConfig.parse !== 'off';
        return (
            <Dialog fullWidth open={open} onClose={onClose}>
                <Toolbar>
                    <IconButton edge="start" onClick={closeEditor} sx={{ mr: 1 }}>
                        <ArrowBackIcon />
                    </IconButton>
                    <Typography variant="h6" sx={{ flexGrow: 1 }} noWrap>
                        {editingHost}
                    </Typography>
                    <IconButton edge="end" onClick={onClose}>
                        <CloseIcon />
                    </IconButton>
                </Toolbar>
                <DialogContent>
                    <Stack spacing={1}>
                        {editingBuiltInKey ? (
                            <Alert severity="warning">
                                {t('extension.settings.pages.handledByBuiltInIntegration', {
                                    site: pageMetadata[editingBuiltInKey].title,
                                })}
                            </Alert>
                        ) : (
                            <>
                                {hasChanges && <Alert severity="info">{t('info.refreshForChangesToTakeEffect')}</Alert>}
                                <SwitchLabelWithHoverEffect
                                    control={
                                        <Switch
                                            checked={genericEnabled}
                                            disabled={editingConfig.parse === 'aggressive'}
                                            onChange={(e) => handleParseChange(e.target.checked ? 'base' : 'off')}
                                        />
                                    }
                                    label={t('extension.videoDataSync.genericPage')}
                                    labelPlacement="start"
                                />
                                {genericEnabled && (
                                    <SwitchLabelWithHoverEffect
                                        control={
                                            <Switch
                                                checked={editingConfig.parse === 'aggressive'}
                                                onChange={(e) =>
                                                    handleParseChange(e.target.checked ? 'aggressive' : 'base')
                                                }
                                            />
                                        }
                                        label={t('extension.videoDataSync.aggressiveGenericPage')}
                                        labelPlacement="start"
                                    />
                                )}
                                <PageIntegrationFields
                                    key={editingHost}
                                    config={{
                                        ...editingConfig,
                                        searchShadowRootsForVideoElements:
                                            editingConfig.searchShadowRootsForVideoElements ??
                                            editingConfig.parse === 'aggressive',
                                    }}
                                    showSubtitleSyncFields={genericEnabled}
                                    showExtendedFields
                                    onChange={handleFieldChange}
                                />
                            </>
                        )}
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button color="error" onClick={confirmDelete}>
                        {t(confirmingDelete ? 'action.confirm' : 'action.delete')}
                    </Button>
                    <Box sx={{ flexGrow: 1 }} />
                    <Button onClick={closeEditor}>{t('action.ok')}</Button>
                </DialogActions>
            </Dialog>
        );
    }

    return (
        <Dialog fullWidth open={open} onClose={onClose}>
            <Toolbar>
                <Typography variant="h6" sx={{ flexGrow: 1 }}>
                    {t('extension.settings.pages.allOtherSites')}
                </Typography>
                <IconButton edge="end" onClick={onClose}>
                    <CloseIcon />
                </IconButton>
            </Toolbar>
            <DialogContent>
                <Stack spacing={2}>
                    <SettingsTextField
                        label={t('extension.settings.pages.siteHost')}
                        placeholder="example.com"
                        disabled={!loaded}
                        value={newHostInput}
                        error={Boolean(newHostError)}
                        helperText={newHostError}
                        slotProps={{
                            input: {
                                endAdornment: (
                                    <InputAdornment position="end">
                                        <IconButton disabled={!loaded || !newHostInput.trim()} onClick={handleAddHost}>
                                            <AddIcon fontSize="small" />
                                        </IconButton>
                                    </InputAdornment>
                                ),
                            },
                        }}
                        onChange={(e) => {
                            setNewHostInput(e.target.value);
                            if (newHostError) setNewHostError(undefined);
                        }}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddHost();
                            }
                        }}
                    />
                    {sortedHosts.length > 0 && (
                        <TableContainer variant="outlined" component={Paper} style={{ height: 'auto' }}>
                            <Table size="small">
                                <TableBody>
                                    {sortedHosts.map((host) => {
                                        const builtInKey = matchingBuiltInPageKey(host, pageConfigs, streamingPages);

                                        return (
                                            <TableRowWithHoverEffect
                                                key={host}
                                                sx={builtInKey ? { opacity: 0.6 } : undefined}
                                                onClick={() => openEditor(host, false)}
                                            >
                                                <TableCell align="left">
                                                    <Typography variant="body2">{host}</Typography>
                                                    {builtInKey && (
                                                        <Typography variant="caption" color="text.secondary">
                                                            {t('extension.settings.pages.handledByBuiltInIntegration', {
                                                                site: pageMetadata[builtInKey].title,
                                                            })}
                                                        </Typography>
                                                    )}
                                                </TableCell>
                                                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                                    <IconButton
                                                        aria-label={host}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            openEditor(host, false);
                                                        }}
                                                    >
                                                        <TuneIcon />
                                                    </IconButton>
                                                </TableCell>
                                            </TableRowWithHoverEffect>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>{t('action.ok')}</Button>
            </DialogActions>
        </Dialog>
    );
};

export default GenericPagesSettingsForm;
