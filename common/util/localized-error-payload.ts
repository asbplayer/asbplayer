import type { TFunction } from 'i18next';
import { LocalizedError } from '@project/common/util/localized-error';

export interface LocalizedErrorDiagnostic {
    readonly severity: string;
}

export type LocalizedErrorPayload<Diagnostic extends LocalizedErrorDiagnostic = LocalizedErrorDiagnostic> =
    | { readonly kind: 'text'; readonly message: string }
    | {
          readonly kind: 'localized';
          readonly locKey: string;
          readonly locParams: Readonly<Record<string, string>>;
      }
    | {
          readonly kind: 'diagnostics';
          readonly locKey: 'info.error';
          readonly diagnostics: readonly Diagnostic[];
          readonly message: string;
      };

export type DiagnosticsFormatter<Diagnostic extends LocalizedErrorDiagnostic> = (
    diagnostics: readonly Diagnostic[],
    translate: TFunction
) => string;

export const errorToPayload = <Diagnostic extends LocalizedErrorDiagnostic = LocalizedErrorDiagnostic>(
    error: unknown
): LocalizedErrorPayload<Diagnostic> => {
    if (error instanceof LocalizedError) return error.toPayload() as LocalizedErrorPayload<Diagnostic>;
    if (error instanceof Error) return { kind: 'text', message: error.message };
    return { kind: 'text', message: typeof error === 'string' ? error : String(error) };
};

export const errorPayloadNotification = <Diagnostic extends LocalizedErrorDiagnostic>(
    payload: LocalizedErrorPayload<Diagnostic>,
    translate: TFunction,
    formatDiagnostics: DiagnosticsFormatter<Diagnostic>
): { readonly locKey: string; readonly replacements: Readonly<Record<string, string>> } => {
    switch (payload.kind) {
        case 'text':
            return { locKey: 'info.error', replacements: { message: payload.message } };
        case 'localized':
            return { locKey: payload.locKey, replacements: payload.locParams };
        case 'diagnostics': {
            const errors = payload.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
            const diagnostics = errors.length > 0 ? errors : payload.diagnostics;
            return {
                locKey: payload.locKey,
                replacements: { message: formatDiagnostics(diagnostics, translate) },
            };
        }
    }
};

export const localizeErrorPayload = <Diagnostic extends LocalizedErrorDiagnostic>(
    payload: LocalizedErrorPayload<Diagnostic>,
    translate: TFunction,
    formatDiagnostics: DiagnosticsFormatter<Diagnostic>
): string => {
    const { locKey, replacements } = errorPayloadNotification(payload, translate, formatDiagnostics);
    return translate(locKey, replacements);
};
