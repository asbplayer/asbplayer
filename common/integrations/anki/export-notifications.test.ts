import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import {
    ankiExportNotifications,
    formatAnkiExportWarnings,
} from '@project/common/integrations/anki/export-notifications';
import type { FieldDiagnostic } from '@project/common/custom-field-template';

const tFunction = (translate: (key: string, params?: Readonly<Record<string, string>>) => string): TFunction =>
    translate as unknown as TFunction;

describe('ankiExportNotifications', () => {
    const warning: FieldDiagnostic = {
        field: 'Hint',
        severity: 'warning',
        message: 'Requires: word',
        locKey: 'customField.requires',
        locParams: { values: 'word' },
    };
    const errorDiagnostic: FieldDiagnostic = {
        field: 'Extra',
        severity: 'error',
        message: 'Bad template',
    };

    it('emits success and localized warning notifications for default exports', () => {
        const t = tFunction((key, params) => (key === 'customField.requires' ? `Needs ${params?.values}` : key));

        expect(
            ankiExportNotifications({ mode: 'default', result: 42, diagnostics: [errorDiagnostic, warning] }, t)
        ).toEqual([
            { severity: 'success', locKey: 'info.exportedCard', replacements: { result: '42' } },
            { severity: 'warning', text: 'Hint: Needs word' },
        ]);
    });

    it('uses info.updatedCard for updateLast and updateSpecific modes', () => {
        expect(ankiExportNotifications({ mode: 'updateLast', result: 'Note 1' })).toEqual([
            { severity: 'success', locKey: 'info.updatedCard', replacements: { result: 'Note 1' } },
        ]);
        expect(ankiExportNotifications({ mode: 'updateSpecific', result: 'Note 2' })).toEqual([
            { severity: 'success', locKey: 'info.updatedCard', replacements: { result: 'Note 2' } },
        ]);
    });

    it('omits success notifications for gui mode and empty results while preserving warnings', () => {
        expect(ankiExportNotifications({ mode: 'gui', result: 'Provisional', diagnostics: [warning] })).toEqual([
            { severity: 'warning', text: 'Hint: Requires: word' },
        ]);
        expect(ankiExportNotifications({ mode: 'default', result: '', diagnostics: [warning] })).toEqual([
            { severity: 'warning', text: 'Hint: Requires: word' },
        ]);
        expect(ankiExportNotifications({ mode: 'default', result: undefined, diagnostics: [errorDiagnostic] })).toEqual(
            []
        );
    });

    it('formats only warning diagnostics in formatAnkiExportWarnings', () => {
        expect(formatAnkiExportWarnings(undefined)).toBeUndefined();
        expect(formatAnkiExportWarnings([errorDiagnostic])).toBeUndefined();
        expect(formatAnkiExportWarnings([errorDiagnostic, warning])).toBe('Hint: Requires: word');
    });
});
