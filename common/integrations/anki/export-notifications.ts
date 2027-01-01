import type { TFunction } from 'i18next';
import { formatFieldDiagnostics } from '@project/common/custom-field-template';
import type { FieldDiagnostic } from '@project/common/custom-field-template';
import type { AnkiExportMode } from '@project/common/model';

export interface AnkiExportNotificationInput {
    readonly mode: AnkiExportMode;
    readonly result?: unknown;
    readonly diagnostics?: readonly FieldDiagnostic[];
}

export type AnkiExportNotification =
    | {
          readonly severity: 'success';
          readonly locKey: 'info.exportedCard' | 'info.updatedCard';
          readonly replacements: { readonly result: string };
      }
    | {
          readonly severity: 'warning';
          readonly text: string;
      };

export const formatAnkiExportWarnings = (
    diagnostics: readonly FieldDiagnostic[] | undefined,
    translate?: TFunction
): string | undefined => {
    const warnings = diagnostics?.filter((diagnostic) => diagnostic.severity === 'warning') ?? [];
    return warnings.length > 0 ? formatFieldDiagnostics(warnings, translate) : undefined;
};

export const ankiExportNotifications = (
    { mode, result, diagnostics }: AnkiExportNotificationInput,
    translate?: TFunction
): AnkiExportNotification[] => {
    const notifications: AnkiExportNotification[] = [];

    // guiAddCards only opens Anki's Add Cards dialog; its result is a provisional note ID, not an export.
    if (mode !== 'gui' && result !== undefined && result !== null && String(result) !== '') {
        const locKey = mode === 'updateLast' || mode === 'updateSpecific' ? 'info.updatedCard' : 'info.exportedCard';
        notifications.push({
            severity: 'success',
            locKey,
            replacements: { result: String(result) },
        });
    }

    const warningText = formatAnkiExportWarnings(diagnostics, translate);
    if (warningText !== undefined) {
        notifications.push({
            severity: 'warning',
            text: warningText,
        });
    }

    return notifications;
};
