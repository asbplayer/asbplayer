import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import CloseIcon from '@mui/icons-material/Close';
import Button from '@mui/material/Button';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import TextField from '@mui/material/TextField';
import MobileFullScreenDialog from '@project/common/ui/components/MobileFullScreenDialog';
import { compileTemplateUncached } from '@project/common/custom-field-template/template';

export interface CustomFieldTemplateDialogProps {
    open: boolean;
    name: string;
    initialTemplate: string;
    onSave: (template: string | undefined) => void;
    onClose: () => void;
}

const CustomFieldTemplateDialog: React.FC<CustomFieldTemplateDialogProps> = ({
    open,
    name,
    initialTemplate,
    onSave,
    onClose,
}) => {
    const { t } = useTranslation();
    const theme = useTheme();
    const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
    const [templateValue, setTemplateValue] = useState<string>(initialTemplate);
    // Uncached so that editing does not add one compiled entry per keystroke to the shared cache.
    const error = useMemo(() => {
        const compiled = compileTemplateUncached(templateValue);
        return compiled.ok ? undefined : compiled.errors[0];
    }, [templateValue]);

    return (
        <MobileFullScreenDialog open={open} fullScreen={fullScreen} maxWidth="sm" fullWidth onClose={onClose}>
            <Toolbar>
                <Typography variant="h6" sx={{ flexGrow: 1 }}>
                    {t('customFieldtemplate.title', { name })}
                </Typography>

                <IconButton edge="end" onClick={onClose}>
                    <CloseIcon />
                </IconButton>
            </Toolbar>
            <DialogContent>
                <TextField
                    label={t('customFieldtemplate.template')}
                    value={templateValue}
                    onChange={(e) => setTemplateValue(e.target.value)}
                    fullWidth
                    multiline
                    minRows={6}
                    error={error !== undefined}
                    helperText={error ?? ''}
                    color="primary"
                />
            </DialogContent>
            <DialogActions>
                <Button
                    disabled={error !== undefined}
                    onClick={() => onSave(templateValue.trim() === '' ? undefined : templateValue)}
                >
                    {t('action.save')}
                </Button>
            </DialogActions>
        </MobileFullScreenDialog>
    );
};

export default CustomFieldTemplateDialog;
