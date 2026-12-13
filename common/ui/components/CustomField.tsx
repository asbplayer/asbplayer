import { useTranslation } from 'react-i18next';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import CircularProgress from '@mui/material/CircularProgress';
import ClearIcon from '@mui/icons-material/Clear';
import EditIcon from '@mui/icons-material/Edit';
import type { Diagnostic } from '@project/common/custom-field-template';

interface Props {
    name: string;
    text: string;
    pending?: boolean;
    diagnostics?: readonly Diagnostic[];
    /** Values that were empty, so an effectful call in this field was skipped. */
    unresolved?: readonly string[];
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
    overrideValue,
    onOverrideChange,
    onOverrideClear,
    onTextChange,
}: Props) {
    const { t } = useTranslation();
    const templated = onOverrideChange !== undefined;
    const overridden = overrideValue !== undefined;
    const value = overridden ? overrideValue : text;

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
                    ? t('customFieldtemplate.requires', { values: unresolved.join(', ') })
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
                            {overridden ? (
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
