import type React from 'react';
import type { RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface Props {
    initialWidth: () => number;
    minWidth: number;
    maxWidth: number;
    resizable: boolean;
    /** When resizable is true, a horizontal three-finger drag inside this element resizes width. */
    touchTargetRef: RefObject<HTMLElement | null>;
    onResizeStart?: () => void;
    onResizeEnd?: (width: number) => void;
}

type ResizeMode = 'mouse' | 'touch-handle' | 'touch-three-finger' | null;

const threeFingerDragThresholdPx = 10;

const clampWidth = (value: number, minWidth: number, maxWidth: number) => {
    const upperBound = maxWidth !== 0 ? Math.max(minWidth, maxWidth) : value;
    return Math.min(upperBound, Math.max(minWidth, value));
};

const averageTouchClientX = (touches: TouchList, count: number) => {
    let total = 0;
    for (let i = 0; i < count; i++) total += touches[i].clientX;
    return total / count;
};

// https://stackoverflow.com/questions/49469834/recommended-way-to-have-drawer-resizable
export const useResize = ({
    initialWidth,
    minWidth,
    maxWidth,
    resizable,
    touchTargetRef,
    onResizeStart,
    onResizeEnd,
}: Props) => {
    const [isResizing, setIsResizing] = useState(false);
    const [width, setWidth] = useState(initialWidth);
    const widthRef = useRef(width);
    const lastClientXRef = useRef<number>(0);
    const pendingThreeFingerStartXRef = useRef<number | null>(null);
    const resizeModeRef = useRef<ResizeMode>(null);

    useEffect(() => {
        widthRef.current = width;
    }, [width]);

    const applyHorizontalDelta = useCallback(
        (currentClientX: number) => {
            const delta = lastClientXRef.current - currentClientX;
            lastClientXRef.current = currentClientX;
            const nextWidth = clampWidth(widthRef.current + delta, minWidth, maxWidth);
            if (nextWidth === widthRef.current) return;
            widthRef.current = nextWidth;
            setWidth(nextWidth);
        },
        [maxWidth, minWidth]
    );

    const enableResize = useCallback(
        (event?: React.MouseEvent | React.TouchEvent) => {
            if (!resizable) return;
            if (event && 'touches' in event) {
                if (!event.touches.length) return;
                resizeModeRef.current = 'touch-handle';
                lastClientXRef.current = event.touches[0].clientX;
            } else {
                resizeModeRef.current = 'mouse';
                if (event && 'clientX' in event) lastClientXRef.current = event.clientX;
            }
            setIsResizing(true);
            onResizeStart?.();
        },
        [resizable, onResizeStart]
    );

    const cancelPendingTouchResize = useCallback(() => {
        pendingThreeFingerStartXRef.current = null;
    }, []);

    const disableResize = useCallback(() => {
        pendingThreeFingerStartXRef.current = null;
        if (!resizeModeRef.current) return;
        resizeModeRef.current = null;
        setIsResizing(false);
        onResizeEnd?.(widthRef.current);
    }, [onResizeEnd]);

    useEffect(() => {
        // Prioritize minWidth even if it's larger than maxWidth
        if (minWidth !== 0 && width < minWidth) {
            setWidth(minWidth);
        } else if (maxWidth !== 0 && width > Math.max(minWidth, maxWidth)) {
            setWidth(maxWidth);
        }
    }, [maxWidth, minWidth, width]);

    useEffect(() => {
        const recordMouseDown = (e: MouseEvent) => {
            lastClientXRef.current = e.clientX;
        };
        const handleMouseMove = (e: MouseEvent) => {
            if (resizeModeRef.current === 'mouse') applyHorizontalDelta(e.clientX);
        };
        const handleMouseEnd = () => {
            if (resizeModeRef.current === 'mouse') disableResize();
        };

        const recordTouchStart = (e: TouchEvent) => {
            if (e.touches.length === 1 && !resizeModeRef.current) {
                lastClientXRef.current = e.touches[0].clientX;
            }
        };
        const handleTouchMove = (e: TouchEvent) => {
            if (resizeModeRef.current === 'touch-three-finger') {
                if (e.touches.length < 3) {
                    disableResize();
                    return;
                }
                e.preventDefault();
                applyHorizontalDelta(averageTouchClientX(e.touches, 3));
            } else if (pendingThreeFingerStartXRef.current !== null) {
                if (e.touches.length < 3) {
                    pendingThreeFingerStartXRef.current = null;
                    return;
                }
                e.preventDefault();
                const currentX = averageTouchClientX(e.touches, 3);
                if (Math.abs(currentX - pendingThreeFingerStartXRef.current) < threeFingerDragThresholdPx) return;
                lastClientXRef.current = pendingThreeFingerStartXRef.current;
                pendingThreeFingerStartXRef.current = null;
                resizeModeRef.current = 'touch-three-finger';
                setIsResizing(true);
                onResizeStart?.();
                applyHorizontalDelta(currentX);
            } else if (resizeModeRef.current === 'touch-handle') {
                if (!e.touches.length) {
                    disableResize();
                    return;
                }
                e.preventDefault();
                applyHorizontalDelta(e.touches[0].clientX);
            }
        };
        const handleTouchEnd = (e: TouchEvent) => {
            if (pendingThreeFingerStartXRef.current !== null && e.touches.length < 3) {
                pendingThreeFingerStartXRef.current = null;
            }
            if (resizeModeRef.current === 'touch-three-finger' && e.touches.length < 3) {
                disableResize();
            } else if (resizeModeRef.current === 'touch-handle' && !e.touches.length) {
                disableResize();
            }
        };
        const handleTouchCancel = () => {
            pendingThreeFingerStartXRef.current = null;
            if (resizeModeRef.current === 'touch-three-finger' || resizeModeRef.current === 'touch-handle') {
                disableResize();
            }
        };

        document.addEventListener('mouseleave', handleMouseEnd);
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseEnd);
        document.addEventListener('mousedown', recordMouseDown);

        document.addEventListener('touchcancel', handleTouchCancel);
        document.addEventListener('touchmove', handleTouchMove, { passive: false });
        document.addEventListener('touchend', handleTouchEnd);
        document.addEventListener('touchstart', recordTouchStart);

        return () => {
            document.removeEventListener('mouseleave', handleMouseEnd);
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseEnd);
            document.removeEventListener('mousedown', recordMouseDown);

            document.removeEventListener('touchcancel', handleTouchCancel);
            document.removeEventListener('touchmove', handleTouchMove);
            document.removeEventListener('touchend', handleTouchEnd);
            document.removeEventListener('touchstart', recordTouchStart);
        };
    }, [applyHorizontalDelta, disableResize, onResizeStart]);

    useEffect(() => {
        if (!resizable) {
            disableResize();
            return;
        }
        const target = touchTargetRef.current;
        if (!target) return;

        const handleThreeFingerStart = (e: TouchEvent) => {
            if (e.touches.length !== 3) return;
            e.preventDefault();
            const centroidX = averageTouchClientX(e.touches, 3);
            if (resizeModeRef.current) {
                lastClientXRef.current = centroidX;
                resizeModeRef.current = 'touch-three-finger';
            } else {
                // Defer entering resize until horizontal movement exceeds the drag threshold so a stationary 3-finger hold can trigger find.
                pendingThreeFingerStartXRef.current = centroidX;
            }
        };

        target.addEventListener('touchstart', handleThreeFingerStart, { passive: false });
        return () => target.removeEventListener('touchstart', handleThreeFingerStart);
    }, [disableResize, resizable, touchTargetRef]);

    return { width, setWidth, enableResize, cancelPendingTouchResize, isResizing };
};
