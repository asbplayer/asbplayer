import type { RefObject } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { parseTokenFromElement } from '@project/common/annotations/dom-hovered-token';
import { ASB_TOKEN_ACTION_ATTRIBUTE, elementForNode } from '@project/common/annotations/dom-annotations';

const touchTapMaxMovePx = 10;
const touchTapMaxDurationMs = 500;

export interface TouchSelectedToken {
    readonly token: string;
    readonly track: number;
}

interface UseTouchSelectedTokenOptions {
    enabled: boolean;
    scopeRef: RefObject<HTMLElement | null>;
}

const hasActiveTextSelection = () => {
    const selection = document.getSelection();
    return Boolean(selection && selection.rangeCount > 0 && !selection.isCollapsed);
};

/** Tracks the currently tapped annotated subtitle token on touch devices for inline status marking. */
export const useTouchSelectedToken = ({ enabled, scopeRef }: UseTouchSelectedTokenOptions) => {
    const [selectedToken, setSelectedToken] = useState<TouchSelectedToken | null>(null);
    const clearSelectedToken = useCallback(() => setSelectedToken(null), []);

    useEffect(() => {
        if (!enabled) {
            setSelectedToken(null);
            return;
        }

        let tap: { pointerId: number; x: number; y: number; timestamp: number } | null = null;

        const onPointerDown = (event: PointerEvent) => {
            if (event.pointerType !== 'touch' || !event.isPrimary) return;
            tap = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, timestamp: Date.now() };
        };

        const onPointerCancel = (event: PointerEvent) => {
            if (tap?.pointerId === event.pointerId) tap = null;
        };

        const onSelectionChange = () => {
            if (hasActiveTextSelection()) setSelectedToken(null);
        };

        const onPointerUp = (event: PointerEvent) => {
            if (event.pointerType !== 'touch' || tap?.pointerId !== event.pointerId) return;
            const currentTap = tap;
            tap = null;

            const moved = Math.hypot(event.clientX - currentTap.x, event.clientY - currentTap.y);
            if (moved > touchTapMaxMovePx || Date.now() - currentTap.timestamp > touchTapMaxDurationMs) return;
            if (hasActiveTextSelection()) {
                setSelectedToken(null);
                return;
            }

            const targetNode = event.composedPath()[0];
            const targetElement = targetNode instanceof Node ? elementForNode(targetNode) : null;
            if (!targetElement) {
                setSelectedToken(null);
                return;
            }

            if (targetElement.closest(`[${ASB_TOKEN_ACTION_ATTRIBUTE}]`)) return;

            const scope = scopeRef.current;
            if (!scope?.contains(targetElement)) {
                setSelectedToken(null);
                return;
            }

            const parsed = parseTokenFromElement(targetElement);
            if (!parsed) {
                setSelectedToken(null);
                return;
            }

            setSelectedToken((previous) =>
                previous && previous.token === parsed.token && previous.track === parsed.track ? null : parsed
            );
        };

        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('pointerup', onPointerUp, true);
        document.addEventListener('pointercancel', onPointerCancel, true);
        document.addEventListener('selectionchange', onSelectionChange);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('pointerup', onPointerUp, true);
            document.removeEventListener('pointercancel', onPointerCancel, true);
            document.removeEventListener('selectionchange', onSelectionChange);
        };
    }, [enabled, scopeRef]);

    return { selectedToken, clearSelectedToken };
};
