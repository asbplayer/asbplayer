import { useMemo } from 'react';
import type { Theme } from '@mui/material/styles';
import type ChromeExtension from '@project/common/app/services/chrome-extension';
import { defaultSettings } from '@project/common/settings';
import { createTheme } from '@project/common/ui/theme';
import { useAppSetting } from '@project/client/src/hooks/use-app-settings';

/** Loads the theme setting using the same settings provider as the main app. */
export const useAppTheme = (extension: ChromeExtension): Theme => {
    const themeType = useAppSetting(extension, 'themeType');
    return useMemo(() => createTheme(themeType ?? defaultSettings.themeType), [themeType]);
};
