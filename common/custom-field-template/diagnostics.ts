import type { TFunction } from 'i18next';
import { LocalizedError } from '@project/common/util/localized-error';
import type { LocalizedErrorDiagnostic, LocalizedErrorPayload } from '@project/common/util/localized-error-payload';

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

const isDiagnosticSeverity = (value: unknown): value is DiagnosticSeverity =>
    value === 'error' || value === 'warning' || value === 'info';

const isStringRecord = (value: unknown): value is Readonly<Record<string, string>> =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((entry) => typeof entry === 'string');

const isFieldDiagnostic = (diagnostic: LocalizedErrorDiagnostic): diagnostic is FieldDiagnostic => {
    const candidate = diagnostic as Partial<Record<keyof FieldDiagnostic, unknown>>;
    return (
        isDiagnosticSeverity(candidate.severity) &&
        typeof candidate.field === 'string' &&
        typeof candidate.message === 'string' &&
        (candidate.locKey === undefined || typeof candidate.locKey === 'string') &&
        (candidate.subject === undefined || typeof candidate.subject === 'string') &&
        (candidate.locParams === undefined || isStringRecord(candidate.locParams)) &&
        (candidate.requirements === undefined ||
            (Array.isArray(candidate.requirements) &&
                candidate.requirements.every((requirement) => typeof requirement === 'string')))
    );
};

export const formatFieldDiagnostics = (
    diagnostics: readonly (FieldDiagnostic | LocalizedErrorDiagnostic)[],
    translate?: TFunction
): string =>
    diagnostics
        .filter(isFieldDiagnostic)
        .map((diagnostic) => `${diagnostic.field}: ${diagnosticMessage(diagnostic, translate)}`)
        .join('\n');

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

    override toPayload(): LocalizedErrorPayload {
        const diagnostics = errorDiagnostics(this.diagnostics);
        return {
            kind: 'diagnostics',
            locKey: 'info.error',
            diagnostics,
            message: formatFieldDiagnostics(diagnostics),
        };
    }
}
