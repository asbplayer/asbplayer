import React from 'react';
import Dialog from '@mui/material/Dialog';
import type { DialogProps } from '@mui/material/Dialog';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import type { SxProps, Theme } from '@mui/material/styles';

/** Extra top safe-area clearance keeps headers and controls below iOS's feathered status-bar blur. */
export const iosStatusBarClearanceTop = 'calc(env(safe-area-inset-top) + min(20px, env(safe-area-inset-top)))';

export const fullScreenDialogSlotProps = (fullScreen: boolean, paperSx?: SxProps<Theme>): DialogProps['slotProps'] => {
    if (!fullScreen) return undefined;
    const baseSx = {
        backgroundColor: 'background.paper',
        backgroundImage: 'none',
        paddingTop: iosStatusBarClearanceTop,
        paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
    };
    return {
        paper: {
            elevation: 0,
            sx: paperSx ? [baseSx, ...(Array.isArray(paperSx) ? paperSx : [paperSx])] : baseSx,
        },
    };
};

interface PanelDialogProps {
    open: boolean;
    title: React.ReactNode;
    onClose: () => void;
    children: React.ReactNode;
}

/** Full-screen dialog shell used on mobile where persistent side drawers leave no room for content. */
export default function PanelDialog({ open, title, onClose, children }: PanelDialogProps) {
    return (
        <Dialog
            open={open}
            fullScreen
            slotProps={fullScreenDialogSlotProps(true, {
                display: 'flex',
                flexDirection: 'column',
                height: '100dvh',
            })}
            onClose={onClose}
        >
            <Toolbar sx={{ flexShrink: 0 }}>
                <Typography variant="h6" sx={{ flexGrow: 1 }}>
                    {title}
                </Typography>
                <IconButton edge="end" onClick={onClose}>
                    <CloseIcon />
                </IconButton>
            </Toolbar>
            <Divider />
            {children}
        </Dialog>
    );
}
