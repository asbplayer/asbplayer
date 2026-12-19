import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import AccountSettings from '@project/common/ui/components/AccountSettings';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
});

describe('AccountSettings', () => {
    it('ignores repeated link clicks while the provider redirect request is pending', async () => {
        const beginLinkOidc = vi.fn(() => new Promise<string>(() => {}));
        await act(async () => {
            root.render(
                <AccountSettings
                    providers={[{ id: 'github', name: 'GitHub' }]}
                    actions={{
                        getMethods: async () => [],
                        deleteMethod: async () => {},
                        beginLinkPasskey: async () => ({ ceremonyId: '', registerOptions: {} }),
                        finishLinkPasskey: async () => ({ id: '', kind: 'passkey', createdAt: 0 }),
                        beginLinkOidc,
                        logoutEverywhere: async () => ({ signedIn: false }),
                    }}
                />
            );
            await Promise.resolve();
        });
        const button = Array.from(container.querySelectorAll('button')).find(
            (candidate) => candidate.textContent === 'Link GitHub'
        );
        if (!button) {
            throw new Error('Link GitHub button missing');
        }
        await act(async () => {
            button.click();
            button.click();
        });
        expect(beginLinkOidc).toHaveBeenCalledTimes(1);
        expect(button.disabled).toBe(true);
        expect(button.classList.contains('MuiButton-fullWidth')).toBe(true);
        const signOut = Array.from(container.querySelectorAll('button')).find(
            (candidate) => candidate.textContent === 'Sign out everywhere'
        );
        expect(signOut?.classList.contains('MuiButton-fullWidth')).toBe(true);
    });
});
