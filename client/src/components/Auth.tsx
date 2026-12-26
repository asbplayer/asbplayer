import React, { useEffect, useMemo, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Divider from '@mui/material/Divider';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { AuthStateMessage } from '@project/common';
import { loginPasskey, registerPasskey } from '@project/common/ui/components/passkey-client';
import AccountSettings from '@project/common/ui/components/AccountSettings';
import AccountStatus from '@project/common/ui/components/AccountStatus';
import { oidcProviders } from '@project/common/ui/components/oidc-providers';
import type ChromeExtension from '@project/common/app/services/chrome-extension';
import { useAuthState } from '@project/common/app/ui/hooks/use-auth-state';
import { extensionAuthFlowQueryParam, extensionAuthFlowValue } from '@project/common/util/auth-url';
import { useAppSetting } from '@project/client/src/hooks/use-app-settings';

interface Props {
    extension: ChromeExtension;
}

const OidcLinkCompletion: React.FC<{ extension: ChromeExtension; linkFlowId: string }> = ({
    extension,
    linkFlowId,
}) => {
    const [error, setError] = useState('');
    const [linked, setLinked] = useState(false);

    useEffect(() => {
        let active = true;
        void extension.finishLinkOidc(linkFlowId).then(
            () => {
                if (active) setLinked(true);
            },
            (e) => {
                if (active) setError(e instanceof Error ? e.message : String(e));
            }
        );
        return () => {
            active = false;
        };
    }, [extension, linkFlowId]);

    const back = () => window.location.assign(window.location.pathname);

    if (error) {
        return (
            <>
                <Alert severity="error">{error}</Alert>
                <Button variant="outlined" onClick={back}>
                    Back to account settings
                </Button>
            </>
        );
    }

    if (!linked) {
        return (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
                <CircularProgress size={24} />
            </Box>
        );
    }

    return (
        <>
            <Typography>Account linked.</Typography>
            <Button variant="contained" onClick={back}>
                Back to account settings
            </Button>
        </>
    );
};

const Auth: React.FC<Props> = ({ extension }) => {
    const { authState, apply: applyAuthState, busy, error, run: runAuth, invalidate: invalidateAuth } = useAuthState();
    const [loginBusy, setLoginBusy] = useState(false);
    const [loginError, setLoginError] = useState('');
    const backendUrl = useAppSetting(extension, 'streamingBackendUrl');
    const apiBase = backendUrl?.trim().replace(/\/+$/, '');
    const searchParams = new URLSearchParams(window.location.search);
    const loginFlow = searchParams.get(extensionAuthFlowQueryParam) === extensionAuthFlowValue;
    const linkFlowId = searchParams.get('link_flow_id') ?? '';
    const urlError = searchParams.get('error_description') || searchParams.get('error') || '';
    const accountActions = useMemo(
        () => ({
            getMethods: () => extension.getAuthMethods(),
            deleteMethod: (methodId: string) => extension.deleteAuthMethod(methodId),
            beginLinkPasskey: () => extension.beginLinkPasskey(),
            finishLinkPasskey: (ceremonyId: string, credential: Record<string, unknown>) =>
                extension.finishLinkPasskey(ceremonyId, credential),
            beginLinkOidc: (providerId: string) => extension.beginLinkOidc(providerId),
            logoutEverywhere: () => extension.logoutEverywhere(),
        }),
        [extension]
    );

    useEffect(() => {
        if (loginFlow || linkFlowId || !extension.installed) {
            return;
        }
        void runAuth(() => extension.getAuthState());
        const unsubscribe = extension.subscribe((message) => {
            if (message.data.command === 'auth-state') {
                applyAuthState((message.data as AuthStateMessage).state);
            }
        });
        return () => {
            invalidateAuth();
            unsubscribe();
        };
    }, [extension, loginFlow, linkFlowId, runAuth, invalidateAuth, applyAuthState]);

    const runLogin = async (fn: () => Promise<void>) => {
        setLoginBusy(true);
        setLoginError('');
        try {
            await fn();
        } catch (e) {
            setLoginError(e instanceof Error ? e.message : String(e));
        } finally {
            setLoginBusy(false);
        }
    };

    if (!apiBase) {
        return null;
    }

    let content: React.ReactNode;

    if (linkFlowId) {
        content = extension.installed ? (
            <OidcLinkCompletion extension={extension} linkFlowId={linkFlowId} />
        ) : (
            <Typography>Install the asbplayer extension to finish linking.</Typography>
        );
    } else if (loginFlow) {
        if (!extension.installed) {
            content = <Typography>Install the asbplayer extension to sign in.</Typography>;
        } else {
            content = (
                <>
                    <Typography>Finish signing in to connect the extension.</Typography>
                    <Stack spacing={1}>
                        <Button
                            variant="contained"
                            fullWidth
                            disabled={loginBusy}
                            onClick={() =>
                                void runLogin(async () => {
                                    const start = await extension.startPasskeyLogin();
                                    window.location.href = await loginPasskey(apiBase, start.ceremonyId, start.options);
                                })
                            }
                        >
                            Sign in with passkey
                        </Button>
                        <Button
                            variant="outlined"
                            fullWidth
                            disabled={loginBusy}
                            onClick={() =>
                                void runLogin(async () => {
                                    const start = await extension.startPasskeyRegistration();
                                    window.location.href = await registerPasskey(
                                        apiBase,
                                        start.ceremonyId,
                                        start.options
                                    );
                                })
                            }
                        >
                            Create account with passkey
                        </Button>
                        {oidcProviders.map((provider) => (
                            <Button
                                key={provider.id}
                                variant="outlined"
                                fullWidth
                                disabled={loginBusy}
                                onClick={() =>
                                    void runLogin(async () => {
                                        window.location.href = await extension.startOidcLogin(provider.id);
                                    })
                                }
                            >
                                Continue with {provider.name}
                            </Button>
                        ))}
                    </Stack>
                    {loginError ? <Alert severity="error">{loginError}</Alert> : null}
                </>
            );
        }
    } else if (!extension.installed) {
        content = <Typography>Install the asbplayer extension to connect an account.</Typography>;
    } else if (authState) {
        content = (
            <>
                <AccountStatus
                    authState={authState}
                    busy={busy}
                    error={error}
                    onSignIn={() => void runAuth(() => extension.startLogin())}
                    onSignOut={() => void runAuth(() => extension.logout())}
                />
                {authState.signedIn ? (
                    <>
                        <Divider />
                        <AccountSettings
                            actions={accountActions}
                            providers={oidcProviders}
                            onAuthState={applyAuthState}
                        />
                    </>
                ) : null}
            </>
        );
    } else if (error) {
        content = <Alert severity="error">{error}</Alert>;
    } else {
        content = (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
                <CircularProgress size={24} />
            </Box>
        );
    }

    return (
        <Box
            sx={{
                minHeight: '100vh',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                p: 2,
                bgcolor: 'background.default',
            }}
        >
            <Paper elevation={3} sx={{ width: '100%', maxWidth: 420, p: 3 }}>
                <Stack spacing={2}>
                    {urlError ? <Alert severity="error">{urlError}</Alert> : null}
                    {content}
                </Stack>
            </Paper>
        </Box>
    );
};

export default Auth;
