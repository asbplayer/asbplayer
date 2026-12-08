import { useCallback, useEffect, useRef, useState } from 'react';

export type TapSide = 'left' | 'right';

export interface DoubleTapSeekIndicator {
    readonly side: TapSide;
    readonly deltaMs: number;
}

export interface UseDoubleTapSeekOptions {
    readonly enabled: boolean;
    readonly seekDurationMs: number;
    readonly getCurrentTimeMs: () => number | undefined;
    readonly seek: (targetMs: number) => Promise<number | undefined>;
    readonly onSingleTap: () => void;
    readonly onError?: (error: unknown) => void;
}

const doubleTapDelayMs = 250;
const seekBurstWindowMs = 650;
const seekEdgeZoneRatio = 0.35;
const minConfirmedSeekMs = 100;

interface PendingTap {
    readonly side: TapSide;
    readonly timer: ReturnType<typeof setTimeout>;
}

interface PendingSeek {
    readonly originMs: number;
    readonly targetMs: number;
}

interface ActiveBurst {
    readonly side: TapSide;
    confirmedDeltaMs: number;
    pendingSeek?: PendingSeek;
    timer: ReturnType<typeof setTimeout>;
}

const resolveTapZone = (clientX: number, rect: Pick<DOMRect, 'left' | 'width'>): TapSide | 'center' => {
    if (rect.width <= 0) return 'center';
    const relativeX = (clientX - rect.left) / rect.width;
    if (relativeX < seekEdgeZoneRatio) return 'left';
    if (relativeX > 1 - seekEdgeZoneRatio) return 'right';
    return 'center';
};

export const useDoubleTapSeek = ({
    enabled,
    seekDurationMs,
    getCurrentTimeMs,
    seek,
    onSingleTap,
    onError,
}: UseDoubleTapSeekOptions) => {
    const [indicator, setIndicator] = useState<DoubleTapSeekIndicator>();
    const pendingTapRef = useRef<PendingTap | undefined>(undefined);
    const activeBurstRef = useRef<ActiveBurst | undefined>(undefined);
    const getCurrentTimeMsRef = useRef(getCurrentTimeMs);
    const seekRef = useRef(seek);
    const onSingleTapRef = useRef(onSingleTap);
    const onErrorRef = useRef(onError);
    getCurrentTimeMsRef.current = getCurrentTimeMs;
    seekRef.current = seek;
    onSingleTapRef.current = onSingleTap;
    onErrorRef.current = onError;

    const clearPendingTap = useCallback(() => {
        if (!pendingTapRef.current) return;
        clearTimeout(pendingTapRef.current.timer);
        pendingTapRef.current = undefined;
    }, []);

    const clearActiveBurst = useCallback(() => {
        if (!activeBurstRef.current) return;
        clearTimeout(activeBurstRef.current.timer);
        activeBurstRef.current = undefined;
        setIndicator(undefined);
    }, []);

    const scheduleBurstClear = useCallback(() => {
        return setTimeout(() => {
            activeBurstRef.current = undefined;
            setIndicator(undefined);
        }, seekBurstWindowMs);
    }, []);

    useEffect(() => {
        if (!enabled) {
            clearPendingTap();
            clearActiveBurst();
        }
    }, [clearActiveBurst, clearPendingTap, enabled]);

    useEffect(() => {
        return () => {
            clearPendingTap();
            if (activeBurstRef.current) {
                clearTimeout(activeBurstRef.current.timer);
                activeBurstRef.current = undefined;
            }
        };
    }, [clearPendingTap]);

    const triggerSeek = useCallback(
        (burst: ActiveBurst) => {
            const currentMs = getCurrentTimeMsRef.current();
            if (currentMs === undefined) return;

            const existing = burst.pendingSeek;
            const originMs = existing ? existing.originMs : currentMs;
            const baseMs = existing ? existing.targetMs : currentMs;
            const targetMs = baseMs + (burst.side === 'right' ? 1 : -1) * seekDurationMs;
            const pendingSeek: PendingSeek = { originMs, targetMs };
            burst.pendingSeek = pendingSeek;

            void seekRef
                .current(targetMs)
                .then((confirmedMs) => {
                    if (activeBurstRef.current !== burst || burst.pendingSeek !== pendingSeek) return;
                    burst.pendingSeek = undefined;
                    if (confirmedMs === undefined) return;

                    const actualDeltaMs = confirmedMs - pendingSeek.originMs;
                    if (burst.side === 'right' && actualDeltaMs < minConfirmedSeekMs) return;
                    if (burst.side === 'left' && actualDeltaMs > -minConfirmedSeekMs) return;

                    burst.confirmedDeltaMs += actualDeltaMs;
                    clearTimeout(burst.timer);
                    burst.timer = scheduleBurstClear();
                    setIndicator({ side: burst.side, deltaMs: burst.confirmedDeltaMs });
                })
                .catch((error: unknown) => {
                    if (burst.pendingSeek === pendingSeek) burst.pendingSeek = undefined;
                    onErrorRef.current?.(error);
                });
        },
        [scheduleBurstClear, seekDurationMs]
    );

    const handleTap = useCallback(
        (clientX: number, rect: Pick<DOMRect, 'left' | 'width'>) => {
            if (!enabled) {
                clearPendingTap();
                clearActiveBurst();
                onSingleTapRef.current();
                return;
            }

            const zone = resolveTapZone(clientX, rect);
            if (zone === 'center') {
                clearPendingTap();
                clearActiveBurst();
                onSingleTapRef.current();
                return;
            }

            if (activeBurstRef.current?.side === zone) {
                clearTimeout(activeBurstRef.current.timer);
                activeBurstRef.current.timer = scheduleBurstClear();
                triggerSeek(activeBurstRef.current);
                return;
            }

            if (pendingTapRef.current?.side === zone) {
                clearPendingTap();
                clearActiveBurst();
                const burst: ActiveBurst = {
                    side: zone,
                    confirmedDeltaMs: 0,
                    timer: scheduleBurstClear(),
                };
                activeBurstRef.current = burst;
                triggerSeek(burst);
                return;
            }

            clearPendingTap();
            clearActiveBurst();
            pendingTapRef.current = {
                side: zone,
                timer: setTimeout(() => {
                    pendingTapRef.current = undefined;
                    onSingleTapRef.current();
                }, doubleTapDelayMs),
            };
        },
        [clearActiveBurst, clearPendingTap, enabled, scheduleBurstClear, triggerSeek]
    );

    return { handleTap, indicator };
};
