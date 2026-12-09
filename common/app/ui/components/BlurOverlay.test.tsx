import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ThemeProvider } from '@mui/material/styles';
import { createTheme } from '@project/common/ui/theme';
import BlurOverlay from '@project/common/app/ui/components/BlurOverlay';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
const originalResizeObserver = globalThis.ResizeObserver;

const dispatchPointer = (
    target: EventTarget,
    type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    { pointerId = 1, pointerType = 'touch', clientX = 0, clientY = 0, button = 0 } = {}
) => {
    const event = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
    Object.defineProperties(event, {
        pointerId: { value: pointerId },
        pointerType: { value: pointerType },
        clientX: { value: clientX },
        clientY: { value: clientY },
        button: { value: button },
    });
    target.dispatchEvent(event);
    return event;
};

beforeEach(() => {
    globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
    };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    globalThis.ResizeObserver = originalResizeObserver;
});

describe('BlurOverlay', () => {
    it('supports dragging and resizing with touch pointer events without bubbling touchstart to document', async () => {
        const theme = createTheme('dark');
        const onDocumentTouchStart = vi.fn();
        document.addEventListener('touchstart', onDocumentTouchStart);

        const Harness = () => {
            const boxRef = useRef<HTMLDivElement>(null);
            return (
                <ThemeProvider theme={theme}>
                    <div ref={boxRef} style={{ position: 'relative', width: 800, height: 600 }}>
                        <BlurOverlay anchorRef={boxRef} containerRef={boxRef} />
                    </div>
                </ThemeProvider>
            );
        };

        try {
            await act(async () => root.render(<Harness />));
            const box = container.firstElementChild as HTMLDivElement;
            vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
            const overlay = box.firstElementChild as HTMLDivElement;
            const initialLeft = parseFloat(overlay.style.left);
            const initialTop = parseFloat(overlay.style.top);
            const initialWidth = parseFloat(overlay.style.width);

            await act(async () => {
                overlay.dispatchEvent(new Event('touchstart', { bubbles: true, cancelable: true }));
                dispatchPointer(overlay, 'pointerdown', { pointerId: 7, clientX: 100, clientY: 320 });
                dispatchPointer(window, 'pointermove', { pointerId: 7, clientX: 160, clientY: 350 });
                dispatchPointer(window, 'pointerup', { pointerId: 7, clientX: 160, clientY: 350 });
            });
            expect(onDocumentTouchStart).not.toHaveBeenCalled();
            expect(parseFloat(overlay.style.left)).toBe(initialLeft + 60);
            expect(parseFloat(overlay.style.top)).toBe(initialTop + 30);

            // Resize east handle (4th handle: nw, n, ne, e).
            const eastHandle = overlay.children[3] as HTMLDivElement;
            await act(async () => {
                dispatchPointer(eastHandle, 'pointerdown', { pointerId: 8, clientX: 500, clientY: 360 });
                dispatchPointer(window, 'pointermove', { pointerId: 8, clientX: 550, clientY: 360 });
                dispatchPointer(window, 'pointerup', { pointerId: 8, clientX: 550, clientY: 360 });
            });
            expect(parseFloat(overlay.style.width)).toBe(initialWidth + 50);
        } finally {
            document.removeEventListener('touchstart', onDocumentTouchStart);
        }
    });
});
