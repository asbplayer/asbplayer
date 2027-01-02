import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PlayMode } from '@project/common';
import PlayModeSelector, { PlayModeSelectorContent } from '@project/common/ui/components/PlayModeSelector';

const playbackModeOverlayAutoHideDurationMouseLeave = 1000;

export interface PlaybackModeSelectorSize {
    width: number;
    height: number;
}

type SelectorProps = Omit<
    React.ComponentProps<typeof PlayModeSelector>,
    'anchorEl' | 'onClose' | 'onPlayMode' | 'open' | 'selectedPlayModes' | 'slotProps'
>;

interface PlaybackModeSelectorButtonProps {
    open: boolean;
    anchorRef: React.RefObject<HTMLButtonElement | null>;
    onClick: React.MouseEventHandler<HTMLButtonElement>;
    onMouseEnter: React.MouseEventHandler<HTMLButtonElement>;
    onMouseLeave: React.MouseEventHandler<HTMLButtonElement>;
}

interface Props {
    selectedPlayModes: Set<PlayMode>;
    onPlayMode: (playMode: PlayMode) => void;
    renderButton: (props: PlaybackModeSelectorButtonProps) => React.ReactNode;
    keepManualSelectorOpen?: boolean;
    onBeforeOpen?: (size: PlaybackModeSelectorSize) => Promise<void>;
    onSelectorOpened?: () => void;
    onSelectorClosed?: () => void;
    selectorProps?: SelectorProps;
}

export default function PlaybackModeSelector({
    selectedPlayModes,
    onPlayMode,
    renderButton,
    keepManualSelectorOpen = false,
    onBeforeOpen,
    onSelectorOpened,
    onSelectorClosed,
    selectorProps,
}: Props) {
    const [open, setOpen] = useState(false);
    const [anchorEl, setAnchorEl] = useState<HTMLElement>();
    const [measuringAnchor, setMeasuringAnchor] = useState<HTMLElement>();
    const buttonRef = useRef<HTMLButtonElement>(null);
    const measureContentRef = useRef<HTMLDivElement>(null);
    const mountedRef = useRef(true);
    const openingRef = useRef(false);
    const hoveredRef = useRef(false);
    const autoHideTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const onBeforeOpenRef = useRef(onBeforeOpen);
    const onSelectorOpenedRef = useRef(onSelectorOpened);
    const onSelectorClosedRef = useRef(onSelectorClosed);
    onBeforeOpenRef.current = onBeforeOpen;
    onSelectorOpenedRef.current = onSelectorOpened;
    onSelectorClosedRef.current = onSelectorClosed;

    const cancelAutoHide = useCallback(() => {
        if (autoHideTimeoutRef.current === undefined) return;

        clearTimeout(autoHideTimeoutRef.current);
        autoHideTimeoutRef.current = undefined;
    }, []);

    const closeSelector = useCallback(() => {
        cancelAutoHide();
        hoveredRef.current = false;
        setOpen(false);
        setAnchorEl(undefined);
    }, [cancelAutoHide]);

    const startAutoHide = useCallback(
        (duration: number) => {
            cancelAutoHide();
            if (hoveredRef.current) return;

            autoHideTimeoutRef.current = setTimeout(() => {
                autoHideTimeoutRef.current = undefined;
                closeSelector();
            }, duration);
        },
        [cancelAutoHide, closeSelector]
    );

    const handleMouseEnter = useCallback(() => {
        if (hoveredRef.current) return;

        hoveredRef.current = true;
        cancelAutoHide();
    }, [cancelAutoHide]);

    const handleMouseLeave = useCallback(() => {
        if (!hoveredRef.current) return;

        hoveredRef.current = false;
        if (keepManualSelectorOpen) return;

        startAutoHide(playbackModeOverlayAutoHideDurationMouseLeave);
    }, [keepManualSelectorOpen, startAutoHide]);

    const handleButtonClick = useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            if (openingRef.current) return;
            cancelAutoHide();
            const anchor = event.currentTarget;
            if (onBeforeOpenRef.current === undefined) {
                setAnchorEl(anchor);
                setOpen(true);
                return;
            }
            openingRef.current = true;
            setMeasuringAnchor(anchor);
        },
        [cancelAutoHide]
    );

    useLayoutEffect(() => {
        if (measuringAnchor === undefined) return;
        const anchor = measuringAnchor;
        const rect = measureContentRef.current?.getBoundingClientRect();
        const size: PlaybackModeSelectorSize = {
            width: Math.ceil(rect?.width ?? 0),
            height: Math.ceil(rect?.height ?? 0),
        };
        setMeasuringAnchor(undefined);

        const openSelector = () => {
            if (!mountedRef.current) return;
            setAnchorEl(anchor);
            setOpen(true);
            if (!keepManualSelectorOpen && !hoveredRef.current) {
                startAutoHide(playbackModeOverlayAutoHideDurationMouseLeave);
            }
        };
        const beforeOpen = onBeforeOpenRef.current;
        if (beforeOpen === undefined) {
            openingRef.current = false;
            openSelector();
            return;
        }
        let result: Promise<void>;
        try {
            result = beforeOpen(size);
        } catch {
            openingRef.current = false;
            return;
        }
        void result.then(
            () => {
                openingRef.current = false;
                openSelector();
            },
            () => {
                openingRef.current = false;
            }
        );
    }, [keepManualSelectorOpen, measuringAnchor, startAutoHide]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    useEffect(() => cancelAutoHide, [cancelAutoHide]);

    useEffect(() => {
        if (!open) return;
        onSelectorOpenedRef.current?.();
        return () => onSelectorClosedRef.current?.();
    }, [open]);

    return (
        <>
            {renderButton({
                open,
                anchorRef: buttonRef,
                onClick: handleButtonClick,
                onMouseEnter: handleMouseEnter,
                onMouseLeave: handleMouseLeave,
            })}
            {measuringAnchor !== undefined && (
                <div
                    aria-hidden="true"
                    style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        width: 0,
                        height: 0,
                        overflow: 'hidden',
                        visibility: 'hidden',
                        pointerEvents: 'none',
                    }}
                >
                    <PlayModeSelectorContent
                        ref={measureContentRef}
                        measure
                        listStyle={selectorProps?.listStyle}
                        selectedPlayModes={selectedPlayModes}
                        onPlayMode={onPlayMode}
                        recipes={selectorProps?.recipes}
                        activeRecipeId={selectorProps?.activeRecipeId}
                        onRecipeSelect={selectorProps?.onRecipeSelect}
                        playModesEnabled={selectorProps?.playModesEnabled}
                    />
                </div>
            )}
            {open && (
                <PlayModeSelector
                    {...selectorProps}
                    disableAutoFocus={true}
                    disableRestoreFocus={true}
                    open={open}
                    anchorEl={anchorEl}
                    onClose={closeSelector}
                    selectedPlayModes={selectedPlayModes}
                    onPlayMode={onPlayMode}
                    slotProps={{
                        paper: {
                            onMouseEnter: handleMouseEnter,
                            onMouseLeave: handleMouseLeave,
                        },
                    }}
                />
            )}
        </>
    );
}
