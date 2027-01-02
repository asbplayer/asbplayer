import type { PaletteMode, Theme } from '@mui/material/styles';
import { alpha, createTheme as createMuiTheme } from '@mui/material/styles';
import { red } from '@mui/material/colors';

export const translucentSurface = (theme: Theme) => ({
    backgroundColor: alpha(theme.palette.background.paper, 0.7),
});

export const createTheme = (themeType: PaletteMode) =>
    createMuiTheme({
        palette: {
            primary: {
                main: '#ff3f78',
            },
            error: {
                main: red.A400,
            },
            background: {
                default: 'rgba(0, 0, 0, 0)',
            },
            mode: themeType,
        },
    });
