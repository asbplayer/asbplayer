import type { TFunction } from 'i18next';
import { formatFieldDiagnostics } from '@project/common/custom-field-template/diagnostics';
import type { FieldDiagnostic } from '@project/common/custom-field-template/diagnostics';
import { errorPayloadNotification, localizeErrorPayload } from '@project/common/util/localized-error-payload';
import type { LocalizedErrorPayload } from '@project/common/util/localized-error-payload';

export type FieldDiagnosticErrorPayload = LocalizedErrorPayload<FieldDiagnostic>;

const formatDiagnostics = (diagnostics: readonly FieldDiagnostic[], translate: TFunction): string =>
    formatFieldDiagnostics(diagnostics, translate);

export const fieldDiagnosticErrorNotification = (
    payload: FieldDiagnosticErrorPayload,
    translate: TFunction
): { readonly locKey: string; readonly replacements: Readonly<Record<string, string>> } =>
    errorPayloadNotification(payload, translate, formatDiagnostics);

export const localizeFieldDiagnosticErrorPayload = (
    payload: FieldDiagnosticErrorPayload,
    translate: TFunction
): string => localizeErrorPayload(payload, translate, formatDiagnostics);
