import React from 'react';
import { useTranslation } from 'react-i18next';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import MobileFullScreenDialog from '@project/common/ui/components/MobileFullScreenDialog';

interface PanelDialogProps {
    open: boolean;
    title: React.ReactNode;
    onClose: () => void;
    children: React.ReactNode;
}

/** Full-screen dialog shell used on mobile where persistent side drawers leave no room for content. */
export default function PanelDialog({ open, title, onClose, children }: PanelDialogProps) {
    const { t } = useTranslation();

    return (
        <MobileFullScreenDialog open={open} fullScreen onClose={onClose}>
            <Toolbar sx={{ flexShrink: 0 }}>
                <Typography variant="h6" sx={{ flexGrow: 1 }}>
                    {title}
                </Typography>
                <IconButton edge="end" aria-label={t('action.close')} onClick={onClose}>
                    <CloseIcon />
                </IconButton>
            </Toolbar>
            <Divider />
            {children}
        </MobileFullScreenDialog>
    );
}
