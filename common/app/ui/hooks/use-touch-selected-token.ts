import type { RefObject } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { elementForNode, hoverWordSelector } from '@project/common/annotations/dom-annotations';
import { parseTokenFromElement } from '@project/common/annotations/dom-hovered-token';
import type { ParsedToken } from '@project/common/annotations/dom-hovered-token';
import { bindTouchTap } from '@project/common/annotations/dom-native-selection';

const clickSuppressionWindowMs = 400;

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
    const [selectedToken, setSelectedToken] = useState<ParsedToken | null>(null);
    const clearSelectedToken = useCallback(() => setSelectedToken(null), []);

    useEffect(() => {
        if (!enabled) {
            setSelectedToken(null);
            return;
        }

        let suppressNextClickUntil = 0;

        const onSelectionChange = () => {
            if (hasActiveTextSelection()) setSelectedToken(null);
        };

        // Intercept the synthetic click that follows a touch tap on an annotated token so row/video click handlers
        // do not seek or start playback while the user is selecting a word for status marking.
        const onClick = (event: MouseEvent) => {
            if (Date.now() > suppressNextClickUntil) return;
            suppressNextClickUntil = 0;
            const targetNode = event.composedPath()[0];
            const targetElement = targetNode instanceof Node ? elementForNode(targetNode) : null;
            if (!targetElement || !scopeRef.current?.contains(targetElement)) return;
            if (!parseTokenFromElement(targetElement)) return;
            event.preventDefault();
            event.stopPropagation();
        };

        const unbindTouchTap = bindTouchTap(document, (targetElement) => {
            if (hasActiveTextSelection() || !targetElement) {
                setSelectedToken(null);
                return;
            }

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

            suppressNextClickUntil = Date.now() + clickSuppressionWindowMs;
            const word = parsed.element.closest(hoverWordSelector) ?? parsed.element;
            setSelectedToken((previous) => (word.contains(previous?.element ?? null) ? null : parsed));
        });

        document.addEventListener('click', onClick, true);
        document.addEventListener('selectionchange', onSelectionChange);
        return () => {
            unbindTouchTap();
            document.removeEventListener('click', onClick, true);
            document.removeEventListener('selectionchange', onSelectionChange);
        };
    }, [enabled, scopeRef]);

    return { selectedToken, clearSelectedToken };
};
