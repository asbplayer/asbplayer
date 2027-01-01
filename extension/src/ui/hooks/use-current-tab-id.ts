import { asbError } from '@project/common/log';
import { useEffect, useState } from 'react';

export const useCurrentTabId = ({ currentWindowOnly = true } = {}) => {
    const [currentTabId, setCurrentTabId] = useState<number>();

    useEffect(() => {
        const refresh = () => {
            void browser.tabs
                .query({ active: true, currentWindow: true })
                .then(([tab]) => {
                    if (tab) setCurrentTabId(tab.id);
                })
                .catch((error) => asbError('browser/tabs', 'Failed to query the active tab:', error));
        };
        refresh();
        // Tab activations are global. Only the standalone statistics window follows other windows.
        const onActivated = currentWindowOnly
            ? refresh
            : (info: Browser.tabs.OnActivatedInfo) => setCurrentTabId(info.tabId);
        browser.tabs.onActivated.addListener(onActivated);
        browser.windows.onFocusChanged.addListener(refresh);
        return () => {
            browser.tabs.onActivated.removeListener(onActivated);
            browser.windows.onFocusChanged.removeListener(refresh);
        };
    }, [currentWindowOnly]);

    return currentTabId;
};
