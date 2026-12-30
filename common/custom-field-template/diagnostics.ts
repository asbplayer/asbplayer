import { LocalizedError } from '@project/common/util/localized-error';

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export interface Diagnostic {
    readonly severity: DiagnosticSeverity;
    readonly message: string;
}

/** A diagnostic associated with the custom field that produced it. */
export interface FieldDiagnostic extends Diagnostic {
    readonly field: string;
    /** Context values that a skipped effectful call required. */
    readonly requirements?: readonly string[];
}

export const compileErrorDiagnostics = (errors: readonly string[]): readonly Diagnostic[] =>
    errors.map((message) => ({ severity: 'error', message }));

export const formatFieldDiagnostics = (
    diagnostics: readonly FieldDiagnostic[],
    formatRequirements?: (values: readonly string[]) => string
): string =>
    diagnostics
        .map(({ field, message, requirements }) => {
            const resolvedMessage =
                requirements !== undefined && formatRequirements !== undefined
                    ? formatRequirements(requirements)
                    : message;
            return `${field}: ${resolvedMessage}`;
        })
        .join('; ');

export class CustomFieldTemplateError extends LocalizedError {
    readonly diagnostics: readonly FieldDiagnostic[];

    constructor(diagnostics: readonly FieldDiagnostic[]) {
        const message = formatFieldDiagnostics(diagnostics);
        super('info.error', { message });
        this.name = 'CustomFieldTemplateError';
        this.diagnostics = diagnostics;
        this.message = message;
    }
}
