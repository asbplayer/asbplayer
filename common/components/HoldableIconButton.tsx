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

const noOp = () => {};

const HoldableIconButton = React.forwardRef<HTMLButtonElement, Props>(function HoldableIconButton(
    { onHold, onClick, repeat = true, holdMs = defaultHoldMs, children, disabled, style, onContextMenu, ...rest },
    ref
) {
    const [buttonElement, setButtonElement] = useState<HTMLButtonElement | null>(null);
    const [startTime, setStartTime] = useState<number>();
    const heldRef = useRef(false);

    const setRefs = useCallback(
        (node: HTMLButtonElement | null) => {
            setButtonElement(node);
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

    const handleRelease = () => {
        if (startTime === undefined) return;
        const shouldClick = repeat ? (repetitions() ?? 1) < 1 : !heldRef.current;
        setStartTime(undefined);
        heldRef.current = false;
        if (shouldClick) onClick();
    };

    const handleCancel = () => {
        setStartTime(undefined);
        heldRef.current = false;
    };

    const handlePress = () => {
        if (disabled) return;
        heldRef.current = false;
        setStartTime(Date.now());
    };

    useEffect(() => {
        if (startTime === undefined || disabled || !onHold) return;

        if (!repeat) {
            const timeout = setTimeout(() => {
                heldRef.current = true;
                setStartTime(undefined);
                onHold(1);
            }, holdMs);
            return () => clearTimeout(timeout);
        }

        const interval = setInterval(() => {
            const reps = repetitions();
            if (reps !== undefined && reps > 0) onHold(reps);
        }, holdMs);
        return () => clearInterval(interval);
    }, [startTime, onHold, repetitions, disabled, repeat, holdMs]);

    if (isMobile) {
        return (
            <IconButton
                ref={setRefs}
                onTouchStart={handlePress}
                onTouchEnd={handleRelease}
                onTouchCancel={handleCancel}
                onContextMenu={(event) => {
                    event.preventDefault();
                    onContextMenu?.(event);
                }}
                onClick={noOp}
                disabled={disabled}
                style={{ ...preventTouchSelectionStyle, ...style }}
                {...rest}
            >
                {children}
            </IconButton>
        );
    }

    return (
        <IconButton
            ref={setRefs}
            onMouseDown={handlePress}
            onMouseUp={handleRelease}
            onMouseLeave={handleCancel}
            onContextMenu={onContextMenu}
            onClick={noOp}
            disabled={disabled}
            style={style}
            {...rest}
        >
            {children}
        </IconButton>
    );
});

export default HoldableIconButton;
