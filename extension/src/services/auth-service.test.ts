import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '@/services/auth-service';
import type { StoredAuthSession } from '@/services/auth-service';

class MemoryStorage {
    private readonly _items: Record<string, unknown> = {};

    async get(key: string) {
        return { [key]: this._items[key] };
    }

    async set(items: Record<string, unknown>) {
        Object.assign(this._items, items);
    }

    async remove(key: string) {
        delete this._items[key];
    }
}

async function storedSession(storage: MemoryStorage): Promise<StoredAuthSession | undefined> {
    return (await storage.get('authSession')).authSession as StoredAuthSession | undefined;
}

let authorizeUrl: URL | undefined;
let launchWebAuthFlow: Mock<(options: { url: string }) => Promise<string>>;
let updateTab: ReturnType<typeof vi.fn>;

beforeEach(() => {
    authorizeUrl = undefined;
    launchWebAuthFlow = vi.fn(async ({ url }: { url: string }) => {
        authorizeUrl = new URL(url);
        return `${authorizeUrl.searchParams.get('redirect_uri')}?code=auth-code&state=${authorizeUrl.searchParams.get('state')}`;
    });
    updateTab = vi.fn(async () => undefined);
    (globalThis as any).browser = {
        identity: {
            getRedirectURL: () => 'https://extension.chromiumapp.org/',
            launchWebAuthFlow,
        },
        tabs: {
            update: updateTab,
            query: vi.fn(async () => []),
            sendMessage: vi.fn(async () => undefined),
        },
    };
});

afterEach(() => {
    delete (globalThis as any).browser;
    vi.unstubAllGlobals();
});

