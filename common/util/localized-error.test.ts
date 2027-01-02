import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { LocalizedError } from '@project/common/util/localized-error';
import { errorPayloadNotification, errorToPayload } from '@project/common/util/localized-error-payload';

describe('LocalizedError', () => {
    it('localizes its default key and serializes a localized payload', () => {
        const error = new LocalizedError('error.example', { value: 'x' });

        const t = ((key: string, params?: Readonly<Record<string, string>>) =>
            `${key}:${params?.value}`) as unknown as TFunction;
        expect(error.localize(t)).toBe('error.example:x');
        expect(error.toPayload()).toEqual({
            kind: 'localized',
            locKey: 'error.example',
            locParams: { value: 'x' },
        });
    });

    it('serializes unknown errors as fallback text', () => {
        expect(errorToPayload(new Error('boom'))).toEqual({ kind: 'text', message: 'boom' });
        expect(errorToPayload('plain')).toEqual({ kind: 'text', message: 'plain' });
    });

    it('falls back to payload.message when diagnostics formatter returns an empty string', () => {
        const t = ((key: string) => key) as unknown as TFunction;
        expect(
            errorPayloadNotification(
                {
                    kind: 'diagnostics',
                    locKey: 'info.error',
                    diagnostics: [{ severity: 'error' }],
                    message: 'Fallback diagnostic message',
                },
                t,
                () => ''
            )
        ).toEqual({
            locKey: 'info.error',
            replacements: { message: 'Fallback diagnostic message' },
        });
    });
});
