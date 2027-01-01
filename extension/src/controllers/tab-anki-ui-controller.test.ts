import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TabAnkiUiController as TabAnkiUiControllerType } from '@project/extension/src/controllers/tab-anki-ui-controller';
import type UiFrame from '@project/extension/src/services/ui-frame';
import { ViewportNotificationStack } from '@project/extension/src/services/notification-stack-views';
import { MockStorageArea } from '@project/extension/src/services/mock-storage-area';
import type { SettingsProvider } from '@project/common/settings';

const runtimeListeners = new Set<unknown>();
let TabAnkiUiController: typeof TabAnkiUiControllerType;

const locale = {
    info: {
        exportedCard: 'Exported card: {{result}}',
        updatedCard: 'Updated card: {{result}}',
    },
    customField: {
        requires: 'Requires {{values}}',
    },
};

describe('TabAnkiUiController history export notifications', () => {
    let messageListener: ((message: any) => void) | undefined;
    let viewportNotificationStack: Pick<ViewportNotificationStack, 'notify' | 'notifyAll' | 'dispose'>;
    const originalFetch = globalThis.fetch;

    beforeAll(async () => {
        (globalThis as any).browser = {
            runtime: {
                getURL: (path: string) => `moz-extension://test${path}`,
                sendMessage: async () => undefined,
                onMessage: {
                    addListener: (listener: unknown) => runtimeListeners.add(listener),
                    removeListener: (listener: unknown) => runtimeListeners.delete(listener),
                },
            },
            storage: {
                local: new MockStorageArea(),
                session: new MockStorageArea(),
            },
        };
        ({ TabAnkiUiController } = await import('@project/extension/src/controllers/tab-anki-ui-controller'));
    });

    const settings = {
        getSingle: vi.fn(async (key: string) => (key === 'language' ? 'en' : 'dark')),
        set: vi.fn(async () => undefined),
    } as unknown as SettingsProvider;

    const makeFrame = () => {
        const client = {
            onMessage: vi.fn((listener: (message: any) => void) => {
                messageListener = listener;
            }),
            updateState: vi.fn(),
            sendMessage: vi.fn(),
        };
        return {
            fetchOptions: undefined,
            language: undefined,
            hidden: false,
            bound: true,
            bind: vi.fn(async () => true),
            client: vi.fn(async () => client),
            show: vi.fn(),
            hide: vi.fn(),
            unbind: vi.fn(),
        };
    };

    beforeEach(() => {
        messageListener = undefined;
        viewportNotificationStack = { notify: vi.fn(() => 'key'), notifyAll: vi.fn(() => []), dispose: vi.fn() };
        globalThis.fetch = vi.fn(async () => ({ json: async () => locale }) as Response);
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        document.body.replaceChildren();
        runtimeListeners.clear();
        vi.clearAllMocks();
    });

    const connectController = async (controller: TabAnkiUiControllerType) => {
        await (
            controller as unknown as {
                _client: (language: string, ankiSettings: { ankiConnectUrl: string }) => Promise<unknown>;
            }
        )._client('en', { ankiConnectUrl: 'http://localhost:8765' });
        expect(messageListener).toBeDefined();
        return controller;
    };

    const connect = async () => {
        const frame = makeFrame();
        const controller = new TabAnkiUiController(
            settings,
            viewportNotificationStack as unknown as ViewportNotificationStack,
            frame as unknown as UiFrame
        );
        await connectController(controller);
        return { controller, frame };
    };

    it('forwards non-gui history exports to the shared viewport stack', async () => {
        const { controller } = await connect();
        messageListener!({ command: 'exported', mode: 'export', result: 'Note 1' });
        await vi.waitFor(() => expect(viewportNotificationStack.notifyAll).toHaveBeenCalledTimes(1));

        expect(viewportNotificationStack.notifyAll).toHaveBeenCalledWith([
            {
                severity: 'success',
                locKey: 'info.exportedCard',
                replacements: { result: 'Note 1' },
            },
        ]);
        controller.unbind();
    });

    it('maps update export modes to the updated-card key', async () => {
        const { controller } = await connect();
        messageListener!({ command: 'exported', mode: 'updateSpecific', result: 'Note 2' });
        await vi.waitFor(() => expect(viewportNotificationStack.notifyAll).toHaveBeenCalledTimes(1));

        expect(viewportNotificationStack.notifyAll).toHaveBeenCalledWith([
            {
                severity: 'success',
                locKey: 'info.updatedCard',
                replacements: { result: 'Note 2' },
            },
        ]);
        controller.unbind();
    });

    it('ignores gui exports and export events without a result', async () => {
        const { controller } = await connect();
        messageListener!({ command: 'exported', mode: 'gui', result: 'Note 1' });
        messageListener!({ command: 'exported', mode: 'export', result: undefined });
        await Promise.resolve();
        await Promise.resolve();
        expect(viewportNotificationStack.notifyAll).toHaveBeenCalledTimes(1);
        expect(viewportNotificationStack.notifyAll).toHaveBeenCalledWith([]);
        controller.unbind();
    });

    it('forwards export diagnostics as one warning notification', async () => {
        const { controller } = await connect();
        const diagnostics = [
            { field: 'Hint', severity: 'warning', message: 'Requires: sentence' },
            { field: 'Extra', severity: 'warning', message: 'Template skipped an empty value' },
        ];
        messageListener!({
            command: 'exported',
            mode: 'export',
            result: 'Note 1',
            diagnostics,
        });
        await vi.waitFor(() => expect(viewportNotificationStack.notifyAll).toHaveBeenCalledTimes(1));

        expect(viewportNotificationStack.notifyAll).toHaveBeenCalledWith([
            {
                severity: 'success',
                locKey: 'info.exportedCard',
                replacements: { result: 'Note 1' },
            },
            {
                severity: 'warning',
                text: 'Hint: Requires: sentence\nExtra: Template skipped an empty value',
            },
        ]);
        controller.unbind();
    });

    it('shows warnings even when a non-gui export has no result', async () => {
        const { controller } = await connect();
        messageListener!({
            command: 'exported',
            mode: 'default',
            diagnostics: [{ field: 'Hint', severity: 'warning', message: 'Requires: sentence' }],
        });
        expect(viewportNotificationStack.notifyAll).toHaveBeenCalledWith([
            {
                severity: 'warning',
                text: 'Hint: Requires: sentence',
            },
        ]);
        controller.unbind();
    });

    it('does not forward gui-mode warnings behind the open Anki modal', async () => {
        const { controller } = await connect();
        messageListener!({
            command: 'exported',
            mode: 'gui',
            diagnostics: [{ field: 'Hint', severity: 'warning', message: 'Requires: sentence' }],
        });
        expect(viewportNotificationStack.notifyAll).not.toHaveBeenCalled();
        controller.unbind();
    });

    it('initializes i18n so localized diagnostic warnings render without a video binding', async () => {
        const { controller } = await connect();
        messageListener!({
            command: 'exported',
            mode: 'default',
            diagnostics: [
                {
                    field: 'Hint',
                    severity: 'warning',
                    message: 'Requires: word',
                    locKey: 'customField.requires',
                    locParams: { values: 'word' },
                },
            ],
        });
        expect(viewportNotificationStack.notifyAll).toHaveBeenCalledWith([
            {
                severity: 'warning',
                text: 'Hint: Requires word',
            },
        ]);
        controller.unbind();
    });

    it('skips i18n initialization on updateSettings when the frame is not bound', async () => {
        const frame = makeFrame();
        frame.bound = false;
        const get = vi.fn(async () => ({ language: 'ja', themeType: 'dark' }));
        const unboundSettings = { ...settings, get } as unknown as SettingsProvider;
        const controller = new TabAnkiUiController(
            unboundSettings,
            viewportNotificationStack as unknown as ViewportNotificationStack,
            frame as unknown as UiFrame
        );

        await controller.updateSettings();
        expect(globalThis.fetch).not.toHaveBeenCalled();
    });

    it('unbinds the frame without disposing shared notifications', async () => {
        const { controller: shared, frame: sharedFrame } = await connect();
        shared.unbind();
        expect(sharedFrame.unbind).toHaveBeenCalledTimes(1);
        expect(viewportNotificationStack.dispose).not.toHaveBeenCalled();

        const stack = new ViewportNotificationStack();
        const ownedFrame = makeFrame();
        const controller = await connectController(
            new TabAnkiUiController(settings, stack, ownedFrame as unknown as UiFrame)
        );
        messageListener!({ command: 'exported', mode: 'export', result: 'Note 3' });
        await vi.waitFor(() => expect(document.querySelector('.asbplayer-notification-viewport-frame')).not.toBeNull());
        expect(runtimeListeners.size).toBe(1);

        controller.unbind();
        expect(ownedFrame.unbind).toHaveBeenCalledTimes(1);
        expect(document.querySelector('.asbplayer-notification-viewport-frame')).not.toBeNull();
        expect(runtimeListeners.size).toBe(1);

        stack.dispose();
        expect(document.querySelector('.asbplayer-notification-viewport-frame')).toBeNull();
        expect(runtimeListeners.size).toBe(0);
    });
});
