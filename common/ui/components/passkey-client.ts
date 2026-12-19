// Passkey ceremony helpers for the login page served by the web app.
// The backend owns session/account storage; this module only ferries WebAuthn
// options/credentials between navigator.credentials and the backend's
// /auth/passkey/{login,register}/finish endpoints.

import { base64ToBuffer, uint8ArrayToBase64 } from '@project/common/util/base64';

type JsonRecord = Record<string, unknown>;

function optionsError(message: string): Error {
    return new Error(`Invalid passkey options: ${message}`);
}

function requireRecord(value: unknown, field: string): JsonRecord {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw optionsError(`missing ${field}`);
    }
    return value as JsonRecord;
}

function requireString(record: JsonRecord, field: string, label: string): string {
    const value = record[field];
    if (typeof value !== 'string' || value.length === 0) {
        throw optionsError(`missing ${label}`);
    }
    return value;
}

function b64urlToBuffer(value: string, label: string): ArrayBuffer {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    try {
        return base64ToBuffer(padded).buffer;
    } catch {
        throw optionsError(`malformed ${label}`);
    }
}

function credentialIds(value: unknown, label: string): JsonRecord[] {
    if (value === undefined) {
        return [];
    }
    if (!Array.isArray(value)) {
        throw optionsError(`invalid ${label}`);
    }
    return value.map((item) => {
        const credential = requireRecord(item, label);
        return {
            ...credential,
            id: b64urlToBuffer(requireString(credential, 'id', `${label} id`), `${label} id`),
        };
    });
}

function bufferToBase64Url(value: ArrayBuffer | ArrayBufferView | null | undefined): string | undefined {
    if (!value) {
        return undefined;
    }
    const bytes = ArrayBuffer.isView(value)
        ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        : new Uint8Array(value);
    return uint8ArrayToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Serialize the credential from its response fields instead of relying on
// PublicKeyCredential.toJSON(). Some passkey providers' browser extensions
// return an empty response from toJSON(), which loses the attestation/signature
// fields before the request reaches the server.
export function serializeCredential(credential: PublicKeyCredential): JsonRecord {
    const response = credential.response;
    const serialized: JsonRecord = {
        id: credential.id,
        rawId: bufferToBase64Url(credential.rawId),
        type: credential.type,
        authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
        clientExtensionResults: credential.getClientExtensionResults?.() ?? {},
    };
    if ('attestationObject' in response) {
        const attestation = response as AuthenticatorAttestationResponse & {
            getAuthenticatorData?: () => ArrayBuffer;
        };
        serialized.response = {
            attestationObject: bufferToBase64Url(attestation.attestationObject),
            clientDataJSON: bufferToBase64Url(attestation.clientDataJSON),
            authenticatorData: bufferToBase64Url(attestation.getAuthenticatorData?.()),
            transports: attestation.getTransports?.(),
        };
    } else {
        const assertion = response as AuthenticatorAssertionResponse;
        serialized.response = {
            authenticatorData: bufferToBase64Url(assertion.authenticatorData),
            clientDataJSON: bufferToBase64Url(assertion.clientDataJSON),
            signature: bufferToBase64Url(assertion.signature),
            userHandle: bufferToBase64Url(assertion.userHandle),
        };
    }
    return serialized;
}

export function prepareCreationOptions(options: JsonRecord): PublicKeyCredentialCreationOptions {
    const prepared = requireRecord(options.publicKey, 'publicKey');
    const user = requireRecord(prepared.user, 'user');
    return {
        ...prepared,
        challenge: b64urlToBuffer(requireString(prepared, 'challenge', 'challenge'), 'challenge'),
        user: {
            ...user,
            id: b64urlToBuffer(requireString(user, 'id', 'user.id'), 'user.id'),
        },
        excludeCredentials: credentialIds(prepared.excludeCredentials, 'excludeCredentials'),
    } as unknown as PublicKeyCredentialCreationOptions;
}

export function prepareRequestOptions(options: JsonRecord): PublicKeyCredentialRequestOptions {
    const prepared = requireRecord(options.publicKey, 'publicKey');
    return {
        ...prepared,
        challenge: b64urlToBuffer(requireString(prepared, 'challenge', 'challenge'), 'challenge'),
        allowCredentials: credentialIds(prepared.allowCredentials, 'allowCredentials'),
    } as unknown as PublicKeyCredentialRequestOptions;
}

async function postJSON(url: string, body: unknown): Promise<JsonRecord> {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as JsonRecord;
    if (!response.ok) {
        const description = typeof data.error_description === 'string' ? data.error_description : undefined;
        const error = typeof data.error === 'string' ? data.error : undefined;
        throw new Error(description || error || `request failed: ${response.status}`);
    }
    return data;
}

async function finishPasskey(
    apiBase: string,
    operation: 'login' | 'register',
    ceremonyId: string,
    credential: PublicKeyCredential
): Promise<string> {
    const data = await postJSON(`${apiBase}/auth/passkey/${operation}/finish`, {
        ceremony_id: ceremonyId,
        credential: serializeCredential(credential),
    });
    const redirectUrl = data.redirect_url;
    if (typeof redirectUrl !== 'string' || !redirectUrl) {
        throw new Error('Passkey finish response missing redirect_url');
    }
    return redirectUrl;
}

export async function loginPasskey(apiBase: string, ceremonyId: string, options: JsonRecord): Promise<string> {
    const credential = await navigator.credentials.get({
        publicKey: prepareRequestOptions(options),
    });
    if (!credential) {
        throw new Error('credential request was cancelled');
    }
    return finishPasskey(apiBase, 'login', ceremonyId, credential as PublicKeyCredential);
}

export async function registerPasskey(apiBase: string, ceremonyId: string, options: JsonRecord): Promise<string> {
    const credential = await navigator.credentials.create({
        publicKey: prepareCreationOptions(options),
    });
    if (!credential) {
        throw new Error('credential creation was cancelled');
    }
    return finishPasskey(apiBase, 'register', ceremonyId, credential as PublicKeyCredential);
}
