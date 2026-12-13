import { useTranslation } from 'react-i18next';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import CircularProgress from '@mui/material/CircularProgress';
import ClearIcon from '@mui/icons-material/Clear';
import EditIcon from '@mui/icons-material/Edit';
import RefreshIcon from '@mui/icons-material/Refresh';
import Tooltip from '@mui/material/Tooltip';
import type { Diagnostic } from '@project/common/custom-field-template';

interface Props {
    name: string;
    text: string;
    pending?: boolean;
    diagnostics?: readonly Diagnostic[];
    /** Values that were empty, so an effectful call in this field was skipped. */
    unresolved?: readonly string[];
    /** Not rendered yet because the template may have side effects. */
    deferred?: boolean;
    onGenerate?: () => void;
    overrideValue?: string;
    onOverrideChange?: (value: string) => void;
    onOverrideClear?: () => void;
    onTextChange: (name: string, text: string) => void;
}

export default function CustomField({
    name,
    text,
    pending,
    unresolved,
    deferred,
    onGenerate,
    overrideValue,
    onOverrideChange,
    onOverrideClear,
    onTextChange,
}: Props) {
    const { t } = useTranslation();
    const templated = onOverrideChange !== undefined;
    const overridden = overrideValue !== undefined;
    const value = overridden ? overrideValue : text;
    const canGenerate = deferred === true && !overridden;
    const generateLabel = t('customField.rerender');

    return (
        <TextField
            key={name}
            variant="filled"
            color="primary"
            fullWidth
            multiline
            maxRows={8}
            label={name}
            value={value}
            helperText={
                unresolved !== undefined && unresolved.length > 0
                    ? t('customField.requires', { values: unresolved.join(', ') })
                    : undefined
            }
            onChange={(e) => {
                if (overridden) {
                    onOverrideChange?.(e.target.value);
                    return;
                }

                onTextChange(name, e.target.value);
            }}
            slotProps={{
                htmlInput: { readOnly: templated && !overridden },
                input: {
                    endAdornment: templated ? (
                        <InputAdornment position="end" sx={{ gap: 0.5 }}>
                            {pending && <CircularProgress size={16} color="inherit" />}
                            {canGenerate ? (
                                <Tooltip title={generateLabel}>
                                    <IconButton aria-label={generateLabel} onClick={() => onGenerate?.()}>
                                        <RefreshIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            ) : overridden ? (
                                <IconButton onClick={() => onOverrideClear?.()}>
                                    <ClearIcon fontSize="small" />
                                </IconButton>
                            ) : (
                                <IconButton onClick={() => onOverrideChange?.(text)}>
                                    <EditIcon fontSize="small" />
                                </IconButton>
                            )}
                        </InputAdornment>
                    ) : undefined,
                },
            }}
        />
    );
}
