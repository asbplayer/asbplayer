import { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import type { AuthGetStateMessage, AuthStartLoginMessage, AuthState, Command } from '@project/common';
import { SettingsProvider } from '@project/common/settings';
import AccountStatus from '@project/common/ui/components/AccountStatus';
import { useAuthState } from '@project/common/app/ui/hooks/use-auth-state';
import { ExtensionSettingsStorage } from '@/services/extension-settings-storage';
import { request } from '@/services/messaging';

const settingsProvider = new SettingsProvider(new ExtensionSettingsStorage());

const Auth = () => {
    const { authState, busy, error, run, invalidate } = useAuthState();
    const [accountSettingsError, setAccountSettingsError] = useState('');

    const openAccountSettings = async () => {
        setAccountSettingsError('');
        try {
            const appUrl = await settingsProvider.getSingle('streamingAppUrl');
            if (!appUrl) {
                throw new Error('No app URL is configured');
            }
            const baseUrl = appUrl.endsWith('/') ? appUrl : `${appUrl}/`;
            await browser.tabs.create({ url: new URL('auth', baseUrl).toString(), active: true });
        } catch (e) {
            setAccountSettingsError(e instanceof Error ? e.message : String(e));
        }
    };

    useEffect(() => {
        void run(() =>
            request<AuthState, Command<AuthGetStateMessage>>(
                {
                    sender: 'asbplayerv2',
                    message: { command: 'auth-get-state', messageId: crypto.randomUUID() },
                },
                { timeoutMs: 10000 }
            )
        );
        return () => invalidate();
    }, [run, invalidate]);

    if (!authState) {
        return (
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    height: '100%',
                    p: 2,
                }}
            >
                {error ? <Alert severity="error">{error}</Alert> : <CircularProgress size={24} />}
            </Box>
        );
    }

    return (
        <Box
            sx={{
                display: 'flex',
                alignItems: authState.signedIn ? 'flex-start' : 'center',
                justifyContent: 'center',
                height: '100%',
                overflowY: 'auto',
                p: 2,
                textAlign: authState.signedIn ? 'left' : 'center',
            }}
        >
            <Stack
                spacing={2}
                sx={{ width: '100%', maxWidth: 360, alignItems: authState.signedIn ? 'stretch' : 'center' }}
            >
                <AccountStatus
                    authState={authState}
                    busy={busy}
                    error={error || accountSettingsError}
                    onSignIn={() =>
                        void run(() =>
                            request<AuthState, Command<AuthStartLoginMessage>>(
                                {
                                    sender: 'asbplayerv2',
                                    message: { command: 'auth-start-login', messageId: crypto.randomUUID() },
                                },
                                { timeoutMs: null }
                            )
                        )
                    }
                />
                {authState.signedIn ? (
                    <Button variant="outlined" fullWidth disabled={busy} onClick={() => void openAccountSettings()}>
                        Account settings
                    </Button>
                ) : null}
            </Stack>
        </Box>
    );
};

export default Auth;
