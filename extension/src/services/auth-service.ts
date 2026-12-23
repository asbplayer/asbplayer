import type {
    AuthMethod,
    AuthState,
    AuthStateMessage,
    ExtensionToAsbPlayerCommand,
    PasskeyCeremonyStartResponse,
    PasskeyLinkBeginResponse,
} from '@project/common';
import project from '@project/common/project';
import { authPageUrl } from '@project/common/util/auth-url';
import type { StorageArea } from '@/services/extension-settings-storage';
import { sendToTab } from '@/services/messaging';

const authSessionKey = 'authSession';
const authPendingLoginKey = 'authPendingLogin';
const authClientId = 'asbplayer-extension';

function isValidExpiresIn(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export interface StoredAuthSession {
    readonly backendUrl: string;
    readonly accessToken: string;
    readonly refreshToken: string;
    readonly expiresAt: number;
    readonly accountId: string;
    readonly amr: string[];
    readonly scope: string;
}

interface PendingLogin {
    readonly state: string;
    readonly verifier: string;
    readonly redirectUri: string;
    readonly backendUrl: string;
}

interface TokenResponse {
    readonly access_token: string;
    readonly refresh_token: string;
    readonly expires_in: number;
    readonly account_id: string;
    readonly amr?: string[];
    readonly scope?: string;
}

interface BackendAuthMethod {
    readonly id: string;
    readonly kind: AuthMethod['kind'];
    readonly created_at: number;
    readonly last_used_at?: number | null;
    readonly backup_eligible?: boolean | null;
    readonly backup_state?: boolean | null;
    readonly issuer?: string | null;
}

interface BackendAuthMethodsResponse {
    readonly auth_methods: BackendAuthMethod[];
}

interface BackendPasskeyLinkBeginResponse {
    readonly ceremony_id: string;
    readonly register_options: Record<string, unknown>;
}

type AuthStorage = Pick<StorageArea, 'get' | 'set' | 'remove'>;

function base64Url(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomValue(byteLength = 32): string {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return base64Url(bytes);
}

async function s256(value: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return base64Url(new Uint8Array(digest));
}

function requiredString(data: Record<string, unknown>, key: string): string {
    const value = data[key];
    if (typeof value !== 'string' || !value) {
        throw new Error(`Sign-in start response missing ${key}`);
    }
    return value;
}

function requiredRecord(data: Record<string, unknown>, key: string): Record<string, unknown> {
    const value = data[key];
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`Sign-in start response missing ${key}`);
    }
    return value as Record<string, unknown>;
}

function stateFromSession(session: StoredAuthSession | undefined): AuthState {
    if (!session) {
        return { signedIn: false };
    }
    return {
        signedIn: true,
        accountId: session.accountId,
        amr: session.amr,
        scope: session.scope,
    };
}

function authMethodFromBackend(method: BackendAuthMethod): AuthMethod {
    return {
        id: method.id,
        kind: method.kind,
        createdAt: method.created_at,
        lastUsedAt: method.last_used_at ?? undefined,
        backupEligible: method.backup_eligible ?? undefined,
        backupState: method.backup_state ?? undefined,
        issuer: method.issuer ?? undefined,
    };
}

export class AuthService {
    private refreshPromise: Promise<StoredAuthSession> | undefined;
    private loginPromise: Promise<AuthState> | undefined;
    private oidcLinkPromises = new Map<string, Promise<string>>();
    private sessionVersion = 0;
    private sessionLock: Promise<void> = Promise.resolve();

    constructor(
        private readonly storage: AuthStorage = browser.storage.local,
        private readonly backendUrl: string | (() => Promise<string>) = project.urls.api,
        private readonly now: () => number = Date.now,
        private readonly appUrl: string | (() => Promise<string>) = project.urls.app
    ) {}

    async getState(): Promise<AuthState> {
        return stateFromSession(await this.getSession());
    }

