import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayMode } from '@project/common/model';
import PlaybackModeSelector, {
    estimatePlaybackModeSelectorSize,
} from '@project/common/ui/components/PlaybackModeSelector';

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
    return {
        __esModule: true,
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
        onBeforeOpen?: () => void | Promise<void>;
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

    it('does not open after unmounting while the before-open hook is pending', async () => {
        let resolve!: () => void;
        const pending = new Promise<void>((resolvePromise) => {
            resolve = resolvePromise;
        });
        const onSelectorOpened = vi.fn();
        renderSelector({ onBeforeOpen: () => pending, onSelectorOpened });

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
    });

    it('estimates popover width from labels and recipes with a fixed row height', () => {
        const t = (key: string) => key;
        const modesOnly = estimatePlaybackModeSelectorSize({
            t,
            playModesEnabled: true,
            hasRecipeSelect: true,
        });
        const withRecipes = estimatePlaybackModeSelectorSize({
            t,
            playModesEnabled: true,
            hasRecipeSelect: true,
            recipes: [{ name: 'My recipe' } as never],
        });
        expect(modesOnly.height).toBeGreaterThan(0);
        expect(withRecipes.height).toBe(modesOnly.height);
        expect(withRecipes.width).toBeGreaterThan(modesOnly.width);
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
