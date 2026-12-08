import type { RefObject } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { parseTokenFromElement } from '@project/common/annotations/dom-hovered-token';
import { bindTouchTap } from '@project/common/annotations/dom-native-selection';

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

        const onSelectionChange = () => {
            if (hasActiveTextSelection()) setSelectedToken(null);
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

            setSelectedToken((previous) =>
                previous && previous.token === parsed.token && previous.track === parsed.track ? null : parsed
            );
        });

        document.addEventListener('selectionchange', onSelectionChange);
        return () => {
            unbindTouchTap();
            document.removeEventListener('selectionchange', onSelectionChange);
        };
    }, [enabled, scopeRef]);

    return { selectedToken, clearSelectedToken };
};
