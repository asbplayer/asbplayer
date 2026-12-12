import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StreamingVideoSettingsTab from '@project/common/ui/components/StreamingVideoSettingsTab';
import type { PageConfigMap } from '@project/common/ui/components/SettingsForm';
import type { GlobalStateProvider } from '@project/common/global-state';
import { InMemoryGlobalStateProvider } from '@project/common/global-state/global-state-test-utils';
import { defaultSettings } from '@project/common/settings';
import type { AsbplayerSettings, PageSettings } from '@project/common/settings';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (locKey: string, params?: Record<string, string>) =>
            params ? `${locKey}:${JSON.stringify(params)}` : locKey,
    }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const theme = createTheme();

const makePageConfigs = (): PageConfigMap => {
    const entries = (Object.keys(defaultSettings.streamingPages) as (keyof PageSettings)[]).map((key) => [
        key,
        {
            hostRegex:
                key === 'netflix'
                    ? 'www\\.netflix\\.com'
                    : key === 'twitch'
                      ? 'www\\.twitch\\.tv'
                      : key === 'archive'
                        ? 'archive\\.org'
                        : `${key}\\.example`,
            faviconUrl: `/page-favicons/${key}.ico`,
        },
    ]);
    return Object.fromEntries(entries) as PageConfigMap;
};

