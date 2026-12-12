import { useEffect, useMemo, useState } from 'react';
import TextField from '@mui/material/TextField';
import type { ExprContext } from '@project/common/custom-field-template';
import { CustomFieldTemplate } from '@project/common/custom-field-template';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import ClearIcon from '@mui/icons-material/Clear';
import EditIcon from '@mui/icons-material/Edit';

interface Props {
    name: string;
    text: string;
    template?: string;
    templateExprContext: ExprContext;
    onTextChange: (name: string, text: string) => void;
}

export default function CustomField({ name, text, template, templateExprContext, onTextChange }: Props) {
    const customFieldTemplate = useMemo(
        () => (template !== undefined && template ? new CustomFieldTemplate(template, templateExprContext) : undefined),
        [template, templateExprContext]
    );
    const [isUserEditing, setIsUserEditing] = useState<boolean>(false);
    const [error, setError] = useState<string>();
    const [isRendering, setIsRendering] = useState<boolean>(false);
    useEffect(() => {
        if (isUserEditing || !customFieldTemplate) {
            return undefined;
        }
        let cancelled = false;
        setIsRendering(true);
        customFieldTemplate
            .render()
            .then((value: string) => {
                if (cancelled) {
                    return;
                }
                setError(undefined);
                onTextChange(name, value);
            })
            .catch((e) => setError(e instanceof Error ? e.message : String(e)))
            .finally(() => setIsRendering(false));
        return () => {
            cancelled = true;
        };
    }, [name, customFieldTemplate, isUserEditing, onTextChange]);
    const fieldDisabled = (customFieldTemplate !== undefined && !isUserEditing) || isRendering;

    return (
        // TODO render loading indicator when isRendering is true
        <TextField
            key={name}
            disabled={fieldDisabled}
            variant="filled"
            color="primary"
            fullWidth
            multiline
            maxRows={8}
            label={name}
            value={text}
            error={Boolean(error)}
            helperText={error}
            onChange={(e) => onTextChange(name, e.target.value)}
            slotProps={{
                input: {
                    endAdornment: customFieldTemplate && (
                        <InputAdornment position="end">
                            {!isUserEditing && (
                                <IconButton onClick={() => setIsUserEditing(true)}>
                                    <EditIcon fontSize="small" />
                                </IconButton>
                            )}
                            {isUserEditing && (
                                <IconButton onClick={() => setIsUserEditing(false)}>
                                    <ClearIcon fontSize="small" />
                                </IconButton>
                            )}
                        </InputAdornment>
                    ),
                },
            }}
        />
    );
}
