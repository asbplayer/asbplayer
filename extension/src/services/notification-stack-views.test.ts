import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationStackEvent } from '@project/common';
import { CachingElementOverlay, OffsetAnchor } from '@project/extension/src/services/element-overlay';
import {
    BindingNotificationStackView,
    ViewportNotificationStackView,
} from '@project/extension/src/services/notification-stack-views';
import { send } from '@project/extension/src/services/messaging';

vi.mock('@project/extension/src/services/messaging', () => ({
    send: vi.fn(),
}));

describe('notification stack iframe views', () => {
    let fullscreenElement: Element | null;
    let messageListeners: ((request: any, sender: any, sendResponse: (response?: any) => void) => unknown)[];

    beforeEach(() => {
        fullscreenElement = null;
        messageListeners = [];
        vi.mocked(send).mockClear();
        Object.defineProperty(document, 'fullscreenElement', {
            configurable: true,
            get: () => fullscreenElement,
        });
        vi.stubGlobal('browser', {
            runtime: {
                getURL: (path: string) => `moz-extension://test${path}`,
                onMessage: {
                    addListener: (
                        listener: (request: any, sender: any, sendResponse: (response?: any) => void) => unknown
                    ) => {
                        messageListeners.push(listener);
                    },
                    removeListener: (
                        listener: (request: any, sender: any, sendResponse: (response?: any) => void) => unknown
                    ) => {
                        messageListeners = messageListeners.filter((candidate) => candidate !== listener);
                    },
                },
            },
        });
    });

    afterEach(() => {
        document.body.replaceChildren();
        delete (document as unknown as { fullscreenElement?: Element | null }).fullscreenElement;
        delete (document as unknown as { elementFromPoint?: typeof document.elementFromPoint }).elementFromPoint;
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const dispatch = (request: any): { response?: any; handled?: unknown } => {
        let response: any;
        let handled: unknown;
        for (const listener of [...messageListeners]) {
            const result = listener(request, {}, (value?: any) => {
                response = value;
            });
            if (result !== undefined && result !== false) handled = result;
        }
        return { response, handled };
    };

    const stackIdFrom = (iframe: HTMLIFrameElement | null | undefined): string => {
        const url = new URL(iframe?.src ?? '');
        return url.searchParams.get('stackId') ?? '';
    };

    const videoWithRect = (width = 500, height = 300) => {
        const video = document.createElement('video');
        video.getBoundingClientRect = () => ({ left: 10, top: 20, width, height }) as DOMRect;
        document.body.appendChild(video);
        return video;
    };

    const overlayFor = (video: HTMLVideoElement) =>
        new CachingElementOverlay({
            targetElement: video,
            nonFullscreenContainerClassName: 'non-fullscreen-container asbplayer-notification-container-bottom',
            nonFullscreenContentClassName: 'asbplayer-notification',
            fullscreenContainerClassName: 'fullscreen-container asbplayer-notification-container-bottom',
            fullscreenContentClassName: 'asbplayer-notification',
            offsetAnchor: OffsetAnchor.bottom,
            contentWidth: -1,
            onMouseOver: () => {},
            onMouseOut: () => {},
        });

    it('uses runtime messaging for binding stack model, events, resize, and fullscreen rehydration', () => {
        const video = videoWithRect();
        const overlay = overlayFor(video);
        const onEvent = vi.fn<(event: NotificationStackEvent) => void>();
        const view = new BindingNotificationStackView(overlay, video);
        view.setEventHandler(onEvent);
        const refresh = vi.spyOn(overlay, 'refresh');

        try {
            view.update([{ key: 'one', severity: 'info', text: 'First' }]);

            const iframe = document.querySelector<HTMLIFrameElement>(
                '.non-fullscreen-container .asbplayer-notification-frame'
            );
            expect(iframe).not.toBeNull();
            expect(iframe?.src).toContain('/notification-stack-ui.html');
            const stackId = stackIdFrom(iframe);
            expect(stackId).not.toBe('');
            expect(iframe?.style.opacity).toBe('0');
            expect(vi.mocked(send)).not.toHaveBeenCalled();

            const request = {
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'request-notification-stack-model', stackId },
            };
            const initial = dispatch(request);
            expect(initial.handled).toBe(true);
            expect(initial.response).toEqual({
                stackId,
                notifications: [
                    { key: 'one', severity: 'info', text: 'First', updateAlert: undefined, action: undefined },
                ],
                anchor: 'bottom',
                maxWidth: 500,
            });

            view.update([
                { key: 'two', severity: 'warning', text: 'Second' },
                { key: 'one', severity: 'info', text: 'First' },
            ]);
            expect(vi.mocked(send)).toHaveBeenLastCalledWith({
                sender: 'asbplayer-notification-stack-host',
                message: {
                    command: 'update-notification-stack-model',
                    model: expect.objectContaining({
                        stackId,
                        notifications: expect.arrayContaining([
                            expect.objectContaining({ key: 'two', severity: 'warning', text: 'Second' }),
                        ]),
                        anchor: 'bottom',
                        maxWidth: 500,
                    }),
                },
            });

            dispatch({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 300, height: 80 },
            });
            expect(iframe?.style.width).toBe('300px');
            expect(iframe?.style.height).toBe('80px');
            expect(iframe?.style.opacity).toBe('1');
            expect(refresh).toHaveBeenCalled();

            dispatch({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId: 'other', width: 999, height: 999 },
            });
            expect(iframe?.style.width).toBe('300px');

            dispatch({
                sender: 'asbplayer-notification-stack-to-video',
                message: {
                    command: 'notification-stack-event',
                    stackId,
                    event: { type: 'action', key: 'two' },
                },
            });
            expect(onEvent).toHaveBeenCalledWith({ type: 'action', key: 'two' });

            const fullscreenHost = document.createElement('div');
            document.body.appendChild(fullscreenHost);
            fullscreenHost.appendChild(video);
            document.elementFromPoint = () => null;
            fullscreenElement = fullscreenHost;
            document.dispatchEvent(new Event('fullscreenchange'));

            expect(fullscreenHost.querySelector('.fullscreen-container .asbplayer-notification-frame')).toBe(iframe);

            const hydrated = dispatch(request);
            expect(hydrated.response).toMatchObject({
                stackId,
                notifications: [expect.objectContaining({ key: 'two' }), expect.objectContaining({ key: 'one' })],
                anchor: 'bottom',
                maxWidth: 500,
            });

            const onReconnect = vi.fn();
            view.setReconnectHandler(onReconnect);

            view.update([]);
            expect(overlay.containerElement).toBeUndefined();
            expect(iframe?.style.opacity).toBe('0');
            expect(vi.mocked(send)).toHaveBeenLastCalledWith({
                sender: 'asbplayer-notification-stack-host',
                message: {
                    command: 'update-notification-stack-model',
                    model: expect.objectContaining({ stackId, notifications: [] }),
                },
            });

            vi.mocked(send).mockClear();
            onEvent.mockClear();
            view.update([{ key: 'three', severity: 'error', text: 'Third' }]);
            expect(document.querySelector('.asbplayer-notification-frame')).toBe(iframe);
            expect(iframe?.style.opacity).toBe('0');
            expect(vi.mocked(send)).not.toHaveBeenCalled();

            // Stale messages from a previous iframe load before rehydration are ignored.
            dispatch({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 280, height: 60 },
            });
            dispatch({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-event', stackId, event: { type: 'dismiss', key: 'three' } },
            });
            expect(iframe?.style.opacity).toBe('0');
            expect(onEvent).not.toHaveBeenCalled();

            const rehydrated = dispatch(request);
            expect(onReconnect).toHaveBeenCalledTimes(1);
            expect(rehydrated.response).toMatchObject({
                stackId,
                notifications: [expect.objectContaining({ key: 'three', severity: 'error' })],
            });

            dispatch({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 280, height: 60 },
            });
            expect(iframe?.style.opacity).toBe('1');

            view.setSuppressed(true);
            expect(overlay.containerElement).toBeUndefined();
            expect(iframe?.style.opacity).toBe('0');
            view.update([{ key: 'four', severity: 'warning', text: 'Fourth' }]);
            expect(overlay.containerElement).toBeUndefined();
            view.setSuppressed(false);
            expect(overlay.containerElement).toBeDefined();
            expect(document.querySelector('.asbplayer-notification-frame')).toBe(iframe);
            expect(iframe?.style.opacity).toBe('0');
        } finally {
            view.dispose();
            overlay.dispose();
        }

        expect(messageListeners).toHaveLength(0);
    });

    it('positions the shared viewport stack iframe and uses runtime messaging with tight sizing', () => {
        const onEvent = vi.fn<(event: NotificationStackEvent) => void>();
        const view = new ViewportNotificationStackView();
        view.setEventHandler(onEvent);

        try {
            view.update([{ key: 'tab:1', severity: 'info', text: 'Exported' }]);
            const iframe = document.querySelector<HTMLIFrameElement>('.asbplayer-notification-viewport-frame');
            expect(iframe).not.toBeNull();
            expect(iframe?.parentElement).toBe(document.body);
            expect(iframe?.src).toContain('/notification-stack-ui.html');
            const stackId = stackIdFrom(iframe);
            expect(stackId).not.toBe('');
            expect(iframe?.style.opacity).toBe('0');

            const request = {
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'request-notification-stack-model', stackId },
            };
            const initial = dispatch(request);
            expect(initial.handled).toBe(true);
            expect(initial.response).toMatchObject({
                stackId,
                notifications: [{ key: 'tab:1', severity: 'info', text: 'Exported' }],
                anchor: 'bottom',
                maxWidth: 672,
            });

            dispatch({
                sender: 'asbplayer-notification-stack-to-video',
                message: { command: 'notification-stack-resize', stackId, width: 220, height: 48 },
            });
            expect(iframe?.style.width).toBe('220px');
            expect(iframe?.style.height).toBe('48px');
            expect(iframe?.style.opacity).toBe('1');

            view.update([{ key: 'tab:2', severity: 'warning', text: 'Updated' }]);
            expect(vi.mocked(send)).toHaveBeenLastCalledWith({
                sender: 'asbplayer-notification-stack-host',
                message: {
                    command: 'update-notification-stack-model',
                    model: expect.objectContaining({
                        stackId,
                        notifications: [expect.objectContaining({ key: 'tab:2', severity: 'warning' })],
                        anchor: 'bottom',
                    }),
                },
            });

            dispatch({
                sender: 'asbplayer-notification-stack-to-video',
                message: {
                    command: 'notification-stack-event',
                    stackId,
                    event: { type: 'hover-enter', key: 'tab:2' },
                },
            });
            expect(onEvent).toHaveBeenCalledWith({ type: 'hover-enter', key: 'tab:2' });

            const fullscreenHost = document.createElement('div');
            document.body.appendChild(fullscreenHost);
            fullscreenElement = fullscreenHost;
            document.dispatchEvent(new Event('fullscreenchange'));
            expect(iframe?.parentElement).toBe(fullscreenHost);

            view.update([{ key: 'tab:3', severity: 'info', text: 'Exported' }]);
            expect(iframe?.classList.contains('asbplayer-hide')).toBe(false);

            view.update([]);
            expect(iframe?.classList.contains('asbplayer-hide')).toBe(true);
            expect(vi.mocked(send)).toHaveBeenLastCalledWith({
                sender: 'asbplayer-notification-stack-host',
                message: {
                    command: 'update-notification-stack-model',
                    model: expect.objectContaining({ stackId, notifications: [] }),
                },
            });

            // Fullscreen changes while hidden should not reparent the iframe until a notification appears.
            fullscreenElement = null;
            document.dispatchEvent(new Event('fullscreenchange'));
            expect(iframe?.parentElement).toBe(fullscreenHost);

            view.update([{ key: 'tab:4', severity: 'info', text: 'Exported' }]);
            expect(iframe?.classList.contains('asbplayer-hide')).toBe(false);
            expect(iframe?.parentElement).toBe(document.body);
        } finally {
            view.dispose();
        }

        expect(document.querySelector('.asbplayer-notification-viewport-frame')).toBeNull();
        expect(messageListeners).toHaveLength(0);
    });
});
