import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { useResize } from '@project/common/app/hooks/use-resize';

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
    it('resizes horizontally on triple-finger drag and clamps to minWidth and maxWidth', async () => {
        let latestWidth = 0;
        let latestResizing = false;
        let targetEl: HTMLDivElement | null = null;
        const onResizeStart = vi.fn();
        const onResizeEnd = vi.fn();

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            const { width, isResizing } = useResize({
                initialWidth: () => 300,
                minWidth: 200,
                maxWidth: 500,
                resizable: true,
                touchTargetRef: targetRef,
                onResizeStart,
                onResizeEnd,
            });
            latestWidth = width;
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
        expect(latestWidth).toBe(300);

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

        // Drag left by 80px (and vertically by 200px, which must be ignored) -> width increases 300 -> 380.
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
        expect(latestWidth).toBe(380);

        // Drag far right past minWidth -> clamps cleanly at 200 so the list remains draggable.
        await act(async () => {
            dispatchTouch(document, 'touchmove', [
                { clientX: 900, clientY: 300 },
                { clientX: 930, clientY: 320 },
                { clientX: 960, clientY: 340 },
            ]);
        });
        expect(latestWidth).toBe(200);

        // Drag far left past maxWidth -> clamps cleanly at 500.
        await act(async () => {
            dispatchTouch(document, 'touchmove', [
                { clientX: 200, clientY: 300 },
                { clientX: 230, clientY: 320 },
                { clientX: 260, clientY: 340 },
            ]);
        });
        expect(latestWidth).toBe(500);

        await act(async () => {
            dispatchTouch(document, 'touchend', [
                { clientX: 230, clientY: 320 },
                { clientX: 260, clientY: 340 },
            ]);
        });
        expect(latestResizing).toBe(false);
        expect(onResizeEnd).toHaveBeenCalledWith(500);
    });

    it('ignores triple-finger touch when resizable is false', async () => {
        let latestWidth = 0;
        let latestResizing = false;
        let targetEl: HTMLDivElement | null = null;
        const onResizeStart = vi.fn();

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            const { width, isResizing } = useResize({
                initialWidth: () => 300,
                minWidth: 200,
                maxWidth: 500,
                resizable: false,
                touchTargetRef: targetRef,
                onResizeStart,
            });
            latestWidth = width;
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
        expect(latestWidth).toBe(300);
        expect(onResizeStart).not.toHaveBeenCalled();
    });

    it('cancels a pending three-finger resize when claimed by another gesture (e.g. three-finger hold)', async () => {
        let latestWidth = 0;
        let latestResizing = false;
        let cancelPending: () => void = () => {};
        let targetEl: HTMLDivElement | null = null;
        const onResizeStart = vi.fn();

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            const { width, isResizing, cancelPendingTouchResize } = useResize({
                initialWidth: () => 300,
                minWidth: 200,
                maxWidth: 500,
                resizable: true,
                touchTargetRef: targetRef,
                onResizeStart,
            });
            latestWidth = width;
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
        expect(latestWidth).toBe(300);
        expect(onResizeStart).not.toHaveBeenCalled();
    });
});
