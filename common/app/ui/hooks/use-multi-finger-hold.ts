import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';
import type { ScreenLocation } from '@project/common/app/ui/hooks/use-dragging';

const defaultHoldMs = 450;
const holdMoveTolerancePx = 10;
const postReleaseClickSuppressMs = 400;

interface MultiFingerHoldOptions {
    targetRef: RefObject<HTMLElement | null>;
    touchCount: number;
    holdMs?: number;
    enabled: boolean;
    onHold: (location: ScreenLocation) => void;
    /** Runs synchronously on touchend when all fingers lift after a triggered hold. */
    onReleaseAfterHold?: () => void;
}

interface PendingHold {
    timer: ReturnType<typeof setTimeout>;
    startLocationByTouchId: Map<number, ScreenLocation>;
}

const touchCentroid = (touches: TouchList, count: number): ScreenLocation => {
    let totalX = 0;
    let totalY = 0;
    for (let i = 0; i < count; i++) {
        totalX += touches[i].clientX;
        totalY += touches[i].clientY;
    }
    return { clientX: totalX / count, clientY: totalY / count };
};

/**
 * Triggers `onHold` when `touchCount` fingers stay stationary on `targetRef` for `holdMs`,
 * cancelling on movement or a change in finger count.
 * Suppresses any synthetic click generated when those fingers lift after triggering.
 */
export const useMultiFingerHold = ({
    targetRef,
    touchCount,
    holdMs = defaultHoldMs,
    enabled,
    onHold,
    onReleaseAfterHold,
}: MultiFingerHoldOptions) => {
    const enabledRef = useRef(enabled);
    enabledRef.current = enabled;
    const onHoldRef = useRef(onHold);
    onHoldRef.current = onHold;
    const onReleaseAfterHoldRef = useRef(onReleaseAfterHold);
    onReleaseAfterHoldRef.current = onReleaseAfterHold;
    const pendingRef = useRef<PendingHold | null>(null);
    const holdingAfterTriggerRef = useRef(false);
    const suppressClickUntilRef = useRef(0);

    const cancelPending = () => {
        if (!pendingRef.current) return;
        clearTimeout(pendingRef.current.timer);
        pendingRef.current = null;
    };

    useEffect(() => {
        if (!enabled) cancelPending();
    }, [enabled]);

    useEffect(() => {
        const target = targetRef.current;
        if (!target) return;

        const releasePostTriggerHold = (notifyRelease: boolean) => {
            if (!holdingAfterTriggerRef.current) return;
            holdingAfterTriggerRef.current = false;
            suppressClickUntilRef.current = Date.now() + postReleaseClickSuppressMs;
            if (notifyRelease) onReleaseAfterHoldRef.current?.();
        };

        const handleTargetTouchStart = (e: TouchEvent) => {
            // A fresh touch after releasing the hold is a real user tap, not a delayed liftoff click.
            if (!holdingAfterTriggerRef.current) suppressClickUntilRef.current = 0;

            if (!enabledRef.current) return;

            if (e.touches.length === touchCount) {
                e.preventDefault();
                cancelPending();
                const startLocationByTouchId = new Map<number, ScreenLocation>();
                for (let i = 0; i < touchCount; i++) {
                    const touch = e.touches[i];
                    startLocationByTouchId.set(touch.identifier, { clientX: touch.clientX, clientY: touch.clientY });
                }
                const midpoint = touchCentroid(e.touches, touchCount);
                const timer = setTimeout(() => {
                    pendingRef.current = null;
                    holdingAfterTriggerRef.current = true;
                    onHoldRef.current(midpoint);
                }, holdMs);
                pendingRef.current = { timer, startLocationByTouchId };
            } else if (e.touches.length > touchCount) {
                cancelPending();
            }
        };

        const handleWindowTouchStart = (e: TouchEvent) => {
            if (pendingRef.current && e.touches.length !== touchCount) cancelPending();
        };

        const handleWindowTouchMove = (e: TouchEvent) => {
            const pending = pendingRef.current;
            if (!pending) return;

            if (e.touches.length !== touchCount) {
                cancelPending();
                return;
            }

            for (let i = 0; i < touchCount; i++) {
                const touch = e.touches[i];
                const start = pending.startLocationByTouchId.get(touch.identifier);
                if (
                    !start ||
                    Math.hypot(touch.clientX - start.clientX, touch.clientY - start.clientY) > holdMoveTolerancePx
                ) {
                    cancelPending();
                    return;
                }
            }
        };

        const handleWindowTouchEnd = (e: TouchEvent) => {
            if (pendingRef.current && e.touches.length < touchCount) cancelPending();
            if (e.touches.length === 0) releasePostTriggerHold(true);
        };

        const handleWindowTouchCancel = () => {
            cancelPending();
            releasePostTriggerHold(false);
        };

        const handleTargetClickCapture = (e: MouseEvent) => {
            if (!holdingAfterTriggerRef.current && Date.now() >= suppressClickUntilRef.current) return;
            e.preventDefault();
            e.stopPropagation();
            if (!holdingAfterTriggerRef.current) suppressClickUntilRef.current = 0;
        };

        target.addEventListener('touchstart', handleTargetTouchStart, { passive: false });
        target.addEventListener('click', handleTargetClickCapture, true);
        window.addEventListener('touchstart', handleWindowTouchStart, { passive: true });
        window.addEventListener('touchmove', handleWindowTouchMove, { passive: true });
        window.addEventListener('touchend', handleWindowTouchEnd);
        window.addEventListener('touchcancel', handleWindowTouchCancel);

        return () => {
            cancelPending();
            holdingAfterTriggerRef.current = false;
            suppressClickUntilRef.current = 0;
            target.removeEventListener('touchstart', handleTargetTouchStart);
            target.removeEventListener('click', handleTargetClickCapture, true);
            window.removeEventListener('touchstart', handleWindowTouchStart);
            window.removeEventListener('touchmove', handleWindowTouchMove);
            window.removeEventListener('touchend', handleWindowTouchEnd);
            window.removeEventListener('touchcancel', handleWindowTouchCancel);
        };
    }, [targetRef, touchCount, holdMs]);
};
