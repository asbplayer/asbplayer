import { useLayoutEffect, useState } from 'react';

const ORIENTATION_SETTLE_DELAY_MS = 300;

function readWindowSize(): [number, number] {
    if (typeof window === 'undefined') return [0, 0];

    const root = typeof document !== 'undefined' ? document.documentElement : undefined;
    const width = root?.clientWidth || window.innerWidth;
    const height = window.innerHeight || root?.clientHeight || 0;
    return [width, height];
}

/**
 * Tracks layout viewport dimensions across window resizes and iOS WebKit orientation transitions,
 * where orientation change events can fire before layout settles with updated dimensions.
 */
export function useWindowSize(enabled: boolean): [number, number] {
    const [size, setSize] = useState<[number, number]>(() => (enabled ? readWindowSize() : [0, 0]));

    useLayoutEffect(() => {
        if (!enabled) return;

        let rafId: number | undefined;
        let settleTimeoutId: number | undefined;

        const updateSize = () => {
            const [nextWidth, nextHeight] = readWindowSize();
            setSize((current) =>
                current[0] === nextWidth && current[1] === nextHeight ? current : [nextWidth, nextHeight]
            );
        };

        const cancelPendingOrientationChecks = () => {
            if (rafId !== undefined) {
                window.cancelAnimationFrame(rafId);
                rafId = undefined;
            }
            if (settleTimeoutId !== undefined) {
                window.clearTimeout(settleTimeoutId);
                settleTimeoutId = undefined;
            }
        };

        const handleOrientationChange = () => {
            cancelPendingOrientationChecks();
            rafId = window.requestAnimationFrame(() => {
                rafId = undefined;
                updateSize();
            });
            settleTimeoutId = window.setTimeout(() => {
                settleTimeoutId = undefined;
                updateSize();
            }, ORIENTATION_SETTLE_DELAY_MS);
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') updateSize();
        };

        const orientation = typeof screen !== 'undefined' ? screen.orientation : undefined;
        const visualViewport = window.visualViewport;
        let resizeObserver: ResizeObserver | undefined;

        if (typeof ResizeObserver !== 'undefined' && document.documentElement) {
            resizeObserver = new ResizeObserver(updateSize);
            resizeObserver.observe(document.documentElement);
        }

        window.addEventListener('resize', updateSize);
        window.addEventListener('orientationchange', handleOrientationChange);
        window.addEventListener('pageshow', updateSize);
        orientation?.addEventListener?.('change', handleOrientationChange);
        visualViewport?.addEventListener('resize', updateSize);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        updateSize();

        return () => {
            cancelPendingOrientationChecks();
            resizeObserver?.disconnect();
            window.removeEventListener('resize', updateSize);
            window.removeEventListener('orientationchange', handleOrientationChange);
            window.removeEventListener('pageshow', updateSize);
            orientation?.removeEventListener?.('change', handleOrientationChange);
            visualViewport?.removeEventListener('resize', updateSize);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [enabled]);

    return size;
}
