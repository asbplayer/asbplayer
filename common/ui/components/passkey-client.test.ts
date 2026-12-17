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

const beginResponse = {
    ceremony_id: 'ceremony-1',
    login_options: { publicKey: { challenge: b64url(new Uint8Array([1])), allowCredentials: [] } },
    register_options: {
        publicKey: {
            challenge: b64url(new Uint8Array([2])),
            user: { id: b64url(new Uint8Array([3])), name: 'u', displayName: 'u' },
            rp: { id: 'asbplayer.dev', name: 'asbplayer' },
        },
    },
};

describe('unified passkey endpoints', () => {
    it('login begins once and finishes the assertion', async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse(beginResponse))
            .mockResolvedValueOnce(jsonResponse({ account_id: 'acct', redirect: 'https://ext/cb' }));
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

        const result = await loginPasskey('https://api.test', 'flow-1', 'verifier-1');

        expect(result).toEqual({ account_id: 'acct', redirect: 'https://ext/cb' });
        expect(fetchMock.mock.calls[0][0]).toBe(
            'https://api.test/auth/passkey/begin?auth_request_id=flow-1&flow_verifier=verifier-1'
        );
        expect(fetchMock.mock.calls[1][0]).toBe('https://api.test/auth/passkey/finish?ceremony_id=ceremony-1');
        expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
            id: b64url(new Uint8Array([1, 2, 3])),
            rawId: b64url(new Uint8Array([1, 2, 3])),
            response: {
                authenticatorData: b64url(new Uint8Array([4, 5])),
                clientDataJSON: b64url(new Uint8Array([6, 7])),
                signature: b64url(new Uint8Array([8, 9])),
                userHandle: b64url(new Uint8Array([10, 11])),
            },
        });
        expect(toJSON).not.toHaveBeenCalled();
        expect(get).toHaveBeenCalledOnce();
    });

    it('register begins once and finishes the attestation', async () => {
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce(jsonResponse(beginResponse))
            .mockResolvedValueOnce(jsonResponse({ account_id: 'acct', redirect: 'https://ext/cb' }));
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

        const result = await registerPasskey('https://api.test', 'flow-2', 'verifier-2');

        expect(result.account_id).toBe('acct');
        expect(fetchMock.mock.calls[0][0]).toBe(
            'https://api.test/auth/passkey/begin?auth_request_id=flow-2&flow_verifier=verifier-2'
        );
        expect(fetchMock.mock.calls[1][0]).toBe('https://api.test/auth/passkey/finish?ceremony_id=ceremony-1');
        expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
            id: b64url(new Uint8Array([12, 13, 14])),
            rawId: b64url(new Uint8Array([12, 13, 14])),
            response: {
                attestationObject: b64url(new Uint8Array([15, 16])),
                clientDataJSON: b64url(new Uint8Array([17, 18])),
                authenticatorData: b64url(new Uint8Array([19, 20])),
                transports: ['internal'],
            },
        });
        expect(toJSON).not.toHaveBeenCalled();
        expect(create).toHaveBeenCalledOnce();
    });
});
