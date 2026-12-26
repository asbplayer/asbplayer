import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    loginPasskey,
    prepareCreationOptions,
    prepareRequestOptions,
    registerPasskey,
} from '@project/common/ui/components/passkey-client';

const b64url = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');

describe('prepareCreationOptions', () => {
    it('decodes challenge and user id, defaults excludeCredentials', () => {
        const userId = new Uint8Array([1, 2, 3]);
        const prepared = prepareCreationOptions({
            publicKey: {
                challenge: b64url(new Uint8Array([9, 8, 7])),
                user: { id: b64url(userId), name: 'u', displayName: 'u' },
                rp: { id: 'asbplayer.dev', name: 'asbplayer' },
            },
        });
        expect(new Uint8Array(prepared.challenge as ArrayBuffer)).toEqual(new Uint8Array([9, 8, 7]));
        expect(new Uint8Array(prepared.user.id as ArrayBuffer)).toEqual(userId);
        expect(prepared.excludeCredentials).toEqual([]);
    });
});

describe('option validation', () => {
    it('rejects missing or malformed creation options with named errors', () => {
        expect(() => prepareCreationOptions({})).toThrow('Invalid passkey options: missing publicKey');
        expect(() =>
            prepareCreationOptions({
                publicKey: {
                    challenge: b64url(new Uint8Array([1])),
                    user: { name: 'u', displayName: 'u' },
                },
            })
        ).toThrow('Invalid passkey options: missing user.id');
        expect(() =>
            prepareCreationOptions({
                publicKey: {
                    challenge: '***',
                    user: { id: b64url(new Uint8Array([1])), name: 'u', displayName: 'u' },
                },
            })
        ).toThrow('Invalid passkey options: malformed challenge');
    });

    it('rejects malformed request challenge', () => {
        expect(() => prepareRequestOptions({ publicKey: { challenge: '***' } })).toThrow(
            'Invalid passkey options: malformed challenge'
        );
    });
});

