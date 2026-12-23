import type { ReactNode } from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import { StyledEngineProvider } from '@mui/material/styles';
import type { Theme } from '@mui/material/styles';
import ThemeProvider from '@mui/material/styles/ThemeProvider';

interface Props {
    theme: Theme;
    children: ReactNode;
}

const AppThemeProvider = ({ theme, children }: Props) => (
    <StyledEngineProvider injectFirst>
        <ThemeProvider theme={theme}>
            <CssBaseline />
            {children}
        </ThemeProvider>
    </StyledEngineProvider>
);

export default AppThemeProvider;
