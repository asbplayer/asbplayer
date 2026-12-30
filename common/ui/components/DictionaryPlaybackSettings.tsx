import {
    minimumWholeSubtitleMatchThreshold,
    maximumWholeSubtitleMatchThreshold,
    dictionaryPlaybackFeatures,
    dictionaryPlaybackGroupSettingsEnabled,
    NUM_TOKEN_STATUSES,
    NUM_TOKEN_STATES,
    TokenState,
} from '@project/common/settings';
import type { DictionaryPlaybackConfig, DictionaryPlaybackFeature } from '@project/common/settings';
import React from 'react';
import { tokenStatusSelectionLabels } from '@project/common/util';
import { arrayEquals } from '@project/common/util/array-equals';
import { useTranslation } from 'react-i18next';
import Checkbox from '@mui/material/Checkbox';
import Box from '@mui/material/Box';
import PowerSettingsNewIcon from '@mui/icons-material/PowerSettingsNew';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import InputAdornment from '@mui/material/InputAdornment';

import SettingsTextField from '@project/common/ui/components/SettingsTextField';
import NumericSettingInput from '@project/common/ui/components/NumericSettingInput';
import SwitchLabelWithHoverEffect from '@project/common/ui/components/SwitchLabelWithHoverEffect';
import ResponsiveSettingsStack from '@project/common/ui/components/ResponsiveSettingsStack';
import SettingDifferenceDot from '@project/common/ui/components/SettingDifference';

interface Props {
    config: DictionaryPlaybackConfig;
    /** Config that this one overrides. Fields whose values differ from it are marked. */
    baseline: DictionaryPlaybackConfig;
    disabled?: boolean;
    onChange: (config: DictionaryPlaybackConfig) => void;
}

const featureLabel: Record<keyof DictionaryPlaybackConfig, string> = {
    selectOnPause: 'dictionarySelectOnPause',
    autoPause: 'dictionaryPlaybackAutoPause',
    condensed: 'dictionaryPlaybackCondensed',
    fastForward: 'dictionaryPlaybackFastForward',
    repeat: 'dictionaryPlaybackRepeat',
    wordVisibility: 'dictionaryPlaybackWordVisibility',
};

const optionValues = (value: unknown): number[] => {
    if (Array.isArray(value)) return value.map(Number).filter(Number.isFinite);
    if (typeof value === 'string') return value ? value.split(',').map(Number).filter(Number.isFinite) : [];
    return [];
};

