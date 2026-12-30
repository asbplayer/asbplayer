import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import AddIcon from '@mui/icons-material/Add';
import LockIcon from '@mui/icons-material/Lock';
import ClearIcon from '@mui/icons-material/Clear';
import EditIcon from '@mui/icons-material/Edit';
import UndoIcon from '@mui/icons-material/Undo';
import FormControl from '@mui/material/FormControl';
import FormLabel from '@mui/material/FormLabel';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import LabelWithHoverEffect from '@project/common/ui/components/LabelWithHoverEffect';
import MenuItem from '@mui/material/MenuItem';
import DeleteIcon from '@mui/icons-material/Delete';
import Radio from '@mui/material/Radio';
import Select from '@mui/material/Select';
import type {
    AsbplayerSettings,
    SubtitlesWidthUnit,
    TextSubtitleSettings,
    CustomStyle,
} from '@project/common/settings';
import {
    changeForTextSubtitleSetting,
    maxSubtitlesWidth,
    subtitlesWidthUnits,
    textSubtitleSettingsAreDirty,
    textSubtitleSettingsDifferingTracks,
    textSubtitleSettingsForTrack,
} from '@project/common/settings';
import Typography from '@mui/material/Typography';
import Switch from '@mui/material/Switch';
import RadioGroup from '@mui/material/RadioGroup';
import Tooltip from '@project/common/ui/components/Tooltip';
import Autocomplete from '@mui/material/Autocomplete';
import Slider from '@mui/material/Slider';
import Button from '@mui/material/Button';
import SubtitleAppearanceTrackSelector, {
    subtitleAppearanceTracks,
} from '@project/common/ui/components/SubtitleAppearanceTrackSelector';
import SubtitlePreview from '@project/common/ui/components/SubtitlePreview';
import Stack from '@mui/material/Stack';
import SettingsTextField from '@project/common/ui/components/SettingsTextField';
import ColorPickerField from '@project/common/ui/components/ColorPickerField';
import NumericSettingInput from '@project/common/ui/components/NumericSettingInput';
import SwitchLabelWithHoverEffect from '@project/common/ui/components/SwitchLabelWithHoverEffect';
import SettingsSection from '@project/common/ui/components/SettingsSection';
import KeyboardShortcutLink from '@project/common/ui/components/KeyboardShortcutLink';
import { SettingDifferenceTrackNumbers } from '@project/common/ui/components/SettingDifference';
import useConfirmation from '@project/common/ui/hooks/use-confirmation';

// Chromium exposes CSS properties as own keys of the style object, while Firefox defines them on its prototype,
// where Object.keys() can't see them. Enumerate inherited keys too, keeping camelCase property names (the form
// React styles use) and dropping indices like '0', '1', ..., methods, and non-property strings like cssText.
const cssStyles = (() => {
    const style = document.body.style;
    const keys = new Set<string>();
    for (const key in style) {
        if (
            /^[a-zA-Z]+$/.test(key) &&
            key !== 'cssText' &&
            typeof style[key as keyof CSSStyleDeclaration] === 'string'
        ) {
            keys.add(key);
        }
    }
    return [...keys];
})();

interface AddCustomStyleProps {
    styleKey: string;
    labelAdornment: React.ReactNode;
    onStyleKey: (styleKey: string) => void;
    onAddCustomStyle: (styleKey: string) => void;
}

function AddCustomStyle({ styleKey, labelAdornment, onStyleKey, onAddCustomStyle }: AddCustomStyleProps) {
    const { t } = useTranslation();
    return (
        <Autocomplete
            options={cssStyles}
            value={styleKey}
            fullWidth
            disableClearable
            clearOnEscape
            clearOnBlur
            forcePopupIcon={false}
            onReset={() => onStyleKey('')}
            onChange={(event, newValue) => {
                onStyleKey(newValue ?? '');
            }}
            renderInput={(params) => (
                <SettingsTextField
                    placeholder={t('settings.styleKey')}
                    label={
                        <>
                            {t('settings.addCustomCss')}
                            {labelAdornment}
                        </>
                    }
                    color="primary"
                    {...params}
                    InputProps={{
                        ...params.InputProps,
                        endAdornment: (
                            <InputAdornment position="end">
                                <IconButton
                                    disabled={cssStyles.find((s) => s === styleKey) === undefined}
                                    onClick={() => {
                                        onAddCustomStyle(styleKey);
                                        onStyleKey(cssStyles[0]);
                                    }}
                                >
                                    <AddIcon fontSize="small" />
                                </IconButton>
                            </InputAdornment>
                        ),
                    }}
                />
            )}
        />
    );
}

