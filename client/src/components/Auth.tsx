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
    const [passkeyBusy, setPasskeyBusy] = useState(false);
    const [passkeyError, setPasskeyError] = useState('');
    const [flowVerifier, setFlowVerifier] = useState<string | null>();
    const [flowVerifierError, setFlowVerifierError] = useState('');
    const backendUrl = useAppSetting(extension, 'streamingBackendUrl');
    const apiBase = backendUrl?.trim().replace(/\/+$/, '');
    const searchParams = new URLSearchParams(window.location.search);
    const authRequestId = searchParams.get('auth_request_id') ?? '';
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
        if (!authRequestId || !extension.installed) {
            return;
        }
        let active = true;
        setFlowVerifier(undefined);
        setFlowVerifierError('');
        void extension.getPendingLoginVerifier().then(
            (verifier) => {
                if (active) setFlowVerifier(verifier);
            },
            (e) => {
                if (active) {
                    setFlowVerifier(null);
                    setFlowVerifierError(e instanceof Error ? e.message : String(e));
                }
            }
        );
        return () => {
            active = false;
        };
    }, [extension, authRequestId]);

    useEffect(() => {
        if (authRequestId || linkFlowId || !extension.installed) {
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
    }, [extension, authRequestId, linkFlowId, runAuth, invalidateAuth, applyAuthState]);

    const run = async (fn: () => Promise<{ redirect?: string }>) => {
        setPasskeyBusy(true);
        setPasskeyError('');
        try {
            const result = await fn();
            if (result.redirect) {
                window.location.href = result.redirect;
            }
        } catch (e) {
            setPasskeyError(e instanceof Error ? e.message : String(e));
        } finally {
            setPasskeyBusy(false);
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
    } else if (authRequestId) {
        if (!extension.installed) {
            content = <Typography>Install the asbplayer extension to sign in.</Typography>;
        } else if (flowVerifier === undefined) {
            content = (
                <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
                    <CircularProgress size={24} />
                </Box>
            );
        } else if (flowVerifier === null) {
            content = (
                <Alert severity="error">{flowVerifierError || 'Start sign-in from the asbplayer extension.'}</Alert>
            );
        } else {
            content = (
                <>
                    <Typography>Finish signing in to connect the extension.</Typography>
                    <Stack spacing={1}>
                        <Button
                            variant="contained"
                            fullWidth
                            disabled={passkeyBusy}
                            onClick={() => void run(() => loginPasskey(apiBase, authRequestId, flowVerifier))}
                        >
                            Sign in with passkey
                        </Button>
                        <Button
                            variant="outlined"
                            fullWidth
                            disabled={passkeyBusy}
                            onClick={() => void run(() => registerPasskey(apiBase, authRequestId, flowVerifier))}
                        >
                            Create account with passkey
                        </Button>
                        {oidcProviders.map((provider) => (
                            <Box
                                key={provider.id}
                                component="form"
                                method="post"
                                action={`${apiBase}/auth/oidc/begin?${new URLSearchParams({
                                    auth_request_id: authRequestId,
                                    provider: provider.id,
                                    flow_verifier: flowVerifier,
                                }).toString()}`}
                                sx={{ width: '100%' }}
                            >
                                <Button type="submit" variant="outlined" fullWidth disabled={passkeyBusy}>
                                    Continue with {provider.name}
                                </Button>
                            </Box>
                        ))}
                    </Stack>
                    {passkeyError ? <Alert severity="error">{passkeyError}</Alert> : null}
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
