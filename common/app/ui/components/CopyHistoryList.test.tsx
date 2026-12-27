import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTheme } from '@project/common/ui/theme';
import CopyHistoryList from '@project/common/app/ui/components/CopyHistoryList';
import type { CopyHistoryItem } from '@project/common';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (locKey: string) => locKey }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sampleItem: CopyHistoryItem = {
    id: 'item-1',
    timestamp: 1000,
    mediaTimestamp: 1000,
    subtitleFileName: 'episode.srt',
    subtitle: {
        text: 'Hello',
        start: 1000,
        end: 2000,
        originalStart: 1000,
        originalEnd: 2000,
        track: 0,
    },
    surroundingSubtitles: [],
};

describe('CopyHistoryList clear confirmation', () => {
    let container: HTMLDivElement;
    let root: Root;
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;

    beforeEach(() => {
        HTMLElement.prototype.scrollIntoView = vi.fn();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    });

    const renderList = (open: boolean, onDeleteAll: () => void) => {
        act(() => {
            root.render(
                <ThemeProvider theme={createTheme('dark')}>
                    <CopyHistoryList
                        open={open}
                        items={[sampleItem]}
                        onClose={() => {}}
                        onDelete={() => {}}
                        onDeleteAll={onDeleteAll}
                        onAnki={() => {}}
                        onClipAudio={() => {}}
                        onDownloadImage={() => {}}
                    />
                </ThemeProvider>
            );
        });
    };

    const buttonByText = (text: string) =>
        Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === text);

    it('requires confirmation before clearing history and resets when closed', () => {
        const onDeleteAll = vi.fn();
        renderList(true, onDeleteAll);

        act(() => buttonByText('copyHistory.deleteAll')!.click());
        expect(onDeleteAll).not.toHaveBeenCalled();
        expect(buttonByText('action.confirm')).toBeDefined();

        // Closing and reopening clears the pending confirmation
        renderList(false, onDeleteAll);
        renderList(true, onDeleteAll);
        expect(buttonByText('action.confirm')).toBeUndefined();
        expect(buttonByText('copyHistory.deleteAll')).toBeDefined();

        act(() => buttonByText('copyHistory.deleteAll')!.click());
        act(() => buttonByText('action.confirm')!.click());
        expect(onDeleteAll).toHaveBeenCalledTimes(1);
    });
});
