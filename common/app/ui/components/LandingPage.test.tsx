import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ThemeProvider } from '@mui/material/styles';
import { createTheme } from '@project/common/ui/theme';
import LandingPage from '@project/common/app/ui/components/LandingPage';
import type ChromeExtension from '@project/common/app/services/chrome-extension';

const translations = JSON.parse(readFileSync(join(__dirname, '../../../locales/en.json'), 'utf8'));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('LandingPage', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        container.remove();
    });

    const renderLandingPage = async ({
        installed = false,
        extensionUrl,
        mobileGuideUrl,
    }: {
        installed?: boolean;
        extensionUrl?: string;
        mobileGuideUrl?: string;
    } = {}) => {
        const i18n = createInstance();
        await i18n.init({
            lng: 'en',
            resources: { en: { translation: translations } },
            interpolation: { escapeValue: false },
        });

        await act(async () => {
            root.render(
                <I18nextProvider i18n={i18n}>
                    <ThemeProvider theme={createTheme('dark')}>
                        <LandingPage
                            extension={{ installed, version: undefined } as unknown as ChromeExtension}
                            latestExtensionVersion="1.0.0"
                            extensionUrl={extensionUrl}
                            mobileGuideUrl={mobileGuideUrl}
                            loading={false}
                            dragging={false}
                            videoElements={[]}
                            canRestoreLastSession={false}
                            onFileSelector={() => {}}
                            onVideoElementSelected={() => {}}
                            onRestoreLastSession={() => {}}
                            onOpenSubtitleTrackSelector={() => {}}
                        />
                    </ThemeProvider>
                </I18nextProvider>
            );
        });
    };

    it('shows the extension install link on desktop when not installed', async () => {
        await renderLandingPage({ extensionUrl: 'https://addons.mozilla.org/example' });
        expect(container.querySelector('label')?.textContent).toBe('browse');
        const link = container.querySelector<HTMLAnchorElement>('a[href="https://addons.mozilla.org/example"]');
        expect(link?.textContent).toBe('extension');
        expect(container.textContent).not.toContain('Chrome extension');
        expect(container.textContent).not.toContain('mobile guide');
    });

    it('shows only the mobile guide link on mobile browsers without an extension', async () => {
        await renderLandingPage({
            mobileGuideUrl: 'https://docs.asbplayer.dev/docs/guides/mobile',
        });
        const link = container.querySelector<HTMLAnchorElement>(
            'a[href="https://docs.asbplayer.dev/docs/guides/mobile"]'
        );
        expect(link?.textContent).toBe('mobile guide');
        expect(container.textContent).not.toContain('Install the');
    });

    it('shows both the extension install link and mobile guide on Firefox for Android', async () => {
        await renderLandingPage({
            extensionUrl: 'https://addons.mozilla.org/android/example',
            mobileGuideUrl: 'https://docs.asbplayer.dev/docs/guides/mobile',
        });
        expect(
            container.querySelector<HTMLAnchorElement>('a[href="https://addons.mozilla.org/android/example"]')
                ?.textContent
        ).toBe('extension');
        expect(
            container.querySelector<HTMLAnchorElement>('a[href="https://docs.asbplayer.dev/docs/guides/mobile"]')
                ?.textContent
        ).toBe('mobile guide');
    });

    it('hides the extension install prompt when the extension is already installed', async () => {
        await renderLandingPage({
            installed: true,
            extensionUrl: 'https://example.com/extension',
            mobileGuideUrl: 'https://docs.asbplayer.dev/docs/guides/mobile',
        });
        expect(container.querySelector('a[href="https://example.com/extension"]')).toBeNull();
        expect(
            container.querySelector<HTMLAnchorElement>('a[href="https://docs.asbplayer.dev/docs/guides/mobile"]')
                ?.textContent
        ).toBe('mobile guide');
        expect(container.querySelector('h6')?.textContent).not.toContain('mobile guide');
    });
});