    startLogin(originTabId?: number): Promise<AuthState> {
        if (this.loginPromise) {
            return this.loginPromise;
        }
        const promise = this.runStartLogin(originTabId);
        this.loginPromise = promise;
        const clear = () => {
            if (this.loginPromise === promise) {
                this.loginPromise = undefined;
            }
        };
        void promise.then(clear, clear);
        return promise;
    }

    private async backendUrlValue(): Promise<string> {
        const configured = typeof this.backendUrl === 'function' ? await this.backendUrl() : this.backendUrl;
        const normalized = (configured ?? '').trim().replace(/\/+$/, '');
        if (!normalized) {
            throw new Error('Backend URL is not configured');
        }
        return normalized;
    }

    private async appUrlValue(): Promise<string> {
        const configured = typeof this.appUrl === 'function' ? await this.appUrl() : this.appUrl;
        const normalized = (configured ?? '').trim().replace(/\/+$/, '');
        if (!normalized) {
            throw new Error('App URL is not configured');
        }
        return normalized;
    }

    private async storePendingLogin(pending: PendingLogin): Promise<void> {
        await this.storage.set({ [authPendingLoginKey]: pending });
    }

    private async getPendingLogin(): Promise<PendingLogin | undefined> {
        return (await this.storage.get(authPendingLoginKey))?.[authPendingLoginKey] as PendingLogin | undefined;
    }

