import { TokenStatus } from '@project/common/settings/settings-dictionary';
import type { TokenStatusInfo } from '@project/common/dictionary-db/dictionary-db';

/**
 * We prefer the highest status for a given token (e.g. duplicate anki cards).
 */
export function getTokenStatus(
    statuses: TokenStatusInfo[],
    dictionaryAnkiTreatSuspended: TokenStatus | 'NORMAL'
): TokenStatus {
    if (statuses.length && dictionaryAnkiTreatSuspended !== 'NORMAL') {
        const unsuspended = statuses.filter((status) => !status.suspended);
        if (!unsuspended.length) return dictionaryAnkiTreatSuspended;
        statuses = unsuspended;
    }
    if (statuses.some((c) => c.status === TokenStatus.MATURE)) return TokenStatus.MATURE;
    if (statuses.some((c) => c.status === TokenStatus.YOUNG)) return TokenStatus.YOUNG;
    if (statuses.some((c) => c.status === TokenStatus.GRADUATED)) return TokenStatus.GRADUATED;
    if (statuses.some((c) => c.status === TokenStatus.LEARNING)) return TokenStatus.LEARNING;
    return TokenStatus.UNKNOWN;
}

export function dedupeTokenStatusInfos(statuses: TokenStatusInfo[]): TokenStatusInfo[] | undefined {
    if (!statuses.length) return;
    const seen = new Set<string>();
    const deduped: TokenStatusInfo[] = [];
    for (const status of statuses) {
        const key = JSON.stringify([
            status.cardId,
            status.waniKani?.subjectId,
            status.waniKani?.subjectLevel,
            status.waniKani?.assignmentId,
            status.waniKani?.availableAt,
            status.status,
            status.suspended,
        ]);
        if (seen.has(key)) continue;
        seen.add(key);
        deduped.push(status);
    }
    return deduped;
}
