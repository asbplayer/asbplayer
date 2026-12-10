import type { RefObject } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DisplaySubtitleModel, SubtitleModel } from '@project/common/model';
import { PostMineAction } from '@project/common/model';
import { surroundingSubtitlesAroundInterval } from '@project/common/util';
import type { ScreenLocation } from '@project/common/app/ui/hooks/use-dragging';
import { useDragging } from '@project/common/app/ui/hooks/use-dragging';
import { useMultiFingerHold } from '@project/common/app/ui/hooks/use-multi-finger-hold';

const maxTouchRowFallbackDistancePx = 24;

const lineIntersects = (a1: number, b1: number, a2: number, b2: number) => {
    if (a1 === a2 || b1 === b2) return true;
    return a1 < a2 ? b1 >= a2 : b2 >= a1;
};

const intersects = (startLocation: ScreenLocation, endLocation: ScreenLocation, element: HTMLElement) => {
    const selectionRect = {
        x: Math.min(startLocation.clientX, endLocation.clientX),
        y: Math.min(startLocation.clientY, endLocation.clientY),
        width: Math.abs(startLocation.clientX - endLocation.clientX),
        height: Math.abs(startLocation.clientY - endLocation.clientY),
    };
    const elementRect = element.getBoundingClientRect();
    return (
        lineIntersects(
            selectionRect.x,
            selectionRect.x + selectionRect.width,
            elementRect.x,
            elementRect.x + elementRect.width
        ) &&
        lineIntersects(
            selectionRect.y,
            selectionRect.y + selectionRect.height,
            elementRect.y,
            elementRect.y + elementRect.height
        )
    );
};

const rowIndexAtLocation = (scroller: HTMLElement, location: ScreenLocation, subtitleCount: number) => {
    let closestIndex: number | undefined;
    let closestDistance = maxTouchRowFallbackDistancePx;

    for (const row of scroller.querySelectorAll<HTMLElement>('tr[data-item-index]')) {
        const rowIndex = Number(row.getAttribute('data-item-index'));
        if (Number.isNaN(rowIndex) || rowIndex < 0 || rowIndex >= subtitleCount) continue;
        if (intersects(location, location, row)) return rowIndex;

        const rect = row.getBoundingClientRect();
        const verticalDistance =
            location.clientY < rect.top
                ? rect.top - location.clientY
                : location.clientY > rect.bottom
                  ? location.clientY - rect.bottom
                  : 0;
        if (verticalDistance < closestDistance) {
            closestDistance = verticalDistance;
            closestIndex = rowIndex;
        }
    }

    return closestIndex;
};

export interface UseSubtitleMultiSelectOptions {
    containerRef: RefObject<HTMLElement | null>;
    scrollerElementRef: RefObject<HTMLElement | null>;
    subtitles: DisplaySubtitleModel[];
    disabledSubtitleTracks: { [track: number]: boolean };
    surroundingSubtitlesCountRadius: number;
    surroundingSubtitlesTimeRadius: number;
    showCopyButton: boolean;
    disableKeyEvents: boolean;
    isResizing: boolean;
    onMine: (
        subtitle: SubtitleModel,
        surroundingSubtitles: SubtitleModel[],
        postMineAction: PostMineAction,
        forceUseGivenSubtitle?: boolean
    ) => void;
}

