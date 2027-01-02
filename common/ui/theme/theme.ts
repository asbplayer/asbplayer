import type { PaletteMode, Theme } from '@mui/material/styles';
import { alpha, createTheme as createMuiTheme } from '@mui/material/styles';
import { red } from '@mui/material/colors';

export function translucentSurface(themeOrColor: Theme | string) {
    const color = typeof themeOrColor === 'string' ? themeOrColor : themeOrColor.palette.background.paper;
    return {
        backgroundColor: alpha(color, 0.7),
        backgroundImage: 'none',
    };
}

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
