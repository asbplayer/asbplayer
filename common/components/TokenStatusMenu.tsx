import React from 'react';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import type { PopoverOrigin } from '@mui/material/Popover';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import { useTranslation } from 'react-i18next';
import { TokenStatus } from '@project/common/settings';
import { ASB_TOKEN_ACTION_ATTRIBUTE } from '@project/common/annotations/dom-annotations';
import type { TouchSelectedToken } from '@project/common/app/hooks/use-touch-selected-token';

const touchMarkableTokenStatuses: readonly TokenStatus[] = [
    TokenStatus.MATURE,
    TokenStatus.YOUNG,
    TokenStatus.GRADUATED,
    TokenStatus.LEARNING,
    TokenStatus.UNKNOWN,
    TokenStatus.UNCOLLECTED,
];

interface TokenStatusMenuProps {
    anchorEl: HTMLElement | null;
    selectedToken: TouchSelectedToken;
    statusColors?: readonly string[];
    anchorOrigin?: PopoverOrigin;
    transformOrigin?: PopoverOrigin;
    onClose: () => void;
    onMarkStatus: (token: string, track: number, status: TokenStatus) => void;
    onToggleIgnored: (token: string, track: number) => void;
    onActionComplete?: () => void;
}

export default function TokenStatusMenu({
    anchorEl,
    selectedToken,
    statusColors,
    anchorOrigin,
    transformOrigin,
    onClose,
    onMarkStatus,
    onToggleIgnored,
    onActionComplete,
}: TokenStatusMenuProps) {
    const { t } = useTranslation();

    return (
        <Menu
            anchorEl={anchorEl}
            open={anchorEl !== null}
            onClose={onClose}
            anchorOrigin={anchorOrigin}
            transformOrigin={transformOrigin}
            slotProps={{
                paper: { [ASB_TOKEN_ACTION_ATTRIBUTE]: '' } as React.HTMLAttributes<HTMLDivElement>,
            }}
        >
            {[
                <Box key="header" sx={{ px: 2, py: 0.75 }}>
                    <Typography variant="subtitle2" noWrap>
                        {selectedToken.token}
                    </Typography>
                </Box>,
                <Divider key="divider-top" />,
                ...touchMarkableTokenStatuses.map((status) => {
                    const color = statusColors?.[status];
                    return (
                        <MenuItem
                            key={`status-${status}`}
                            onClick={() => {
                                onClose();
                                onMarkStatus(selectedToken.token, selectedToken.track, status);
                                onActionComplete?.();
                            }}
                        >
                            {color && (
                                <ListItemIcon sx={{ minWidth: 28 }}>
                                    <Box
                                        component="span"
                                        sx={{
                                            width: 10,
                                            height: 10,
                                            borderRadius: '50%',
                                            backgroundColor: color,
                                        }}
                                    />
                                </ListItemIcon>
                            )}
                            <ListItemText primary={t(`settings.dictionaryTokenStatus${status}`)} />
                        </MenuItem>
                    );
                }),
                <Divider key="divider-bottom" />,
                <MenuItem
                    key="ignored"
                    onClick={() => {
                        onClose();
                        onToggleIgnored(selectedToken.token, selectedToken.track);
                        onActionComplete?.();
                    }}
                >
                    <ListItemIcon sx={{ minWidth: 28 }}>
                        <VisibilityOffOutlinedIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText primary={t('settings.dictionaryTokenStateIgnored')} />
                </MenuItem>,
            ]}
        </Menu>
    );
}
