import { asbError } from '@project/common/log';
import { surroundingSubtitlesAroundInterval } from '@project/common/util';
import type { CardExportedMessage, CopySubtitleMessage, Message } from '@project/common';
import { PostMineAction } from '@project/common';
import type Binding from '@project/extension/src/services/binding';
import { send } from '@project/extension/src/services/messaging';
import { diagnosticMessage, fieldDiagnosticErrorNotification } from '@project/common/custom-field-template';
import type { FieldDiagnostic } from '@project/common/custom-field-template';
import { errorToPayload } from '@project/common/util/localized-error-payload';
import type { LocalizedErrorPayload } from '@project/common/util/localized-error-payload';
import i18n from 'i18next';
import type { TFunction } from 'i18next';

export interface BulkExportStartedPayload extends Message {
    command: 'bulk-export-started';
    total: number;
}

export interface BulkWarningSummaryEntry {
    readonly diagnostic: FieldDiagnostic;
    readonly count: number;
}

export const maxBulkWarningSummaryLength = 1000;

export const formatBulkWarningSummary = (
    entries: Iterable<BulkWarningSummaryEntry>,
    translate?: TFunction
): string | undefined => {
    let summary = '';

    for (const { diagnostic, count } of entries) {
        const message = diagnosticMessage(diagnostic, translate);
        const fragment = `${diagnostic.field}: ${message}${count > 1 ? ` (x${count})` : ''}`;
        const candidate = summary ? `${summary}\n${fragment}` : fragment;

        if (candidate.length > maxBulkWarningSummaryLength) {
            summary = `${candidate.slice(0, maxBulkWarningSummaryLength - 3)}...`;
            break;
        }

        summary = candidate;
    }

    return summary || undefined;
};

export default class BulkExportController {
    private readonly _context: Binding;
    private _exporting = false;
    private _cancelled = false;
    private _queue: number[] = [];
    private _currentIndex = 0;
    private _inFlight = false;
    private _copyAttempt = 0;
    private _warnings = new Map<string, BulkWarningSummaryEntry>();
    private _listener?: (
        message: any,
        sender: Browser.runtime.MessageSender,
        sendResponse: (response?: any) => void
    ) => void;

    constructor(context: Binding) {
        this._context = context;
    }

    bind() {
        if (this._listener) {
            return;
        }

        this._listener = (request: any) => {
            if (!this._exporting || this._cancelled) {
                return false;
            }

            if (
                request?.sender === 'asbplayer-extension-to-video' &&
                request.message &&
                request.message.command === 'card-exported' &&
                request.src === this._context.registeredVideoSrc
            ) {
                const exported = request.message as CardExportedMessage;
                const isBulk = exported.isBulkExport;
                if (!isBulk) {
                    return false;
                }

                if (exported.exportError) {
                    asbError('anki/export', 'Bulk export error:', exported.exportError);
                    this._failCurrentExport(exported.exportError);
                    return false;
                }

                this._addWarnings(exported.diagnostics);

                if (exported.skippedDuplicate) {
                    this._context.notification({
                        locKey: 'info.cardNotExported',
                        replacements: {
                            reason: 'Duplicate',
                        },
                    });
                } else {
                    this._notifyProgress();
                }

                this._advanceCurrentExport();
            }

            return false;
        };

        browser.runtime.onMessage.addListener(this._listener);
    }

    unbind() {
        this._copyAttempt++;
        this._exporting = false;
        this._cancelled = true;
        this._inFlight = false;
        this._queue = [];
        this._currentIndex = 0;
        this._warnings.clear();

        if (this._listener) {
            browser.runtime.onMessage.removeListener(this._listener);
            this._listener = undefined;
        }
    }

    async start() {
        if (this._exporting) {
            return;
        }

        const subtitles = this._context.subtitleController.subtitles;
        if (!subtitles || subtitles.length === 0) {
            return;
        }

        // Compute queue: all non-empty subtitle indices
        const subtitleIndices = subtitles
            .map((s, i) => ({ s, i }))
            .filter(({ s }) => s.text !== '')
            .map(({ i }) => i);

        if (subtitleIndices.length === 0) {
            return;
        }

        // Determine start index using the current subtitle
        const [currentSubtitle] = this._context.subtitleController.currentSubtitle();
        let startQueueIndex = 0;
        if (currentSubtitle) {
            const currentIdx = currentSubtitle.index;
            if (currentIdx >= 0) {
                const found = subtitleIndices.findIndex((i) => i >= currentIdx);
                startQueueIndex = found >= 0 ? found : 0;
            }
        }

        this._queue = startQueueIndex > 0 ? subtitleIndices.slice(startQueueIndex) : subtitleIndices;
        this._currentIndex = 0;
        this._exporting = true;
        this._cancelled = false;
        this._inFlight = false;
        this._warnings.clear();

        // Inform background (for CardPublisher state) and any UIs (e.g. SidePanel) about start and total
        const startedMessage = {
            sender: 'asbplayerv2',
            message: {
                command: 'bulk-export-started',
                total: this._queue.length,
            },
            src: this._context.registeredVideoSrc,
        };
        send(startedMessage);

        // Kick off first item
        this._sendNext();
    }

