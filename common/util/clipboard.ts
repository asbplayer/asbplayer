import { base64ToBlob, blobToBase64 } from '@project/common/util/base64';

const maxTextLength = 64 * 1024;
const maxPngBytes = 24 * 1024 * 1024;
const pngMimeType = 'image/png';
const pngDataUrlPrefix = `data:${pngMimeType};base64,`;

export type ClipboardBackgroundWriter = (text: string) => Promise<void>;

export function isClipboardText(data: unknown): data is string {
    return typeof data === 'string' && data.length <= maxTextLength;
}

export function isClipboardPngDataUrl(dataUrl: unknown): dataUrl is string {
    return (
        typeof dataUrl === 'string' &&
        dataUrl.startsWith(pngDataUrlPrefix) &&
        dataUrl.length > pngDataUrlPrefix.length &&
        dataUrl.length <= pngDataUrlPrefix.length + (maxPngBytes / 3) * 4
    );
}

function isClipboardPngBlob(blob: Blob): boolean {
    return blob.type === pngMimeType && blob.size > 0 && blob.size <= maxPngBytes;
}

function validateClipboardPng(blob: Blob) {
    if (isClipboardPngBlob(blob)) return;
    throw new Error('Clipboard image exceeds the size limit or is not PNG');
}

export async function encodeClipboardPng(blob: Blob): Promise<string> {
    validateClipboardPng(blob);
    return pngDataUrlPrefix + (await blobToBase64(blob));
}

export function decodeClipboardPng(dataUrl: unknown): Blob {
    if (!isClipboardPngDataUrl(dataUrl)) throw new Error('Invalid clipboard PNG data URL');
    return base64ToBlob(dataUrl.slice(pngDataUrlPrefix.length), pngMimeType);
}

/**
 * Writes plain text to the clipboard. When `backgroundWrite` is provided, tries it first so the browser does not
 * prompt for per-site clipboard permission, falling back to the local clipboard if it fails (e.g. Chrome < 157).
 */
export function clipboardWrite(data: string, backgroundWrite?: ClipboardBackgroundWriter): Promise<void>;
/** Writes a PNG blob to the clipboard. */
export function clipboardWrite(data: Blob): Promise<void>;
export async function clipboardWrite(data: string | Blob, backgroundWrite?: ClipboardBackgroundWriter): Promise<void> {
    if (typeof data !== 'string') {
        validateClipboardPng(data);
        /* eslint-disable no-restricted-syntax */
        await navigator.clipboard.write([new ClipboardItem({ [data.type]: data })]);
        /* eslint-enable no-restricted-syntax */
        return;
    }

    if (backgroundWrite && isClipboardText(data)) {
        try {
            await backgroundWrite(data);
            return;
        } catch (backgroundError) {
            try {
                /* eslint-disable no-restricted-syntax */
                await navigator.clipboard.writeText(data);
                /* eslint-enable no-restricted-syntax */
                return;
            } catch {
                throw backgroundError;
            }
        }
    }

    // Local text writes are not size-capped (e.g. log exports); only extension IPC enforces `maxTextLength`.
    /* eslint-disable no-restricted-syntax */
    await navigator.clipboard.writeText(data);
    /* eslint-enable no-restricted-syntax */
}
