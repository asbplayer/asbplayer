import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayMode } from '@project/common/model';
import PlaybackModeSelector from '@project/common/ui/components/PlaybackModeSelector';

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
        onSelectorClosed,
    }: {
        keepManualSelectorOpen?: boolean;
        selectedPlayModes?: Set<PlayMode>;
        onSelectorClosed?: () => void;
    } = {}) => {
        act(() => {
            root.render(
                <PlaybackModeSelector
                    selectedPlayModes={selectedPlayModes}
                    onPlayMode={() => {}}
                    keepManualSelectorOpen={keepManualSelectorOpen}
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