describe('prepareRequestOptions', () => {
    it('decodes challenge and allowCredentials ids', () => {
        const prepared = prepareRequestOptions({
            publicKey: {
                challenge: b64url(new Uint8Array([5])),
                allowCredentials: [{ id: b64url(new Uint8Array([4, 2])), type: 'public-key' }],
            },
        });
        expect(new Uint8Array(prepared.challenge as ArrayBuffer)).toEqual(new Uint8Array([5]));
        expect(new Uint8Array(prepared.allowCredentials![0].id as ArrayBuffer)).toEqual(new Uint8Array([4, 2]));
    });

    it('tolerates missing allowCredentials', () => {
        const prepared = prepareRequestOptions({ publicKey: { challenge: b64url(new Uint8Array([1])) } });
        expect(prepared.allowCredentials).toEqual([]);
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

const jsonResponse = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('passkey finish endpoints', () => {
    it('login requests an assertion and posts it to the login finish endpoint', async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ redirect_url: 'https://ext/cb' }));
        vi.stubGlobal('fetch', fetchMock);
        const toJSON = vi.fn(() => ({ response: {} }));
        const credential = {
            id: b64url(new Uint8Array([1, 2, 3])),
            rawId: new Uint8Array([1, 2, 3]).buffer,
            type: 'public-key',
            authenticatorAttachment: 'platform',
            getClientExtensionResults: () => ({}),
            response: {
                authenticatorData: new Uint8Array([4, 5]).buffer,
                clientDataJSON: new Uint8Array([6, 7]).buffer,
                signature: new Uint8Array([8, 9]).buffer,
                userHandle: new Uint8Array([10, 11]).buffer,
            },
            toJSON,
        };
        const get = vi.fn().mockResolvedValue(credential);
        vi.stubGlobal('navigator', { credentials: { get, create: vi.fn() } });
        const options = {
            publicKey: { challenge: b64url(new Uint8Array([1])), allowCredentials: [] },
        };

        const redirectUrl = await loginPasskey('https://api.test', 'ceremony-1', options);

        expect(redirectUrl).toBe('https://ext/cb');
        expect(fetchMock).toHaveBeenCalledOnce();
        expect(fetchMock.mock.calls[0][0]).toBe('https://api.test/auth/passkey/login/finish');
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
            ceremony_id: 'ceremony-1',
            credential: {
                id: b64url(new Uint8Array([1, 2, 3])),
                rawId: b64url(new Uint8Array([1, 2, 3])),
                type: 'public-key',
                authenticatorAttachment: 'platform',
                clientExtensionResults: {},
                response: {
                    authenticatorData: b64url(new Uint8Array([4, 5])),
                    clientDataJSON: b64url(new Uint8Array([6, 7])),
                    signature: b64url(new Uint8Array([8, 9])),
                    userHandle: b64url(new Uint8Array([10, 11])),
                },
            },
        });
        expect(get).toHaveBeenCalledWith({
            publicKey: expect.objectContaining({
                challenge: expect.any(ArrayBuffer),
                allowCredentials: [],
            }),
        });
        expect(toJSON).not.toHaveBeenCalled();
    });

    it('register requests an attestation and posts it to the register finish endpoint', async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ redirect_url: 'https://ext/cb' }));
        vi.stubGlobal('fetch', fetchMock);
        const toJSON = vi.fn(() => ({ response: {} }));
        const credential = {
            id: b64url(new Uint8Array([12, 13, 14])),
            rawId: new Uint8Array([12, 13, 14]).buffer,
            type: 'public-key',
            authenticatorAttachment: 'platform',
            getClientExtensionResults: () => ({}),
            response: {
                attestationObject: new Uint8Array([15, 16]).buffer,
                clientDataJSON: new Uint8Array([17, 18]).buffer,
                getAuthenticatorData: () => new Uint8Array([19, 20]).buffer,
                getTransports: () => ['internal'],
            },
            toJSON,
        };
        const create = vi.fn().mockResolvedValue(credential);
        vi.stubGlobal('navigator', { credentials: { get: vi.fn(), create } });
        const options = {
            publicKey: {
                challenge: b64url(new Uint8Array([2])),
                user: { id: b64url(new Uint8Array([3])), name: 'u', displayName: 'u' },
                rp: { id: 'asbplayer.dev', name: 'asbplayer' },
            },
        };

        const redirectUrl = await registerPasskey('https://api.test', 'ceremony-1', options);

        expect(redirectUrl).toBe('https://ext/cb');
        expect(fetchMock).toHaveBeenCalledOnce();
        expect(fetchMock.mock.calls[0][0]).toBe('https://api.test/auth/passkey/register/finish');
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
            ceremony_id: 'ceremony-1',
            credential: {
                id: b64url(new Uint8Array([12, 13, 14])),
                rawId: b64url(new Uint8Array([12, 13, 14])),
                type: 'public-key',
                authenticatorAttachment: 'platform',
                clientExtensionResults: {},
                response: {
                    attestationObject: b64url(new Uint8Array([15, 16])),
                    clientDataJSON: b64url(new Uint8Array([17, 18])),
                    authenticatorData: b64url(new Uint8Array([19, 20])),
                    transports: ['internal'],
                },
            },
        });
        expect(create).toHaveBeenCalledWith({
            publicKey: expect.objectContaining({
                challenge: expect.any(ArrayBuffer),
                user: expect.objectContaining({ id: expect.any(ArrayBuffer) }),
            }),
        });
        expect(toJSON).not.toHaveBeenCalled();
    });

    it('rejects a finish response without redirect_url', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({})));
        const credential = {
            id: 'a',
            rawId: new Uint8Array([1]).buffer,
            type: 'public-key',
            getClientExtensionResults: () => ({}),
            response: { attestationObject: new Uint8Array([1]).buffer, clientDataJSON: new Uint8Array([1]).buffer },
        };
        vi.stubGlobal('navigator', { credentials: { get: vi.fn(), create: vi.fn().mockResolvedValue(credential) } });

        await expect(
            registerPasskey('https://api.test', 'ceremony-1', {
                publicKey: {
                    challenge: b64url(new Uint8Array([2])),
                    user: { id: b64url(new Uint8Array([3])) },
                },
            })
        ).rejects.toThrow('redirect_url');
    });

    it('ignores non-string error descriptions in finish error responses', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValueOnce(
                new Response(JSON.stringify({ error_description: { message: 'bad' } }), {
                    status: 400,
                    headers: { 'Content-Type': 'application/json' },
                })
            )
        );
        const credential = {
            id: 'a',
            rawId: new Uint8Array([1]).buffer,
            type: 'public-key',
            getClientExtensionResults: () => ({}),
            response: {
                authenticatorData: new Uint8Array([1]).buffer,
                clientDataJSON: new Uint8Array([1]).buffer,
                signature: new Uint8Array([1]).buffer,
                userHandle: new Uint8Array([1]).buffer,
            },
        };
        vi.stubGlobal('navigator', { credentials: { get: vi.fn().mockResolvedValue(credential), create: vi.fn() } });

        await expect(
            loginPasskey('https://api.test', 'ceremony-1', {
                publicKey: { challenge: b64url(new Uint8Array([2])), allowCredentials: [] },
            })
        ).rejects.toThrow('request failed: 400');
    });
});
