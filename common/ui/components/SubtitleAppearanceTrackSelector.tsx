import MenuItem from '@mui/material/MenuItem';
import { useTranslation } from 'react-i18next';
import SettingsTextField from '@project/common/ui/components/SettingsTextField';
import SettingDifferenceDot from '@project/common/ui/components/SettingDifference';

/** 0-based tracks whose appearance can be configured individually. */
export const subtitleAppearanceTracks = [0, 1, 2];

interface Props {
    track: Track;
    /** Whether any track has a setting that differs from another track. */
    tracksDiffer: boolean;
    onTrackSelected: (track: Track) => void;
}

type Track = number | 'all';

export default function SubtitleAppearanceTrackSelector({ track, tracksDiffer, onTrackSelected }: Props) {
    const { t } = useTranslation();

    return (
        <>
            <SettingsTextField
                select
                fullWidth
                color="primary"
                variant="outlined"
                size="small"
                label={
                    <>
                        {t('settings.subtitleTrack')}
                        <SettingDifferenceDot differs={tracksDiffer} />
                    </>
                }
                helperText={track === 'all' ? t('settings.subtitleTrackSelectorHelper') : undefined}
                value={track}
                onChange={(e) =>
                    e.target.value === 'all' ? onTrackSelected('all') : onTrackSelected(Number(e.target.value))
                }
            >
                <MenuItem value={'all'}>{t('settings.allSubtitleTracks')}</MenuItem>
                {subtitleAppearanceTracks.map((i) => {
                    return (
                        <MenuItem key={i} value={i}>
                            {t('settings.subtitleTrackChoice', { trackNumber: i + 1 })}
                        </MenuItem>
                    );
                })}
            </SettingsTextField>
        </>
    );
}
