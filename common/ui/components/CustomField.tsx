import { useTranslation } from 'react-i18next';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import CircularProgress from '@mui/material/CircularProgress';
import UndoIcon from '@mui/icons-material/Undo';
import EditIcon from '@mui/icons-material/Edit';
import RefreshIcon from '@mui/icons-material/Refresh';
import Tooltip from '@mui/material/Tooltip';
import { diagnosticMessage } from '@project/common/custom-field-template';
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
    diagnostics,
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
    const overridden = templated && overrideValue !== undefined;
    const value = overridden ? overrideValue : text;
    const empty = value === '';
    const canGenerate = deferred === true && !overridden;
    // Diagnostics describe the rendered value, which the override replaces.
    const visibleDiagnostics = overridden ? [] : (diagnostics ?? []);
    const hasError = visibleDiagnostics.some((diagnostic) => diagnostic.severity === 'error');
    const hasWarning = !hasError && visibleDiagnostics.some((diagnostic) => diagnostic.severity === 'warning');
    const diagnostic =
        visibleDiagnostics.find((candidate) => candidate.severity === 'error') ??
        visibleDiagnostics.find((candidate) => candidate.severity === 'warning') ??
        visibleDiagnostics[0];
    const unresolvedHelperText =
        unresolved !== undefined && unresolved.length > 0
            ? t('customField.requires', { values: unresolved.join(', ') })
            : undefined;
    const diagnosticText =
        diagnostic === undefined
            ? undefined
            : diagnosticMessage(diagnostic, (locKey, locParams) =>
                  locParams === undefined ? t(locKey) : t(locKey, { ...locParams })
              );

    return (
        <TextField
            key={name}
            variant="filled"
            color={hasWarning ? 'warning' : 'primary'}
            fullWidth
            multiline
            maxRows={8}
            label={name}
            value={value}
            error={hasError}
            helperText={diagnosticText ?? unresolvedHelperText}
            onChange={(e) => {
                if (overridden) {
                    onOverrideChange?.(e.target.value);
                    return;
                }

                onTextChange(name, e.target.value);
            }}
            slotProps={{
                formHelperText: { sx: { whiteSpace: 'pre-line' } },
                htmlInput: { readOnly: templated && !overridden },
                input: {
                    endAdornment: templated ? (
                        <InputAdornment
                            position="end"
                            sx={
                                empty
                                    ? {
                                          position: 'absolute',
                                          top: '50%',
                                          right: 12,
                                          transform: 'translateY(-50%)',
                                          gap: 0.5,
                                      }
                                    : { alignSelf: 'flex-start', height: 0, mt: 1.5, gap: 0.5 }
                            }
                        >
                            {pending && <CircularProgress size={16} color="inherit" />}
                            {canGenerate ? (
                                <Tooltip title={t('customField.rerender')}>
                                    <IconButton
                                        aria-label={t('customField.rerender')}
                                        disabled={pending}
                                        onClick={() => onGenerate?.()}
                                    >
                                        <RefreshIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            ) : overridden ? (
                                <Tooltip title={t('action.revert')}>
                                    <IconButton title={t('action.revert')} onClick={() => onOverrideClear?.()}>
                                        <UndoIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            ) : (
                                <Tooltip title={t('customField.override')}>
                                    <IconButton
                                        aria-label={t('customField.override')}
                                        onClick={() => onOverrideChange?.(text)}
                                    >
                                        <EditIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            )}
                        </InputAdornment>
                    ) : undefined,
                },
            }}
        />
    );
}
