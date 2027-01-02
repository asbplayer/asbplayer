import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayMode } from '@project/common/model';
import PlaybackModeSelector from '@project/common/ui/components/PlaybackModeSelector';
import type { PlaybackModeSelectorSize } from '@project/common/ui/components/PlaybackModeSelector';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type MockSelectorProps = {
    open: boolean;
    selectedPlayModes: Set<PlayMode>;
    slotProps?: {
        paper?: {
            onMouseEnter?: () => void;
            onMouseLeave?: () => void;
        };
    };
};

vi.mock('@project/common/ui/components/PlayModeSelector', () => {
    const PlayModeSelectorContent = React.forwardRef<HTMLDivElement>(function MockPlayModeSelectorContent(_props, ref) {
        return React.createElement('div', { ref });
    });

    return {
        __esModule: true,
        PlayModeSelectorContent,
        default: ({ open, selectedPlayModes, slotProps }: MockSelectorProps) =>
            open
                ? React.createElement('div', {
                      'data-testid': 'playback-mode-selector',
                      'data-selected-play-modes': [...selectedPlayModes].join(','),
                      onMouseEnter: slotProps?.paper?.onMouseEnter,
                      onMouseLeave: slotProps?.paper?.onMouseLeave,
                  })
                : null,
    };
});

describe('PlaybackModeSelector hover behavior', () => {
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
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    const renderSelector = ({
        keepManualSelectorOpen,
        selectedPlayModes = new Set([PlayMode.normal]),
        onBeforeOpen,
        onSelectorOpened,
        onSelectorClosed,
    }: {
        keepManualSelectorOpen?: boolean;
        selectedPlayModes?: Set<PlayMode>;
        onBeforeOpen?: (size: PlaybackModeSelectorSize) => Promise<void>;
        onSelectorOpened?: () => void;
        onSelectorClosed?: () => void;
    } = {}) => {
        act(() => {
            root.render(
                <PlaybackModeSelector
                    selectedPlayModes={selectedPlayModes}
                    onPlayMode={() => {}}
                    keepManualSelectorOpen={keepManualSelectorOpen}
                    onBeforeOpen={onBeforeOpen}
                    onSelectorOpened={onSelectorOpened}
                    onSelectorClosed={onSelectorClosed}
                    renderButton={({ anchorRef, onClick, onMouseEnter, onMouseLeave }) => (
                        <button
                            ref={anchorRef}
                            onClick={onClick}
                            onMouseEnter={onMouseEnter}
                            onMouseLeave={onMouseLeave}
                        >
                            open
                        </button>
                    )}
                />
            );
        });
    };

    const selector = () => document.querySelector('[data-testid="playback-mode-selector"]');

    const dispatchMouseEvent = (type: 'mouseover' | 'mouseout') => {
        act(() => {
            selector()?.dispatchEvent(new MouseEvent(type, { bubbles: true }));
        });
    };

    it('applies the same hover leave timeout after manual button opening', () => {
        const onSelectorClosed = vi.fn();
        renderSelector({ onSelectorClosed });

        act(() => {
            document.querySelector('button')?.click();
        });
        dispatchMouseEvent('mouseover');
        dispatchMouseEvent('mouseout');

        act(() => void vi.advanceTimersByTime(999));
        expect(selector()).not.toBeNull();

        act(() => void vi.advanceTimersByTime(1));
        expect(selector()).toBeNull();
        expect(onSelectorClosed).toHaveBeenCalledTimes(1);
    });

    it('reports closure when the open selector is removed', () => {
        const onSelectorClosed = vi.fn();
        renderSelector({ onSelectorClosed });

        act(() => document.querySelector('button')?.click());
        expect(selector()).not.toBeNull();

        act(() => root.render(null));
        expect(onSelectorClosed).toHaveBeenCalledTimes(1);
    });

    it('waits for an async before-open hook before opening and reporting opened', async () => {
        let resolve!: () => void;
        const pending = new Promise<void>((resolvePromise) => {
            resolve = resolvePromise;
        });
        const onBeforeOpen = vi.fn(() => pending);
        const onSelectorOpened = vi.fn();
        renderSelector({ onBeforeOpen, onSelectorOpened });

        act(() => {
            document.querySelector('button')?.click();
        });
        expect(onBeforeOpen).toHaveBeenCalledTimes(1);
        expect(selector()).toBeNull();
        expect(onSelectorOpened).not.toHaveBeenCalled();

        await act(async () => {
            resolve();
            await pending;
        });
        expect(selector()).not.toBeNull();
        expect(onSelectorOpened).toHaveBeenCalledTimes(1);
    });

    it('does not open or report closure after unmounting while the before-open hook is pending', async () => {
        let resolve!: () => void;
        const pending = new Promise<void>((resolvePromise) => {
            resolve = resolvePromise;
        });
        const onSelectorOpened = vi.fn();
        const onSelectorClosed = vi.fn();
        renderSelector({ onBeforeOpen: () => pending, onSelectorOpened, onSelectorClosed });

        act(() => {
            document.querySelector('button')?.click();
        });
        act(() => root.render(null));

        await act(async () => {
            resolve();
            await pending;
            await Promise.resolve();
        });
        expect(selector()).toBeNull();
        expect(onSelectorOpened).not.toHaveBeenCalled();
        expect(onSelectorClosed).not.toHaveBeenCalled();
    });

    it('does not open or report closure when the before-open hook rejects', async () => {
        let reject!: (error: Error) => void;
        const pending = new Promise<void>((_resolve, rejectPromise) => {
            reject = rejectPromise;
        });
        const onSelectorOpened = vi.fn();
        const onSelectorClosed = vi.fn();
        renderSelector({ onBeforeOpen: () => pending, onSelectorOpened, onSelectorClosed });

        act(() => document.querySelector('button')?.click());
        await act(async () => {
            reject(new Error('resize failed'));
            await pending.catch(() => undefined);
            await Promise.resolve();
        });

        expect(selector()).toBeNull();
        expect(onSelectorOpened).not.toHaveBeenCalled();
        expect(onSelectorClosed).not.toHaveBeenCalled();
    });

    it('keeps a manually opened selector open when manual auto-hide is disabled', () => {
        renderSelector({ keepManualSelectorOpen: true });

        act(() => {
            document.querySelector('button')?.click();
        });
        dispatchMouseEvent('mouseover');
        dispatchMouseEvent('mouseout');

        act(() => void vi.advanceTimersByTime(3001));
        expect(selector()).not.toBeNull();
    });
});
