import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import Bridge from '@project/extension/src/ui/bridge';
import VideoDataSyncUi from '@project/extension/src/ui/components/VideoDataSyncUi';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
    Trans: () => null,
}));

it('keeps a pending selection visible and keyboard-cancellable, including on retry', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const bridge = new Bridge();
    const commands: string[] = [];
    bridge.addServerMessageListener(({ command }) => commands.push(command));
    const update = (state: object) => {
        const message = { command: 'updateState', state };
        act(() => bridge.sendMessageFromClient(message));
    };
    try {
        act(() => root.render(<VideoDataSyncUi bridge={bridge} />));
        update({ open: true, suggestedName: 'Episode', isLoading: false, hasSeenFtue: true });
        const ok = [...document.querySelectorAll('button')].find((button) => button.textContent === 'action.ok')!;
        act(() => ok.click());
        expect(ok.disabled).toBe(true);
        expect(document.querySelector('[role=progressbar]')).not.toBeNull();

        update({ open: true, isLoading: false, error: 'Please retry' });
        expect(ok.disabled).toBe(false);
        act(() => ok.click());
        expect(document.activeElement?.getAttribute('aria-label')).toBe('action.cancel');
        act(() => {
            document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        });
        expect(commands).toEqual(['confirm', 'confirm', 'cancel']);
    } finally {
        act(() => root.unmount());
        container.remove();
        vi.unstubAllGlobals();
    }
});
