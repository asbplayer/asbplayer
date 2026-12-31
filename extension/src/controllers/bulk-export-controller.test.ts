import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type Binding from '@project/extension/src/services/binding';
import BulkExportController, {
    formatBulkWarningSummary,
    maxBulkWarningSummaryLength,
} from '@project/extension/src/controllers/bulk-export-controller';
import { NotificationStackController } from '@project/extension/src/services/notification-stack-controller';
import type {
    NotificationStackView,
    NotificationInput,
    NotificationViewEntry,
} from '@project/extension/src/services/notification-stack-controller';

const warning = { field: 'Context', severity: 'warning' as const, message: 'Requires: sentence' };

const subtitle = (index: number, text = `cue ${index}`) => ({
    text,
    start: index * 1000,
    end: index * 1000 + 500,
    originalStart: index * 1000,
    originalEnd: index * 1000 + 500,
    track: 0,
    index,
});

describe('BulkExportController warning diagnostics', () => {
    let listeners: ((request: any) => void)[];

    beforeEach(() => {
        listeners = [];
        vi.stubGlobal('browser', {
            runtime: {
                sendMessage: vi.fn(async () => undefined),
                onMessage: {
                    addListener: (listener: (request: any) => void) => listeners.push(listener),
                    removeListener: (listener: (request: any) => void) => {
                        listeners = listeners.filter((candidate) => candidate !== listener);
                    },
                },
            },
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const makeController = (subtitles = [subtitle(0), subtitle(1)]) => {
        const context = {
            registeredVideoSrc: 'video-src',
            subtitleController: {
                subtitles,
                currentSubtitle: () => [],
                surroundingSubtitlesCountRadius: 0,
                surroundingSubtitlesTimeRadius: 0,
            },
            pause: vi.fn(),
            notification: vi.fn(),
            copySubtitleForBulk: vi.fn(async () => undefined),
        };
        const controller = new BulkExportController(context as unknown as Binding);
        controller.bind();
        return { controller, context };
    };

    const emitExported = (message: Record<string, unknown>) => {
        for (const listener of [...listeners]) {
            listener({
                sender: 'asbplayer-extension-to-video',
                src: 'video-src',
                message: { command: 'card-exported', isBulkExport: true, ...message },
            });
        }
    };

    it('deduplicates warnings across cards into one counted summary', async () => {
        const { controller, context } = makeController();
        await controller.start();

        emitExported({ diagnostics: [warning] });
        emitExported({ diagnostics: [warning] });

        expect(context.notification).toHaveBeenCalledWith({
            key: 'bulk-export-warnings',
            severity: 'warning',
            text: 'Context: Requires: sentence (x2)',
        });
        controller.unbind();
    });

    it('surfaces collected warnings when a bulk export is cancelled', async () => {
        const { controller, context } = makeController();
        await controller.start();
        emitExported({ diagnostics: [warning] });

        await controller.cancel();

        expect(context.notification).toHaveBeenCalledWith({
            key: 'bulk-export-warnings',
            severity: 'warning',
            text: 'Context: Requires: sentence',
        });
        expect(context.pause).toHaveBeenCalled();
        controller.unbind();
    });

    it('localizes warnings and keeps their original template subject', () => {
        const summary = formatBulkWarningSummary(
            [
                {
                    diagnostic: {
                        field: 'Hint',
                        severity: 'warning',
                        message: 'Annotations are unavailable for "word_gloss"',
                        locKey: 'customField.requiresAnnotationsSettings',
                        subject: 'word_gloss',
                    },
                    count: 2,
                },
            ],
            () => 'Requires annotations. Open annotation settings.'
        );

        expect(summary).toBe('Hint: word_gloss: Requires annotations. Open annotation settings. (x2)');
    });

    it('joins distinct warnings with newlines', () => {
        const summary = formatBulkWarningSummary([
            { diagnostic: { field: 'Hint', severity: 'warning', message: 'First' }, count: 1 },
            { diagnostic: { field: 'Extra', severity: 'warning', message: 'Second' }, count: 2 },
        ]);

        expect(summary).toBe('Hint: First\nExtra: Second (x2)');
    });

    it('caps the formatted warning summary length', () => {
        const summary = formatBulkWarningSummary(
            Array.from({ length: 30 }, (_, index) => ({
                diagnostic: { field: `Field${index}`, severity: 'warning' as const, message: 'x'.repeat(50) },
                count: 1,
            }))
        );

        expect(summary).toBeDefined();
        expect(summary!.length).toBeLessThanOrEqual(maxBulkWarningSummaryLength);
        expect(summary!.endsWith('...')).toBe(true);
    });

    it('caps repeated bulk error notifications through the notification stack', async () => {
        class RecordingView implements NotificationStackView {
            notifications: readonly NotificationViewEntry[] = [];

            setEventHandler(): void {}

            update(notifications: readonly NotificationViewEntry[]): void {
                this.notifications = notifications;
            }

            dispose(): void {}
        }

        const view = new RecordingView();
        const stack = new NotificationStackController(view);
        const { controller, context } = makeController([subtitle(0), subtitle(1), subtitle(2), subtitle(3)]);
        context.notification = vi.fn((input: NotificationInput) => stack.notify(input));
        await controller.start();

        for (let index = 0; index < 4; ++index) {
            emitExported({
                exportError: 'Custom field template error: Context: Unknown function "prompt"',
                diagnostics: [{ field: 'Context', severity: 'error', message: 'Unknown function "prompt"' }],
            });
            await Promise.resolve();
        }

        expect(view.notifications).toHaveLength(3);
        controller.unbind();
    });
});
