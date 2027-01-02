import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { NotificationStackModel } from '@project/common';
import { errorReply } from '@project/extension/src/services/messaging';
import { useNotificationStackModel } from '@project/extension/src/ui/hooks/use-notification-stack-model';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('useNotificationStackModel', () => {
    let container: HTMLDivElement;
    let root: Root;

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

    const mockModelRequests = (handler: (request: any, sendResponse: (response?: any) => void) => boolean | void) => {
        const listener = (message: any, _sender: any, sendResponse: (response?: any) => void) => {
            if (
                message?.sender === 'asbplayer-notification-stack-to-video' &&
                message?.message?.command === 'request-notification-stack-model'
            ) {
                return handler(message, sendResponse);
            }
        };
        fakeBrowser.runtime.onMessage.addListener(listener);
        return () => fakeBrowser.runtime.onMessage.removeListener(listener);
    };

    const publishUpdate = (nextModel: NotificationStackModel) =>
        fakeBrowser.runtime.sendMessage({
            sender: 'asbplayer-video-to-notification-stack',
            message: { command: 'update-notification-stack-model', model: nextModel },
        });

    beforeEach(() => {
        fakeBrowser.reset();
        vi.stubGlobal('browser', fakeBrowser);
        window.history.replaceState({}, '', '/?stackId=stack-1');
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        window.history.replaceState({}, '', '/');
        fakeBrowser.reset();
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it('requests the initial model and receives updates matching the stack id', async () => {
        const receivedRequests: any[] = [];
        mockModelRequests((request, sendResponse) => {
            receivedRequests.push(request);
            sendResponse(model('stack-1', 'one', 'First'));
            return true;
        });

        await act(async () => root.render(<Harness />));
        await vi.waitFor(() => expect(container.textContent).toContain('First'));

        expect(receivedRequests).toEqual([
            {
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'request-notification-stack-model', stackId: 'stack-1' },
            },
        ]);
        expect(container.querySelector('output')?.dataset.active).toBe('true');

        await act(async () => {
            await publishUpdate(model('stack-2', 'other', 'Other'));
        });
        expect(container.textContent).toContain('First');
        expect(container.textContent).not.toContain('Other');

        await act(async () => {
            await publishUpdate(model('stack-1', 'two', 'Second'));
        });
        expect(container.textContent).toContain('Second');
        expect(container.textContent).not.toContain('First');
    });

    it('becomes inactive when the response has a different stack id', async () => {
        mockModelRequests((_request, sendResponse) => {
            sendResponse(model('stack-other', 'one', 'Wrong'));
            return true;
        });
        await act(async () => root.render(<Harness />));
        await vi.waitFor(() => expect(container.querySelector('output')?.dataset.active).toBe('false'));
        expect(container.textContent).toBe('');
    });

    it('unregisters its runtime listener on unmount', async () => {
        const removeResponder = mockModelRequests((_request, sendResponse) => {
            sendResponse(model('stack-1', 'one', 'First'));
            return true;
        });
        await act(async () => root.render(<Harness />));
        await vi.waitFor(() => expect(container.textContent).toContain('First'));

        removeResponder();
        expect(fakeBrowser.runtime.onMessage.hasListeners()).toBe(true);

        act(() => root.unmount());
        expect(fakeBrowser.runtime.onMessage.hasListeners()).toBe(false);
    });

    it('retries when the initial model request resolves undefined', async () => {
        vi.useFakeTimers();
        try {
            let attempts = 0;
            mockModelRequests((_request, sendResponse) => {
                attempts += 1;
                sendResponse(attempts === 1 ? undefined : model('stack-1', 'one', 'First'));
                return true;
            });
            await act(async () => root.render(<Harness />));
            await act(async () => {
                await vi.advanceTimersByTimeAsync(1000);
            });
            await vi.waitFor(() => expect(container.textContent).toContain('First'));
            expect(attempts).toBe(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not let a slow initial reply overwrite a published update', async () => {
        let resolveInitial!: (model: NotificationStackModel) => void;
        mockModelRequests((_request, sendResponse) => {
            resolveInitial = sendResponse;
            return true;
        });
        await act(async () => root.render(<Harness />));

        await act(async () => {
            await publishUpdate(model('stack-1', 'two', 'Second'));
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
            let attempts = 0;
            let replyInitial!: (response: unknown) => void;
            mockModelRequests((_request, sendResponse) => {
                attempts += 1;
                replyInitial = sendResponse;
                return true;
            });
            await act(async () => root.render(<Harness />));
            act(() => root.unmount());

            await act(async () => {
                replyInitial(errorReply(new Error('disconnected')));
                await Promise.resolve();
                await vi.advanceTimersByTimeAsync(2000);
            });
            expect(attempts).toBe(1);
        } finally {
            vi.useRealTimers();
        }
    });
});