    async cancel() {
        if (!this._exporting || this._cancelled) {
            return;
        }

        this._cancelled = true;
        this._exporting = false;
        this._queue = [];
        this._currentIndex = 0;
        this._inFlight = false;
        this._flushWarnings();

        // Pause video to stop any ongoing recording
        this._context.pause();

        const cancelledMessage = {
            sender: 'asbplayerv2',
            message: {
                command: 'bulk-export-cancelled',
            },
            src: this._context.registeredVideoSrc,
        };
        send(cancelledMessage);
    }

    private _addWarnings(diagnostics?: readonly FieldDiagnostic[]): void {
        for (const diagnostic of diagnostics ?? []) {
            if (diagnostic.severity !== 'warning') continue;

            const key = JSON.stringify([
                diagnostic.field,
                diagnostic.locKey ?? null,
                diagnostic.locParams ?? null,
                diagnostic.subject ?? null,
                diagnostic.message,
            ]);
            const existing = this._warnings.get(key);

            if (existing) {
                this._warnings.set(key, { ...existing, count: existing.count + 1 });
            } else {
                this._warnings.set(key, { diagnostic, count: 1 });
            }
        }
    }

    private _flushWarnings(): void {
        if (this._warnings.size === 0) return;

        const text = formatBulkWarningSummary(this._warnings.values(), i18n.t);
        this._warnings.clear();

        if (text !== undefined) {
            this._context.notification({ key: 'bulk-export-warnings', severity: 'warning', text });
        }
    }

    private _sendNext() {
        if (this._inFlight || !this._exporting || this._cancelled) {
            return;
        }

        if (this._currentIndex >= this._queue.length) {
            void this._complete();
            return;
        }

        const subtitles = this._context.subtitleController.subtitles;
        if (!subtitles || subtitles.length === 0) {
            void this._complete();
            return;
        }

        const nextSubtitle = subtitles[this._queue[this._currentIndex]];
        const around = surroundingSubtitlesAroundInterval(
            subtitles,
            nextSubtitle.start,
            nextSubtitle.end,
            this._context.subtitleController.surroundingSubtitlesCountRadius,
            this._context.subtitleController.surroundingSubtitlesTimeRadius
        );
        const surroundingSubtitles =
            Array.isArray(around.surroundingSubtitles) && around.surroundingSubtitles.length > 0
                ? around.surroundingSubtitles
                : [nextSubtitle];

        const copyMsg: CopySubtitleMessage = {
            command: 'copy-subtitle',
            subtitle: nextSubtitle,
            surroundingSubtitles,
            postMineAction: PostMineAction.exportCard,
            isBulkExport: true,
        };

        this._inFlight = true;
        const attempt = ++this._copyAttempt;
        // Use Binding public wrapper to trigger the record-and-forward flow
        this._context.copySubtitleForBulk(copyMsg).catch((error) => {
            asbError('anki/export', 'Bulk export subtitle copy failed:', error);
            if (attempt !== this._copyAttempt || !this._exporting || this._cancelled) return;

            this._failCurrentExport(errorToPayload<FieldDiagnostic>(error));
        });
    }

    private _advanceCurrentExport(): void {
        this._inFlight = false;
        this._currentIndex++;
        this._sendNext();
    }

    private _failCurrentExport(error: LocalizedErrorPayload<FieldDiagnostic>): void {
        this._notifyExportError(error);
        this._advanceCurrentExport();
    }

    private _notifyExportError(error: LocalizedErrorPayload<FieldDiagnostic>): void {
        this._context.notification({
            key: 'bulk-export-error',
            severity: 'error',
            ...fieldDiagnosticErrorNotification(error, i18n.t),
        });
    }

    private async _complete() {
        if (!this._exporting) {
            return;
        }
        this._exporting = false;
        this._cancelled = false;
        this._queue = [];
        this._currentIndex = 0;
        this._inFlight = false;
        this._flushWarnings();

        const completedMessage = {
            sender: 'asbplayerv2',
            message: {
                command: 'bulk-export-completed',
            },
            src: this._context.registeredVideoSrc,
        };
        send(completedMessage);
    }

    private _notifyProgress() {
        if (!this._exporting) {
            return;
        }
        const total = this._queue.length;
        const current = Math.min(this._currentIndex + 1, total);
        this._context.notification({
            key: 'bulk-export-progress',
            locKey: 'info.exportedCard',
            replacements: {
                result: `${current}/${total}`,
            },
        });
    }
}
