import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { AuthState } from '@project/common';
import AccountStatus from '@project/common/ui/components/AccountStatus';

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

const signedInState: AuthState = {
    signedIn: true,
    accountId: 'account-1',
    amr: ['webauthn'],
    scope: 'sync media account',
};

describe('AccountStatus', () => {
    it('omits the sign out button when no handler is provided', async () => {
        await act(async () => {
            root.render(<AccountStatus authState={signedInState} busy={false} error="" onSignIn={() => {}} />);
        });
        expect(container.textContent).toContain('Signed in as account-1.');
        const signOut = Array.from(container.querySelectorAll('button')).find(
            (candidate) => candidate.textContent === 'Sign out'
        );
        expect(signOut).toBeUndefined();
    });

    it('renders a full-width sign out button when provided', async () => {
        await act(async () => {
            root.render(
                <AccountStatus
                    authState={signedInState}
                    busy={false}
                    error=""
                    onSignIn={() => {}}
                    onSignOut={() => {}}
                />
            );
        });
        const signOut = Array.from(container.querySelectorAll('button')).find(
            (candidate) => candidate.textContent === 'Sign out'
        );
        expect(signOut?.classList.contains('MuiButton-fullWidth')).toBe(true);
    });
});