describe('AuthService', () => {
    it('runs the passkey authorization-code + PKCE flow and stores the session', async () => {
        const tokenRequest = vi.fn(
            async () =>
                new Response(
                    JSON.stringify({
                        access_token: 'access',
                        refresh_token: 'refresh',
                        expires_in: 900,
                        account_id: 'account-1',
                        amr: ['webauthn'],
                        scope: 'sync media',
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
        );
        vi.stubGlobal('fetch', tokenRequest);
        const auth = new AuthService(new MemoryStorage(), 'https://api.example', () => 1000);

        const state = await auth.startLogin(42);

        expect(state).toEqual({
            signedIn: true,
            accountId: 'account-1',
            amr: ['webauthn'],
            scope: 'sync media',
        });
        expect(authorizeUrl?.pathname).toBe('/auth/authorize');
        expect(authorizeUrl?.searchParams.get('client_id')).toBe('asbplayer-extension');
        expect(authorizeUrl?.searchParams.get('redirect_uri')).toBe('https://extension.chromiumapp.org/');
        expect(authorizeUrl?.searchParams.get('response_type')).toBe('code');
        expect(authorizeUrl?.searchParams.get('code_challenge_method')).toBe('S256');
        expect(authorizeUrl?.searchParams.get('code_challenge')).toBeTruthy();
        expect(authorizeUrl?.searchParams.has('scope')).toBe(false);

        const [url, init] = tokenRequest.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe('https://api.example/token');
        const body = init.body as URLSearchParams;
        expect(body.get('grant_type')).toBe('authorization_code');
        expect(body.get('code')).toBe('auth-code');
        expect(body.get('code_verifier')).toBeTruthy();
        expect(updateTab).toHaveBeenCalledWith(42, { active: true });
        expect(await auth.getState()).toEqual(state);
    });

    it('refreshes once for concurrent 401s and retries authenticated requests', async () => {
        const storage = new MemoryStorage();
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example',
                accessToken: 'old-access',
                refreshToken: 'refresh-1',
                expiresAt: 100000,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media',
            },
        });
        const calls: { url: string; authorization?: string }[] = [];
        const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            const authorization = new Headers(init?.headers).get('Authorization') ?? undefined;
            calls.push({ url, authorization });
            if (url === 'https://api.example/token') {
                return new Response(
                    JSON.stringify({
                        access_token: 'new-access',
                        refresh_token: 'refresh-2',
                        expires_in: 900,
                        account_id: 'account-1',
                        amr: ['webauthn'],
                        scope: 'sync media',
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                );
            }
            if (authorization !== 'Bearer new-access') {
                return new Response(JSON.stringify({ error: 'invalid_token' }), { status: 401 });
            }
            return new Response(
                JSON.stringify({
                    auth_methods: [
                        {
                            id: 'method-1',
                            kind: 'passkey',
                            created_at: 10,
                            last_used_at: null,
                            backup_eligible: true,
                            backup_state: false,
                            issuer: null,
                        },
                    ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
        });
        vi.stubGlobal('fetch', fetchMock);
        const auth = new AuthService(storage, 'https://api.example', () => 1000);

        const [first, second] = await Promise.all([auth.getAuthMethods(), auth.getAuthMethods()]);

        expect(first).toEqual([
            {
                id: 'method-1',
                kind: 'passkey',
                createdAt: 10,
                lastUsedAt: undefined,
                backupEligible: true,
                backupState: false,
                issuer: undefined,
            },
        ]);
        expect(second).toEqual(first);
        expect(calls.filter((call) => call.url === 'https://api.example/token')).toHaveLength(1);
        expect(calls.filter((call) => call.url.endsWith('/account/auth-methods'))).toHaveLength(4);
        expect(calls.some((call) => call.authorization === 'Bearer new-access')).toBe(true);
    });

    it('does not restore a session when logout happens during a refresh', async () => {
        const storage = new MemoryStorage();
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example',
                accessToken: 'old-access',
                refreshToken: 'refresh-1',
                expiresAt: 0,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media',
            },
        });
        let resolveRefresh!: (response: Response) => void;
        const refreshResponse = new Promise<Response>((resolve) => {
            resolveRefresh = resolve;
        });
        let markRefreshRequested!: () => void;
        const refreshRequested = new Promise<void>((resolve) => {
            markRefreshRequested = resolve;
        });
        const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url === 'https://api.example/token') {
                markRefreshRequested();
                return refreshResponse;
            }
            if (url === 'https://api.example/token/revoke') {
                return new Response(null, { status: 204 });
            }
            throw new Error(`unexpected fetch: ${url}`);
        });
        vi.stubGlobal('fetch', fetchMock);
        const auth = new AuthService(storage, 'https://api.example', () => 1000);

        const pending = auth.getAccessToken();
        await refreshRequested;
        await auth.logout();
        resolveRefresh(
            new Response(
                JSON.stringify({
                    access_token: 'new-access',
                    refresh_token: 'refresh-2',
                    expires_in: 900,
                    account_id: 'account-1',
                    amr: ['webauthn'],
                    scope: 'sync media',
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
        );

        await expect(pending).rejects.toThrow('Session changed while refreshing');
        expect(await auth.getState()).toEqual({ signedIn: false });
    });

    it('shares one launchWebAuthFlow promise across concurrent login starts', async () => {
        let resolveFlow!: (value: string) => void;
        let flowStarted!: () => void;
        const started = new Promise<void>((resolve) => {
            flowStarted = resolve;
        });
        launchWebAuthFlow.mockImplementationOnce(() => {
            flowStarted();
            return new Promise<string>((resolve) => {
                resolveFlow = resolve;
            });
        });
        const tokenRequest = vi.fn(
            async () =>
                new Response(
                    JSON.stringify({
                        access_token: 'access',
                        refresh_token: 'refresh',
                        expires_in: 900,
                        account_id: 'account-1',
                        amr: ['webauthn'],
                        scope: 'sync media',
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
        );
        vi.stubGlobal('fetch', tokenRequest);
        const auth = new AuthService(new MemoryStorage(), 'https://api.example', () => 1000);

        const first = auth.startLogin(1);
        const second = auth.startLogin(2);
        await started;
        resolveFlow('https://extension.chromiumapp.org/?code=code&state=x');
        await expect(first).rejects.toThrow('state did not match');
        await expect(second).rejects.toThrow('state did not match');
        expect(launchWebAuthFlow).toHaveBeenCalledTimes(1);
    });

    it('starts OIDC linking through the authenticated endpoint', async () => {
        const storage = new MemoryStorage();
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example',
                accessToken: 'access',
                refreshToken: 'refresh',
                expiresAt: 100000,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media',
            },
        });
        const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
            expect(init?.method).toBe('POST');
            expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer access');
            return new Response(JSON.stringify({ authorize_url: 'https://idp.example/authorize?x=1' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        });
        vi.stubGlobal('fetch', fetchMock);
        const auth = new AuthService(storage, 'https://api.example', () => 1000);

        expect(await auth.beginLinkOidc('google')).toBe('https://idp.example/authorize?x=1');
        expect(fetchMock).toHaveBeenCalledWith(
            'https://api.example/account/auth-methods/oidc/begin?provider=google',
            expect.anything()
        );
    });

    it('returns the pending login verifier and null after login finishes', async () => {
        const storage = new MemoryStorage();
        await storage.set({
            authPendingLogin: {
                state: 'state-1',
                verifier: 'verifier-1',
                redirectUri: 'https://extension.chromiumapp.org/',
                backendUrl: 'https://api.example',
            },
        });
        const auth = new AuthService(storage, 'https://api.example', () => 1000);

        expect(await auth.getPendingLoginVerifier()).toBe('verifier-1');
        await storage.remove('authPendingLogin');
        expect(await auth.getPendingLoginVerifier()).toBeNull();
    });

    it('finishes OIDC linking with the link flow id', async () => {
        const storage = new MemoryStorage();
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example',
                accessToken: 'access',
                refreshToken: 'refresh',
                expiresAt: 100000,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media',
            },
        });
        const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            expect(String(input)).toBe('https://api.example/account/auth-methods/oidc/finish');
            expect(init?.method).toBe('POST');
            expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer access');
            expect(JSON.parse(String(init?.body))).toEqual({ link_flow_id: 'link-1' });
            return new Response(
                JSON.stringify({
                    id: 'method-2',
                    kind: 'oidc',
                    created_at: 10,
                    last_used_at: 20,
                    backup_eligible: null,
                    backup_state: null,
                    issuer: 'https://accounts.example',
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
        });
        vi.stubGlobal('fetch', fetchMock);
        const auth = new AuthService(storage, 'https://api.example', () => 1000);

        expect(await auth.finishLinkOidc('link-1')).toEqual({
            id: 'method-2',
            kind: 'oidc',
            createdAt: 10,
            lastUsedAt: 20,
            backupEligible: undefined,
            backupState: undefined,
            issuer: 'https://accounts.example',
        });
        expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('retains the stored session when refresh fails with a retryable server error', async () => {
        const storage = new MemoryStorage();
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example',
                accessToken: 'old-access',
                refreshToken: 'refresh-1',
                expiresAt: 0,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media',
            },
        });
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(JSON.stringify({ error: 'server_error' }), { status: 503 }))
        );
        const auth = new AuthService(storage, 'https://api.example', () => 1000);

        await expect(auth.getAccessToken()).rejects.toThrow('refresh failed (503)');
        expect(await auth.getState()).toEqual({
            signedIn: true,
            accountId: 'account-1',
            amr: ['webauthn'],
            scope: 'sync media',
        });
    });

    it('adopts a newer session on refresh 409 and retries once when unchanged', async () => {
        const storage = new MemoryStorage();
        const initial = {
            backendUrl: 'https://api.example',
            accessToken: 'old-access',
            refreshToken: 'refresh-1',
            expiresAt: 0,
            accountId: 'account-1',
            amr: ['webauthn'],
            scope: 'sync media account',
        };
        await storage.set({ authSession: initial });
        const replacement = { ...initial, accessToken: 'other-access', refreshToken: 'refresh-2' };
        const fetchMock = vi
            .fn()
            .mockImplementationOnce(async () => {
                await storage.set({ authSession: replacement });
                return new Response(JSON.stringify({ error: 'conflict' }), { status: 409 });
            })
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        access_token: 'new-access',
                        refresh_token: 'refresh-3',
                        expires_in: 900,
                        account_id: 'account-1',
                        amr: ['webauthn'],
                        scope: 'sync media',
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
            );
        vi.stubGlobal('fetch', fetchMock);

        await storage.set({ authSession: initial });
        const first = new AuthService(storage, 'https://api.example', () => 1000);
        expect(await first.getAccessToken()).toBe('other-access');
        expect(fetchMock).toHaveBeenCalledTimes(1);

        await storage.set({ authSession: initial });
        const retryFetch = vi
            .fn()
            .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'conflict' }), { status: 409 }))
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        access_token: 'retried-access',
                        refresh_token: 'refresh-4',
                        expires_in: 900,
                        account_id: 'account-1',
                        amr: ['webauthn'],
                        scope: 'sync media account',
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
            );
        vi.stubGlobal('fetch', retryFetch);
        const second = new AuthService(storage, 'https://api.example', () => 1000);
        expect(await second.getAccessToken()).toBe('retried-access');
        expect(retryFetch).toHaveBeenCalledTimes(2);
    });

    it('does not clear a newer session when a definitive refresh failure is for a stale token', async () => {
        const storage = new MemoryStorage();
        const stale = {
            backendUrl: 'https://api.example',
            accessToken: 'old-access',
            refreshToken: 'refresh-1',
            expiresAt: 0,
            accountId: 'account-1',
            amr: ['webauthn'],
            scope: 'sync media account',
        };
        const newer = { ...stale, accessToken: 'newer-access', refreshToken: 'refresh-2' };
        await storage.set({ authSession: stale });
        let resolveResponse!: (response: Response) => void;
        const response = new Promise<Response>((resolve) => {
            resolveResponse = resolve;
        });
        let markFetchCalled!: () => void;
        const fetchCalled = new Promise<void>((resolve) => {
            markFetchCalled = resolve;
        });
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                markFetchCalled();
                return response;
            })
        );
        const auth = new AuthService(storage, 'https://api.example', () => 1000);

        const pending = auth.getAccessToken();
        await fetchCalled;
        await storage.set({ authSession: newer });
        resolveResponse(new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 401 }));

        await expect(pending).rejects.toThrow('refresh failed (401)');
        expect(await storedSession(storage)).toEqual(newer);
    });

    it('resumes a stored session in a new background service instance', async () => {
        const storage = new MemoryStorage();
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example',
                accessToken: 'old-access',
                refreshToken: 'refresh-1',
                expiresAt: 0,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media account',
            },
        });
        const fetchMock = vi.fn(
            async () =>
                new Response(
                    JSON.stringify({
                        access_token: 'new-access',
                        refresh_token: 'refresh-2',
                        expires_in: 900,
                        account_id: 'account-1',
                        amr: ['webauthn'],
                        scope: 'sync media account',
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
        );
        vi.stubGlobal('fetch', fetchMock);
        const beforeRestart = new AuthService(storage, 'https://api.example', () => 1000);
        expect(await beforeRestart.getState()).toEqual({
            signedIn: true,
            accountId: 'account-1',
            amr: ['webauthn'],
            scope: 'sync media account',
        });

        const afterRestart = new AuthService(storage, 'https://api.example', () => 1000);
        expect(await afterRestart.getAccessToken()).toBe('new-access');
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect((await storedSession(storage))?.refreshToken).toBe('refresh-2');

        const afterSecondRestart = new AuthService(storage, 'https://api.example', () => 1000);
        expect(await afterSecondRestart.getState()).toEqual({
            signedIn: true,
            accountId: 'account-1',
            amr: ['webauthn'],
            scope: 'sync media account',
        });
        expect(await afterSecondRestart.getAccessToken()).toBe('new-access');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('retains the stored session when refresh fails with a network error', async () => {
        const storage = new MemoryStorage();
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example',
                accessToken: 'old-access',
                refreshToken: 'refresh-1',
                expiresAt: 0,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media account',
            },
        });
        const fetchMock = vi
            .fn()
            .mockRejectedValueOnce(new TypeError('network down'))
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        access_token: 'new-access',
                        refresh_token: 'refresh-2',
                        expires_in: 900,
                        account_id: 'account-1',
                        amr: ['webauthn'],
                        scope: 'sync media account',
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
            );
        vi.stubGlobal('fetch', fetchMock);
        const auth = new AuthService(storage, 'https://api.example', () => 1000);

        await expect(auth.getAccessToken()).rejects.toThrow('network down');
        expect(await auth.getState()).toEqual({
            signedIn: true,
            accountId: 'account-1',
            amr: ['webauthn'],
            scope: 'sync media account',
        });
        expect((await storedSession(storage))?.refreshToken).toBe('refresh-1');
        expect(await auth.getAccessToken()).toBe('new-access');
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('does not share a pending link request between different providers', async () => {
        const storage = new MemoryStorage();
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example',
                accessToken: 'access',
                refreshToken: 'refresh',
                expiresAt: 100000,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media',
            },
        });
        const resolvers = new Map<string, (url: string) => void>();
        const fetchMock = vi.fn((input: RequestInfo | URL) => {
            const provider = new URL(String(input)).searchParams.get('provider')!;
            return new Promise<Response>((resolve) => {
                resolvers.set(provider, (url) =>
                    resolve(
                        new Response(JSON.stringify({ authorize_url: url }), {
                            status: 200,
                            headers: { 'Content-Type': 'application/json' },
                        })
                    )
                );
            });
        });
        vi.stubGlobal('fetch', fetchMock);
        const auth = new AuthService(storage, 'https://api.example', () => 1000);

        const github = auth.beginLinkOidc('github');
        const discord = auth.beginLinkOidc('discord');
        const githubAgain = auth.beginLinkOidc('github');
        expect(githubAgain).toBe(github);
        expect(discord).not.toBe(github);
        await vi.waitFor(() => expect(resolvers.size).toBe(2));
        resolvers.get('github')!('https://github.example/authorize');
        resolvers.get('discord')!('https://discord.example/authorize');

        await expect(github).resolves.toBe('https://github.example/authorize');
        await expect(discord).resolves.toBe('https://discord.example/authorize');
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('logs out everywhere through the account endpoint and clears the local session', async () => {
        const storage = new MemoryStorage();
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example',
                accessToken: 'access',
                refreshToken: 'refresh',
                expiresAt: 100000,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media',
            },
        });
        const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
            expect(init?.method).toBe('DELETE');
            expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer access');
            return new Response(null, { status: 204 });
        });
        vi.stubGlobal('fetch', fetchMock);
        const auth = new AuthService(storage, 'https://api.example', () => 1000);

        expect(await auth.logoutEverywhere()).toEqual({ signedIn: false });
        expect(fetchMock).toHaveBeenCalledWith('https://api.example/account/sessions', expect.anything());
        expect(await auth.getState()).toEqual({ signedIn: false });
    });

    it('clears the local session on logout', async () => {
        const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
        vi.stubGlobal('fetch', fetchMock);
        const storage = new MemoryStorage();
        const authWithStorage = new AuthService(storage, 'https://api.example', () => 1000);
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example',
                accessToken: 'access',
                refreshToken: 'refresh',
                expiresAt: 100000,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media',
            },
        });
        expect((await authWithStorage.getState()).signedIn).toBe(true);
        const state = await authWithStorage.logout();
        expect(state).toEqual({ signedIn: false });
        expect(await authWithStorage.getState()).toEqual({ signedIn: false });
        expect(fetchMock).toHaveBeenCalledWith(
            'https://api.example/token/revoke',
            expect.objectContaining({ method: 'POST' })
        );
    });
});