    private async postStart(
        backendUrl: string,
        path: string,
        body: Record<string, unknown>
    ): Promise<Record<string, unknown>> {
        const response = await fetch(`${backendUrl}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const data = (await response.json().catch(() => ({}))) as Record<string, unknown> & {
            error?: string;
            error_description?: string;
        };
        if (!response.ok) {
            throw new Error(data.error_description ?? data.error ?? `sign-in start failed (${response.status})`);
        }
        return data;
    }

    async startOidcLogin(provider: string): Promise<string> {
        const backendUrl = await this.backendUrlValue();
        const redirectUri = browser.identity.getRedirectURL();
        const verifier = randomValue();
        const codeChallenge = await s256(verifier);
        const response = await this.postStart(backendUrl, '/auth/oidc/start', {
            provider,
            redirect_uri: redirectUri,
            code_challenge: codeChallenge,
        });
        const redirectUrl = requiredString(response, 'redirect_url');
        const state = requiredString(response, 'state');
        await this.storePendingLogin({ state, verifier, redirectUri, backendUrl });
        return redirectUrl;
    }

    private async startPasskey(
        path: '/auth/passkey/login/start' | '/auth/passkey/register/start'
    ): Promise<PasskeyCeremonyStartResponse> {
        const backendUrl = await this.backendUrlValue();
        const redirectUri = browser.identity.getRedirectURL();
        const verifier = randomValue();
        const codeChallenge = await s256(verifier);
        const response = await this.postStart(backendUrl, path, {
            redirect_uri: redirectUri,
            code_challenge: codeChallenge,
        });
        const ceremonyId = requiredString(response, 'ceremony_id');
        const options = requiredRecord(response, 'options');
        const state = requiredString(response, 'state');
        await this.storePendingLogin({ state, verifier, redirectUri, backendUrl });
        return { ceremonyId, options };
    }

    startPasskeyLogin(): Promise<PasskeyCeremonyStartResponse> {
        return this.startPasskey('/auth/passkey/login/start');
    }

    startPasskeyRegistration(): Promise<PasskeyCeremonyStartResponse> {
        return this.startPasskey('/auth/passkey/register/start');
    }

    private async runStartLogin(originTabId?: number): Promise<AuthState> {
        const version = ++this.sessionVersion;
        this.refreshPromise = undefined;
        const appUrl = await this.appUrlValue();
        await this.storage.remove(authPendingLoginKey);

        try {
            const callbackUrl = await browser.identity.launchWebAuthFlow({
                url: authPageUrl(appUrl, { extensionLogin: true }),
                interactive: true,
            });
            if (!callbackUrl) {
                throw new Error('Sign-in was cancelled');
            }

            const callback = new URL(callbackUrl);
            const error = callback.searchParams.get('error');
            if (error) {
                throw new Error(callback.searchParams.get('error_description') ?? error);
            }
            const pending = await this.getPendingLogin();
            if (!pending) {
                throw new Error('Sign-in was not started from the extension');
            }
            if (callback.searchParams.get('state') !== pending.state) {
                throw new Error('Sign-in response state did not match');
            }
            const code = callback.searchParams.get('code');
            if (!code) {
                throw new Error('Sign-in response did not include an authorization code');
            }

            const token = await this.exchangeCode(pending.backendUrl, code, pending.redirectUri, pending.verifier);
            if (!isValidExpiresIn(token.expires_in)) {
                throw new Error('token exchange response missing expires_in');
            }
            const session: StoredAuthSession = {
                backendUrl: pending.backendUrl,
                accessToken: token.access_token,
                refreshToken: token.refresh_token,
                expiresAt: this.now() + token.expires_in * 1000,
                accountId: token.account_id,
                amr: token.amr ?? [],
                scope: token.scope ?? '',
            };
            await this.withSessionLock(async () => {
                if (version !== this.sessionVersion) {
                    throw new Error('Sign-in was cancelled');
                }
                await this.storage.set({ [authSessionKey]: session });
            });
            const authState = stateFromSession(session);
            await this.notify(authState);
            return authState;
        } finally {
            await this.storage.remove(authPendingLoginKey);
            if (originTabId !== undefined) {
                try {
                    await browser.tabs.update(originTabId, { active: true });
                } catch {
                    // The originating tab may no longer exist.
                }
            }
        }
    }

    async logout(): Promise<AuthState> {
        this.sessionVersion += 1;
        this.refreshPromise = undefined;
        const session = await this.getSession();
        if (session) {
            try {
                const response = await fetch(`${session.backendUrl}/token/revoke`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: new URLSearchParams({ token: session.refreshToken }),
                });
                if (!response.ok) {
                    throw new Error(`revoke failed (${response.status})`);
                }
            } catch {
                // Local logout still clears the extension session if the server is unreachable.
            }
            await this.removeSessionIf(
                (current) =>
                    current.refreshToken === session.refreshToken && current.accessToken === session.accessToken
            );
        }
        const authState = stateFromSession(undefined);
        if (!session) {
            await this.notify(authState);
        }
        return authState;
    }

    async getAccessToken(): Promise<string> {
        const session = await this.getSession();
        if (!session) {
            throw new Error('Not signed in');
        }
        if (this.now() < session.expiresAt - 30_000) {
            return session.accessToken;
        }
        const refreshed = await this.refreshAfterUnauthorized(session.accessToken);
        return refreshed.accessToken;
    }

    /** Performs an authenticated account API request, retrying once after a 401. */
    private async fetchAuthenticated(path: string, init: RequestInit = {}): Promise<Response> {
        const session = await this.getSession();
        if (!session) {
            throw new Error('Not signed in');
        }
        const base = `${session.backendUrl.replace(/\/+$/, '')}/`;
        const url = new URL(path.replace(/^\/+/, ''), base).toString();
        const accessToken = await this.getAccessToken();
        const send = (token: string) => {
            const headers = new Headers(init.headers);
            headers.set('Authorization', `Bearer ${token}`);
            return fetch(url, { ...init, headers });
        };
        let response = await send(accessToken);
        if (response.status === 401) {
            const refreshed = await this.refreshAfterUnauthorized(accessToken);
            response = await send(refreshed.accessToken);
        }
        return response;
    }

    async getAuthMethods(): Promise<AuthMethod[]> {
        const response = await this.requestBackend<BackendAuthMethodsResponse>('/account/auth-methods');
        return response.auth_methods.map(authMethodFromBackend);
    }

    async deleteAuthMethod(methodId: string): Promise<void> {
        await this.requestBackend<void>(`/account/auth-methods/${encodeURIComponent(methodId)}`, { method: 'DELETE' });
    }

    async beginLinkPasskey(): Promise<PasskeyLinkBeginResponse> {
        const response = await this.requestBackend<BackendPasskeyLinkBeginResponse>(
            '/account/auth-methods/passkey/begin',
            { method: 'POST' }
        );
        return { ceremonyId: response.ceremony_id, registerOptions: response.register_options };
    }

    async finishLinkPasskey(ceremonyId: string, credential: Record<string, unknown>): Promise<AuthMethod> {
        const response = await this.requestBackend<BackendAuthMethod>(
            `/account/auth-methods/passkey/finish?ceremony_id=${encodeURIComponent(ceremonyId)}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(credential),
            }
        );
        return authMethodFromBackend(response);
    }

    beginLinkOidc(providerId: string): Promise<string> {
        const existing = this.oidcLinkPromises.get(providerId);
        if (existing) {
            return existing;
        }
        const promise = (async () => {
            const appUrl = await this.appUrlValue();
            const response = await this.requestBackend<{ authorize_url: string }>('/account/auth-methods/oidc/begin', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ provider: providerId, redirect_uri: authPageUrl(appUrl) }),
            });
            return response.authorize_url;
        })();
        this.oidcLinkPromises.set(providerId, promise);
        const clear = () => {
            if (this.oidcLinkPromises.get(providerId) === promise) {
                this.oidcLinkPromises.delete(providerId);
            }
        };
        void promise.then(clear, clear);
        return promise;
    }

    async finishLinkOidc(linkFlowId: string): Promise<AuthMethod> {
        const response = await this.requestBackend<BackendAuthMethod>('/account/auth-methods/oidc/finish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ link_flow_id: linkFlowId }),
        });
        return authMethodFromBackend(response);
    }

    async logoutEverywhere(): Promise<AuthState> {
        await this.requestBackend<void>('/account/sessions', { method: 'DELETE' });
        const session = await this.getSession();
        this.sessionVersion += 1;
        this.refreshPromise = undefined;
        if (session) {
            await this.removeSessionIf(
                (current) =>
                    current.refreshToken === session.refreshToken && current.accessToken === session.accessToken
            );
        }
        const authState = stateFromSession(undefined);
        if (!session) {
            await this.notify(authState);
        }
        return authState;
    }

    private async requestBackend<T>(path: string, init: RequestInit = {}): Promise<T> {
        const response = await this.fetchAuthenticated(path, init);
        if (response.status === 204) {
            return undefined as T;
        }
        const data = (await response.json().catch(() => ({}))) as T & {
            error?: string;
            error_description?: string;
        };
        if (!response.ok) {
            throw new Error(data.error_description ?? data.error ?? `request failed (${response.status})`);
        }
        return data;
    }

    private async refreshAfterUnauthorized(usedAccessToken: string): Promise<StoredAuthSession> {
        const current = await this.getSession();
        if (!current) {
            throw new Error('Not signed in');
        }
        if (current.accessToken !== usedAccessToken) {
            return current;
        }
        if (!this.refreshPromise) {
            const version = this.sessionVersion;
            const promise = this.refreshSession(current, version);
            this.refreshPromise = promise;
            const clear = () => {
                if (this.refreshPromise === promise) {
                    this.refreshPromise = undefined;
                }
            };
            void promise.then(clear, clear);
        }
        return this.refreshPromise;
    }

    private async refreshSession(
        session: StoredAuthSession,
        version: number,
        retryOnConflict = true
    ): Promise<StoredAuthSession> {
        const response = await fetch(`${session.backendUrl}/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'refresh_token',
                refresh_token: session.refreshToken,
            }),
        });
        const data = (await response.json().catch(() => ({}))) as Partial<TokenResponse> & {
            error_description?: string;
        };
        if (version !== this.sessionVersion) {
            throw new Error('Session changed while refreshing');
        }
        if (response.status === 409) {
            const latest = await this.getSession();
            if (
                latest &&
                (latest.refreshToken !== session.refreshToken || latest.accessToken !== session.accessToken)
            ) {
                return latest;
            }
            if (retryOnConflict) {
                return this.refreshSession(session, version, false);
            }
            throw new Error(data.error_description ?? 'refresh conflict');
        }
        if (!response.ok) {
            if (response.status >= 500 || response.status === 429 || response.status === 408) {
                throw new Error(data.error_description ?? `refresh failed (${response.status})`);
            }
            if (response.status === 400 || response.status === 401 || response.status === 403) {
                await this.removeSessionIf(
                    (current) =>
                        current.refreshToken === session.refreshToken && current.accessToken === session.accessToken
                );
            }
            throw new Error(data.error_description ?? `refresh failed (${response.status})`);
        }
        if (!data.access_token || !data.refresh_token) {
            throw new Error(data.error_description ?? 'refresh response missing tokens');
        }
        if (!isValidExpiresIn(data.expires_in)) {
            throw new Error('refresh response missing expires_in');
        }
        const refreshed: StoredAuthSession = {
            ...session,
            accessToken: data.access_token,
            refreshToken: data.refresh_token,
            expiresAt: this.now() + data.expires_in * 1000,
            amr: data.amr ?? session.amr,
            scope: data.scope ?? session.scope,
        };
        await this.replaceSessionIf(session, refreshed, version);
        return refreshed;
    }

    private withSessionLock<T>(operation: () => Promise<T>): Promise<T> {
        const result = this.sessionLock.then(operation, operation);
        this.sessionLock = result.then(
            () => undefined,
            () => undefined
        );
        return result;
    }

    private async replaceSessionIf(
        expected: StoredAuthSession,
        refreshed: StoredAuthSession,
        version: number
    ): Promise<void> {
        await this.withSessionLock(async () => {
            if (version !== this.sessionVersion) {
                throw new Error('Session changed while refreshing');
            }
            const current = await this.getSession();
            if (
                !current ||
                current.refreshToken !== expected.refreshToken ||
                current.accessToken !== expected.accessToken
            ) {
                throw new Error('Session changed while refreshing');
            }
            await this.storage.set({ [authSessionKey]: refreshed });
            if (version !== this.sessionVersion) {
                const latest = await this.getSession();
                if (latest?.refreshToken === refreshed.refreshToken && latest.accessToken === refreshed.accessToken) {
                    await this.storage.remove(authSessionKey);
                }
                throw new Error('Session changed while refreshing');
            }
        });
    }

    private async removeSessionIf(matches: (session: StoredAuthSession) => boolean): Promise<boolean> {
        const removed = await this.withSessionLock(async () => {
            const current = await this.getSession();
            if (!current || !matches(current)) {
                return false;
            }
            await this.storage.remove(authSessionKey);
            return true;
        });
        if (removed) {
            await this.notify(stateFromSession(undefined));
        }
        return removed;
    }

    private async exchangeCode(
        backendUrl: string,
        code: string,
        redirectUri: string,
        verifier: string
    ): Promise<TokenResponse> {
        const response = await fetch(`${backendUrl}/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                code,
                redirect_uri: redirectUri,
                client_id: authClientId,
                code_verifier: verifier,
            }),
        });
        const data = (await response.json().catch(() => ({}))) as Partial<TokenResponse> & {
            error_description?: string;
        };
        if (!response.ok || !data.access_token || !data.refresh_token || !data.account_id) {
            throw new Error(data.error_description ?? `token exchange failed (${response.status})`);
        }
        if (!isValidExpiresIn(data.expires_in)) {
            throw new Error('token exchange response missing expires_in');
        }
        return data as TokenResponse;
    }

    private async getSession(): Promise<StoredAuthSession | undefined> {
        const result = await this.storage.get(authSessionKey);
        return result?.[authSessionKey] as StoredAuthSession | undefined;
    }

    private async notify(state: AuthState): Promise<void> {
        const tabs = await browser.tabs.query({});
        const message = {
            sender: 'asbplayer-extension-to-player',
            message: { command: 'auth-state', state } satisfies AuthStateMessage,
        } satisfies ExtensionToAsbPlayerCommand<AuthStateMessage>;
        for (const tab of tabs) {
            if (tab.id !== undefined) {
                sendToTab(tab.id, message);
            }
        }
    }
}
