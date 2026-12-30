import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PageSettingsForm from '@project/common/ui/components/PageSettingsForm';
import type { Page, PageSettings } from '@project/common/settings';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (locKey: string) => locKey }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('PageSettingsForm revert confirmation', () => {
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

    const renderForm = ({
        open = true,
        pageKey = 'netflix',
        page = { overrides: { preferredVideoElementSelector: 'video.main' }, additionalHosts: ['example.com'] },
        hasModifications = true,
        onPageChanged = () => {},
    }: {
        open?: boolean;
        pageKey?: keyof PageSettings;
        page?: Page;
        hasModifications?: boolean;
        onPageChanged?: <K extends keyof PageSettings>(key: K, page: PageSettings[K]) => void;
    } = {}) => {
        act(() => {
            root.render(
                <ThemeProvider theme={createTheme()}>
                    <PageSettingsForm
                        open={open}
                        pageKey={pageKey}
                        page={page}
                        defaultPageConfig={{ hostRegex: '^netflix\\.com$' }}
                        hasModifications={hasModifications}
                        extensionSupportsExtendedPageSettings
                        onClose={() => {}}
                        onPageChanged={onPageChanged}
                    />
                </ThemeProvider>
            );
        });
    };

    const buttonByText = (text: string) =>
        Array.from(document.body.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === text);

    it('requires confirmation to revert page overrides and resets when switching pages', () => {
        const onPageChanged = vi.fn();
        renderForm({ onPageChanged });

        act(() => buttonByText('action.revert')!.click());
        expect(onPageChanged).not.toHaveBeenCalled();
        expect(buttonByText('action.confirm')).toBeDefined();

        // Switching to another page clears the pending confirmation
        renderForm({ pageKey: 'youtube', onPageChanged });
        expect(buttonByText('action.confirm')).toBeUndefined();
        expect(buttonByText('action.revert')).toBeDefined();

        act(() => buttonByText('action.revert')!.click());
        act(() => buttonByText('action.confirm')!.click());
        expect(onPageChanged).toHaveBeenCalledExactlyOnceWith('youtube', {
            overrides: undefined,
            additionalHosts: undefined,
            targetLanguages: undefined,
        });
    });

    it('renders the additional hosts marker inside a static form label and clears empty YouTube target languages to undefined', () => {
        const onPageChanged = vi.fn();
        renderForm({
            pageKey: 'youtube',
            page: { additionalHosts: ['example.com'], targetLanguages: ['ja'] } as PageSettings['youtube'],
            onPageChanged,
        });

        const additionalHostsLabel = Array.from(document.body.querySelectorAll('label')).find((label) =>
            label.textContent?.startsWith('extension.settings.pages.additionalHosts')
        )!;
        expect(additionalHostsLabel.classList.contains('MuiInputLabel-root')).toBe(false);
        expect(additionalHostsLabel.querySelector('[aria-label="settings.settingDiffers"]')).not.toBeNull();

        const targetLanguagesLabel = Array.from(document.body.querySelectorAll('label')).find((label) =>
            label.textContent?.startsWith('extension.settings.pages.youtube.targetLanguages')
        )!;
        const targetLanguagesInput = targetLanguagesLabel.parentElement!.querySelector<HTMLInputElement>('input')!;
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        act(() => {
            setValue.call(targetLanguagesInput, '');
            targetLanguagesInput.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(onPageChanged).toHaveBeenCalledExactlyOnceWith('youtube', {
            additionalHosts: ['example.com'],
            targetLanguages: undefined,
        });
    });
});
