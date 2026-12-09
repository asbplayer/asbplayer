import type { IconButtonProps } from '@mui/material/IconButton';
import IconButton from '@mui/material/IconButton';
import React, { useEffect, useCallback, useRef, useState } from 'react';
import { isMobile } from 'react-device-detect';

const defaultHoldMs = 250;
const preventTouchSelectionStyle: React.CSSProperties = {
    userSelect: 'none',
    WebkitUserSelect: 'none',
    WebkitTouchCallout: 'none',
    touchAction: 'manipulation',
};

interface Props extends Omit<IconButtonProps, 'onClick'> {
    onHold?: (repetition: number) => void;
    onClick: () => void;
    repeat?: boolean;
    holdMs?: number;
    children: React.ReactNode;
}

const HoldableIconButton = React.forwardRef<HTMLButtonElement, Props>(function HoldableIconButton(
    {
        onHold,
        onClick,
        repeat = true,
        holdMs = defaultHoldMs,
        children,
        disabled,
        style,
        onContextMenu,
        onKeyDown,
        ...rest
    },
    ref
) {
    const [buttonElement, setButtonElement] = useState<HTMLButtonElement | null>(null);
    const [startTime, setStartTime] = useState<number>();
    const activePointerIdRef = useRef<number | undefined>(undefined);

    const setRefs = useCallback(
        (node: HTMLButtonElement | null) => {
            if (isMobile) setButtonElement(node);
            if (typeof ref === 'function') {
                ref(node);
            } else if (ref) {
                ref.current = node;
            }
        },
        [ref]
    );

    useEffect(() => {
        if (!isMobile || !buttonElement) return;
        // Native non-passive touchstart preventDefault suppresses iOS long-press text selection and the Copy/Look Up callout.
        const preventLongPressSelection = (event: TouchEvent) => {
            event.preventDefault();
        };
        buttonElement.addEventListener('touchstart', preventLongPressSelection, { passive: false });
        return () => buttonElement.removeEventListener('touchstart', preventLongPressSelection);
    }, [buttonElement]);

    const repetitions = useCallback(() => {
        if (startTime === undefined) return undefined;
        return (Date.now() - startTime) / holdMs;
    }, [holdMs, startTime]);

    const handleCancel = useCallback(() => {
        activePointerIdRef.current = undefined;
        setStartTime(undefined);
    }, []);

    const handlePointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
        if (activePointerIdRef.current !== event.pointerId) return;
        const shouldClick = startTime !== undefined && (!onHold || !repeat || (repetitions() ?? 1) < 1);
        handleCancel();
        if (shouldClick) onClick();
    };

    const cancelPointerPress = (event: React.PointerEvent<HTMLButtonElement>) => {
        if (activePointerIdRef.current === event.pointerId) handleCancel();
    };

    const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
        if (event.detail === 0) onClick(); // Pointer activation is already handled on release.
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
        onKeyDown?.(event);
        // Give native button activation priority over playback shortcuts.
        if (
            (event.key === ' ' || event.key === 'Enter') &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey
        ) {
            event.stopPropagation();
        }
    };

    const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
        if (disabled || event.button !== 0 || activePointerIdRef.current !== undefined) return;
        activePointerIdRef.current = event.pointerId;
        setStartTime(Date.now());
    };

    useEffect(() => {
        if (disabled) handleCancel();
    }, [disabled, handleCancel]);

    useEffect(() => {
        if (startTime === undefined || disabled || !onHold) return;

        if (!repeat) {
            const timeout = setTimeout(() => {
                handleCancel();
                onHold(1);
            }, holdMs);
            return () => clearTimeout(timeout);
        }

        const interval = setInterval(() => {
            const reps = repetitions();
            if (reps !== undefined && reps > 0) onHold(reps);
        }, holdMs);
        return () => clearInterval(interval);
    }, [startTime, onHold, repetitions, disabled, repeat, holdMs, handleCancel]);

    const handleContextMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
        if (isMobile) event.preventDefault();
        onContextMenu?.(event);
    };

    return (
        <IconButton
            ref={setRefs}
            onClick={handleClick}
            onKeyDown={handleKeyDown}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            onPointerCancel={cancelPointerPress}
            onPointerLeave={cancelPointerPress}
            onContextMenu={handleContextMenu}
            style={isMobile ? { ...preventTouchSelectionStyle, ...style } : style}
            disabled={disabled}
            {...rest}
        >
            {children}
        </IconButton>
    );
});

export default HoldableIconButton;