interface CustomStyleSettingProps {
    customStyle: CustomStyle;
    onCustomStyle: (style: CustomStyle) => void;
    onDelete: () => void;
}

function CustomStyleSetting({ customStyle, onCustomStyle, onDelete }: CustomStyleSettingProps) {
    const { t } = useTranslation();

    return (
        <SettingsTextField
            color="primary"
            label={t('settings.customCssField', { styleKey: customStyle.key })}
            placeholder={t('settings.styleValue')}
            value={customStyle.value}
            onChange={(e) => onCustomStyle({ key: customStyle.key, value: e.target.value })}
            slotProps={{
                input: {
                    endAdornment: (
                        <InputAdornment position="end">
                            <IconButton onClick={onDelete}>
                                <DeleteIcon fontSize="small" />
                            </IconButton>
                        </InputAdornment>
                    ),
                },
            }}
        />
    );
}

interface SubtitlesWidthUnitSelectProps {
    value: SubtitlesWidthUnit;
    onValueChange: (value: SubtitlesWidthUnit) => void;
}

function SubtitlesWidthUnitSelect({ value, onValueChange }: SubtitlesWidthUnitSelectProps) {
    const { t } = useTranslation();

    return (
        <Select
            variant="standard"
            disableUnderline
            value={value}
            SelectDisplayProps={{ 'aria-label': t('settings.subtitlesWidth') }}
            onChange={(event) => onValueChange(event.target.value as SubtitlesWidthUnit)}
            sx={{
                fontSize: 'inherit',
                '& .MuiSelect-select': {
                    padding: 0,
                    paddingRight: 2,
                },
                '& .MuiSelect-icon': {
                    right: 0,
                    fontSize: 'inherit',
                },
            }}
        >
            {subtitlesWidthUnits.map((unit) => (
                <MenuItem key={unit} value={unit}>
                    {unit}
                </MenuItem>
            ))}
        </Select>
    );
}

interface Props {
    settings: AsbplayerSettings;
    onSettingChanged: <K extends keyof AsbplayerSettings>(key: K, value: AsbplayerSettings[K]) => Promise<void>;
    onSettingsChanged: (settings: Partial<AsbplayerSettings>) => void;
    extensionInstalled?: boolean;
    extensionSupportsTrackSpecificSettings?: boolean;
    extensionSupportsSubtitlesWidthSetting?: boolean;
    extensionSupportsSubtitlesWidthInPixels?: boolean;
    localFontsAvailable: boolean;
    localFontsPermission?: PermissionState;
    localFontFamilies: string[];
    onUnlockLocalFonts: () => void;
    onViewKeyboardShortcuts: () => void;
}

