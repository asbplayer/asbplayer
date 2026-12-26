import { useCallback, useEffect, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { AuthMethod, AuthState, PasskeyLinkBeginResponse } from '@project/common';
import { prepareCreationOptions } from '@project/common/ui/components/passkey-client';
import type { OidcProvider } from '@project/common/ui/components/oidc-providers';

export interface AccountAuthActions {
    getMethods(): Promise<AuthMethod[]>;
    deleteMethod(methodId: string): Promise<void>;
    beginLinkPasskey?: () => Promise<PasskeyLinkBeginResponse>;
    finishLinkPasskey?: (ceremonyId: string, credential: Record<string, unknown>) => Promise<AuthMethod>;
    beginLinkOidc?: (providerId: string) => Promise<string>;
    logoutEverywhere(): Promise<AuthState>;
}

interface Props {
    actions: AccountAuthActions;
    providers?: readonly OidcProvider[];
    onAuthState?: (state: AuthState) => void;
    openUrl?: (url: string) => void | Promise<void>;
}

const methodLabel = (method: AuthMethod) =>
    method.kind === 'passkey' ? 'Passkey' : `Identity (${method.issuer ?? 'OIDC'})`;

const AccountSettings = ({ actions, providers = [], onAuthState, openUrl }: Props) => {
    const [methods, setMethods] = useState<AuthMethod[]>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const busyRef = useRef(false);

    const refreshMethods = useCallback(async () => {
        setMethods(await actions.getMethods());
    }, [actions]);

    useEffect(() => {
        let active = true;
        void actions
            .getMethods()
            .then((loaded) => {
                if (active) {
                    setMethods(loaded);
                }
            })
            .catch((e) => {
                if (active) {
                    setError(e instanceof Error ? e.message : String(e));
                }
            });
        return () => {
            active = false;
        };
    }, [actions]);

    const run = async (fn: () => Promise<void>, options: { lockOnSuccess?: boolean } = {}) => {
        if (busyRef.current) {
            return;
        }
        busyRef.current = true;
        setBusy(true);
        setError('');
        let succeeded = false;
        try {
            await fn();
            succeeded = true;
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            if (!(succeeded && options.lockOnSuccess)) {
                busyRef.current = false;
                setBusy(false);
            }
        }
    };

    const linkPasskey = () =>
        run(async () => {
            if (!actions.beginLinkPasskey || !actions.finishLinkPasskey) {
                throw new Error('Passkey linking is unavailable here');
            }
            const begin = await actions.beginLinkPasskey();
            const credential = await navigator.credentials.create({
                publicKey: prepareCreationOptions(begin.registerOptions),
            });
            if (!credential) {
                throw new Error('credential creation was cancelled');
            }
            await actions.finishLinkPasskey(begin.ceremonyId, (credential as PublicKeyCredential).toJSON());
            await refreshMethods();
        });

    const linkOidc = (providerId: string) =>
        run(
            async () => {
                if (!actions.beginLinkOidc) {
                    throw new Error('OIDC linking is unavailable');
                }
                const authorizeUrl = await actions.beginLinkOidc(providerId);
                if (openUrl) {
                    await openUrl(authorizeUrl);
                } else {
                    window.location.href = authorizeUrl;
                }
            },
            { lockOnSuccess: !openUrl }
        );

    const unlink = (methodId: string) =>
        run(async () => {
            await actions.deleteMethod(methodId);
            await refreshMethods();
        });

    const logoutEverywhere = () =>
        run(async () => {
            onAuthState?.(await actions.logoutEverywhere());
        });

    return (
        <Stack spacing={2}>
            <Typography variant="h6">Account settings</Typography>
            {error ? <Alert severity="error">{error}</Alert> : null}
            {methods === undefined ? (
                error ? null : (
                    <CircularProgress size={24} />
                )
            ) : methods.length === 0 ? (
                <Typography color="text.secondary">No auth methods linked.</Typography>
            ) : (
                <List dense disablePadding>
                    {methods.map((method) => (
                        <ListItem
                            key={method.id}
                            disableGutters
                            secondaryAction={
                                <Button
                                    size="small"
                                    color="error"
                                    disabled={busy || methods.length <= 1}
                                    onClick={() => void unlink(method.id)}
                                >
                                    Unlink
                                </Button>
                            }
                        >
                            <ListItemText primary={methodLabel(method)} secondary={method.id} />
                        </ListItem>
                    ))}
                </List>
            )}
            <Stack spacing={1}>
                {actions.beginLinkPasskey && actions.finishLinkPasskey ? (
                    <Button variant="outlined" fullWidth disabled={busy} onClick={() => void linkPasskey()}>
                        Link passkey
                    </Button>
                ) : null}
                {providers.map((provider) => (
                    <Button
                        key={provider.id}
                        variant="outlined"
                        fullWidth
                        disabled={busy || !actions.beginLinkOidc}
                        onClick={() => void linkOidc(provider.id)}
                    >
                        Link {provider.name}
                    </Button>
                ))}
                <Button
                    variant="outlined"
                    color="error"
                    fullWidth
                    disabled={busy}
                    onClick={() => void logoutEverywhere()}
                >
                    Sign out everywhere
                </Button>
            </Stack>
        </Stack>
    );
};

export default AccountSettings;
