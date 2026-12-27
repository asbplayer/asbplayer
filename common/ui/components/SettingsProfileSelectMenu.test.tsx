import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsProfileSelectMenu from '@project/common/ui/components/SettingsProfileSelectMenu';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (locKey: string) => locKey }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('SettingsProfileSelectMenu delete confirmation', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.useFakeTimers();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        vi.useRealTimers();
    });

    const openMenu = () => {
        act(() => {
            container.querySelector('[role="combobox"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        });
    };

    const optionFor = (name: string) => document.querySelector<HTMLElement>(`[role="option"][data-value="${name}"]`);

    it('keeps the menu open for confirmation and removes the profile on second click', () => {
        const onRemoveProfile = vi.fn();
        const onSetActiveProfile = vi.fn();

        act(() => {
            root.render(
                <ThemeProvider theme={createTheme()}>
                    <SettingsProfileSelectMenu
                        profiles={[{ name: 'Japanese' }, { name: 'German' }]}
                        onNewProfile={() => {}}
                        onRemoveProfile={onRemoveProfile}
                        onSetActiveProfile={onSetActiveProfile}
                    />
                </ThemeProvider>
            );
        });

        openMenu();
        const deleteButton = optionFor('Japanese')!.querySelector<HTMLButtonElement>('button')!;
        act(() => deleteButton.click());

        expect(onRemoveProfile).not.toHaveBeenCalled();
        expect(onSetActiveProfile).not.toHaveBeenCalled();
        expect(optionFor('Japanese')).not.toBeNull();
        expect(optionFor('Japanese')!.querySelector<HTMLButtonElement>('button')!.textContent).toBe('action.confirm');

        // Reverts after timeout without removing
        act(() => {
            vi.advanceTimersByTime(3_000);
        });
        expect(onRemoveProfile).not.toHaveBeenCalled();
        expect(optionFor('Japanese')!.querySelector<HTMLButtonElement>('button')!.getAttribute('aria-label')).toBe(
            'action.delete'
        );

        // Two clicks within the timeout remove the profile without switching to it
        act(() => optionFor('Japanese')!.querySelector<HTMLButtonElement>('button')!.click());
        act(() => optionFor('Japanese')!.querySelector<HTMLButtonElement>('button')!.click());
        expect(onRemoveProfile).toHaveBeenCalledExactlyOnceWith('Japanese');
        expect(onSetActiveProfile).not.toHaveBeenCalled();
    });
});
