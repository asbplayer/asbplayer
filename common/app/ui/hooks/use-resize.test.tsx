import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { useResize } from '@project/common/app/ui/hooks/use-resize';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

const dispatchTouch = (
    target: EventTarget,
    type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
    points: Array<{ clientX: number; clientY: number }>
) => {
    const event = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent;
    Object.defineProperty(event, 'touches', { value: points });
    target.dispatchEvent(event);
    return event;
};

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
});

describe('useResize', () => {
    it('resizes horizontally on triple-finger drag and clamps to minSize and maxSize', async () => {
        let latestSize = 0;
        let latestResizing = false;
        let targetEl: HTMLDivElement | null = null;
        const onResizeStart = vi.fn();
        const onResizeEnd = vi.fn();

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            const { size, isResizing } = useResize({
                initialSize: () => 300,
                minSize: 200,
                maxSize: 500,
                resizable: true,
                touchTargetRef: targetRef,
                onResizeStart,
                onResizeEnd,
            });
            latestSize = size;
            latestResizing = isResizing;
            return (
                <div
                    ref={(node) => {
                        targetRef.current = node;
                        targetEl = node;
                    }}
                />
            );
        };

        await act(async () => root.render(<Harness />));
        expect(latestSize).toBe(300);

        await act(async () => {
            const startEvent = dispatchTouch(targetEl!, 'touchstart', [
                { clientX: 600, clientY: 100 },
                { clientX: 630, clientY: 120 },
                { clientX: 660, clientY: 140 },
            ]);
            expect(startEvent.defaultPrevented).toBe(true);
        });
        // Stationary three-finger touch stays pending until horizontal movement exceeds drag threshold.
        expect(latestResizing).toBe(false);
        expect(onResizeStart).not.toHaveBeenCalled();

        // Drag left by 80px (and vertically by 200px, which must be ignored) -> size increases 300 -> 380.
        await act(async () => {
            const moveEvent = dispatchTouch(document, 'touchmove', [
                { clientX: 520, clientY: 300 },
                { clientX: 550, clientY: 320 },
                { clientX: 580, clientY: 340 },
            ]);
            expect(moveEvent.defaultPrevented).toBe(true);
        });
        expect(latestResizing).toBe(true);
        expect(onResizeStart).toHaveBeenCalledTimes(1);
        expect(latestSize).toBe(380);

        // Drag far right past minSize -> clamps cleanly at 200 so the list remains draggable.
        await act(async () => {
            dispatchTouch(document, 'touchmove', [
                { clientX: 900, clientY: 300 },
                { clientX: 930, clientY: 320 },
                { clientX: 960, clientY: 340 },
            ]);
        });
        expect(latestSize).toBe(200);

        // Drag far left past maxSize -> clamps cleanly at 500.
        await act(async () => {
            dispatchTouch(document, 'touchmove', [
                { clientX: 200, clientY: 300 },
                { clientX: 230, clientY: 320 },
                { clientX: 260, clientY: 340 },
            ]);
        });
        expect(latestSize).toBe(500);

        await act(async () => {
            dispatchTouch(document, 'touchend', [
                { clientX: 230, clientY: 320 },
                { clientX: 260, clientY: 340 },
            ]);
        });
        expect(latestResizing).toBe(false);
        expect(onResizeEnd).toHaveBeenCalledWith(500);
    });

    it('resizes vertically in portrait orientation on triple-finger drag', async () => {
        let latestSize = 0;
        let targetEl: HTMLDivElement | null = null;
        const onResizeEnd = vi.fn();

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            const { size } = useResize({
                initialSize: () => 400,
                minSize: 150,
                maxSize: 560,
                resizable: true,
                orientation: 'vertical',
                touchTargetRef: targetRef,
                onResizeEnd,
            });
            latestSize = size;
            return (
                <div
                    ref={(node) => {
                        targetRef.current = node;
                        targetEl = node;
                    }}
                />
            );
        };

        await act(async () => root.render(<Harness />));
        await act(async () => {
            dispatchTouch(targetEl!, 'touchstart', [
                { clientX: 100, clientY: 500 },
                { clientX: 150, clientY: 520 },
                { clientX: 200, clientY: 540 },
            ]);
            // Drag upward by 60px -> vertical size increases 400 -> 460.
            dispatchTouch(document, 'touchmove', [
                { clientX: 250, clientY: 440 },
                { clientX: 300, clientY: 460 },
                { clientX: 350, clientY: 480 },
            ]);
        });
        expect(latestSize).toBe(460);

        await act(async () => {
            dispatchTouch(document, 'touchend', [
                { clientX: 300, clientY: 460 },
                { clientX: 350, clientY: 480 },
            ]);
        });
        expect(onResizeEnd).toHaveBeenCalledWith(460);
    });

    it('ignores triple-finger touch when resizable is false', async () => {
        let latestSize = 0;
        let latestResizing = false;
        let targetEl: HTMLDivElement | null = null;
        const onResizeStart = vi.fn();

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            const { size, isResizing } = useResize({
                initialSize: () => 300,
                minSize: 200,
                maxSize: 500,
                resizable: false,
                touchTargetRef: targetRef,
                onResizeStart,
            });
            latestSize = size;
            latestResizing = isResizing;
            return (
                <div
                    ref={(node) => {
                        targetRef.current = node;
                        targetEl = node;
                    }}
                />
            );
        };

        await act(async () => root.render(<Harness />));

        await act(async () => {
            dispatchTouch(targetEl!, 'touchstart', [
                { clientX: 600, clientY: 100 },
                { clientX: 630, clientY: 120 },
                { clientX: 660, clientY: 140 },
            ]);
            dispatchTouch(document, 'touchmove', [
                { clientX: 500, clientY: 100 },
                { clientX: 530, clientY: 120 },
                { clientX: 560, clientY: 140 },
            ]);
        });
        expect(latestResizing).toBe(false);
        expect(latestSize).toBe(300);
        expect(onResizeStart).not.toHaveBeenCalled();
    });

    it('cancels a pending three-finger resize when claimed by another gesture (e.g. three-finger hold)', async () => {
        let latestSize = 0;
        let latestResizing = false;
        let cancelPending: () => void = () => {};
        let targetEl: HTMLDivElement | null = null;
        const onResizeStart = vi.fn();

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            const { size, isResizing, cancelPendingTouchResize } = useResize({
                initialSize: () => 300,
                minSize: 200,
                maxSize: 500,
                resizable: true,
                touchTargetRef: targetRef,
                onResizeStart,
            });
            latestSize = size;
            latestResizing = isResizing;
            cancelPending = cancelPendingTouchResize;
            return (
                <div
                    ref={(node) => {
                        targetRef.current = node;
                        targetEl = node;
                    }}
                />
            );
        };

        await act(async () => root.render(<Harness />));

        await act(async () => {
            dispatchTouch(targetEl!, 'touchstart', [
                { clientX: 600, clientY: 100 },
                { clientX: 630, clientY: 120 },
                { clientX: 660, clientY: 140 },
            ]);
            cancelPending();
            dispatchTouch(document, 'touchmove', [
                { clientX: 520, clientY: 100 },
                { clientX: 550, clientY: 120 },
                { clientX: 580, clientY: 140 },
            ]);
        });
        expect(latestResizing).toBe(false);
        expect(latestSize).toBe(300);
        expect(onResizeStart).not.toHaveBeenCalled();
    });

    it('snaps near snapSize during vertical drag with positive growthDirection and breaks free in either direction', async () => {
        let latestSize = 0;
        let targetEl: HTMLDivElement | null = null;
        const onResize = vi.fn();
        const onResizeEnd = vi.fn();

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            const { size } = useResize({
                initialSize: () => 200,
                minSize: 180,
                maxSize: 500,
                snapSize: 221,
                resizable: true,
                orientation: 'vertical',
                growthDirection: 'positive',
                touchTargetRef: targetRef,
                onResize,
                onResizeEnd,
            });
            latestSize = size;
            return (
                <div
                    ref={(node) => {
                        targetRef.current = node;
                        targetEl = node;
                    }}
                />
            );
        };

        await act(async () => root.render(<Harness />));

        // Drag downward from 200 into the snap band (raw 215 -> snaps to 221).
        await act(async () => {
            dispatchTouch(targetEl!, 'touchstart', [
                { clientX: 100, clientY: 300 },
                { clientX: 150, clientY: 300 },
                { clientX: 200, clientY: 300 },
            ]);
            dispatchTouch(document, 'touchmove', [
                { clientX: 100, clientY: 315 },
                { clientX: 150, clientY: 315 },
                { clientX: 200, clientY: 315 },
            ]);
        });
        expect(latestSize).toBe(221);
        expect(onResize).toHaveBeenLastCalledWith(221);

        // Small incremental moves stay snapped inside the detent, then break free past 12px (raw 236).
        await act(async () => {
            dispatchTouch(document, 'touchmove', [
                { clientX: 100, clientY: 328 },
                { clientX: 150, clientY: 328 },
                { clientX: 200, clientY: 328 },
            ]);
        });
        expect(latestSize).toBe(221);

        await act(async () => {
            dispatchTouch(document, 'touchmove', [
                { clientX: 100, clientY: 336 },
                { clientX: 150, clientY: 336 },
                { clientX: 200, clientY: 336 },
            ]);
        });
        expect(latestSize).toBe(236);
        expect(onResize).toHaveBeenLastCalledWith(236);

        // Dragging back upward re-engages the snap at 221 and releases with the exact snapped value.
        await act(async () => {
            dispatchTouch(document, 'touchmove', [
                { clientX: 100, clientY: 318 },
                { clientX: 150, clientY: 318 },
                { clientX: 200, clientY: 318 },
            ]);
        });
        expect(latestSize).toBe(221);

        await act(async () => {
            dispatchTouch(document, 'touchend', [{ clientX: 100, clientY: 318 }]);
        });
        expect(onResizeEnd).toHaveBeenCalledWith(221);

        // Starting a fresh drag upward from the snapped position breaks free above 12px too (raw 206).
        await act(async () => {
            dispatchTouch(targetEl!, 'touchstart', [
                { clientX: 100, clientY: 300 },
                { clientX: 150, clientY: 300 },
                { clientX: 200, clientY: 300 },
            ]);
            dispatchTouch(document, 'touchmove', [
                { clientX: 100, clientY: 285 },
                { clientX: 150, clientY: 285 },
                { clientX: 200, clientY: 285 },
            ]);
        });
        expect(latestSize).toBe(206);
    });
});
