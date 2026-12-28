import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultSettings } from '@project/common/settings';
import type { AsbplayerSettings } from '@project/common/settings';
import { MockStorageArea } from '@project/extension/src/services/mock-storage-area';
import { useSettings } from '@project/extension/src/ui/hooks/use-settings';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type MessageListener = (request: { message?: { command?: string } }) => void;

describe('useSettings', () => {
    const originalBrowser = Object.getOwnPropertyDescriptor(globalThis, 'browser');
    let container: HTMLDivElement;
    let root: ReturnType<typeof createRoot>;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        container.remove();
        if (originalBrowser) Object.defineProperty(globalThis, 'browser', originalBrowser);
        else Reflect.deleteProperty(globalThis, 'browser');
    });

    it('keeps settings-updated reloads from undoing in-flight saves and cleans up its listener', async () => {
        const backing = new MockStorageArea();
        await backing.set(defaultSettings);

        const pendingSets: (() => void)[] = [];
        let delayWrites = false;
        const listeners: MessageListener[] = [];
        const dispatchSettingsUpdated = () => {
            for (const listener of [...listeners]) {
                listener({ message: { command: 'settings-updated' } });
            }
        };

        Object.defineProperty(globalThis, 'browser', {
            configurable: true,
            value: {
                storage: {
                    local: {
                        onChanged: backing.onChanged,
                        get: backing.get.bind(backing),
                        remove: backing.remove.bind(backing),
                        clear: backing.clear.bind(backing),
                        set: (items: { [key: string]: any }) => {
                            if (!delayWrites) return backing.set(items);
                            return new Promise<void>((resolve) => {
                                pendingSets.push(() => {
                                    void backing.set(items).then(resolve);
                                });
                            });
                        },
                    },
                },
                runtime: {
                    onMessage: {
                        addListener: (listener: MessageListener) => listeners.push(listener),
                        removeListener: (listener: MessageListener) => {
                            const index = listeners.indexOf(listener);
                            if (index >= 0) listeners.splice(index, 1);
                        },
                    },
                    sendMessage: async () => {
                        // Simulate side-panel / video-tab broadcast echoing back to this page
                        dispatchSettingsUpdated();
                    },
                },
            },
        });

        let updateSettings!: (change: Partial<AsbplayerSettings>) => void;
        function Harness() {
            const { settings, onSettingsChanged } = useSettings();
            updateSettings = onSettingsChanged;
            return <output>{settings?.seekDuration ?? 'loading'}</output>;
        }

        await act(async () => root.render(<Harness />));
        expect(container.textContent).toBe(String(defaultSettings.seekDuration));
        expect(listeners).toHaveLength(1);

        delayWrites = true;
        await act(async () => {
            updateSettings({ seekDuration: 7 });
            updateSettings({ seekDuration: 12 });
        });
        expect(container.textContent).toBe('12');
        expect(pendingSets).toHaveLength(2);

        // First save finishes and echoes settings-updated while the second save is still in flight
        await act(async () => {
            pendingSets.shift()!();
        });
        expect(container.textContent).toBe('12');

        await act(async () => {
            pendingSets.shift()!();
        });
        expect(container.textContent).toBe('12');
        expect((await backing.get('seekDuration')).seekDuration).toBe(12);

        await act(async () => root.unmount());
        expect(listeners).toHaveLength(0);
    });
});
