import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { useWindowSize } from '@project/common/app/ui/hooks/use-window-size';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

const originalClientWidthDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
const originalResizeObserver = globalThis.ResizeObserver;
const originalOrientationDescriptor = Object.getOwnPropertyDescriptor(window.screen, 'orientation');

const setViewportSize = (width: number, height: number, clientWidth = width) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: clientWidth });
};

beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    setViewportSize(393, 852);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();

    if (originalClientWidthDescriptor) {
        Object.defineProperty(document.documentElement, 'clientWidth', originalClientWidthDescriptor);
    } else {
        delete (document.documentElement as Partial<HTMLElement>).clientWidth;
    }

    if (originalOrientationDescriptor) {
        Object.defineProperty(window.screen, 'orientation', originalOrientationDescriptor);
    } else {
        delete (window.screen as Partial<Screen>).orientation;
    }

    globalThis.ResizeObserver = originalResizeObserver;
});

describe('useWindowSize', () => {
    it('returns the current viewport size and avoids redundant renders when unchanged', async () => {
        let latestSize: [number, number] = [0, 0];
        let renderCount = 0;

        const Harness = () => {
            renderCount++;
            latestSize = useWindowSize(true);
            return null;
        };

        await act(async () => root.render(<Harness />));
        expect(latestSize).toEqual([393, 852]);
        expect(renderCount).toBe(1);

        await act(async () => {
            window.dispatchEvent(new Event('resize'));
        });
        expect(renderCount).toBe(1);

        await act(async () => {
            setViewportSize(852, 393);
            window.dispatchEvent(new Event('resize'));
        });
        expect(latestSize).toEqual([852, 393]);
        expect(renderCount).toBe(2);
    });

    it('updates via ResizeObserver when layout resizes without a window resize event', async () => {
        let observerCallback: ResizeObserverCallback | undefined;
        let observedTarget: Element | undefined;
        let disconnected = false;

        class MockResizeObserver {
            constructor(callback: ResizeObserverCallback) {
                observerCallback = callback;
            }
            observe(target: Element) {
                observedTarget = target;
            }
            unobserve() {}
            disconnect() {
                disconnected = true;
            }
        }

        globalThis.ResizeObserver = MockResizeObserver;

        let latestSize: [number, number] = [0, 0];
        const Harness = () => {
            latestSize = useWindowSize(true);
            return null;
        };

        await act(async () => root.render(<Harness />));
        expect(observedTarget).toBe(document.documentElement);
        expect(latestSize).toEqual([393, 852]);

        await act(async () => {
            setViewportSize(852, 393);
            observerCallback?.([], {} as ResizeObserver);
        });
        expect(latestSize).toEqual([852, 393]);

        await act(async () => root.unmount());
        expect(disconnected).toBe(true);
    });

    it('rechecks dimensions after orientation change when iOS updates layout asynchronously', async () => {
        const orientationTarget = new EventTarget();
        Object.defineProperty(window.screen, 'orientation', {
            configurable: true,
            value: orientationTarget,
        });

        let latestSize: [number, number] = [0, 0];
        const Harness = () => {
            latestSize = useWindowSize(true);
            return null;
        };

        await act(async () => root.render(<Harness />));
        expect(latestSize).toEqual([393, 852]);

        // Simulate iOS firing orientation change before viewport dimensions update,
        // then settling after the rotation transition finishes.
        await act(async () => {
            orientationTarget.dispatchEvent(new Event('change'));
        });
        expect(latestSize).toEqual([393, 852]);

        await act(async () => {
            setViewportSize(852, 393);
            vi.advanceTimersByTime(300);
        });
        expect(latestSize).toEqual([852, 393]);
    });

    it('does not overwrite a settled landscape width with a transient stale orientation event', async () => {
        const orientationTarget = new EventTarget();
        Object.defineProperty(window.screen, 'orientation', {
            configurable: true,
            value: orientationTarget,
        });

        let latestSize: [number, number] = [0, 0];
        const Harness = () => {
            latestSize = useWindowSize(true);
            return null;
        };

        await act(async () => root.render(<Harness />));

        await act(async () => {
            setViewportSize(852, 393);
            window.dispatchEvent(new Event('resize'));
        });
        expect(latestSize).toEqual([852, 393]);

        // Even if orientation change fires synchronously while dimensions transiently report portrait,
        // it waits for the next frame/settle rather than immediately collapsing back to portrait.
        await act(async () => {
            setViewportSize(393, 852);
            orientationTarget.dispatchEvent(new Event('change'));
        });
        expect(latestSize).toEqual([852, 393]);

        await act(async () => {
            setViewportSize(852, 393);
            vi.advanceTimersByTime(300);
        });
        expect(latestSize).toEqual([852, 393]);
    });

    it('stays inactive and returns [0, 0] when disabled', async () => {
        let latestSize: [number, number] = [-1, -1];
        const Harness = () => {
            latestSize = useWindowSize(false);
            return null;
        };

        await act(async () => root.render(<Harness />));
        expect(latestSize).toEqual([0, 0]);

        await act(async () => {
            setViewportSize(852, 393);
            window.dispatchEvent(new Event('resize'));
        });
        expect(latestSize).toEqual([0, 0]);
    });
});
