import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipboardWrite, decodeClipboardPng, encodeClipboardPng } from '@project/common/util/clipboard';

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

afterEach(() => {
    if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
    else Reflect.deleteProperty(navigator, 'clipboard');
});

function setClipboard(value: Pick<Clipboard, 'writeText'> | undefined) {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
}

describe('clipboardWrite', () => {
    it('prefers the background writer without touching the document clipboard when it succeeds', async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
        const backgroundWrite = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
        setClipboard({ writeText });

        await clipboardWrite('字幕', backgroundWrite);

        expect(backgroundWrite).toHaveBeenCalledWith('字幕');
        expect(writeText).not.toHaveBeenCalled();
    });

    it('falls back to the document clipboard when the background writer fails', async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
        const backgroundWrite = vi
            .fn<(text: string) => Promise<void>>()
            .mockRejectedValue(new Error('Background clipboard unavailable'));
        setClipboard({ writeText });

        await clipboardWrite('字幕\ntranslation', backgroundWrite);

        expect(backgroundWrite).toHaveBeenCalledWith('字幕\ntranslation');
        expect(writeText).toHaveBeenCalledWith('字幕\ntranslation');
    });

    it('surfaces the background error when both background and local clipboard writes fail', async () => {
        const notFocused = new DOMException('Document is not focused', 'NotAllowedError');
        setClipboard({ writeText: () => Promise.reject(notFocused) });
        const notWritten = new Error('Background clipboard unavailable');

        await expect(
            clipboardWrite('subtitle', async () => {
                throw notWritten;
            })
        ).rejects.toBe(notWritten);
        await expect(clipboardWrite('字幕')).rejects.toBe(notFocused);

        setClipboard(undefined);
        await expect(
            clipboardWrite('subtitle', async () => {
                throw notWritten;
            })
        ).rejects.toBe(notWritten);
    });

    it('round-trips valid PNG data URLs and rejects invalid ones', async () => {
        const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
        const png = decodeClipboardPng(dataUrl);
        await expect(encodeClipboardPng(png)).resolves.toBe(dataUrl);
        expect(() => decodeClipboardPng('data:text/html;base64,YQ==')).toThrow('Invalid clipboard PNG');
    });

    it('skips the background writer for oversized text, allows large local writes, and rejects unsupported image types', async () => {
        const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
        const backgroundWrite = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
        setClipboard({ writeText });

        const largeText = 'x'.repeat(64 * 1024 + 1);
        await clipboardWrite(largeText, backgroundWrite);
        expect(writeText).toHaveBeenCalledWith(largeText);
        expect(backgroundWrite).not.toHaveBeenCalled();

        writeText.mockClear();
        await expect(clipboardWrite(new Blob(['test'], { type: 'text/html' }))).rejects.toThrow('PNG');
        expect(writeText).not.toHaveBeenCalled();
        expect(backgroundWrite).not.toHaveBeenCalled();
    });
});
