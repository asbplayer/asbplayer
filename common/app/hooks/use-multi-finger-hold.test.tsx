import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { ScreenLocation } from '@project/common/app/hooks/use-dragging';
import { useMultiFingerHold } from '@project/common/app/hooks/use-multi-finger-hold';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

const dispatchTouch = (
    target: EventTarget,
    type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
    points: Array<{ identifier: number; clientX: number; clientY: number }>
) => {
    const event = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent;
    Object.defineProperty(event, 'touches', { value: points });
    target.dispatchEvent(event);
    return event;
};

beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
});

describe('useMultiFingerHold', () => {
    it('fires onHold after holding two fingers still and suppresses only the liftoff click', async () => {
        const onHold = vi.fn<(location: ScreenLocation) => void>();
        const onRowClick = vi.fn();
        let targetEl: HTMLDivElement | null = null;
        let rowEl: HTMLButtonElement | null = null;

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            const [selecting, setSelecting] = useState(false);
            useMultiFingerHold({
                targetRef,
                touchCount: 2,
                holdMs: 600,
                enabled: !selecting,
                onHold: (location) => {
                    setSelecting(true);
                    onHold(location);
                },
            });
            return (
                <div
                    ref={(node) => {
                        targetRef.current = node;
                        targetEl = node;
                    }}
                >
                    <button
                        ref={(node) => {
                            rowEl = node;
                        }}
                        onClick={onRowClick}
                    />
                </div>
            );
        };

        await act(async () => root.render(<Harness />));

        await act(async () => {
            const startEvent = dispatchTouch(targetEl!, 'touchstart', [
                { identifier: 1, clientX: 100, clientY: 100 },
                { identifier: 2, clientX: 140, clientY: 120 },
            ]);
            expect(startEvent.defaultPrevented).toBe(true);
        });

        await act(async () => vi.advanceTimersByTime(599));
        expect(onHold).not.toHaveBeenCalled();

        await act(async () => vi.advanceTimersByTime(1));
        expect(onHold).toHaveBeenCalledTimes(1);
        expect(onHold).toHaveBeenCalledWith({ clientX: 120, clientY: 110 });

        // Synthetic click on liftoff is suppressed even after enabled flips false.
        await act(async () => {
            dispatchTouch(window, 'touchend', []);
            rowEl!.click();
        });
        expect(onRowClick).not.toHaveBeenCalled();

        // A subsequent real tap immediately clears suppression and clicks through.
        await act(async () => {
            dispatchTouch(targetEl!, 'touchstart', [{ identifier: 3, clientX: 120, clientY: 160 }]);
            dispatchTouch(window, 'touchend', []);
            rowEl!.click();
        });
        expect(onRowClick).toHaveBeenCalledTimes(1);
    });

    it('fires a three-finger hold after 1000ms without firing a sibling two-finger hold', async () => {
        const onTwoFingerHold = vi.fn();
        const onThreeFingerHold = vi.fn<(location: ScreenLocation) => void>();
        const onThreeFingerRelease = vi.fn();
        let targetEl: HTMLDivElement | null = null;

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            useMultiFingerHold({
                targetRef,
                touchCount: 2,
                holdMs: 600,
                enabled: true,
                onHold: onTwoFingerHold,
            });
            useMultiFingerHold({
                targetRef,
                touchCount: 3,
                holdMs: 1000,
                enabled: true,
                onHold: onThreeFingerHold,
                onReleaseAfterHold: onThreeFingerRelease,
            });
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

        // Realistic staggered touch landing: 2 fingers briefly before the 3rd lands.
        await act(async () => {
            dispatchTouch(targetEl!, 'touchstart', [
                { identifier: 1, clientX: 100, clientY: 100 },
                { identifier: 2, clientX: 130, clientY: 130 },
            ]);
            vi.advanceTimersByTime(50);
            dispatchTouch(targetEl!, 'touchstart', [
                { identifier: 1, clientX: 100, clientY: 100 },
                { identifier: 2, clientX: 130, clientY: 130 },
                { identifier: 3, clientX: 160, clientY: 160 },
            ]);
        });

        await act(async () => vi.advanceTimersByTime(999));
        expect(onTwoFingerHold).not.toHaveBeenCalled();
        expect(onThreeFingerHold).not.toHaveBeenCalled();

        await act(async () => vi.advanceTimersByTime(1));
        expect(onTwoFingerHold).not.toHaveBeenCalled();
        expect(onThreeFingerHold).toHaveBeenCalledTimes(1);
        expect(onThreeFingerHold).toHaveBeenCalledWith({ clientX: 130, clientY: 130 });
        expect(onThreeFingerRelease).not.toHaveBeenCalled();

        // Lifting the final finger after a triggered hold invokes onReleaseAfterHold once.
        await act(async () => {
            dispatchTouch(window, 'touchend', [{ identifier: 3, clientX: 160, clientY: 160 }]);
        });
        expect(onThreeFingerRelease).not.toHaveBeenCalled();

        await act(async () => {
            dispatchTouch(window, 'touchend', []);
        });
        expect(onThreeFingerRelease).toHaveBeenCalledTimes(1);
    });

    it('cancels when fingers move past tolerance (scrolling, pinching, or three-finger resize)', async () => {
        const onHold = vi.fn();
        let targetEl: HTMLDivElement | null = null;

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            useMultiFingerHold({ targetRef, touchCount: 2, holdMs: 600, enabled: true, onHold });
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
                { identifier: 1, clientX: 100, clientY: 100 },
                { identifier: 2, clientX: 140, clientY: 100 },
            ]);
            // Pinch outward keeps midpoint unchanged while each finger moves 20px.
            dispatchTouch(window, 'touchmove', [
                { identifier: 1, clientX: 80, clientY: 100 },
                { identifier: 2, clientX: 160, clientY: 100 },
            ]);
            vi.advanceTimersByTime(1000);
        });
        expect(onHold).not.toHaveBeenCalled();
    });

    it('cancels when a finger lifts before holdMs elapses', async () => {
        const onHold = vi.fn();
        let targetEl: HTMLDivElement | null = null;

        const Harness = () => {
            const targetRef = useRef<HTMLDivElement>(null);
            useMultiFingerHold({ targetRef, touchCount: 3, holdMs: 1000, enabled: true, onHold });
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
                { identifier: 1, clientX: 100, clientY: 100 },
                { identifier: 2, clientX: 130, clientY: 100 },
                { identifier: 3, clientX: 160, clientY: 100 },
            ]);
            vi.advanceTimersByTime(700);
            dispatchTouch(window, 'touchend', [
                { identifier: 2, clientX: 130, clientY: 100 },
                { identifier: 3, clientX: 160, clientY: 100 },
            ]);
            vi.advanceTimersByTime(500);
        });
        expect(onHold).not.toHaveBeenCalled();
    });
});
