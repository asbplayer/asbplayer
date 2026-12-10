import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useSnackbar from '@project/common/ui/hooks/use-snackbar';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface TestProps {
    readonly requestedOpen: boolean;
    readonly onClose: () => void;
}

function TestSnackbar({ requestedOpen, onClose }: TestProps) {
    const snackbar = useSnackbar({ open: requestedOpen, onClose });
    return (
        <button data-open={snackbar.open} onMouseEnter={snackbar.onMouseEnter} onMouseLeave={snackbar.onMouseLeave} />
    );
}

describe('useSnackbar', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.useFakeTimers();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
        vi.useRealTimers();
    });

    const renderSnackbar = (requestedOpen: boolean, onClose: () => void) => {
        act(() => {
            root.render(<TestSnackbar requestedOpen={requestedOpen} onClose={onClose} />);
        });
    };

    it('closes after six seconds', () => {
        const onClose = vi.fn();
        renderSnackbar(true, onClose);

        act(() => void vi.advanceTimersByTime(5_999));
        expect(onClose).not.toHaveBeenCalled();
        expect(container.querySelector('button')?.dataset.open).toBe('true');

        act(() => void vi.advanceTimersByTime(1));
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(container.querySelector('button')?.dataset.open).toBe('false');
    });

    it('stays open while hovered and closes one second after unhovering', () => {
        const onClose = vi.fn();
        renderSnackbar(true, onClose);
        const button = container.querySelector('button')!;

        void act(() => button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
        act(() => void vi.advanceTimersByTime(6_000));
        expect(onClose).not.toHaveBeenCalled();

        void act(() => button.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
        act(() => void vi.advanceTimersByTime(999));
        expect(onClose).not.toHaveBeenCalled();

        act(() => void vi.advanceTimersByTime(1));
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
