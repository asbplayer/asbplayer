import { useEffect } from 'react';
import { getOverlayAlpha, lighten } from '@mui/material/styles';
import type { PaletteMode } from '@mui/material/styles';
import { isIOS, isMobile } from 'react-device-detect';

const appBarChromeColor = '#ff1f62';

const isIosStandalonePwa = () =>
    isIOS &&
    (Boolean((navigator as Navigator & { standalone?: boolean }).standalone) ||
        Boolean(window.matchMedia?.('(display-mode: standalone)').matches));

export interface DocumentThemeColorOptions {
    disabled: boolean;
    appBarHidden: boolean;
    mobileDialogOpen: boolean;
    i18nInitialized: boolean;
    paperColor: string;
    paletteMode: PaletteMode;
}

/** Keeps the root document background and `meta[name="theme-color"]` aligned with the active surface. */
export function useDocumentThemeColor({
    disabled,
    appBarHidden,
    mobileDialogOpen,
    i18nInitialized,
    paperColor,
    paletteMode,
}: DocumentThemeColorOptions) {
    useEffect(() => {
        if (disabled) return;
        let pageBackgroundColor = paletteMode === 'dark' ? lighten(paperColor, getOverlayAlpha(1)) : paperColor;
        if (appBarHidden) {
            pageBackgroundColor = '#000000';
        } else if (isMobile && mobileDialogOpen) {
            pageBackgroundColor = paperColor;
        }
        document.documentElement.style.backgroundColor = pageBackgroundColor;
        const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
        if (!themeColorMeta) return;
        const useAppBarChrome =
            i18nInitialized && !appBarHidden && !(isMobile && mobileDialogOpen) && !isIosStandalonePwa();
        themeColorMeta.content = useAppBarChrome ? appBarChromeColor : pageBackgroundColor;
    }, [appBarHidden, disabled, i18nInitialized, mobileDialogOpen, paletteMode, paperColor]);
}
