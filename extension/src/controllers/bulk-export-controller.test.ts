import type { TFunction } from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type Binding from '@project/extension/src/services/binding';
import BulkExportController, {
    formatBulkWarningSummary,
    maxBulkWarningSummaryLength,
} from '@project/extension/src/controllers/bulk-export-controller';
import type { NotificationStackEntry } from '@project/common';
import { NotificationStackController } from '@project/extension/src/services/notification-stack-controller';
import type {
    NotificationStackView,
    NotificationInput,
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
            (() => 'Requires annotations. Open annotation settings.') as unknown as TFunction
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

    it('ignores stale copy rejections after a new bulk export starts', async () => {
        const { controller, context } = makeController([subtitle(0), subtitle(1)]);
        let rejectFirst!: (error: Error) => void;
        context.copySubtitleForBulk = vi
            .fn()
            .mockImplementationOnce(
                () =>
                    new Promise<void>((_resolve, reject) => {
                        rejectFirst = reject;
                    })
            )
            .mockResolvedValue(undefined);
        await controller.start();
        await controller.cancel();
        await controller.start();

        rejectFirst(new Error('stale copy failure'));
        await Promise.resolve();
        await Promise.resolve();

        expect(context.copySubtitleForBulk).toHaveBeenCalledTimes(2);
        expect(context.notification).not.toHaveBeenCalledWith(expect.objectContaining({ key: 'bulk-export-error' }));
        controller.unbind();
    });

    it('notifies on any bulk export error, even without error diagnostics', async () => {
        const { controller, context } = makeController();
        await controller.start();

        emitExported({ exportError: { kind: 'text', message: 'Could not connect to AnkiConnect' } });

        expect(context.notification).toHaveBeenCalledWith({
            key: 'bulk-export-error',
            severity: 'error',
            locKey: 'info.error',
            replacements: { message: 'Could not connect to AnkiConnect' },
        });
        controller.unbind();
    });

    it('uses structured localization for bulk export errors when available', async () => {
        const { controller, context } = makeController();
        await controller.start();

        emitExported({
            exportError: {
                kind: 'localized',
                locKey: 'info.error',
                locParams: { message: 'Context: Unknown function "prompt"' },
            },
        });

        expect(context.notification).toHaveBeenCalledWith({
            key: 'bulk-export-error',
            severity: 'error',
            locKey: 'info.error',
            replacements: { message: 'Context: Unknown function "prompt"' },
        });
        controller.unbind();
    });

    it('does not stall when copying a bulk subtitle fails', async () => {
        const { controller, context } = makeController([subtitle(0), subtitle(1)]);
        context.copySubtitleForBulk = vi
            .fn()
            .mockRejectedValueOnce(new Error('copy failed'))
            .mockResolvedValue(undefined);
        await controller.start();

        await vi.waitFor(() => expect(context.copySubtitleForBulk).toHaveBeenCalledTimes(2));
        expect(context.notification).toHaveBeenCalledWith({
            key: 'bulk-export-error',
            severity: 'error',
            locKey: 'info.error',
            replacements: { message: 'copy failed' },
        });
        controller.unbind();
    });

    it('coalesces repeated bulk error notifications through the notification stack', async () => {
        class RecordingView implements NotificationStackView {
            notifications: readonly NotificationStackEntry[] = [];

            setEventHandler(): void {}

            update(notifications: readonly NotificationStackEntry[]): void {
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
                exportError: {
                    kind: 'diagnostics',
                    locKey: 'info.error',
                    diagnostics: [{ field: 'Context', severity: 'error', message: 'Unknown function "prompt"' }],
                    message: 'Context: Unknown function "prompt"',
                },
            });
            await Promise.resolve();
        }

        expect(view.notifications).toHaveLength(1);
        expect(view.notifications[0]).toMatchObject({
            key: 'bulk-export-error',
            severity: 'error',
            locKey: 'info.error',
            replacements: { message: 'Context: Unknown function "prompt"' },
        });
        controller.unbind();
    });

    it('omits warnings from failed bulk exports', async () => {
        const { controller, context } = makeController();
        await controller.start();

        emitExported({
            exportError: {
                kind: 'diagnostics',
                locKey: 'info.error',
                diagnostics: [{ field: 'Hint', severity: 'error', message: 'Bad template' }],
                message: 'Hint: Bad template',
            },
            diagnostics: [warning],
        });
        await controller.cancel();

        expect(context.notification).toHaveBeenCalledWith({
            key: 'bulk-export-error',
            severity: 'error',
            locKey: 'info.error',
            replacements: { message: 'Hint: Bad template' },
        });
        expect(context.notification).not.toHaveBeenCalledWith(expect.objectContaining({ key: 'bulk-export-warnings' }));
        controller.unbind();
    });

    it('reports 1-based bulk export progress through the final card', async () => {
        const { controller, context } = makeController([subtitle(0), subtitle(1)]);
        await controller.start();

        emitExported({});
        emitExported({});

        expect(context.notification).toHaveBeenNthCalledWith(1, {
            key: 'bulk-export-progress',
            locKey: 'info.exportedCard',
            replacements: { result: '1/2' },
        });
        expect(context.notification).toHaveBeenNthCalledWith(2, {
            key: 'bulk-export-progress',
            locKey: 'info.exportedCard',
            replacements: { result: '2/2' },
        });
        controller.unbind();
    });

    it('aborts an active bulk export on unbind so late copy rejections do not advance the queue', async () => {
        let rejectCopy!: (error: Error) => void;
        const { controller, context } = makeController([subtitle(0), subtitle(1)]);
        context.copySubtitleForBulk.mockImplementationOnce(
            () =>
                new Promise<undefined>((_resolve, reject) => {
                    rejectCopy = reject;
                })
        );

        await controller.start();
        expect(context.copySubtitleForBulk).toHaveBeenCalledTimes(1);

        controller.unbind();
        rejectCopy(new Error('video detached'));
        await Promise.resolve();
        await Promise.resolve();

        expect(context.copySubtitleForBulk).toHaveBeenCalledTimes(1);
        expect(context.notification).not.toHaveBeenCalled();
    });
});