const SubtitleAppearanceSettingsTab: React.FC<Props> = ({
    settings,
    onSettingChanged,
    onSettingsChanged,
    extensionInstalled,
    extensionSupportsTrackSpecificSettings,
    extensionSupportsSubtitlesWidthSetting,
    extensionSupportsSubtitlesWidthInPixels,
    localFontsAvailable,
    localFontsPermission,
    localFontFamilies,
    onUnlockLocalFonts,
    onViewKeyboardShortcuts,
}) => {
    const { t } = useTranslation();
    const {
        subtitlePreview,
        imageBasedSubtitleScaleFactor,
        subtitlePositionOffset,
        topSubtitlePositionOffset,
        subtitlesWidth,
        subtitlesWidthUnit,
    } = settings;
    const supportsSubtitlesWidthInPixels = !extensionInstalled || extensionSupportsSubtitlesWidthInPixels;
    const subtitlesWidthUnitForExtension: SubtitlesWidthUnit = supportsSubtitlesWidthInPixels
        ? subtitlesWidthUnit
        : '%';
    const [currentStyleKey, setCurrentStyleKey] = useState<string>(cssStyles[0]);
    const [selectedSubtitleAppearanceTrack, setSelectedSubtitleAppearanceTrack] = useState<number>();
    const {
        subtitleSize,
        subtitleColor,
        subtitleThickness,
        subtitleOutlineThickness,
        subtitleOutlineColor,
        subtitleShadowThickness,
        subtitleShadowColor,
        subtitleBackgroundColor,
        subtitleBackgroundOpacity,
        subtitleFontFamily,
        subtitleCustomStyles,
        subtitleBlur,
        subtitleAlignment,
    } = textSubtitleSettingsForTrack(settings, selectedSubtitleAppearanceTrack);
    const handleSubtitleTextSettingChanged = useCallback(
        <K extends keyof TextSubtitleSettings>(key: K, value: TextSubtitleSettings[K]) => {
            // See settings.ts for more info about how/why subtitle settings are interpreted
            const diff = changeForTextSubtitleSetting({ [key]: value }, settings, selectedSubtitleAppearanceTrack);
            onSettingsChanged(diff);
        },
        [selectedSubtitleAppearanceTrack, settings, onSettingsChanged]
    );

    const handleResetSubtitleTrack = useCallback(() => {
        const diff = changeForTextSubtitleSetting(
            textSubtitleSettingsForTrack(settings, 0),
            settings,
            selectedSubtitleAppearanceTrack
        );
        onSettingsChanged(diff);
    }, [settings, selectedSubtitleAppearanceTrack, onSettingsChanged]);

    const selectedSubtitleAppearanceTrackIsDirty =
        selectedSubtitleAppearanceTrack !== undefined &&
        textSubtitleSettingsAreDirty(settings, selectedSubtitleAppearanceTrack);
    const {
        confirming: confirmingReset,
        confirm: confirmReset,
        reset: resetResetConfirmation,
    } = useConfirmation(handleResetSubtitleTrack);

    useEffect(() => {
        if (!selectedSubtitleAppearanceTrackIsDirty) resetResetConfirmation();
    }, [selectedSubtitleAppearanceTrackIsDirty, resetResetConfirmation]);
    const tracksDiffer = subtitleAppearanceTracks.some((track) => textSubtitleSettingsAreDirty(settings, track));
    // "All" hides settings whose values differ, so differences are only listed for an individual track
    const differingTracksBySetting =
        selectedSubtitleAppearanceTrack === undefined
            ? undefined
            : textSubtitleSettingsDifferingTracks(settings, selectedSubtitleAppearanceTrack, subtitleAppearanceTracks);
    const trackDifference = (key: keyof TextSubtitleSettings) =>
        differingTracksBySetting && (
            <SettingDifferenceTrackNumbers trackNumbers={differingTracksBySetting[key].map((track) => track + 1)} />
        );
    const [subtitleBlurTooltipOpen, setSubtitleBlurTooltipOpen] = useState(false);
    const [subtitleBlurDiffHovered, setSubtitleBlurDiffHovered] = useState(false);
    const subtitleBlurDiffers = Boolean(differingTracksBySetting?.subtitleBlur.length);
    useEffect(() => {
        if (!subtitleBlurDiffers) setSubtitleBlurDiffHovered(false);
    }, [subtitleBlurDiffers]);
    return (
        <Stack spacing={1}>
            {(!extensionInstalled || extensionSupportsTrackSpecificSettings) && (
                <>
                    <SubtitleAppearanceTrackSelector
                        track={selectedSubtitleAppearanceTrack === undefined ? 'all' : selectedSubtitleAppearanceTrack}
                        tracksDiffer={tracksDiffer}
                        onTrackSelected={(t) => {
                            resetResetConfirmation();
                            setSelectedSubtitleAppearanceTrack(t === 'all' ? undefined : t);
                        }}
                    />
                    {selectedSubtitleAppearanceTrack !== undefined && (
                        <Button
                            startIcon={<UndoIcon />}
                            color={confirmingReset ? 'error' : 'primary'}
                            disabled={!selectedSubtitleAppearanceTrackIsDirty}
                            onClick={confirmReset}
                            variant="outlined"
                        >
                            {t(confirmingReset ? 'action.confirm' : 'settings.reset')}
                        </Button>
                    )}
                </>
            )}
            <SubtitlePreview
                subtitleSettings={settings}
                text={subtitlePreview}
                onTextChanged={(text) => onSettingChanged('subtitlePreview', text)}
            />
            <SettingsSection>{t('settings.styling')}</SettingsSection>
            {subtitleColor !== undefined && (
                <ColorPickerField
                    label={
                        <>
                            {t('settings.subtitleColor')}
                            {trackDifference('subtitleColor')}
                        </>
                    }
                    fullWidth
                    value={subtitleColor}
                    onChange={(hex) => handleSubtitleTextSettingChanged('subtitleColor', hex)}
                />
            )}
            {subtitleSize !== undefined && (
                <NumericSettingInput
                    label={
                        <>
                            {t('settings.subtitleSize')}
                            {trackDifference('subtitleSize')}
                        </>
                    }
                    fullWidth
                    value={subtitleSize}
                    color="primary"
                    onValueChange={(value) => handleSubtitleTextSettingChanged('subtitleSize', value)}
                    slotProps={{
                        htmlInput: {
                            min: 1,
                            step: 1,
                        },
                    }}
                />
            )}
            {subtitleThickness !== undefined && (
                <>
                    <Typography variant="subtitle2" color="textSecondary">
                        {t('settings.subtitleThickness')}
                        {trackDifference('subtitleThickness')}
                    </Typography>
                    <Slider
                        color="primary"
                        value={subtitleThickness}
                        onChange={(event, value) =>
                            handleSubtitleTextSettingChanged('subtitleThickness', value as number)
                        }
                        min={100}
                        max={900}
                        step={100}
                        marks
                        valueLabelDisplay="auto"
                    />
                </>
            )}
            {subtitleOutlineColor !== undefined && (
                <ColorPickerField
                    label={
                        <>
                            {t('settings.subtitleOutlineColor')}
                            {trackDifference('subtitleOutlineColor')}
                        </>
                    }
                    fullWidth
                    value={subtitleOutlineColor}
                    onChange={(hex) => handleSubtitleTextSettingChanged('subtitleOutlineColor', hex)}
                />
            )}
            {subtitleOutlineThickness !== undefined && (
                <NumericSettingInput
                    label={
                        <>
                            {t('settings.subtitleOutlineThickness')}
                            {trackDifference('subtitleOutlineThickness')}
                        </>
                    }
                    helperText={t('settings.subtitleOutlineThicknessHelperText')}
                    fullWidth
                    value={subtitleOutlineThickness}
                    onValueChange={(value) => handleSubtitleTextSettingChanged('subtitleOutlineThickness', value)}
                    slotProps={{
                        htmlInput: {
                            min: 0,
                            step: 0.1,
                        },
                    }}
                    color="primary"
                />
            )}
            {subtitleShadowColor !== undefined && (
                <ColorPickerField
                    label={
                        <>
                            {t('settings.subtitleShadowColor')}
                            {trackDifference('subtitleShadowColor')}
                        </>
                    }
                    fullWidth
                    value={subtitleShadowColor}
                    onChange={(hex) => handleSubtitleTextSettingChanged('subtitleShadowColor', hex)}
                />
            )}
            {subtitleShadowThickness !== undefined && (
                <NumericSettingInput
                    label={
                        <>
                            {t('settings.subtitleShadowThickness')}
                            {trackDifference('subtitleShadowThickness')}
                        </>
                    }
                    fullWidth
                    value={subtitleShadowThickness}
                    onValueChange={(value) => handleSubtitleTextSettingChanged('subtitleShadowThickness', value)}
                    slotProps={{
                        htmlInput: {
                            min: 0,
                            step: 0.1,
                        },
                    }}
                    color="primary"
                />
            )}
            {subtitleBackgroundColor !== undefined && (
                <ColorPickerField
                    label={
                        <>
                            {t('settings.subtitleBackgroundColor')}
                            {trackDifference('subtitleBackgroundColor')}
                        </>
                    }
                    fullWidth
                    value={subtitleBackgroundColor}
                    onChange={(hex) => handleSubtitleTextSettingChanged('subtitleBackgroundColor', hex)}
                />
            )}
            {subtitleBackgroundOpacity !== undefined && (
                <NumericSettingInput
                    label={
                        <>
                            {t('settings.subtitleBackgroundOpacity')}
                            {trackDifference('subtitleBackgroundOpacity')}
                        </>
                    }
                    fullWidth
                    slotProps={{
                        htmlInput: {
                            min: 0,
                            max: 1,
                            step: 0.1,
                        },
                    }}
                    value={subtitleBackgroundOpacity}
                    color="primary"
                    onValueChange={(value) => handleSubtitleTextSettingChanged('subtitleBackgroundOpacity', value)}
                />
            )}
            {subtitleFontFamily !== undefined && (
                <FormControl fullWidth>
                    <FormLabel>
                        {t('settings.subtitleFontFamily')}
                        {trackDifference('subtitleFontFamily')}
                    </FormLabel>
                    <SettingsTextField
                        type="text"
                        select={localFontFamilies.length > 0}
                        // label={t('settings.subtitleFontFamily')}
                        fullWidth
                        value={subtitleFontFamily}
                        color="primary"
                        onChange={(event) => handleSubtitleTextSettingChanged('subtitleFontFamily', event.target.value)}
                        slotProps={{
                            input: {
                                endAdornment:
                                    localFontFamilies.length === 0 &&
                                    localFontsAvailable &&
                                    localFontsPermission === 'prompt' ? (
                                        <Tooltip title={t('settings.unlockLocalFonts')}>
                                            <IconButton onClick={onUnlockLocalFonts}>
                                                <LockIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    ) : null,
                            },
                        }}
                    >
                        {localFontFamilies.length > 0
                            ? localFontFamilies.map((f) => (
                                  <MenuItem key={f} value={f}>
                                      {f}
                                  </MenuItem>
                              ))
                            : null}
                    </SettingsTextField>
                </FormControl>
            )}

            {subtitleCustomStyles !== undefined && (
                <>
                    {subtitleCustomStyles.map((customStyle, index) => {
                        return (
                            <CustomStyleSetting
                                key={index}
                                customStyle={customStyle}
                                onCustomStyle={(newCustomStyle: CustomStyle) => {
                                    const newValue = [...subtitleCustomStyles];
                                    newValue[index] = { ...newCustomStyle };
                                    handleSubtitleTextSettingChanged('subtitleCustomStyles', newValue);
                                }}
                                onDelete={() => {
                                    const newValue: CustomStyle[] = [];
                                    for (let j = 0; j < subtitleCustomStyles.length; ++j) {
                                        if (j !== index) {
                                            newValue.push(subtitleCustomStyles[j]);
                                        }
                                    }
                                    handleSubtitleTextSettingChanged('subtitleCustomStyles', newValue);
                                }}
                            />
                        );
                    })}
                    <AddCustomStyle
                        styleKey={currentStyleKey}
                        labelAdornment={trackDifference('subtitleCustomStyles')}
                        onStyleKey={setCurrentStyleKey}
                        onAddCustomStyle={(styleKey) =>
                            handleSubtitleTextSettingChanged('subtitleCustomStyles', [
                                ...subtitleCustomStyles,
                                { key: styleKey, value: '' },
                            ])
                        }
                    />
                </>
            )}

            {subtitleBlur !== undefined && (
                <Tooltip
                    placement="bottom-end"
                    title={t('settings.subtitleBlurDescription')}
                    open={subtitleBlurTooltipOpen && !subtitleBlurDiffHovered}
                    onOpen={() => setSubtitleBlurTooltipOpen(true)}
                    onClose={() => setSubtitleBlurTooltipOpen(false)}
                >
                    <SwitchLabelWithHoverEffect
                        control={
                            <Switch
                                checked={subtitleBlur}
                                onChange={(e) => {
                                    handleSubtitleTextSettingChanged('subtitleBlur', e.target.checked);
                                }}
                            />
                        }
                        label={
                            <>
                                {t('settings.subtitleBlur')}
                                {subtitleBlurDiffers && (
                                    <span
                                        onMouseOver={() => setSubtitleBlurDiffHovered(true)}
                                        onMouseOut={() => setSubtitleBlurDiffHovered(false)}
                                    >
                                        {trackDifference('subtitleBlur')}
                                    </span>
                                )}
                            </>
                        }
                        labelPlacement="start"
                    />
                </Tooltip>
            )}

            {selectedSubtitleAppearanceTrack === undefined && (
                <NumericSettingInput
                    label={t('settings.imageBasedSubtitleScaleFactor')}
                    placeholder="Inherited"
                    fullWidth
                    slotProps={{
                        htmlInput: {
                            min: 0,
                            max: 1,
                            step: 0.1,
                        },
                    }}
                    value={imageBasedSubtitleScaleFactor}
                    color="primary"
                    onValueChange={(value) => void onSettingChanged('imageBasedSubtitleScaleFactor', value)}
                />
            )}

            <SettingsSection>{t('settings.layout')}</SettingsSection>
            {subtitleAlignment !== undefined && (
                <FormControl>
                    <FormLabel component="legend">
                        {t('settings.subtitleAlignment')}
                        {trackDifference('subtitleAlignment')}
                    </FormLabel>
                    <RadioGroup row>
                        <LabelWithHoverEffect
                            control={
                                <Radio
                                    checked={subtitleAlignment === 'bottom'}
                                    value={'bottom'}
                                    onChange={(event) =>
                                        event.target.checked &&
                                        handleSubtitleTextSettingChanged('subtitleAlignment', 'bottom')
                                    }
                                />
                            }
                            label={t('settings.subtitleAlignmentBottom')}
                        />
                        <LabelWithHoverEffect
                            control={
                                <Radio
                                    checked={subtitleAlignment === 'top'}
                                    value={'top'}
                                    onChange={(event) =>
                                        event.target.checked &&
                                        handleSubtitleTextSettingChanged('subtitleAlignment', 'top')
                                    }
                                />
                            }
                            label={t('settings.subtitleAlignmentTop')}
                        />
                    </RadioGroup>
                </FormControl>
            )}

            {selectedSubtitleAppearanceTrack === undefined && (
                <>
                    <NumericSettingInput
                        color="primary"
                        fullWidth
                        label={
                            <>
                                {t('settings.subtitlePositionOffset')}
                                <KeyboardShortcutLink onClick={onViewKeyboardShortcuts} preset="numericalInputLabel" />
                            </>
                        }
                        value={subtitlePositionOffset}
                        slotProps={{
                            htmlInput: {
                                min: 0,
                                step: 1,
                            },
                        }}
                        onValueChange={(value) => void onSettingChanged('subtitlePositionOffset', value)}
                    />
                    <NumericSettingInput
                        color="primary"
                        fullWidth
                        label={
                            <>
                                {t('settings.topSubtitlePositionOffset')}
                                <KeyboardShortcutLink onClick={onViewKeyboardShortcuts} preset="numericalInputLabel" />
                            </>
                        }
                        value={topSubtitlePositionOffset}
                        slotProps={{
                            htmlInput: {
                                min: 0,
                                step: 1,
                            },
                        }}
                        onValueChange={(value) => void onSettingChanged('topSubtitlePositionOffset', value)}
                    />
                    {(!extensionInstalled || extensionSupportsSubtitlesWidthSetting) &&
                        (subtitlesWidth === -1 ? (
                            <SettingsTextField
                                color="primary"
                                fullWidth
                                label={t('settings.subtitlesWidth')}
                                disabled
                                value="auto"
                                slotProps={{
                                    input: {
                                        endAdornment: (
                                            <InputAdornment position="end">
                                                <IconButton
                                                    onClick={() => void onSettingChanged('subtitlesWidth', 100)}
                                                >
                                                    <EditIcon />
                                                </IconButton>
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                            />
                        ) : (
                            <NumericSettingInput
                                color="primary"
                                fullWidth
                                label={t('settings.subtitlesWidth')}
                                value={subtitlesWidth}
                                normalizeValue={(value) =>
                                    value >= 0 &&
                                    value <= maxSubtitlesWidth(subtitlesWidthUnitForExtension) &&
                                    Number.isFinite(value)
                                        ? value
                                        : undefined
                                }
                                onValueChange={(value) => void onSettingChanged('subtitlesWidth', value)}
                                slotProps={{
                                    htmlInput: {
                                        min: 0,
                                        max: maxSubtitlesWidth(subtitlesWidthUnitForExtension),
                                    },
                                    input: {
                                        endAdornment: (
                                            <>
                                                {supportsSubtitlesWidthInPixels ? (
                                                    <InputAdornment position="end">
                                                        <SubtitlesWidthUnitSelect
                                                            value={subtitlesWidthUnit}
                                                            onValueChange={(unit) =>
                                                                onSettingsChanged({
                                                                    subtitlesWidthUnit: unit,
                                                                    subtitlesWidth: Math.min(
                                                                        subtitlesWidth,
                                                                        maxSubtitlesWidth(unit)
                                                                    ),
                                                                })
                                                            }
                                                        />
                                                    </InputAdornment>
                                                ) : (
                                                    <InputAdornment position="end">%</InputAdornment>
                                                )}
                                                <InputAdornment position="end">
                                                    <IconButton
                                                        onClick={() => void onSettingChanged('subtitlesWidth', -1)}
                                                    >
                                                        <ClearIcon />
                                                    </IconButton>
                                                </InputAdornment>
                                            </>
                                        ),
                                    },
                                }}
                            />
                        ))}
                </>
            )}
        </Stack>
    );
};

export default SubtitleAppearanceSettingsTab;
