import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import CloseIcon from '@mui/icons-material/Close';
import MobileFullScreenDialog from '@project/common/ui/components/MobileFullScreenDialog';
import SettingsTextField from '@project/common/ui/components/SettingsTextField';
import Button from '@mui/material/Button';

import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';

export interface CustomFieldTemplateDialogProps {
    open: boolean;
    name: string;
    initialTemplate: string;
    onSave: (template: string) => void;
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
    const [templateValue, setTemplateValue] = useState<string>('');
    const [error] = useState<string>();
    useEffect(() => {
        if (!open) {
            return;
        }
        setTemplateValue(initialTemplate);
    }, [open, initialTemplate]);

    return (
        <MobileFullScreenDialog open={open} fullScreen={fullScreen} maxWidth="sm" fullWidth>
            <Toolbar>
                <Typography variant="h6" sx={{ flexGrow: 1 }}>
                    {t('customFieldtemplate.title', { name })}
                </Typography>

                <IconButton edge="end" onClick={onClose}>
                    <CloseIcon />
                </IconButton>
            </Toolbar>
            <DialogContent>
                <SettingsTextField
                    label={t('customFieldtemplate.template')}
                    value={templateValue}
                    onChange={(e) => setTemplateValue(e.target.value)}
                    fullWidth
                    error={Boolean(error)}
                    helperText={error}
                    color="primary"
                />
            </DialogContent>
            <DialogActions>
                <Button onClick={() => onSave(templateValue)}>{t('action.save')}</Button>
            </DialogActions>
        </MobileFullScreenDialog>
    );
};

export default CustomFieldTemplateDialog;
