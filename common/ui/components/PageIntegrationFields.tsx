import type { JSX, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import Switch from '@mui/material/Switch';
import SwitchLabelWithHoverEffect from '@project/common/ui/components/SwitchLabelWithHoverEffect';
import DeferredTextField from '@project/common/ui/components/DeferredTextField';
import type { MutablePageConfig } from '@project/common/settings';
import { isValidCssSelector, isValidRegExp } from '@project/common/util/pattern';
import SettingDifferenceDot from '@project/common/ui/components/SettingDifference';

export interface PageIntegrationFieldsProps {
    config: MutablePageConfig;
    /** Built-in defaults that `config` overrides. Fields whose values differ from them are marked. */
    defaultConfig?: MutablePageConfig;
    showSubtitleSyncFields?: boolean;
    /** Shows the fields that extensions released before extended page settings ignore. */
    showExtendedFields: boolean;
    additionalControls?: JSX.Element;
    onChange: <K extends keyof MutablePageConfig>(key: K, value: MutablePageConfig[K]) => void;
}

const PageIntegrationFields = ({
    config,
    defaultConfig,
    showSubtitleSyncFields = true,
    showExtendedFields,
    additionalControls,
    onChange,
}: PageIntegrationFieldsProps) => {
    const { t } = useTranslation();
    // Empty strings and false are stored as absent overrides, so they compare equal to unset
    const label = (key: keyof MutablePageConfig, text: string): ReactNode => (
        <>
            {text}
            <SettingDifferenceDot
                differs={
                    defaultConfig !== undefined && (config[key] || undefined) !== (defaultConfig[key] || undefined)
                }
            />
        </>
    );
    const showAutoSyncFilters =
        showExtendedFields && Boolean(config.autoSyncEnabled || config.autoSyncVideoSrc || config.autoSyncElementId);

    return (
        <>
            {showSubtitleSyncFields && (
                <>
                    <DeferredTextField
                        label={label('syncAllowedAtPath', t('extension.settings.pages.syncAllowedAtPath'))}
                        value={config.syncAllowedAtPath ?? ''}
                        validate={isValidRegExp}
                        onCommit={(value) => onChange('syncAllowedAtPath', value)}
                    />
                    <DeferredTextField
                        label={label('syncAllowedAtHash', t('extension.settings.pages.syncAllowedAtHash'))}
                        value={config.syncAllowedAtHash ?? ''}
                        validate={isValidRegExp}
                        onCommit={(value) => onChange('syncAllowedAtHash', value)}
                    />
                </>
            )}
            {showExtendedFields && (
                <>
                    <DeferredTextField
                        label={label(
                            'preferredVideoElementSelector',
                            t('extension.settings.pages.preferredVideoElementSelector')
                        )}
                        value={config.preferredVideoElementSelector ?? ''}
                        validate={isValidCssSelector}
                        onCommit={(value) => onChange('preferredVideoElementSelector', value)}
                    />
                    <DeferredTextField
                        label={label(
                            'ignoreVideoElementsSelector',
                            t('extension.settings.pages.ignoreVideoElementsSelector')
                        )}
                        value={config.ignoreVideoElementsSelector ?? ''}
                        validate={isValidCssSelector}
                        onCommit={(value) => onChange('ignoreVideoElementsSelector', value)}
                    />
                </>
            )}
            {additionalControls}
            <SwitchLabelWithHoverEffect
                control={
                    <Switch
                        checked={config.searchShadowRootsForVideoElements ?? false}
                        onChange={(e) => onChange('searchShadowRootsForVideoElements', e.target.checked)}
                    />
                }
                label={label(
                    'searchShadowRootsForVideoElements',
                    t('extension.settings.pages.searchShadowRootsForVideoElements')
                )}
                labelPlacement="start"
            />
            <SwitchLabelWithHoverEffect
                control={
                    <Switch
                        checked={config.allowVideoElementsWithBlankSrc ?? false}
                        onChange={(e) => onChange('allowVideoElementsWithBlankSrc', e.target.checked)}
                    />
                }
                label={label(
                    'allowVideoElementsWithBlankSrc',
                    t('extension.settings.pages.allowVideoElementsWithBlankSrc')
                )}
                labelPlacement="start"
            />
            {showExtendedFields && (
                <SwitchLabelWithHoverEffect
                    control={
                        <Switch
                            checked={config.videoSrcChangesIndicateNewVideo ?? false}
                            onChange={(e) => onChange('videoSrcChangesIndicateNewVideo', e.target.checked)}
                        />
                    }
                    label={label(
                        'videoSrcChangesIndicateNewVideo',
                        t('extension.settings.pages.videoSrcChangesIndicateNewVideo')
                    )}
                    labelPlacement="start"
                />
            )}
            {showSubtitleSyncFields && (
                <>
                    <SwitchLabelWithHoverEffect
                        control={
                            <Switch
                                checked={config.autoSyncEnabled ?? false}
                                onChange={(e) => onChange('autoSyncEnabled', e.target.checked)}
                            />
                        }
                        label={label('autoSyncEnabled', t('extension.settings.pages.autoSyncEnabled'))}
                        labelPlacement="start"
                    />
                    {showAutoSyncFilters && (
                        <>
                            <DeferredTextField
                                label={label('autoSyncVideoSrc', t('extension.settings.pages.autoSyncVideoSrc'))}
                                value={config.autoSyncVideoSrc ?? ''}
                                validate={isValidRegExp}
                                onCommit={(value) => onChange('autoSyncVideoSrc', value)}
                            />
                            <DeferredTextField
                                label={label('autoSyncElementId', t('extension.settings.pages.autoSyncElementId'))}
                                value={config.autoSyncElementId ?? ''}
                                onCommit={(value) => onChange('autoSyncElementId', value)}
                            />
                        </>
                    )}
                </>
            )}
        </>
    );
};

export default PageIntegrationFields;
