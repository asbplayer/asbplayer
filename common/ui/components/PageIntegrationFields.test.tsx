import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PageIntegrationFields from '@project/common/ui/components/PageIntegrationFields';
import type { MutablePageConfig } from '@project/common/settings';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (locKey: string) => locKey }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const markedFields = (config: MutablePageConfig, defaultConfig?: MutablePageConfig) => {
    act(() =>
        root.render(
            <ThemeProvider theme={createTheme()}>
                <PageIntegrationFields
                    config={config}
                    defaultConfig={defaultConfig}
                    showExtendedFields
                    onChange={() => {}}
                />
            </ThemeProvider>
        )
    );
    return Array.from(container.querySelectorAll('[aria-label="settings.settingDiffers"]')).map(
        (marker) => marker.parentElement!.textContent
    );
};

it('marks fields that differ from the defaults, treating empty strings and false as unset', () => {
    expect(
        markedFields(
            {
                syncAllowedAtPath: '',
                preferredVideoElementSelector: 'video.main',
                allowVideoElementsWithBlankSrc: false,
                autoSyncEnabled: false,
            },
            { preferredVideoElementSelector: 'video', autoSyncEnabled: true }
        )
    ).toEqual(['extension.settings.pages.preferredVideoElementSelector', 'extension.settings.pages.autoSyncEnabled']);
});

it('marks nothing without defaults', () => {
    expect(markedFields({ preferredVideoElementSelector: 'video.main', autoSyncEnabled: true })).toEqual([]);
});
