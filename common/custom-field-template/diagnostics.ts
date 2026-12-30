export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export interface Diagnostic {
    readonly severity: DiagnosticSeverity;
    readonly message: string;
}

/** A diagnostic associated with the custom field that produced it. */
export interface FieldDiagnostic extends Diagnostic {
    readonly field: string;
}

export const compileErrorDiagnostics = (errors: readonly string[]): readonly Diagnostic[] =>
    errors.map((message) => ({ severity: 'error', message }));

export const formatFieldDiagnostics = (diagnostics: readonly FieldDiagnostic[]): string =>
    diagnostics.map(({ field, message }) => `${field}: ${message}`).join('; ');

export class CustomFieldTemplateError extends Error {
    readonly diagnostics: readonly FieldDiagnostic[];

    constructor(diagnostics: readonly FieldDiagnostic[]) {
        super(
            `Custom field template error: ${formatFieldDiagnostics(
                diagnostics.filter((diagnostic) => diagnostic.severity === 'error')
            )}`
        );
        this.name = 'CustomFieldTemplateError';
        this.diagnostics = diagnostics;
    }
}
