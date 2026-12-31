import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationStackModel } from '@project/common';
import { request } from '@project/extension/src/services/messaging';
import { useNotificationStackModel } from '@project/extension/src/ui/hooks/use-notification-stack-model';

vi.mock('@project/extension/src/services/messaging', () => ({
    request: vi.fn(),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('useNotificationStackModel', () => {
    let container: HTMLDivElement;
    let root: Root;
    let listeners: ((message: any) => void)[];

    const Harness = () => {
        const { model, isActive } = useNotificationStackModel();
        return (
            <output data-active={String(isActive)}>
                {model === undefined ? '' : JSON.stringify(model.notifications)}
            </output>
        );
    };

    const model = (stackId: string, key: string, text: string): NotificationStackModel => ({
        stackId,
        notifications: [{ key, severity: 'info', text }],
        anchor: 'bottom',
        maxWidth: 500,
    });

    beforeEach(() => {
        listeners = [];
        window.history.replaceState({}, '', '/?stackId=stack-1');
        vi.mocked(request).mockReset();
        vi.stubGlobal('browser', {
            runtime: {
                onMessage: {
                    addListener: (listener: (message: any) => void) => listeners.push(listener),
                    removeListener: (listener: (message: any) => void) => {
                        listeners = listeners.filter((candidate) => candidate !== listener);
                    },
                },
            },
        });
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        window.history.replaceState({}, '', '/');
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it('requests the initial model and receives updates matching the stack id', async () => {
        vi.mocked(request).mockResolvedValueOnce(model('stack-1', 'one', 'First'));
        await act(async () => root.render(<Harness />));
        await vi.waitFor(() => expect(container.textContent).toContain('First'));

        expect(request).toHaveBeenCalledWith({
            sender: 'asbplayer-notification-stack-to-video',
            message: { command: 'request-notification-stack-model', stackId: 'stack-1' },
        });
        expect(container.querySelector('output')?.dataset.active).toBe('true');

        await act(async () => {
            for (const listener of listeners) {
                listener({
                    sender: 'asbplayer-video-to-notification-stack',
                    message: { command: 'update-notification-stack-model', model: model('stack-2', 'other', 'Other') },
                });
            }
        });
        expect(container.textContent).toContain('First');
        expect(container.textContent).not.toContain('Other');

        await act(async () => {
            for (const listener of listeners) {
                listener({
                    sender: 'asbplayer-video-to-notification-stack',
                    message: { command: 'update-notification-stack-model', model: model('stack-1', 'two', 'Second') },
                });
            }
        });
        expect(container.textContent).toContain('Second');
        expect(container.textContent).not.toContain('First');
    });

    it('becomes inactive when the response has a different stack id', async () => {
        vi.mocked(request).mockResolvedValueOnce(model('stack-other', 'one', 'Wrong'));
        await act(async () => root.render(<Harness />));
        await vi.waitFor(() => expect(container.querySelector('output')?.dataset.active).toBe('false'));
        expect(container.textContent).toBe('');
    });

    it('unregisters its runtime listener on unmount', async () => {
        vi.mocked(request).mockResolvedValueOnce(model('stack-1', 'one', 'First'));
        await act(async () => root.render(<Harness />));
        await vi.waitFor(() => expect(listeners).toHaveLength(1));
        act(() => root.unmount());
        expect(listeners).toHaveLength(0);
    });

    it('retries when the initial model request resolves undefined', async () => {
        vi.useFakeTimers();
        try {
            vi.mocked(request)
                .mockResolvedValueOnce(undefined)
                .mockResolvedValueOnce(model('stack-1', 'one', 'First'));
            await act(async () => root.render(<Harness />));
            await act(async () => {
                await vi.advanceTimersByTimeAsync(1000);
            });
            await vi.waitFor(() => expect(container.textContent).toContain('First'));
            expect(request).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not let a slow initial reply overwrite a published update', async () => {
        let resolveInitial!: (model: NotificationStackModel) => void;
        vi.mocked(request).mockReturnValueOnce(
            new Promise<NotificationStackModel>((resolve) => {
                resolveInitial = resolve;
            })
        );
        await act(async () => root.render(<Harness />));

        await act(async () => {
            for (const listener of listeners) {
                listener({
                    sender: 'asbplayer-video-to-notification-stack',
                    message: {
                        command: 'update-notification-stack-model',
                        model: model('stack-1', 'two', 'Second'),
                    },
                });
            }
        });
        expect(container.textContent).toContain('Second');

        await act(async () => {
            resolveInitial(model('stack-1', 'one', 'First'));
            await Promise.resolve();
        });
        expect(container.textContent).toContain('Second');
        expect(container.textContent).not.toContain('First');
    });

    it('does not schedule a retry after unmount when an in-flight request rejects', async () => {
        vi.useFakeTimers();
        try {
            let rejectInitial!: (error: Error) => void;
            vi.mocked(request).mockReturnValueOnce(
                new Promise<NotificationStackModel>((_resolve, reject) => {
                    rejectInitial = reject;
                })
            );
            await act(async () => root.render(<Harness />));
            act(() => root.unmount());

            await act(async () => {
                rejectInitial(new Error('disconnected'));
                await Promise.resolve();
                await vi.advanceTimersByTimeAsync(2000);
            });
            expect(request).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });
});