// Each test renders the whole streaming settings tab, which takes up to ~4 s in jsdom while the suite runs in parallel.
describe('StreamingVideoSettingsTab All Other Sites', { timeout: 15_000 }, () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    const flush = async () => {
        // Writes are queued and each one reads before writing, so let every pending microtask run
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
    };

    const setInputValue = (input: HTMLInputElement, value: string) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    const blurInput = (input: HTMLInputElement) => {
        act(() => {
            input.focus();
            input.blur();
        });
    };

    const renderTab = async (
        globalStateProvider: GlobalStateProvider,
        settings: Partial<AsbplayerSettings> = {},
        extensionSupportsExtendedPageSettings = true
    ) => {
        act(() => {
            root.render(
                <ThemeProvider theme={theme}>
                    <StreamingVideoSettingsTab
                        settings={{ ...defaultSettings, ...settings }}
                        onSettingChanged={async () => {}}
                        onSettingsChanged={() => {}}
                        extensionSupportsPageSettings
                        extensionSupportsExtendedPageSettings={extensionSupportsExtendedPageSettings}
                        pageConfigs={makePageConfigs()}
                        globalStateProvider={globalStateProvider}
                    />
                </ThemeProvider>
            );
        });
        await flush();
    };

    const openAllOtherSitesDialog = async () => {
        const rows = Array.from(container.querySelectorAll('tbody tr'));
        const lastRow = rows[rows.length - 1] as HTMLElement;
        expect(lastRow.textContent).toContain('extension.settings.pages.allOtherSites');
        act(() => lastRow.click());
        await flush();
    };

    const hostInput = () => document.querySelector<HTMLInputElement>('input[placeholder="example.com"]')!;

    const addButton = () => document.querySelector('[data-testid="AddIcon"]')!.closest('button')!;

    const switchByLabel = (labelText: string) => {
        const label = Array.from(document.querySelectorAll<HTMLLabelElement>('label')).find((l) =>
            l.textContent?.includes(labelText)
        );
        return label?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    };

    const textInputByLabel = (labelText: string) => {
        const control = Array.from(document.querySelectorAll('.MuiFormControl-root')).find((el) =>
            Array.from(el.querySelectorAll('label')).some((l) => l.textContent === labelText)
        );
        return control?.querySelector<HTMLInputElement>('input');
    };

    it('defaults new sites to base, commits text fields on blur, hides sync fields when off, and shows refresh alert', async () => {
        const provider = new InMemoryGlobalStateProvider();
        await renderTab(provider);
        await openAllOtherSitesDialog();

        act(() => setInputValue(hostInput(), 'Example.TV:8080'));
        act(() => addButton().click());
        await flush();

        expect(provider.state.genericSubtitleParser.pages['example.tv:8080']).toEqual({ parse: 'base' });
        expect(document.body.textContent).toContain('info.refreshForChangesToTakeEffect');

        // Text field edits should not persist until blur, and invalid values revert on blur.
        const pathInput = textInputByLabel('extension.settings.pages.syncAllowedAtPath')!;
        act(() => setInputValue(pathInput, '[unclosed'));
        expect(provider.state.genericSubtitleParser.pages['example.tv:8080'].syncAllowedAtPath).toBeUndefined();
        blurInput(pathInput);
        await flush();
        expect(pathInput.value).toBe('');
        expect(provider.state.genericSubtitleParser.pages['example.tv:8080'].syncAllowedAtPath).toBeUndefined();

        act(() => setInputValue(pathInput, '^/watch/'));
        expect(provider.state.genericSubtitleParser.pages['example.tv:8080'].syncAllowedAtPath).toBeUndefined();
        blurInput(pathInput);
        await flush();
        expect(provider.state.genericSubtitleParser.pages['example.tv:8080'].syncAllowedAtPath).toBe('^/watch/');

        const ignoreSelectorInput = textInputByLabel('extension.settings.pages.ignoreVideoElementsSelector')!;
        act(() => setInputValue(ignoreSelectorInput, 'video[=invalid]'));
        blurInput(ignoreSelectorInput);
        await flush();
        expect(ignoreSelectorInput.value).toBe('');
        expect(
            provider.state.genericSubtitleParser.pages['example.tv:8080'].ignoreVideoElementsSelector
        ).toBeUndefined();

        act(() => setInputValue(ignoreSelectorInput, 'video.preview'));
        blurInput(ignoreSelectorInput);
        await flush();
        expect(provider.state.genericSubtitleParser.pages['example.tv:8080'].ignoreVideoElementsSelector).toBe(
            'video.preview'
        );

        // Turning generic subtitle detection off hides subtitle-sync fields while keeping video-detection fields.
        act(() => switchByLabel('extension.videoDataSync.genericPage')!.click());
        await flush();
        expect(provider.state.genericSubtitleParser.pages['example.tv:8080'].parse).toBe('off');
        expect(textInputByLabel('extension.settings.pages.syncAllowedAtPath')).toBeUndefined();
        expect(switchByLabel('extension.settings.pages.autoSyncEnabled')).toBeUndefined();
        expect(switchByLabel('extension.videoDataSync.aggressiveGenericPage')).toBeUndefined();
        expect(switchByLabel('extension.settings.pages.searchShadowRootsForVideoElements')).toBeDefined();

        // Delete requires confirmation (two clicks via useConfirmation).
        const deleteButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
            (btn) => btn.textContent === 'action.delete'
        )!;
        act(() => deleteButton.click());
        await flush();
        expect(provider.state.genericSubtitleParser.pages['example.tv:8080']).toBeDefined();

        const confirmButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
            (btn) => btn.textContent === 'action.confirm'
        )!;
        act(() => confirmButton.click());
        await flush();

        expect(provider.state.genericSubtitleParser.pages).toEqual({});
    });

    it('removes cleared fields from storage', async () => {
        const provider = new InMemoryGlobalStateProvider();
        await renderTab(provider);
        await openAllOtherSitesDialog();
        act(() => setInputValue(hostInput(), 'example.tv'));
        act(() => addButton().click());
        await flush();

        const commitText = async (label: string, value: string) => {
            const input = textInputByLabel(label)!;
            act(() => setInputValue(input, value));
            blurInput(input);
            await flush();
        };
        const storedPage = () => JSON.parse(JSON.stringify(provider.state.genericSubtitleParser.pages['example.tv']));

        await commitText('extension.settings.pages.syncAllowedAtPath', '^/watch/');
        act(() => switchByLabel('extension.settings.pages.autoSyncEnabled')!.click());
        await flush();
        await commitText('extension.settings.pages.autoSyncVideoSrc', '^blob:');
        expect(storedPage()).toEqual({
            parse: 'base',
            syncAllowedAtPath: '^/watch/',
            autoSyncEnabled: true,
            autoSyncVideoSrc: '^blob:',
        });

        await commitText('extension.settings.pages.syncAllowedAtPath', '');
        await commitText('extension.settings.pages.autoSyncVideoSrc', '');
        act(() => switchByLabel('extension.settings.pages.autoSyncEnabled')!.click());
        await flush();
        expect(storedPage()).toStrictEqual({ parse: 'base' });
    });

    it('rejects invalid hosts and all built-in integrations including twitch and archive', async () => {
        const provider = new InMemoryGlobalStateProvider();
        await renderTab(provider);
        await openAllOtherSitesDialog();

        act(() => setInputValue(hostInput(), 'https://example.com/watch'));
        act(() => addButton().click());
        await flush();
        expect(document.body.textContent).toContain('extension.settings.pages.invalidHost');

        for (const host of ['www.netflix.com', 'www.twitch.tv', 'archive.org']) {
            act(() => setInputValue(hostInput(), host));
            act(() => addButton().click());
            await flush();
            expect(document.body.textContent).toContain('extension.settings.pages.handledByBuiltInIntegration');
        }

        expect(provider.state.genericSubtitleParser.pages).toEqual({});
    });

    it('opens the existing entry instead of adding a host twice', async () => {
        const provider = new InMemoryGlobalStateProvider({
            genericSubtitleParser: {
                pages: { 'custom.example': { parse: 'aggressive', allowVideoElementsWithBlankSrc: true } },
            },
        });
        await renderTab(provider);
        await openAllOtherSitesDialog();

        act(() => setInputValue(hostInput(), 'Custom.Example'));
        act(() => addButton().click());
        await flush();

        expect(document.querySelector('[role="dialog"] h6')!.textContent).toBe('custom.example');
        expect(switchByLabel('extension.videoDataSync.aggressiveGenericPage')!.checked).toBe(true);
        expect(document.body.textContent).not.toContain('info.refreshForChangesToTakeEffect');
        expect(provider.state.genericSubtitleParser.pages).toEqual({
            'custom.example': { parse: 'aggressive', allowVideoElementsWithBlankSrc: true },
        });
    });

    it('greys out existing built-in entries, omits summary rows, and allows deleting obsolete entries', async () => {
        const provider = new InMemoryGlobalStateProvider({
            genericSubtitleParser: {
                pages: {
                    'www.netflix.com': { parse: 'base' },
                    'custom.example': { parse: 'aggressive', searchShadowRootsForVideoElements: true },
                },
            },
        });
        await renderTab(provider);
        await openAllOtherSitesDialog();

        expect(document.querySelector('[data-testid="DeleteIcon"]')).toBeNull();

        const dialogRows = Array.from(document.querySelectorAll('[role="dialog"] tbody tr'));
        const customRow = dialogRows.find((r) => r.textContent?.includes('custom.example'))!;
        expect(customRow.textContent).toBe('custom.example');

        const netflixRow = dialogRows.find((r) => r.textContent?.includes('www.netflix.com')) as HTMLElement;
        expect(netflixRow.textContent).toContain('extension.settings.pages.handledByBuiltInIntegration');
        act(() => netflixRow.click());
        await flush();

        const deleteBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
            (btn) => btn.textContent === 'action.delete'
        )!;
        act(() => deleteBtn.click());
        await flush();
        const confirmBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
            (btn) => btn.textContent === 'action.confirm'
        )!;
        act(() => confirmBtn.click());
        await flush();

        expect(provider.state.genericSubtitleParser.pages).toEqual({
            'custom.example': { parse: 'aggressive', searchShadowRootsForVideoElements: true },
        });
    });

    it('keeps hosts changed elsewhere while saving edits', async () => {
        const provider = new InMemoryGlobalStateProvider({
            genericSubtitleParser: { pages: { 'custom.example': { parse: 'base' } } },
        });
        await renderTab(provider);
        await openAllOtherSitesDialog();

        const customRow = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] tbody tr')).find((r) =>
            r.textContent?.includes('custom.example')
        )!;
        act(() => customRow.click());
        await flush();

        // Holds the dialog's write in flight while the in-page subtitle picker enables detection on another host
        let resolveWrite!: () => void;
        provider.delayGetsUntil(
            new Promise<void>((resolve) => {
                resolveWrite = resolve;
            })
        );
        act(() => switchByLabel('extension.videoDataSync.aggressiveGenericPage')!.click());
        await provider.set({
            genericSubtitleParser: {
                pages: { ...provider.state.genericSubtitleParser.pages, 'picker.example': { parse: 'base' } },
            },
        });
        await flush();
        expect(switchByLabel('extension.videoDataSync.aggressiveGenericPage')!.checked).toBe(true);

        resolveWrite();
        await flush();

        expect(provider.state.genericSubtitleParser.pages).toEqual({
            'custom.example': { parse: 'aggressive' },
            'picker.example': { parse: 'base' },
        });
        expect(switchByLabel('extension.videoDataSync.aggressiveGenericPage')!.checked).toBe(true);
        act(() => document.querySelector<HTMLElement>('[data-testid="ArrowBackIcon"]')!.closest('button')!.click());
        expect(document.body.textContent).toContain('picker.example');
    });

    it('disables adding hosts until initial global state has loaded', async () => {
        let resolveLoad!: () => void;
        const loadGate = new Promise<void>((resolve) => {
            resolveLoad = resolve;
        });
        const provider = new InMemoryGlobalStateProvider({
            genericSubtitleParser: { pages: { 'existing.example': { parse: 'base' } } },
        });
        provider.delayGetsUntil(loadGate);

        await renderTab(provider);
        await openAllOtherSitesDialog();

        expect(hostInput().disabled).toBe(true);
        expect(addButton().disabled).toBe(true);

        resolveLoad();
        await flush();
        await flush();

        expect(hostInput().disabled).toBe(false);
        expect(document.body.textContent).toContain('existing.example');
    });

    it('hides All Other Sites and extended built-in page fields from extensions that ignore them', async () => {
        const provider = new InMemoryGlobalStateProvider();
        await renderTab(provider, {}, false);

        const rows = Array.from(container.querySelectorAll<HTMLElement>('tbody tr'));
        expect(rows.some((r) => r.textContent?.includes('extension.settings.pages.allOtherSites'))).toBe(false);

        act(() => rows[0].click());
        await flush();
        expect(textInputByLabel('extension.settings.pages.syncAllowedAtPath')).toBeDefined();
        expect(textInputByLabel('extension.settings.pages.preferredVideoElementSelector')).toBeUndefined();
        expect(switchByLabel('extension.settings.pages.videoSrcChangesIndicateNewVideo')).toBeUndefined();
    });
});
