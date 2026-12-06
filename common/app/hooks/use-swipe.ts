import { useEffect, useRef, useCallback } from 'react';

export type Direction = 'left' | 'right';

interface Touch {
    x: number;
    y: number;
    timestamp: number;
}

export const useSwipe = ({
    onSwipe,
    rect,
    distance,
    ms,
    enabled = true,
}: {
    onSwipe: (direction: Direction) => void;
    rect?: DOMRect;
    distance: number;
    ms: number;
    enabled?: boolean;
}) => {
    const startRef = useRef<Touch | undefined>(undefined);
    const insideRect = useCallback(
        (x: number, y: number) => {
            if (rect === undefined) {
                return true;
            }

            return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
        },
        [rect]
    );

    useEffect(() => {
        if (!enabled) {
            startRef.current = undefined;
            return;
        }

        const onTouchStart = (e: TouchEvent) => {
            const x = e.changedTouches[0].clientX;
            const y = e.changedTouches[0].clientY;

            if (insideRect(x, y)) {
                startRef.current = { x, y, timestamp: Date.now() };
            }
        };

        const onTouchEnd = (e: TouchEvent) => {
            const start = startRef.current;
            if (start === undefined) {
                return;
            }

            const x = e.changedTouches[0].clientX;
            const y = e.changedTouches[0].clientY;
            const dx = x - start.x;
            const dy = y - start.y;

            if (insideRect(x, y) && Date.now() - start.timestamp <= ms && Math.abs(dx) > Math.abs(dy)) {
                if (dx <= -distance) {
                    onSwipe('left');
                } else if (dx >= distance) {
                    onSwipe('right');
                }
            }

            startRef.current = undefined;
        };

        document.addEventListener('touchstart', onTouchStart);
        document.addEventListener('touchend', onTouchEnd);
        return () => {
            document.removeEventListener('touchstart', onTouchStart);
            document.removeEventListener('touchend', onTouchEnd);
        };
    }, [distance, enabled, ms, onSwipe, insideRect]);
};
