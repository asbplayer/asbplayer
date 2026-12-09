import type React from 'react';
import type { RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

export type ResizeOrientation = 'horizontal' | 'vertical';

interface Props {
    initialSize: () => number;
    minSize: number;
    maxSize: number;
    /** When set, dragging within the snap threshold locks to this size while still allowing dragging past in either direction. */
    snapSize?: number;
    resizable: boolean;
    orientation?: ResizeOrientation;
    /** Direction of pointer movement that increases size: 'negative' (drag left/up) or 'positive' (drag right/down). */
    growthDirection?: 'negative' | 'positive';
    /** When resizable is true, a three-finger drag along the active axis inside this element resizes it. */
    touchTargetRef: RefObject<HTMLElement | null>;
    onResizeStart?: () => void;
    onResize?: (size: number) => void;
    onResizeEnd?: (size: number) => void;
}

type ResizeMode = 'mouse' | 'touch-handle' | 'touch-three-finger' | null;

const threeFingerDragThresholdPx = 10;
const snapThresholdPx = 12;

const clampSize = (value: number, minSize: number, maxSize: number) => {
    const upperBound = maxSize !== 0 ? Math.max(minSize, maxSize) : value;
    return Math.min(upperBound, Math.max(minSize, value));
};

const axisCoordinate = (point: { clientX: number; clientY: number }, orientation: ResizeOrientation) =>
    orientation === 'vertical' ? point.clientY : point.clientX;

const averageTouchCoordinate = (touches: TouchList, count: number, orientation: ResizeOrientation) => {
    let total = 0;
    for (let i = 0; i < count; i++) total += axisCoordinate(touches[i], orientation);
    return total / count;
};

// https://stackoverflow.com/questions/49469834/recommended-way-to-have-drawer-resizable
export const useResize = ({
    initialSize,
    minSize,
    maxSize,
    snapSize,
    resizable,
    orientation = 'horizontal',
    growthDirection = 'negative',
    touchTargetRef,
    onResizeStart,
    onResize,
    onResizeEnd,
}: Props) => {
    const [isResizing, setIsResizing] = useState(false);
    const [size, setSize] = useState(initialSize);
    const sizeRef = useRef(size);
    const rawSizeRef = useRef(size);
    const onResizeRef = useRef(onResize);
    onResizeRef.current = onResize;
    const lastCoordRef = useRef<number>(0);
    const pendingThreeFingerStartCoordRef = useRef<number | null>(null);
    const resizeModeRef = useRef<ResizeMode>(null);

    useEffect(() => {
        sizeRef.current = size;
        if (!resizeModeRef.current) rawSizeRef.current = size;
    }, [size]);

    const applyDelta = useCallback(
        (currentCoord: number) => {
            const delta =
                growthDirection === 'positive'
                    ? currentCoord - lastCoordRef.current
                    : lastCoordRef.current - currentCoord;
            lastCoordRef.current = currentCoord;
            const rawSize = clampSize(rawSizeRef.current + delta, minSize, maxSize);
            rawSizeRef.current = rawSize;
            const canSnap = snapSize !== undefined && snapSize >= minSize && (maxSize === 0 || snapSize <= maxSize);
            const nextSize = canSnap && Math.abs(rawSize - snapSize) <= snapThresholdPx ? snapSize : rawSize;
            if (nextSize === sizeRef.current) return;
            sizeRef.current = nextSize;
            setSize(nextSize);
            onResizeRef.current?.(nextSize);
        },
        [growthDirection, maxSize, minSize, snapSize]
    );

    const enableResize = useCallback(
        (event: React.MouseEvent | React.TouchEvent) => {
            if (!resizable) return;
            if ('touches' in event) {
                if (!event.touches.length) return;
                resizeModeRef.current = 'touch-handle';
                lastCoordRef.current = axisCoordinate(event.touches[0], orientation);
            } else {
                resizeModeRef.current = 'mouse';
                lastCoordRef.current = axisCoordinate(event, orientation);
            }
            rawSizeRef.current = sizeRef.current;
            setIsResizing(true);
            onResizeStart?.();
        },
        [resizable, orientation, onResizeStart]
    );

    const cancelPendingTouchResize = useCallback(() => {
        pendingThreeFingerStartCoordRef.current = null;
    }, []);

    const disableResize = useCallback(() => {
        pendingThreeFingerStartCoordRef.current = null;
        if (!resizeModeRef.current) return;
        resizeModeRef.current = null;
        rawSizeRef.current = sizeRef.current;
        setIsResizing(false);
        onResizeEnd?.(sizeRef.current);
    }, [onResizeEnd]);

    useEffect(() => {
        // Prioritize minSize even if it's larger than maxSize
        if (minSize !== 0 && size < minSize) {
            setSize(minSize);
        } else if (maxSize !== 0 && size > Math.max(minSize, maxSize)) {
            setSize(maxSize);
        }
    }, [maxSize, minSize, size]);

    useEffect(() => {
        if (!resizable) return;

        const handleMouseMove = (e: MouseEvent) => {
            if (resizeModeRef.current === 'mouse') applyDelta(axisCoordinate(e, orientation));
        };
        const handleMouseEnd = () => {
            if (resizeModeRef.current === 'mouse') disableResize();
        };

        const handleTouchMove = (e: TouchEvent) => {
            if (resizeModeRef.current === 'touch-three-finger') {
                if (e.touches.length < 3) {
                    disableResize();
                    return;
                }
                e.preventDefault();
                applyDelta(averageTouchCoordinate(e.touches, 3, orientation));
            } else if (pendingThreeFingerStartCoordRef.current !== null) {
                if (e.touches.length < 3) {
                    pendingThreeFingerStartCoordRef.current = null;
                    return;
                }
                e.preventDefault();
                const currentCoord = averageTouchCoordinate(e.touches, 3, orientation);
                if (Math.abs(currentCoord - pendingThreeFingerStartCoordRef.current) < threeFingerDragThresholdPx) {
                    return;
                }
                lastCoordRef.current = pendingThreeFingerStartCoordRef.current;
                pendingThreeFingerStartCoordRef.current = null;
                resizeModeRef.current = 'touch-three-finger';
                rawSizeRef.current = sizeRef.current;
                setIsResizing(true);
                onResizeStart?.();
                applyDelta(currentCoord);
            } else if (resizeModeRef.current === 'touch-handle') {
                if (!e.touches.length) {
                    disableResize();
                    return;
                }
                e.preventDefault();
                applyDelta(axisCoordinate(e.touches[0], orientation));
            }
        };
        const handleTouchEnd = (e: TouchEvent) => {
            if (pendingThreeFingerStartCoordRef.current !== null && e.touches.length < 3) {
                pendingThreeFingerStartCoordRef.current = null;
            }
            if (resizeModeRef.current === 'touch-three-finger' && e.touches.length < 3) {
                disableResize();
            } else if (resizeModeRef.current === 'touch-handle' && !e.touches.length) {
                disableResize();
            }
        };
        const handleTouchCancel = () => {
            pendingThreeFingerStartCoordRef.current = null;
            if (resizeModeRef.current === 'touch-three-finger' || resizeModeRef.current === 'touch-handle') {
                disableResize();
            }
        };

        document.addEventListener('mouseleave', handleMouseEnd);
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseEnd);

        document.addEventListener('touchcancel', handleTouchCancel);
        document.addEventListener('touchmove', handleTouchMove, { passive: false });
        document.addEventListener('touchend', handleTouchEnd);

        return () => {
            document.removeEventListener('mouseleave', handleMouseEnd);
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseEnd);

            document.removeEventListener('touchcancel', handleTouchCancel);
            document.removeEventListener('touchmove', handleTouchMove);
            document.removeEventListener('touchend', handleTouchEnd);
        };
    }, [applyDelta, disableResize, onResizeStart, orientation, resizable]);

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
            const centroidCoord = averageTouchCoordinate(e.touches, 3, orientation);
            if (resizeModeRef.current) {
                lastCoordRef.current = centroidCoord;
                resizeModeRef.current = 'touch-three-finger';
            } else {
                // Defer entering resize until movement along the active axis exceeds the drag threshold so a stationary 3-finger hold can trigger find.
                pendingThreeFingerStartCoordRef.current = centroidCoord;
            }
        };

        target.addEventListener('touchstart', handleThreeFingerStart, { passive: false });
        return () => target.removeEventListener('touchstart', handleThreeFingerStart);
    }, [disableResize, orientation, resizable, touchTargetRef]);

    return { size, setSize, enableResize, cancelPendingTouchResize, isResizing };
};
