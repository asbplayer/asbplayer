import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { LocalizedError } from '@project/common/util/localized-error';
import {
    CustomFieldTemplateError,
    FieldMap,
    fieldDiagnostics,
    fieldDiagnosticErrorNotification,
    formatFieldDiagnostics,
} from '@project/common/custom-field-template';

const tFunction = (translate: (key: string, params?: Readonly<Record<string, string>>) => string): TFunction =>
    translate as unknown as TFunction;

describe('fieldDiagnostics', () => {
    it('flattens diagnostics with field names and maps unresolved values to warnings', () => {
        const fields = FieldMap.fromEntries([
            [
                'Hint',
                {
                    value: '',
                    diagnostics: [{ severity: 'error' as const, message: 'Unknown identifier "nope"' }],
                    unresolved: [],
                },
            ],
            [
                'Extra',
                {
                    value: '',
                    diagnostics: [{ severity: 'info' as const, message: 'An info message' }],
                    unresolved: ['card_word', 'card_sentence'],
                },
            ],
        ]);

        expect(fieldDiagnostics(fields)).toEqual([
            { field: 'Hint', severity: 'error', message: 'Unknown identifier "nope"' },
            { field: 'Extra', severity: 'info', message: 'An info message' },
            {
                field: 'Extra',
                severity: 'warning',
                message: 'Requires: card_word, card_sentence',
                requirements: ['card_word', 'card_sentence'],
                locKey: 'customField.requires',
                locParams: { values: 'card_word, card_sentence' },
            },
        ]);
    });

    it('formats field diagnostics and error messages', () => {
        const diagnostics = [
            { field: 'Hint', severity: 'warning' as const, message: 'Warning message' },
            { field: 'Extra', severity: 'error' as const, message: 'Error message' },
        ];

        expect(formatFieldDiagnostics(diagnostics)).toBe('Hint: Warning message\nExtra: Error message');
        expect(
            formatFieldDiagnostics(
                [
                    {
                        field: 'Extra',
                        severity: 'warning',
                        message: 'fallback',
                        locKey: 'customField.requires',
                        locParams: { values: 'card_word' },
                    },
                ],
                tFunction((key, params) => (key === 'customField.requires' ? `Translated: ${params?.values}` : key))
            )
        ).toBe('Extra: Translated: card_word');
        expect(
            formatFieldDiagnostics(
                [
                    {
                        field: 'Hint',
                        severity: 'warning',
                        message: 'Annotations are unavailable for "word_gloss"',
                        locKey: 'customField.requiresAnnotationsSettings',
                        subject: 'word_gloss',
                    },
                ],
                tFunction(() => 'Requires annotations. Open annotation settings.')
            )
        ).toBe('Hint: word_gloss: Requires annotations. Open annotation settings.');
        const error = new CustomFieldTemplateError(diagnostics);
        expect(error).toBeInstanceOf(LocalizedError);
        expect(error.locKey).toBe('info.error');
        expect(error.locParams).toEqual({ message: 'Extra: Error message' });
        expect(error.message).toBe('Extra: Error message');
        expect(
            error.localize(tFunction((key, params) => (key === 'info.error' ? `Error: ${params?.message}` : key)))
        ).toBe('Error: Extra: Error message');
        expect(error.toPayload()).toEqual({
            kind: 'diagnostics',
            locKey: 'info.error',
            diagnostics: [{ field: 'Extra', severity: 'error', message: 'Error message' }],
            message: 'Extra: Error message',
        });
    });

    it('localizes error diagnostics and excludes warnings when errors exist', () => {
        const diagnostics = [
            {
                field: 'Hint',
                severity: 'error' as const,
                message: 'Annotations are unavailable for "word_gloss"',
                locKey: 'customField.requiresAnnotationsSettings',
                subject: 'word_gloss',
            },
            { field: 'Extra', severity: 'warning' as const, message: 'Warning message' },
        ];
        const error = new CustomFieldTemplateError(diagnostics);
        const translate = tFunction((key: string, params?: Readonly<Record<string, string>>) =>
            key === 'customField.requiresAnnotationsSettings'
                ? 'Requires annotations. Open annotation settings.'
                : key === 'info.error'
                  ? `Error: ${params?.message}`
                  : key
        );

        expect(error.localize(translate)).toBe(
            'Error: Hint: word_gloss: Requires annotations. Open annotation settings.'
        );
        expect(error.toPayload()).toMatchObject({
            kind: 'diagnostics',
            diagnostics: [diagnostics[0]],
        });
        expect(fieldDiagnosticErrorNotification(error.toPayload(), translate)).toEqual({
            locKey: 'info.error',
            replacements: {
                message: 'Hint: word_gloss: Requires annotations. Open annotation settings.',
            },
        });
    });

    it('ignores non-field diagnostics and falls back to payload.message when none match', () => {
        const valid = { field: 'Hint', severity: 'error', message: 'Valid', requirements: undefined };
        expect(
            formatFieldDiagnostics([
                { severity: 'error' },
                { severity: 'error', field: 123, message: 'Bad field' } as any,
                { severity: 'error', field: 'Hint', message: 'Bad reqs', requirements: [1] } as any,
                valid,
            ])
        ).toBe('Hint: Valid');

        expect(
            fieldDiagnosticErrorNotification(
                {
                    kind: 'diagnostics',
                    locKey: 'info.error',
                    diagnostics: [{ severity: 'error' }],
                    message: 'Fallback message',
                },
                tFunction((key) => key)
            )
        ).toEqual({
            locKey: 'info.error',
            replacements: { message: 'Fallback message' },
        });
    });
});
