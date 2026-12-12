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
    overrideValue?: string;
    onOverrideChange?: (value: string) => void;
    onOverrideClear?: () => void;
    onTextChange: (name: string, text: string) => void;
}

export default function CustomField({
    name,
    text,
    pending,
    overrideValue,
    onOverrideChange,
    onOverrideClear,
    onTextChange,
}: Props) {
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
                        <InputAdornment position="end">
                            {pending ? (
                                <CircularProgress size={16} color="inherit" />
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
