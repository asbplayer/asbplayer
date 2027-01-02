import type { TFunction } from 'i18next';
import { formatFieldDiagnostics } from '@project/common/custom-field-template/diagnostics';
import { errorPayloadNotification } from '@project/common/util/localized-error-payload';
import type { LocalizedErrorPayload } from '@project/common/util/localized-error-payload';

export const fieldDiagnosticErrorNotification = (
    payload: LocalizedErrorPayload,
    translate: TFunction
): { readonly locKey: string; readonly replacements: Readonly<Record<string, string>> } =>
    errorPayloadNotification(payload, translate, formatFieldDiagnostics);
