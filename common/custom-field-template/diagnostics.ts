import type { TFunction } from 'i18next';
import { LocalizedError } from '@project/common/util/localized-error';
import type { LocalizedErrorPayload } from '@project/common/util/localized-error-payload';

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export interface Diagnostic {
    readonly severity: DiagnosticSeverity;
    /** English fallback for logs, tests, and surfaces without i18n. */
    readonly message: string;
    readonly locKey?: string;
    readonly locParams?: Readonly<Record<string, string>>;
    /** Unlocalized template expression associated with a warning. */
    readonly subject?: string;
}

/** A diagnostic associated with the custom field that produced it. */
export interface FieldDiagnostic extends Diagnostic {
    readonly field: string;
    /** Context values that a skipped effectful call required. */
    readonly requirements?: readonly string[];
}

export const compileErrorDiagnostics = (errors: readonly string[]): readonly Diagnostic[] =>
    errors.map((message) => ({ severity: 'error', message }));

export const missingAnnotationsDiagnostic = (subject: string): Pick<Diagnostic, 'message' | 'locKey' | 'subject'> => ({
    message: `Annotations are unavailable for "${subject}"`,
    locKey: 'customField.requiresAnnotationsSettings',
    subject,
});

export const diagnosticMessage = (diagnostic: Diagnostic, translate?: TFunction): string => {
    if (diagnostic.locKey !== undefined && translate !== undefined) {
        const localized = translate(diagnostic.locKey, diagnostic.locParams);
        return diagnostic.subject === undefined ? localized : `${diagnostic.subject}: ${localized}`;
    }

    return diagnostic.message;
};

export const formatFieldDiagnostics = (diagnostics: readonly FieldDiagnostic[], translate?: TFunction): string =>
    diagnostics.map((diagnostic) => `${diagnostic.field}: ${diagnosticMessage(diagnostic, translate)}`).join('\n');

const errorDiagnostics = (diagnostics: readonly FieldDiagnostic[]): readonly FieldDiagnostic[] => {
    const errors = diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
    return errors.length > 0 ? errors : diagnostics;
};

export class CustomFieldTemplateError extends LocalizedError {
    readonly diagnostics: readonly FieldDiagnostic[];

    constructor(diagnostics: readonly FieldDiagnostic[]) {
        const message = formatFieldDiagnostics(errorDiagnostics(diagnostics));
        super('info.error', { message });
        this.name = 'CustomFieldTemplateError';
        this.diagnostics = diagnostics;
        this.message = message;
    }

    override localize(t: TFunction): string {
        const message = formatFieldDiagnostics(errorDiagnostics(this.diagnostics), t);
        return t('info.error', { message });
    }

    override toPayload(): LocalizedErrorPayload<FieldDiagnostic> {
        const diagnostics = errorDiagnostics(this.diagnostics);
        return {
            kind: 'diagnostics',
            locKey: 'info.error',
            diagnostics,
            message: formatFieldDiagnostics(diagnostics),
        };
    }
}
