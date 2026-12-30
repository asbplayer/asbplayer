import { describe, expect, it } from 'vitest';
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
            { field: 'Extra', severity: 'warning', message: 'Requires: card_word, card_sentence' },
        ]);
    });

    it('formats field diagnostics and error messages', () => {
        const diagnostics = [
            { field: 'Hint', severity: 'warning' as const, message: 'Warning message' },
            { field: 'Extra', severity: 'error' as const, message: 'Error message' },
        ];

        expect(formatFieldDiagnostics(diagnostics)).toBe('Hint: Warning message; Extra: Error message');
        expect(new CustomFieldTemplateError(diagnostics).message).toBe(
            'Custom field template error: Extra: Error message'
        );
    });
});
