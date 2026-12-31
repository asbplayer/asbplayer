import { describe, expect, it } from 'vitest';
import { LocalizedError } from '@project/common/util/localized-error';
import {
    CustomFieldTemplateError,
    FieldMap,
    fieldDiagnostics,
    formatFieldDiagnostics,
} from '@project/common/custom-field-template';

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
                (key, params) => (key === 'customField.requires' ? `Translated: ${params?.values}` : key)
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
                () => 'Requires annotations. Open annotation settings.'
            )
        ).toBe('Hint: word_gloss: Requires annotations. Open annotation settings.');
        const error = new CustomFieldTemplateError(diagnostics);
        expect(error).toBeInstanceOf(LocalizedError);
        expect(error.locKey).toBe('info.error');
        expect(error.locParams).toEqual({ message: 'Hint: Warning message\nExtra: Error message' });
        expect(error.message).toBe('Hint: Warning message\nExtra: Error message');
    });
});
