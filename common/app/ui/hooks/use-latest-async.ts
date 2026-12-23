import { useCallback, useEffect, useRef } from 'react';

/**
 * Runs an async request and applies its result or error only while it is still the latest
 * request and the component is mounted.
 */
export const useLatestAsync = () => {
    const generation = useRef(0);

    useEffect(
        () => () => {
            generation.current += 1;
        },
        []
    );

    const invalidate = useCallback(() => {
        generation.current += 1;
    }, []);

    const run = useCallback(
        async <T>(request: () => Promise<T>, onResult: (result: T) => void, onError?: (error: unknown) => void) => {
            const current = ++generation.current;
            try {
                const result = await request();
                if (current === generation.current) {
                    onResult(result);
                }
            } catch (error) {
                if (current !== generation.current) {
                    return;
                }
                if (onError) {
                    onError(error);
                } else {
                    throw error;
                }
            }
        },
        []
    );

    return { run, invalidate };
};
