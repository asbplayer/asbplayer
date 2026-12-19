import '@fontsource/roboto/300.css';
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import type { Theme } from '@mui/material/styles';
import { HttpFetcher } from '@project/common';
import type ChromeExtension from '@project/common/app/services/chrome-extension';
import { useChromeExtension } from '@project/common/app/ui/hooks/use-chrome-extension';
import { useDocumentThemeColor } from '@project/common/app/ui/hooks/use-document-theme-color';
import WebsiteApp from './components/WebsiteApp';
import Auth from './components/Auth';
import AppThemeProvider from './components/AppThemeProvider';
import { useAppTheme } from './hooks/use-app-theme';

const fetcher = new HttpFetcher();
const appBase = new URL(import.meta.env.BASE_URL.replace(/\/?$/, '/'), location.origin);
const basename = appBase.pathname.length > 1 ? appBase.pathname.replace(/\/$/, '') : undefined;

const ThemedAuth = ({ extension, theme }: { extension: ChromeExtension; theme: Theme }) => {
    useDocumentThemeColor({
        disabled: false,
        appBarHidden: false,
        mobileDialogOpen: false,
        i18nInitialized: false,
        paperColor: theme.palette.background.paper,
        paletteMode: theme.palette.mode,
    });
    return (
        <AppThemeProvider theme={theme}>
            <Auth extension={extension} />
        </AppThemeProvider>
    );
};

const AuthRoute = () => {
    const extension = useChromeExtension({ component: 'application' });
    const theme = useAppTheme(extension);
    if (!theme) {
        return null;
    }
    return <ThemedAuth extension={extension} theme={theme} />;
};

createRoot(document.querySelector('#root')!).render(
    <BrowserRouter basename={basename}>
        <Routes>
            <Route path="/auth" element={<AuthRoute />} />
            <Route
                path="*"
                element={
                    <WebsiteApp
                        origin={location.pathname}
                        logoUrl={new URL('background-colored.png', appBase).href}
                        fetcher={fetcher}
                    />
                }
            />
        </Routes>
    </BrowserRouter>
);
