import React, { act, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayMode } from '@project/common';
import { DefaultKeyBinder } from '@project/common/key-binder';
import { defaultSettings, SettingsLoader, SettingsProvider } from '@project/common/settings';
import type { AsbplayerSettings } from '@project/common/settings';
import { useRecipeKeyBindings } from '@project/common/ui/hooks/use-recipe-key-bindings';
import { MockStorageArea } from '@project/extension/src/services/mock-storage-area';
import { ExtensionSettingsStorage } from '@project/extension/src/services/extension-settings-storage';
import { useSettingsUpdates } from '@project/extension/src/ui/hooks/use-settings-updates';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('extension recipe settings updates', () => {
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

    it('cycles using the updated local selection and broadcasts after each selection is stored', async () => {
        const provider = new SettingsProvider(new ExtensionSettingsStorage(new MockStorageArea()));
        const initial: AsbplayerSettings = {
            ...defaultSettings,
            recipes: [
                { name: 'Reading', playbackModes: [PlayMode.autoPause], settings: { playbackRate: 0.8 } },
                { name: 'Listening', playbackModes: [PlayMode.repeat], settings: { playbackRate: 1.2 } },
            ],
        };
        await provider.set(initial);
        const publishedSelections: (number | null)[] = [];
        const commands: unknown[] = [];
        Object.defineProperty(globalThis, 'browser', {
            configurable: true,
            value: {
                runtime: {
                    sendMessage: async (command: unknown) => {
                        commands.push(command);
                        publishedSelections.push(await provider.getSingle('activeRecipeId'));
                    },
                },
            },
        });
        const keyBinder = new DefaultKeyBinder({
            ...defaultSettings.keyBindSet,
            cycleRecipesForward: { keys: 'f' },
        });
        const subtitles = [{ text: 'subtitle', start: 0, end: 1000, originalStart: 0, originalEnd: 1000, track: 0 }];
        function Player() {
            const [settings, setSettings] = useState<AsbplayerSettings | undefined>(initial);
            const loader = useMemo(() => new SettingsLoader(provider, setSettings, vi.fn()), []);
            const onSettingsChanged = useSettingsUpdates(loader, setSettings);
            useRecipeKeyBindings(keyBinder, settings!, onSettingsChanged, false, subtitles);
            return <output>{settings!.activeRecipeId ?? 'disabled'}</output>;
        }
        await act(async () => root.render(<Player />));
        for (const selected of ['0', '1', 'disabled']) {
            await act(async () => {
                for (const type of ['keydown', 'keyup']) {
                    const event = new KeyboardEvent(type, { key: 'f', bubbles: true, cancelable: true });
                    Object.defineProperty(event, 'keyCode', { value: 70 });
                    document.dispatchEvent(event);
                }
            });
            expect(container.textContent).toBe(selected);
        }
        expect(publishedSelections).toEqual([0, 1, null]);
        expect(commands).toEqual(
            Array.from({ length: 3 }, () => ({
                sender: 'asbplayer-settings',
                message: { command: 'settings-updated' },
            }))
        );
        expect((await provider.getAll()).recipes).toEqual(initial.recipes);
    });

    it('keeps rapid recipe cycling from reverting when settings-updated reloads overlap saves', async () => {
        const backing = new MockStorageArea();
        const pendingSets: (() => void)[] = [];
        let delayWrites = false;
        const storage = {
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
        };
        const provider = new SettingsProvider(new ExtensionSettingsStorage(storage));
        const initial: AsbplayerSettings = {
            ...defaultSettings,
            recipes: [
                { name: 'Reading', playbackModes: [PlayMode.autoPause], settings: { playbackRate: 0.8 } },
                { name: 'Listening', playbackModes: [PlayMode.repeat], settings: { playbackRate: 1.2 } },
            ],
        };
        await provider.set(initial);
        delayWrites = true;

        let activeLoader!: SettingsLoader;
        Object.defineProperty(globalThis, 'browser', {
            configurable: true,
            value: {
                runtime: {
                    sendMessage: async () => {
                        activeLoader.load();
                    },
                },
            },
        });
        const keyBinder = new DefaultKeyBinder({
            ...defaultSettings.keyBindSet,
            cycleRecipesForward: { keys: 'f' },
        });
        const subtitles = [{ text: 'subtitle', start: 0, end: 1000, originalStart: 0, originalEnd: 1000, track: 0 }];
        function Player() {
            const [settings, setSettings] = useState<AsbplayerSettings | undefined>(initial);
            const loader = useMemo(() => new SettingsLoader(provider, setSettings, vi.fn()), []);
            activeLoader = loader;
            const onSettingsChanged = useSettingsUpdates(loader, setSettings);
            useRecipeKeyBindings(keyBinder, settings!, onSettingsChanged, false, subtitles);
            return <output>{settings!.activeRecipeId ?? 'disabled'}</output>;
        }
        await act(async () => root.render(<Player />));

        const pressCycle = async () => {
            await act(async () => {
                for (const type of ['keydown', 'keyup']) {
                    const event = new KeyboardEvent(type, { key: 'f', bubbles: true, cancelable: true });
                    Object.defineProperty(event, 'keyCode', { value: 70 });
                    document.dispatchEvent(event);
                }
            });
        };

        await pressCycle();
        expect(container.textContent).toBe('0');
        await pressCycle();
        expect(container.textContent).toBe('1');
        expect(pendingSets).toHaveLength(2);

        // First save finishes and echoes settings-updated while the second save is still in flight
        await act(async () => {
            pendingSets.shift()!();
        });
        expect(container.textContent).toBe('1');

        await act(async () => {
            pendingSets.shift()!();
        });
        expect(container.textContent).toBe('1');
        expect(await provider.getSingle('activeRecipeId')).toBe(1);
    });
});
