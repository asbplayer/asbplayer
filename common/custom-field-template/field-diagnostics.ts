import type { FieldMap } from '@project/common/custom-field-template/field-map';
import type { FieldDiagnostic } from '@project/common/custom-field-template/diagnostics';
import type { RenderedCustomField } from '@project/common/custom-field-template/render';

/**
 * Returns field-qualified diagnostics in field order. Unresolved effectful calls
 * are surfaced as warnings because rendering skipped them.
 */
export const fieldDiagnostics = (fields: FieldMap<RenderedCustomField>): FieldDiagnostic[] => {
    const diagnostics: FieldDiagnostic[] = [];

    for (const [field, result] of fields.entries()) {
        for (const diagnostic of result.diagnostics) diagnostics.push({ field, ...diagnostic });

        if (result.unresolved.length > 0) {
            diagnostics.push({
                field,
                severity: 'warning',
                message: `Requires: ${result.unresolved.join(', ')}`,
                requirements: result.unresolved,
            });
        }
    }

    return diagnostics;
};
