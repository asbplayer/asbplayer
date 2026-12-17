import { useCallback, useState } from 'react';
import type { AuthState } from '@project/common';
import { useLatestAsync } from '@project/common/app/ui/hooks/use-latest-async';

export const useAuthState = () => {
    const [authState, setAuthState] = useState<AuthState>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const { run: runLatest, invalidate } = useLatestAsync();

    const run = useCallback(
        async (fn: () => Promise<AuthState>) => {
            setBusy(true);
            setError('');
            await runLatest(
                fn,
                (state) => {
                    setAuthState(state);
                    setBusy(false);
                },
                (e) => {
                    setError(e instanceof Error ? e.message : String(e));
                    setBusy(false);
                }
            );
        },
        [runLatest]
    );

    const apply = useCallback(
        (state: AuthState) => {
            invalidate();
            setAuthState(state);
            setBusy(false);
            setError('');
        },
        [invalidate]
    );

    return { authState, apply, busy, error, run, invalidate };
};