const DictionaryPlaybackSettings: React.FC<Props> = ({ config, baseline, onChange, disabled = false }) => {
    const { t } = useTranslation();
    const label = (value: number) =>
        value < NUM_TOKEN_STATUSES
            ? t(`settings.dictionaryTokenStatus${value}`)
            : value - NUM_TOKEN_STATUSES === TokenState.IGNORED
              ? t('settings.dictionaryTokenStateIgnored')
              : String(value - NUM_TOKEN_STATUSES);
    const options = Array.from({ length: NUM_TOKEN_STATUSES + NUM_TOKEN_STATES }, (_, value) => value);
    const updateRules = <K extends DictionaryPlaybackFeature>(
        feature: K,
        update: Partial<DictionaryPlaybackConfig[K]['rules']>
    ) => onChange({ ...config, [feature]: { ...config[feature], rules: { ...config[feature].rules, ...update } } });
    const selectedOptionsFor = (config: DictionaryPlaybackConfig, feature: keyof DictionaryPlaybackConfig) =>
        options.filter((value) =>
            value < NUM_TOKEN_STATUSES
                ? config[feature].onStatuses[value].enabled
                : config[feature].onStates[value - NUM_TOKEN_STATUSES].enabled
        );
    const selectedOptions = (feature: keyof DictionaryPlaybackConfig) => selectedOptionsFor(config, feature);
    const baselineDifference = (field: (config: DictionaryPlaybackConfig) => number | boolean) => (
        <SettingDifferenceDot differs={field(config) !== field(baseline)} />
    );
    const renderWordSelection = (feature: keyof DictionaryPlaybackConfig) => {
        const featureConfig = config[feature];
        const selected = selectedOptions(feature);
        return (
            <SettingsTextField
                select
                disabled={disabled}
                fullWidth
                color="primary"
                variant="outlined"
                size="small"
                label={
                    <>
                        {t(`settings.${featureLabel[feature]}`)}
                        <SettingDifferenceDot differs={!arrayEquals(selected, selectedOptionsFor(baseline, feature))} />
                    </>
                }
                value={selected}
                SelectProps={{
                    multiple: true,
                    displayEmpty: true,
                    // Allows wrapping. Prevents long status label string from widening the container.
                    SelectDisplayProps: { style: { whiteSpace: 'normal' } },
                    renderValue: (values) => {
                        const selectedValues = optionValues(values);
                        const statusLabels = tokenStatusSelectionLabels(
                            selectedValues.filter((value) => value < NUM_TOKEN_STATUSES),
                            label
                        );
                        const stateLabels = selectedValues.filter((value) => value >= NUM_TOKEN_STATUSES).map(label);
                        return (
                            [...statusLabels, ...stateLabels].join(', ') ||
                            t(
                                feature === 'selectOnPause'
                                    ? 'settings.dictionaryTokenReadingAnnotationNever'
                                    : 'settings.dictionaryPlaybackNoWordFilter'
                            )
                        );
                    },
                }}
                onChange={(event) => {
                    const values = optionValues(event.target.value);
                    onChange({
                        ...config,
                        [feature]: {
                            ...featureConfig,
                            onStatuses: featureConfig.onStatuses.map((status, index) => ({
                                ...status,
                                enabled: values.includes(index),
                            })),
                            onStates: featureConfig.onStates.map((state, index) => ({
                                ...state,
                                enabled: values.includes(NUM_TOKEN_STATUSES + index),
                            })),
                        },
                    });
                }}
            >
                {options.map((value) => (
                    <MenuItem key={value} value={value}>
                        <ListItemIcon>
                            <Checkbox checked={selected.includes(value)} />
                        </ListItemIcon>
                        <ListItemText primary={label(value)} />
                    </MenuItem>
                ))}
            </SettingsTextField>
        );
    };
    return (
        <Stack spacing={2} sx={{ mt: 1 }}>
            {renderWordSelection('selectOnPause')}
            {dictionaryPlaybackFeatures.map((feature) => {
                const featureConfig = config[feature];
                const selected = selectedOptions(feature);
                const rules = featureConfig.rules;
                return (
                    <Box
                        key={feature}
                        component="fieldset"
                        sx={{
                            m: 0,
                            p: 1.5,
                            border: (theme) => `1px solid ${theme.palette.action.focus}`,
                            borderRadius: 1,
                        }}
                    >
                        {dictionaryPlaybackGroupSettingsEnabled(config, feature) && (
                            <Box component="legend" sx={{ px: 0.5, color: 'primary.main' }}>
                                <PowerSettingsNewIcon sx={{ width: 16, height: 16, display: 'block' }} />
                            </Box>
                        )}
                        <Stack spacing={1}>
                            {renderWordSelection(feature)}
                            <ResponsiveSettingsStack>
                                <NumericSettingInput
                                    fullWidth
                                    color="primary"
                                    label={
                                        <>
                                            {t('settings.dictionaryPlaybackMinWords')}
                                            {baselineDifference((config) => config[feature].rules.minWords)}
                                        </>
                                    }
                                    disabled={disabled || !selected.length}
                                    value={rules.minWords}
                                    commitOnBlur
                                    normalizeValue={(value) =>
                                        Math.min(rules.maxWords || Infinity, Math.max(0, Math.floor(value)))
                                    }
                                    onValueChange={(value) => updateRules(feature, { minWords: value })}
                                    slotProps={{ htmlInput: { min: 0, max: rules.maxWords || undefined, step: 1 } }}
                                />
                                <NumericSettingInput
                                    fullWidth
                                    color="primary"
                                    label={
                                        <>
                                            {t('settings.dictionaryPlaybackMaxWords')}
                                            {baselineDifference((config) => config[feature].rules.maxWords)}
                                        </>
                                    }
                                    disabled={disabled || !selected.length}
                                    value={rules.maxWords}
                                    commitOnBlur
                                    normalizeValue={(value) =>
                                        value <= 0 ? 0 : Math.max(rules.minWords, Math.floor(value))
                                    }
                                    onValueChange={(value) => updateRules(feature, { maxWords: value })}
                                    slotProps={{ htmlInput: { min: 0, step: 1 } }}
                                />
                            </ResponsiveSettingsStack>
                            <Typography variant="caption" color="textSecondary">
                                {t('settings.dictionaryPlaybackWordsHelper')}
                            </Typography>
                            <ResponsiveSettingsStack>
                                <NumericSettingInput
                                    fullWidth
                                    color="primary"
                                    label={
                                        <>
                                            {t('settings.dictionaryPlaybackMinFrequency')}
                                            {baselineDifference((config) => config[feature].rules.minFrequency)}
                                        </>
                                    }
                                    disabled={disabled || !selected.length}
                                    value={rules.minFrequency}
                                    commitOnBlur
                                    normalizeValue={(value) =>
                                        Math.min(rules.maxFrequency || Infinity, Math.max(0, Math.floor(value)))
                                    }
                                    onValueChange={(value) => updateRules(feature, { minFrequency: value })}
                                    slotProps={{ htmlInput: { min: 0, max: rules.maxFrequency || undefined, step: 1 } }}
                                />
                                <NumericSettingInput
                                    fullWidth
                                    color="primary"
                                    label={
                                        <>
                                            {t('settings.dictionaryPlaybackMaxFrequency')}
                                            {baselineDifference((config) => config[feature].rules.maxFrequency)}
                                        </>
                                    }
                                    disabled={disabled || !selected.length}
                                    value={rules.maxFrequency}
                                    commitOnBlur
                                    normalizeValue={(value) =>
                                        value <= 0 ? 0 : Math.max(rules.minFrequency, Math.floor(value))
                                    }
                                    onValueChange={(value) => updateRules(feature, { maxFrequency: value })}
                                    slotProps={{ htmlInput: { min: 0, step: 1 } }}
                                />
                            </ResponsiveSettingsStack>
                            <Typography variant="caption" color="textSecondary">
                                {t('settings.dictionaryPlaybackFrequencyHelper')}
                            </Typography>
                            {feature === 'wordVisibility' && (
                                <>
                                    <NumericSettingInput
                                        fullWidth
                                        color="primary"
                                        label={
                                            <>
                                                {t('settings.dictionaryPlaybackWholeSubtitleMatchThreshold')}
                                                {baselineDifference(
                                                    (config) => config.wordVisibility.wholeSubtitleMatchThreshold
                                                )}
                                            </>
                                        }
                                        disabled={disabled || !selected.length}
                                        value={config.wordVisibility.wholeSubtitleMatchThreshold * 100}
                                        normalizeValue={(value) =>
                                            Math.min(
                                                maximumWholeSubtitleMatchThreshold * 100,
                                                Math.max(minimumWholeSubtitleMatchThreshold * 100, Math.floor(value))
                                            )
                                        }
                                        onValueChange={(value) =>
                                            onChange({
                                                ...config,
                                                wordVisibility: {
                                                    ...config.wordVisibility,
                                                    wholeSubtitleMatchThreshold: value / 100,
                                                },
                                            })
                                        }
                                        slotProps={{
                                            input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
                                            htmlInput: {
                                                min: minimumWholeSubtitleMatchThreshold * 100,
                                                max: maximumWholeSubtitleMatchThreshold * 100,
                                                step: 1,
                                            },
                                        }}
                                    />
                                    <SwitchLabelWithHoverEffect
                                        control={
                                            <Switch
                                                disabled={disabled || !selected.length}
                                                checked={config.wordVisibility.hideWordsIndividuallyUntilThreshold}
                                                onChange={(event) =>
                                                    onChange({
                                                        ...config,
                                                        wordVisibility: {
                                                            ...config.wordVisibility,
                                                            hideWordsIndividuallyUntilThreshold: event.target.checked,
                                                        },
                                                    })
                                                }
                                            />
                                        }
                                        label={
                                            <>
                                                {t('settings.dictionaryPlaybackHideWordsIndividuallyUntilThreshold')}
                                                {baselineDifference(
                                                    (config) =>
                                                        config.wordVisibility.hideWordsIndividuallyUntilThreshold
                                                )}
                                            </>
                                        }
                                        labelPlacement="start"
                                    />
                                </>
                            )}
                            {feature === 'fastForward' && (
                                <>
                                    <SwitchLabelWithHoverEffect
                                        control={
                                            <Switch
                                                disabled={disabled}
                                                checked={config.fastForward.rateByComprehension.enabled}
                                                onChange={(event) =>
                                                    onChange({
                                                        ...config,
                                                        fastForward: {
                                                            ...config.fastForward,
                                                            rateByComprehension: {
                                                                ...config.fastForward.rateByComprehension,
                                                                enabled: event.target.checked,
                                                            },
                                                        },
                                                    })
                                                }
                                            />
                                        }
                                        label={
                                            <>
                                                {t('settings.dictionaryPlaybackFastForwardComprehension')}
                                                {baselineDifference(
                                                    (config) => config.fastForward.rateByComprehension.enabled
                                                )}
                                            </>
                                        }
                                        labelPlacement="start"
                                    />
                                    {config.fastForward.rateByComprehension.enabled && (
                                        <NumericSettingInput
                                            fullWidth
                                            color="primary"
                                            label={
                                                <>
                                                    {t('settings.dictionaryPlaybackMinimumComprehension')}
                                                    {baselineDifference(
                                                        (config) =>
                                                            config.fastForward.rateByComprehension.minimumPercent
                                                    )}
                                                </>
                                            }
                                            disabled={disabled}
                                            value={config.fastForward.rateByComprehension.minimumPercent}
                                            commitOnBlur
                                            normalizeValue={(value) => Math.min(99, Math.max(0, Math.floor(value)))}
                                            onValueChange={(value) =>
                                                onChange({
                                                    ...config,
                                                    fastForward: {
                                                        ...config.fastForward,
                                                        rateByComprehension: {
                                                            ...config.fastForward.rateByComprehension,
                                                            minimumPercent: value,
                                                        },
                                                    },
                                                })
                                            }
                                            slotProps={{
                                                input: {
                                                    endAdornment: <InputAdornment position="end">%</InputAdornment>,
                                                },
                                                htmlInput: { min: 0, max: 99, step: 1 },
                                            }}
                                        />
                                    )}
                                </>
                            )}
                        </Stack>
                    </Box>
                );
            })}
        </Stack>
    );
};

export default DictionaryPlaybackSettings;
