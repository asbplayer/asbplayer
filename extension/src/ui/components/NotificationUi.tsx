import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import type Bridge from '@project/extension/src/ui/bridge';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Button from '@mui/material/Button';
import ThemeProvider from '@mui/material/styles/ThemeProvider';
import CssBaseline from '@mui/material/CssBaseline';
import type { PaletteMode } from '@mui/material/styles';
import type { Message, UpdateStateMessage } from '@project/common';
import { createTheme } from '@project/common/ui/theme';

interface Props {
    bridge: Bridge;
}

interface NotificationState {
    readonly themeType?: PaletteMode;
    readonly titleLocKey?: string;
    readonly messageLocKey?: string;
}

const NotificationUi = ({ bridge }: Props) => {
    const { t } = useTranslation();
    const handleClose = useCallback(() => {
        bridge.sendMessageFromServer({
            command: 'close',
        });
    }, [bridge]);
    const [title, setTitle] = useState<string>();
    const [message, setMessage] = useState<string>();
    const [themeType, setThemeType] = useState<PaletteMode>('dark');

    useEffect(() => {
        bridge.addClientMessageListener((message: Message) => {
            if (message.command !== 'updateState') {
                return;
            }

            const state = (message as UpdateStateMessage).state as NotificationState;

            if (state.themeType !== undefined) {
                setThemeType(state.themeType);
            }

            if (state.titleLocKey !== undefined) {
                setTitle(state.titleLocKey === '' ? '' : (t(state.titleLocKey) ?? ''));
            }

            if (state.messageLocKey !== undefined) {
                setMessage(state.messageLocKey === '' ? '' : (t(state.messageLocKey) ?? ''));
            }
        });
    }, [bridge, t]);

    useEffect(() => bridge.serverIsReady(), [bridge]);

    const theme = useMemo(() => createTheme(themeType), [themeType]);

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            {message && title && (
                <Dialog open={true} disableEnforceFocus fullWidth maxWidth="sm" onClose={handleClose}>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogContent>{message}</DialogContent>
                    <DialogActions>
                        <Button onClick={handleClose}>{t('action.ok')}</Button>
                    </DialogActions>
                </Dialog>
            )}
        </ThemeProvider>
    );
};

export default NotificationUi;
