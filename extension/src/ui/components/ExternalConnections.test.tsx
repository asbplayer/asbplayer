import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExternalConnectionsState } from '@project/common/global-state';
import ExternalConnections from '@/ui/components/ExternalConnections';

const mockRemoveExternalConnection = vi.fn(async () => {});
let mockExternalConnections: ExternalConnectionsState = {};

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (locKey: string) => locKey }),
    Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
}));

vi.mock('@/ui/hooks/use-external-connections', () => ({
    useExternalConnections: () => ({
        externalConnections: mockExternalConnections,
        approveExternalConnection: vi.fn(async () => {}),
        denyExternalConnection: vi.fn(async () => {}),
        removeExternalConnection: mockRemoveExternalConnection,
    }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ExternalConnections remove confirmation', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.useFakeTimers();
        mockRemoveExternalConnection.mockClear();
        mockExternalConnections = {
            'ext-1': { name: 'Helper Extension', approvedAt: 1000, methods: {} },
        };
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        vi.useRealTimers();
    });

    const buttonByText = (text: string) =>
        Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === text);

    it('requires confirmation before removing an approved connection', () => {
        act(() => {
            root.render(
                <ThemeProvider theme={createTheme()}>
                    <ExternalConnections lang="en" />
                </ThemeProvider>
            );
        });

        act(() => buttonByText('action.remove')!.click());
        expect(mockRemoveExternalConnection).not.toHaveBeenCalled();
        expect(buttonByText('action.confirm')).toBeDefined();

        act(() => {
            vi.advanceTimersByTime(3_000);
        });
        expect(mockRemoveExternalConnection).not.toHaveBeenCalled();
        expect(buttonByText('action.remove')).toBeDefined();

        act(() => buttonByText('action.remove')!.click());
        act(() => buttonByText('action.confirm')!.click());
        expect(mockRemoveExternalConnection).toHaveBeenCalledExactlyOnceWith('ext-1');
    });
});
