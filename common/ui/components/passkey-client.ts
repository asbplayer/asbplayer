// Passkey ceremony helpers for the login page served by the web app.
// The backend owns session/account storage; this module only ferries WebAuthn
// options/credentials between navigator.credentials and the backend's
// /auth/passkey/* endpoints.

export interface CeremonyResult {
    account_id: string;
    redirect?: string;
}

function b64urlToBuffer(value: string): ArrayBuffer {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const binary = atob(padded);
    const buffer = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        buffer[i] = binary.charCodeAt(i);
    }
    return buffer.buffer;
}

type JsonRecord = Record<string, unknown>;

function bufferToBase64Url(value: ArrayBuffer | ArrayBufferView | null | undefined): string | undefined {
    if (!value) {
        return undefined;
    }
    const bytes = ArrayBuffer.isView(value)
        ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        : new Uint8Array(value);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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
    const prepared = options.publicKey as JsonRecord;
    return {
        ...prepared,
        challenge: b64urlToBuffer(prepared.challenge as string),
        user: {
            ...(prepared.user as JsonRecord),
            id: b64urlToBuffer((prepared.user as JsonRecord).id as string),
        },
        excludeCredentials: ((prepared.excludeCredentials as JsonRecord[] | undefined) ?? []).map((c) => ({
            ...c,
            id: b64urlToBuffer(c.id as string),
        })),
    } as PublicKeyCredentialCreationOptions;
}

export function prepareRequestOptions(options: JsonRecord): PublicKeyCredentialRequestOptions {
    const prepared = options.publicKey as JsonRecord;
    return {
        ...prepared,
        challenge: b64urlToBuffer(prepared.challenge as string),
        allowCredentials: ((prepared.allowCredentials as JsonRecord[] | undefined) ?? []).map((c) => ({
            ...c,
            id: b64urlToBuffer(c.id as string),
        })),
    } as PublicKeyCredentialRequestOptions;
}

async function postJSON(url: string, body?: unknown): Promise<JsonRecord> {
    const response = await fetch(url, {
        method: 'POST',
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as JsonRecord;
    if (!response.ok) {
        throw new Error((data.error_description as string | undefined) ?? `request failed: ${response.status}`);
    }
    return data;
}

export interface PasskeyBeginResponse {
    ceremony_id: string;
    login_options: JsonRecord;
    register_options: JsonRecord;
}

export async function beginPasskey(
    apiBase: string,
    authRequestID: string,
    flowVerifier: string
): Promise<PasskeyBeginResponse> {
    const query = new URLSearchParams({ auth_request_id: authRequestID, flow_verifier: flowVerifier });
    return (await postJSON(`${apiBase}/auth/passkey/begin?${query}`)) as unknown as PasskeyBeginResponse;
}

async function finishPasskey(
    apiBase: string,
    ceremonyID: string,
    credential: PublicKeyCredential
): Promise<CeremonyResult> {
    return (await postJSON(
        `${apiBase}/auth/passkey/finish?ceremony_id=${encodeURIComponent(ceremonyID)}`,
        serializeCredential(credential)
    )) as unknown as CeremonyResult;
}

export async function registerPasskey(
    apiBase: string,
    authRequestID: string,
    flowVerifier: string
): Promise<CeremonyResult> {
    const begin = await beginPasskey(apiBase, authRequestID, flowVerifier);
    const credential = await navigator.credentials.create({
        publicKey: prepareCreationOptions(begin.register_options),
    });
    if (!credential) {
        throw new Error('credential creation was cancelled');
    }
    return finishPasskey(apiBase, begin.ceremony_id, credential as PublicKeyCredential);
}

export async function loginPasskey(
    apiBase: string,
    authRequestID: string,
    flowVerifier: string
): Promise<CeremonyResult> {
    const begin = await beginPasskey(apiBase, authRequestID, flowVerifier);
    const credential = await navigator.credentials.get({
        publicKey: prepareRequestOptions(begin.login_options),
    });
    if (!credential) {
        throw new Error('credential request was cancelled');
    }
    return finishPasskey(apiBase, begin.ceremony_id, credential as PublicKeyCredential);
}
