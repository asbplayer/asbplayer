import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { getOverlayAlpha, lighten } from '@mui/material/styles';

const deviceFlags = vi.hoisted(() => ({ isIOS: false, isMobile: false }));
vi.mock('react-device-detect', () => deviceFlags);

import { useDocumentThemeColor } from '@project/common/app/ui/hooks/use-document-theme-color';
import type { DocumentThemeColorOptions } from '@project/common/app/ui/hooks/use-document-theme-color';

const reactActEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

function Harness(props: DocumentThemeColorOptions) {
    useDocumentThemeColor(props);
    return null;
}

describe('useDocumentThemeColor', () => {
    let container: HTMLDivElement;
    let root: Root;
    let meta: HTMLMetaElement;

    const renderHarness = (overrides: Partial<DocumentThemeColorOptions> = {}) => {
        const props: DocumentThemeColorOptions = {
            disabled: false,
            appBarHidden: false,
            mobileDialogOpen: false,
            i18nInitialized: true,
            paperColor: '#121212',
            paletteMode: 'dark',
            ...overrides,
        };
        act(() => {
            root.render(<Harness {...props} />);
        });
    };

    beforeEach(() => {
        deviceFlags.isIOS = false;
        deviceFlags.isMobile = false;
        reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
        meta = document.createElement('meta');
        meta.name = 'theme-color';
        meta.content = '#1e1e1e';
        document.head.appendChild(meta);
        document.documentElement.style.backgroundColor = '';
    });

    afterEach(() => {
        act(() => {
            root.unmount();
        });
        container.remove();
        meta.remove();
        document.documentElement.style.backgroundColor = '';
        reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
        vi.restoreAllMocks();
    });

    it('keeps root background on the elevated dark surface and only tints theme-color pink once i18n is ready', () => {
        const expectedSurface = lighten('#121212', getOverlayAlpha(1));
        renderHarness({ i18nInitialized: false });
        expect(document.documentElement.style.backgroundColor).toBe(expectedSurface);
        expect(meta.content).toBe(expectedSurface);

        renderHarness({ i18nInitialized: true });
        expect(document.documentElement.style.backgroundColor).toBe(expectedSurface);
        expect(meta.content).toBe('#ff1f62');
    });

    it('uses black in theater/fullscreen mode and paper when a mobile dialog is open', () => {
        renderHarness({ appBarHidden: true });
        expect(document.documentElement.style.backgroundColor).toBe('rgb(0, 0, 0)');
        expect(meta.content).toBe('#000000');

        deviceFlags.isMobile = true;
        renderHarness({ appBarHidden: false, mobileDialogOpen: true });
        expect(document.documentElement.style.backgroundColor).toBe('rgb(18, 18, 18)');
        expect(meta.content).toBe('#121212');
    });

    it('keeps theme-color surface-matched in iOS standalone PWA mode', () => {
        deviceFlags.isIOS = true;
        deviceFlags.isMobile = true;
        const originalMatchMedia = window.matchMedia;
        window.matchMedia = vi.fn().mockReturnValue({ matches: true });
        try {
            const expectedSurface = lighten('#121212', getOverlayAlpha(1));
            renderHarness();
            expect(document.documentElement.style.backgroundColor).toBe(expectedSurface);
            expect(meta.content).toBe(expectedSurface);
        } finally {
            window.matchMedia = originalMatchMedia;
        }
    });

    it('does nothing when disabled (video iframe)', () => {
        renderHarness({ disabled: true });
        expect(document.documentElement.style.backgroundColor).toBe('');
        expect(meta.content).toBe('#1e1e1e');
    });
});
