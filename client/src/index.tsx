import '@fontsource/roboto/300.css';
import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';
import { createRoot } from 'react-dom/client';
import { HttpFetcher } from '@project/common';
import WebsiteApp from './components/WebsiteApp';

const fetcher = new HttpFetcher();
const appBase = new URL(import.meta.env.BASE_URL.replace(/\/?$/, '/'), location.origin);

createRoot(document.querySelector('#root')!).render(
    <WebsiteApp
        origin={location.pathname}
        logoUrl={new URL('background-colored.png', appBase).href}
        fetcher={fetcher}
    />
);
