import type { TFunction } from 'i18next';
import { LocalizedError } from '@project/common/util/localized-error';

export interface LocalizedErrorDiagnostic {
    readonly severity: string;
}

export type LocalizedErrorPayload =
    | { readonly kind: 'text'; readonly message: string }
    | {
          readonly kind: 'localized';
          readonly locKey: string;
          readonly locParams: Readonly<Record<string, string>>;
      }
    | {
          readonly kind: 'diagnostics';
          readonly locKey: 'info.error';
          readonly diagnostics: readonly LocalizedErrorDiagnostic[];
          readonly message: string;
      };

export type DiagnosticsFormatter = (diagnostics: readonly LocalizedErrorDiagnostic[], translate: TFunction) => string;

export const errorToPayload = (error: unknown): LocalizedErrorPayload => {
    if (error instanceof LocalizedError) return error.toPayload();
    if (error instanceof Error) return { kind: 'text', message: error.message };
    return { kind: 'text', message: typeof error === 'string' ? error : String(error) };
};

export const errorPayloadNotification = (
    payload: LocalizedErrorPayload,
    translate: TFunction,
    formatDiagnostics: DiagnosticsFormatter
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
                replacements: { message: formatDiagnostics(diagnostics, translate) || payload.message },
            };
        }
    }
};
