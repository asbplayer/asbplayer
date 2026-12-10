import React from 'react';
import MuiDrawer from '@mui/material/Drawer';
import type { DrawerProps } from '@mui/material/Drawer';
import Paper from '@mui/material/Paper';
import IconButton from '@mui/material/IconButton';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import Divider from '@mui/material/Divider';
import Typography from '@mui/material/Typography';
import { useAppBarHeight } from '@project/common/ui/hooks/use-app-bar-height';
import { iosStatusBarClearanceTop } from '@project/common/ui/components/PanelDialog';

interface Props extends DrawerProps {
    children: React.ReactNode;
    showBackButton: boolean;
    label?: React.ReactNode;
    drawerWidth?: number;
    onClose: () => void;
}

const Drawer: React.FC<Props> = ({ children, showBackButton, label, onClose, drawerWidth, ...rest }) => {
    const width = drawerWidth === undefined ? '100%' : drawerWidth;
    const appBarHeight = useAppBarHeight();
    const showHeader = showBackButton || label !== undefined;

    return (
        <MuiDrawer
            variant="persistent"
            anchor="right"
            sx={{
                height: '100%',
                position: 'absolute',
                top: 0,
                left: 0,
            }}
            slotProps={{
                paper: {
                    sx: {
                        width,
                        paddingBottom: 'env(safe-area-inset-bottom)',
                    },
                },
            }}
            {...rest}
        >
            {showHeader && (
                <>
                    <Paper
                        square
                        sx={{
                            minHeight: appBarHeight === 0 ? `calc(52px + ${iosStatusBarClearanceTop})` : appBarHeight,
                            flexShrink: 0,
                            display: 'flex',
                            alignItems: 'center',
                            paddingTop: iosStatusBarClearanceTop,
                            paddingLeft: 'max(8px, env(safe-area-inset-left))',
                            paddingRight: 'max(8px, env(safe-area-inset-right))',
                        }}
                    >
                        {showBackButton && (
                            <IconButton onClick={onClose}>
                                <ChevronRightIcon />
                            </IconButton>
                        )}
                        {label !== undefined && (
                            <Typography variant="h6" sx={{ flexGrow: 1, pl: 1 }}>
                                {label}
                            </Typography>
                        )}
                    </Paper>
                    {label !== undefined && <Divider />}
                </>
            )}
            {children}
        </MuiDrawer>
    );
};

export default Drawer;
