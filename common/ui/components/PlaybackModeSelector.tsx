import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PlayMode } from '@project/common';
import type { Recipe } from '@project/common/settings';
import PlayModeSelector from '@project/common/ui/components/PlayModeSelector';

const playbackModeOverlayAutoHideDurationMouseLeave = 1000;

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
    onBeforeOpen?: () => void | Promise<void>;
    onSelectorOpened?: () => void;
    onSelectorClosed?: () => void;
    selectorProps?: SelectorProps;
}

const estimateTextWidth = (text: string): number =>
    [...text].reduce((width, character) => width + (character.charCodeAt(0) > 255 ? 12 : 7), 0);

export const estimatePlaybackModeSelectorSize = (options: {
    t: (key: string) => string;
    playModesEnabled: boolean;
    recipes?: readonly Recipe[];
    hasRecipeSelect: boolean;
}): { width: number; height: number } => {
    const { t, playModesEnabled, recipes, hasRecipeSelect } = options;
    const hasRecipes = Boolean(recipes?.length) && hasRecipeSelect;
    const itemWidth = (label: string): number => estimateTextWidth(label) + 56;
    const headerWidth = (label: string): number => estimateTextWidth(label) + 60;
    let width = 16;

    if (hasRecipes) {
        const recipeLabels = [
            t('pauseOnHoverMode.disabled'),
            ...recipes!.map((recipe, index) => `${index + 1}. ${recipe.name}`),
        ];
        width += headerWidth(t('recipes.recipe'));
        width += recipeLabels.reduce((sum, label) => sum + itemWidth(label), 0);
        if (playModesEnabled) width += 1;
    }

    if (playModesEnabled) {
        if (hasRecipes) width += headerWidth(t('settings.playbackModes'));
        const modeLabels = [
            t('controls.normalMode'),
            t('controls.condensedMode'),
            t('controls.fastForwardMode'),
            t('controls.autoPauseMode'),
            t('controls.repeatMode'),
        ];
        width += modeLabels.reduce((sum, label) => sum + itemWidth(label), 0);
    }

    const height = width > 16 ? 56 : 0;
    return { width, height };
};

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
    const buttonRef = useRef<HTMLButtonElement>(null);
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
            const openSelector = () => {
                if (!mountedRef.current) return;
                setAnchorEl(anchor);
                setOpen(true);
            };
            const beforeOpen = onBeforeOpenRef.current;
            if (beforeOpen === undefined) {
                openSelector();
                return;
            }
            openingRef.current = true;
            let result: void | Promise<void>;
            try {
                result = beforeOpen();
            } catch {
                openingRef.current = false;
                openSelector();
                return;
            }
            if (result === undefined) {
                openingRef.current = false;
                openSelector();
                return;
            }
            void Promise.resolve(result)
                .catch(() => undefined)
                .then(() => {
                    openingRef.current = false;
                    openSelector();
                });
        },
        [cancelAutoHide]
    );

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
