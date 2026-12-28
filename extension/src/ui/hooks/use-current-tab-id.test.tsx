import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useCurrentTabId } from '@project/extension/src/ui/hooks/use-current-tab-id';

it.each([
    { currentWindowOnly: true, expected: 10 },
    { currentWindowOnly: false, expected: 20 },
])(
    'handles activation in another window with currentWindowOnly=$currentWindowOnly',
    async ({ currentWindowOnly, expected }) => {
        let activeTabId = 10;
        let activate: (info: Browser.tabs.OnActivatedInfo) => void;
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        vi.stubGlobal('browser', {
            tabs: {
                query: async () => [{ id: activeTabId, windowId: 1 }],
                onActivated: {
                    addListener: (listener: typeof activate) => (activate = listener),
                    removeListener: () => {},
                },
            },
            windows: { onFocusChanged: { addListener: () => {}, removeListener: () => {} } },
        });

        function Probe() {
            const id = useCurrentTabId({ currentWindowOnly });
            return <output>{id}</output>;
        }

        const container = document.createElement('div');
        const root = createRoot(container);
        try {
            await act(async () => root.render(<Probe />));
            expect(container.textContent).toBe('10');
            await act(async () => activate({ tabId: 20, windowId: 2 }));
            expect(container.textContent).toBe(String(expected));
            activeTabId = 11;
            await act(async () => activate({ tabId: 11, windowId: 1 }));
            expect(container.textContent).toBe('11');
        } finally {
            act(() => root.unmount());
            vi.unstubAllGlobals();
        }
    }
);
