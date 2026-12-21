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

interface StoredPendingLogin {
    readonly state: string;
    readonly verifier: string;
    readonly redirectUri: string;
    readonly backendUrl: string;
}

async function storedPendingLogin(storage: MemoryStorage): Promise<StoredPendingLogin | undefined> {
    return (await storage.get('authPendingLogin')).authPendingLogin as StoredPendingLogin | undefined;
}

let launchedUrl: URL | undefined;
let launchWebAuthFlow: Mock<(options: { url: string }) => Promise<string>>;
let updateTab: ReturnType<typeof vi.fn>;

beforeEach(() => {
    launchedUrl = undefined;
    launchWebAuthFlow = vi.fn(async ({ url }: { url: string }) => {
        launchedUrl = new URL(url);
        throw new Error('unexpected launchWebAuthFlow');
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

async function challengeFor(verifier: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    let binary = '';
    for (const byte of new Uint8Array(digest)) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jsonResponse(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
}

describe('AuthService', () => {
    it('runs the OIDC authorization-code + PKCE flow from the extension auth page', async () => {
        const storage = new MemoryStorage();
        const calls: { url: string; init?: RequestInit }[] = [];
        const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            calls.push({ url, init });
            if (url === 'https://api.example/auth/oidc/start') {
                return jsonResponse({
                    redirect_url: 'https://provider.example/authorize?x=1',
                    state: 'server-state',
                });
            }
            if (url === 'https://api.example/token') {
                return jsonResponse({
                    access_token: 'access',
                    refresh_token: 'refresh',
                    expires_in: 900,
                    account_id: 'account-1',
                    amr: ['webauthn'],
                    scope: 'sync media',
                });
            }
            throw new Error(`unexpected fetch: ${url}`);
        });
        vi.stubGlobal('fetch', fetchMock);
        const appUrl = vi.fn(async () => 'https://app.example/');
        const auth = new AuthService(storage, 'https://api.example', () => 1000, appUrl);
        let storedVerifier = '';

        launchWebAuthFlow.mockImplementation(async ({ url }) => {
            launchedUrl = new URL(url);
            expect(await storedPendingLogin(storage)).toBeUndefined();

            const redirectUrl = await auth.startOidcLogin('google');
            expect(redirectUrl).toBe('https://provider.example/authorize?x=1');
            const pending = await storedPendingLogin(storage);
            if (!pending) throw new Error('pending login was not stored');
            expect(pending).toMatchObject({
                state: 'server-state',
                redirectUri: 'https://extension.chromiumapp.org/',
                backendUrl: 'https://api.example',
            });
            expect(pending.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
            storedVerifier = pending.verifier;
            return 'https://extension.chromiumapp.org/?code=auth-code&state=server-state';
        });

        const state = await auth.startLogin(42);

        expect(state).toEqual({
            signedIn: true,
            accountId: 'account-1',
            amr: ['webauthn'],
            scope: 'sync media',
        });
        expect(appUrl).toHaveBeenCalledOnce();
        expect(launchedUrl?.pathname).toBe('/auth');
        expect(launchedUrl?.searchParams.get('auth_flow')).toBe('extension');

        const startCall = calls.find((call) => call.url === 'https://api.example/auth/oidc/start');
        expect(startCall?.init?.method).toBe('POST');
        expect(startCall?.init?.headers).toEqual({ 'Content-Type': 'application/json' });
        const startBody = JSON.parse(String(startCall?.init?.body));
        expect(startBody).toEqual({
            provider: 'google',
            redirect_uri: 'https://extension.chromiumapp.org/',
            code_challenge: await challengeFor(storedVerifier),
        });

        const tokenCall = calls.find((call) => call.url === 'https://api.example/token');
        const tokenBody = tokenCall?.init?.body as URLSearchParams;
        expect(tokenBody.get('grant_type')).toBe('authorization_code');
        expect(tokenBody.get('code')).toBe('auth-code');
        expect(tokenBody.get('redirect_uri')).toBe('https://extension.chromiumapp.org/');
        expect(tokenBody.get('client_id')).toBe('asbplayer-extension');
        expect(tokenBody.get('code_verifier')).toBe(storedVerifier);
        expect(await storedPendingLogin(storage)).toBeUndefined();
        expect(updateTab).toHaveBeenCalledWith(42, { active: true });
        expect(await auth.getState()).toEqual(state);
    });

    it.each([
        ['login', 'startPasskeyLogin', '/auth/passkey/login/start', 'ceremony-1', 'state-1'],
        ['registration', 'startPasskeyRegistration', '/auth/passkey/register/start', 'ceremony-2', 'state-2'],
    ] as const)(
        'starts passkey %s with PKCE and returns only ceremony data',
        async (_name, method, path, ceremonyId, state) => {
            const storage = new MemoryStorage();
            const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
                expect(String(input)).toBe(`https://api.example${path}`);
                return jsonResponse({
                    ceremony_id: ceremonyId,
                    options: { publicKey: { challenge: 'challenge-1' } },
                    state,
                });
            });
            vi.stubGlobal('fetch', fetchMock);
            const auth = new AuthService(storage, 'https://api.example', () => 1000);

            const result = await auth[method]();

            expect(result).toEqual({
                ceremonyId,
                options: { publicKey: { challenge: 'challenge-1' } },
            });
            expect(Object.keys(result).sort()).toEqual(['ceremonyId', 'options']);
            const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
            expect(init.method).toBe('POST');
            expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
            const body = JSON.parse(String(init.body));
            const pending = await storedPendingLogin(storage);
            if (!pending) throw new Error('pending login was not stored');
            expect(pending).toMatchObject({
                state,
                redirectUri: 'https://extension.chromiumapp.org/',
                backendUrl: 'https://api.example',
            });
            expect(pending.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
            expect(body).toEqual({
                redirect_uri: 'https://extension.chromiumapp.org/',
                code_challenge: await challengeFor(pending.verifier),
            });
            expect(url).toBe(`https://api.example${path}`);
        }
    );

    it('rejects a callback whose app state does not match the pending login', async () => {
        const storage = new MemoryStorage();
        const fetchMock = vi.fn(async () =>
            jsonResponse({ redirect_url: 'https://provider.example/authorize', state: 'server-state' })
        );
        vi.stubGlobal('fetch', fetchMock);
        const auth = new AuthService(storage, 'https://api.example', () => 1000, 'https://app.example');
        launchWebAuthFlow.mockImplementation(async () => {
            await auth.startOidcLogin('google');
            return 'https://extension.chromiumapp.org/?code=auth-code&state=wrong-state';
        });

        await expect(auth.startLogin()).rejects.toThrow('Sign-in response state did not match');

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(await storedPendingLogin(storage)).toBeUndefined();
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
        const fetchMock = vi.fn(async () =>
            jsonResponse({ redirect_url: 'https://provider.example/authorize', state: 'server-state' })
        );
        vi.stubGlobal('fetch', fetchMock);
        const auth = new AuthService(new MemoryStorage(), 'https://api.example', () => 1000, 'https://app.example');
        launchWebAuthFlow.mockImplementationOnce(async () => {
            await auth.startOidcLogin('google');
            flowStarted();
            return new Promise<string>((resolve) => {
                resolveFlow = resolve;
            });
        });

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
            'https://api.example/account/auth-methods/oidc/begin',
            expect.objectContaining({
                method: 'POST',
                body: JSON.stringify({
                    provider: 'google',
                    redirect_uri: 'https://app.asbplayer.dev/auth',
                }),
            })
        );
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
        const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
            const provider = JSON.parse(String(init?.body)).provider;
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

    it('preserves backend URL path prefixes for authenticated requests', async () => {
        const storage = new MemoryStorage();
        const fetchMock = vi.fn(
            async () =>
                new Response(JSON.stringify({ auth_methods: [] }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                })
        );
        vi.stubGlobal('fetch', fetchMock);
        const auth = new AuthService(storage, 'https://api.example/backend', () => 1000);
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example/backend',
                accessToken: 'access',
                refreshToken: 'refresh',
                expiresAt: 100000,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media',
            },
        });

        await auth.getAuthMethods();

        expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://api.example/backend/account/auth-methods');
    });

    it('rejects refresh responses missing expires_in', async () => {
        const storage = new MemoryStorage();
        const fetchMock = vi.fn(
            async () =>
                new Response(JSON.stringify({ access_token: 'new-access', refresh_token: 'new-refresh' }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                })
        );
        vi.stubGlobal('fetch', fetchMock);
        const auth = new AuthService(storage, 'https://api.example', () => 1000);
        await storage.set({
            authSession: {
                backendUrl: 'https://api.example',
                accessToken: 'access',
                refreshToken: 'refresh',
                expiresAt: 0,
                accountId: 'account-1',
                amr: ['webauthn'],
                scope: 'sync media',
            },
        });

        await expect(auth.getAccessToken()).rejects.toThrow('refresh response missing expires_in');
    });
});