/** Handles desktop drag-select and mobile two-finger touch multi-select in the subtitle list. */
export const useSubtitleMultiSelect = ({
    containerRef,
    scrollerElementRef,
    subtitles,
    disabledSubtitleTracks,
    surroundingSubtitlesCountRadius,
    surroundingSubtitlesTimeRadius,
    showCopyButton,
    disableKeyEvents,
    isResizing,
    onMine,
}: UseSubtitleMultiSelectOptions) => {
    const [dragSelectedIndexes, setDragSelectedIndexes] = useState<boolean[]>();
    const [touchSelectedIndexes, setTouchSelectedIndexes] = useState<ReadonlySet<number>>();
    const touchSelectedIndexesRef = useRef<ReadonlySet<number> | undefined>(undefined);
    touchSelectedIndexesRef.current = touchSelectedIndexes;
    const subtitleListRef = useRef(subtitles);
    subtitleListRef.current = subtitles;
    const hasSubtitles = !!subtitles?.length;

    const { dragging, draggingStartLocation, draggingCurrentLocation } = useDragging({
        holdToDragMs: 750,
        targetRef: scrollerElementRef,
    });

    const handleTwoFingerHold = useCallback(
        (location: ScreenLocation) => {
            const scroller = scrollerElementRef.current;
            const subtitleCount = subtitleListRef.current?.length ?? 0;
            if (!scroller || !subtitleCount) return;

            const rowIndex = rowIndexAtLocation(scroller, location, subtitleCount);
            if (rowIndex === undefined) return;
            document.getSelection()?.removeAllRanges();
            setTouchSelectedIndexes(new Set([rowIndex]));
        },
        [scrollerElementRef]
    );

    useMultiFingerHold({
        targetRef: containerRef,
        touchCount: 2,
        enabled: showCopyButton && !disableKeyEvents && !isResizing && !touchSelectedIndexes && hasSubtitles,
        onHold: handleTwoFingerHold,
    });

    useEffect(() => {
        setTouchSelectedIndexes(undefined);
    }, [subtitles, showCopyButton]);

    const mineSubtitles = useCallback(
        (selectedSubtitles: SubtitleModel[]) => {
            const enabledSubtitles = selectedSubtitles.filter((s) => !disabledSubtitleTracks[s.track]);
            if (!enabledSubtitles.length) return;

            const startTimestamp = Math.min(...enabledSubtitles.map((s) => s.start));
            const endTimestamp = Math.max(...enabledSubtitles.map((s) => s.end));
            const { surroundingSubtitles } = surroundingSubtitlesAroundInterval(
                subtitles,
                startTimestamp,
                endTimestamp,
                surroundingSubtitlesCountRadius,
                surroundingSubtitlesTimeRadius
            );
            if (!surroundingSubtitles) return;

            const mergedSubtitle: SubtitleModel = {
                text: enabledSubtitles.map((s) => s.text).join('\n'),
                start: startTimestamp,
                end: endTimestamp,
                originalStart: Math.min(...enabledSubtitles.map((s) => s.originalStart)),
                originalEnd: Math.max(...enabledSubtitles.map((s) => s.originalEnd)),
                track: 0,
            };
            onMine(mergedSubtitle, surroundingSubtitles, PostMineAction.showAnkiDialog, true);
        },
        [disabledSubtitleTracks, onMine, subtitles, surroundingSubtitlesCountRadius, surroundingSubtitlesTimeRadius]
    );

    const toggleTouchSelectedIndex = useCallback((index: number): boolean => {
        if (!touchSelectedIndexesRef.current) return false;
        setTouchSelectedIndexes((previous) => {
            if (!previous) return;
            const next = new Set(previous);
            if (next.has(index)) next.delete(index);
            else next.add(index);
            return next.size ? next : undefined;
        });
        return true;
    }, []);

    const mineTouchSelection = useCallback(() => {
        const selected = touchSelectedIndexesRef.current;
        if (!selected || !subtitles) return;

        setTouchSelectedIndexes(undefined);
        const selectedSubtitles = Array.from(selected)
            .sort((a, b) => a - b)
            .map((index) => subtitles[index])
            .filter((s): s is DisplaySubtitleModel => s !== undefined);
        mineSubtitles(selectedSubtitles);
    }, [mineSubtitles, subtitles]);

    const clearTouchSelection = useCallback(() => {
        setTouchSelectedIndexes(undefined);
    }, []);

    useEffect(() => {
        if (
            !dragging ||
            !draggingStartLocation ||
            !draggingCurrentLocation ||
            isResizing ||
            !showCopyButton ||
            disableKeyEvents
        ) {
            setDragSelectedIndexes(undefined);
            return;
        }

        const subtitleCount = subtitleListRef.current?.length ?? 0;
        const selected = new Array<boolean>(subtitleCount).fill(false);
        const scroller = scrollerElementRef.current;
        if (scroller) {
            for (const row of scroller.querySelectorAll<HTMLElement>('tr[data-item-index]')) {
                const rowIndex = Number(row.getAttribute('data-item-index'));
                if (Number.isNaN(rowIndex) || rowIndex >= subtitleCount) continue;
                if (!intersects(draggingStartLocation, draggingCurrentLocation, row)) continue;
                selected[rowIndex] = true;
            }
        }

        setDragSelectedIndexes(selected);
    }, [
        dragging,
        draggingStartLocation,
        draggingCurrentLocation,
        isResizing,
        showCopyButton,
        disableKeyEvents,
        scrollerElementRef,
    ]);

    useEffect(() => {
        if (subtitles && !dragging && !isResizing && dragSelectedIndexes?.length) {
            const selectedSubtitles = dragSelectedIndexes
                .map((selected, index) => (selected ? subtitles[index] : undefined))
                .filter((s): s is DisplaySubtitleModel => s !== undefined);
            mineSubtitles(selectedSubtitles);
        }
    }, [dragging, isResizing, dragSelectedIndexes, subtitles, mineSubtitles]);

    const selectedSubtitleIndexes = useMemo(() => {
        if (!touchSelectedIndexes) return dragSelectedIndexes;
        const selected = new Array<boolean>(subtitles?.length ?? 0).fill(false);
        for (const index of touchSelectedIndexes) {
            if (index >= 0 && index < selected.length) selected[index] = true;
        }
        return selected;
    }, [dragSelectedIndexes, subtitles?.length, touchSelectedIndexes]);

    return {
        dragging,
        touchSelectedIndexes,
        selectedSubtitleIndexes,
        toggleTouchSelectedIndex,
        mineTouchSelection,
        clearTouchSelection,
    };
};
