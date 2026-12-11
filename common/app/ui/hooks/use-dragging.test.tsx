import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useDragging } from '@project/common/app/ui/hooks/use-dragging';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('allows a drag to start in the subtitle list and ignores presses on its resize handle', async () => {
    const container = document.body.appendChild(document.createElement('div'));
    const root = createRoot(container);
    const Harness = () => {
        const targetRef = useRef<HTMLDivElement>(null);
        const { dragging, draggingStartLocation, draggingCurrentLocation } = useDragging({
            targetRef,
            holdToDragMs: 750,
        });
        return (
            <>
                <div ref={targetRef}>Subtitle list</div>
                <button>Resize handle</button>
                <output>
                    {dragging ? `${draggingStartLocation?.clientY} to ${draggingCurrentLocation?.clientY}` : 'Idle'}
                </output>
            </>
        );
    };
    const mouseEvent = (type: string, clientY: number) =>
        new MouseEvent(type, { bubbles: true, clientX: 100, clientY });

    vi.useFakeTimers();
    try {
        await act(async () => root.render(<Harness />));
        const list = container.querySelector('div')!;
        const handle = container.querySelector('button')!;
        const selection = container.querySelector('output')!;

        await act(async () => void handle.dispatchEvent(mouseEvent('mousedown', 20)));
        await act(async () => void vi.advanceTimersByTime(800));
        await act(async () => void list.dispatchEvent(mouseEvent('mousemove', 80)));
        expect(selection.textContent).toBe('Idle');
        await act(async () => void list.dispatchEvent(mouseEvent('mouseup', 80)));

        await act(async () => void list.dispatchEvent(mouseEvent('mousedown', 30)));
        await act(async () => void vi.advanceTimersByTime(800));
        await act(async () => void handle.dispatchEvent(mouseEvent('mousemove', 100)));
        expect(selection.textContent).toBe('30 to 100');
        await act(async () => void handle.dispatchEvent(mouseEvent('mouseup', 100)));
        expect(selection.textContent).toBe('Idle');
    } finally {
        await act(async () => root.unmount());
        container.remove();
        vi.useRealTimers();
    }
});
