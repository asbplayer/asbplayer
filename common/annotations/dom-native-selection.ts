import {
    ASB_GLOSS_POPUP_CLASS,
    ASB_SUBTITLE_TOUCH_HOVER_CLASS,
    ASB_TOKEN_ACTION_ATTRIBUTE,
    ASB_TOKEN_ADAPTIVE_HIDDEN_CLASS,
    ASB_TOKEN_BASE_CLASS,
    ASB_TOKEN_HIGHLIGHT_CLASS,
    ASB_TOKEN_HOVER_CUE_CLASS,
    ASB_TOKEN_HOVER_WORD_CLASS,
    ASB_TOKEN_NATIVE_SELECTION_CLASS,
    ASB_TOKEN_ON_CUE_HOVER_CLASS,
    ASB_TOKEN_ON_WORD_HOVER_CLASS,
    ASB_TOKEN_SELECTED_CLASS,
    ASB_TOKEN_TOUCH_HOVER_CLASS,
    elementForNode,
    hoverWordSelector,
} from '@project/common/annotations/dom-annotations';
import { createSubtitleCopyHandler } from '@project/common/annotations/dom-native-copy';

const hoverBranchSelector = `${hoverWordSelector} > :is(.${ASB_TOKEN_BASE_CLASS}, .${ASB_TOKEN_ON_CUE_HOVER_CLASS}, .${ASB_TOKEN_ON_WORD_HOVER_CLASS})`;
const touchHoverCueSelector =
    ':is(.asb-subtitles, .asbplayer-subtitles, .asbplayer-fullscreen-subtitles, .asbplayer-subtitles-blurred)';
const touchHoverContentSelector = [
    `.${ASB_TOKEN_HOVER_CUE_CLASS}`,
    `.${ASB_TOKEN_HOVER_WORD_CLASS}`,
    `.${ASB_GLOSS_POPUP_CLASS}`,
    `.${ASB_TOKEN_HIGHLIGHT_CLASS}`,
    `.${ASB_TOKEN_ADAPTIVE_HIDDEN_CLASS}`,
].join(', ');
const touchTapMaxMovePx = 10;
const touchTapMaxDurationMs = 500;

const hoverBranchFor = (node: Node | null) => {
    const branch = elementForNode(node)?.closest(hoverBranchSelector);
    return branch?.parentElement?.classList.contains(ASB_TOKEN_SELECTED_CLASS) ? null : (branch ?? null);
};

const touchTokenTargetFor = (element: Element, cue: Element): Element | null => {
    // Prefer the outermost hover wrapper so word-hover variants reveal inner gloss popups and highlights too.
    const candidate =
        element.closest(`.${ASB_TOKEN_HOVER_WORD_CLASS}`) ??
        element.closest(`.${ASB_TOKEN_HIGHLIGHT_CLASS}`) ??
        element.closest(`.${ASB_GLOSS_POPUP_CLASS}`);
    return candidate && cue.contains(candidate) ? candidate : null;
};

const cueHasTouchHoverContent = (cue: Element): boolean =>
    cue.classList.contains('asbplayer-subtitles-blurred') || cue.querySelector(touchHoverContentSelector) !== null;

/** Removes any touch-hover classes inside root (including root itself) before detaching or reusing cached cues. */
export const clearTouchHoverInRoot = (root: ParentNode) => {
    if (root instanceof Element) root.classList.remove(ASB_SUBTITLE_TOUCH_HOVER_CLASS, ASB_TOKEN_TOUCH_HOVER_CLASS);
    for (const element of root.querySelectorAll(`.${ASB_SUBTITLE_TOUCH_HOVER_CLASS}`)) {
        element.classList.remove(ASB_SUBTITLE_TOUCH_HOVER_CLASS);
    }
    for (const element of root.querySelectorAll(`.${ASB_TOKEN_TOUCH_HOVER_CLASS}`)) {
        element.classList.remove(ASB_TOKEN_TOUCH_HOVER_CLASS);
    }
};

const nativeSelectionBindingsByDocument = new WeakMap<
    Document,
    { shadowRootSources: Set<() => readonly ShadowRoot[]>; dispose: () => void }
>();

/**
 * Pins active hover branches during native text selection so mouse movement cannot hide selection endpoints,
 * toggles touch-hover annotations on tap, and copies plain subtitle text without annotations for marked subtitle cues.
 * @returns an unsubscribe callback.
 */
export const bindNativeTokenSelection = (
    document: Document,
    getShadowRoots: () => readonly ShadowRoot[] = () => []
) => {
    let binding = nativeSelectionBindingsByDocument.get(document);
    if (!binding) {
        const shadowRootSources = new Set<() => readonly ShadowRoot[]>();
        const dispose = trackNativeTokenSelection(document, () =>
            Array.from(shadowRootSources).flatMap((roots) => roots())
        );
        binding = { shadowRootSources, dispose };
        nativeSelectionBindingsByDocument.set(document, binding);
    }
    const source = () => getShadowRoots();
    binding.shadowRootSources.add(source);
    return () => {
        if (!binding.shadowRootSources.delete(source) || binding.shadowRootSources.size) return;
        binding.dispose();
        nativeSelectionBindingsByDocument.delete(document);
    };
};

const nativeTokenSelection = (document: Document, shadowRoots: readonly ShadowRoot[]) => {
    const selection:
        | (Selection & { getComposedRanges?: (options: { shadowRoots: readonly ShadowRoot[] }) => StaticRange[] })
        | null = document.getSelection();
    if (!selection?.rangeCount) return;

    // Document-level endpoints can be retargeted to a shadow host rather than the selected text.
    if (shadowRoots.length && selection.getComposedRanges) {
        return { composedRanges: selection.getComposedRanges({ shadowRoots }) };
    }

    const selections = [selection];
    for (const root of shadowRoots) {
        const shadowRoot: ShadowRoot & { getSelection?: () => Selection | null } = root;
        const rootSelection = shadowRoot.getSelection?.();
        if (rootSelection) selections.push(rootSelection);
    }
    return { selections };
};

const nativeSelectionEndpoints = (document: Document, shadowRoots: readonly ShadowRoot[]) => {
    const native = nativeTokenSelection(document, shadowRoots);
    if (!native) return [];
    if (native.composedRanges) {
        return native.composedRanges.flatMap((range) =>
            range.collapsed ? [] : [range.startContainer, range.endContainer]
        );
    }
    return native.selections.flatMap((selection) =>
        selection.isCollapsed ? [] : [selection.anchorNode, selection.focusNode]
    );
};

const nativeCopyRange = (document: Document, shadowRoots: readonly ShadowRoot[]) => {
    const native = nativeTokenSelection(document, shadowRoots);
    if (!native) return;
    if (native.composedRanges) return native.composedRanges.length === 1 ? native.composedRanges[0] : undefined;
    const selections = native.selections.filter((selection) => !selection.isCollapsed);
    if (selections.length === 1 && selections[0].rangeCount === 1) return selections[0].getRangeAt(0);
};

const trackNativeTokenSelection = (document: Document, getShadowRoots: () => readonly ShadowRoot[]) => {
    let pressedBranch: Element | null = null;
    let pinned = new Set<Element>();
    let activeTouchCue: Element | null = null;
    let activeTouchToken: Element | null = null;
    let touchTap: { pointerId: number; x: number; y: number; timestamp: number } | null = null;

    const clearTouchHover = () => {
        activeTouchToken?.classList.remove(ASB_TOKEN_TOUCH_HOVER_CLASS);
        activeTouchCue?.classList.remove(ASB_SUBTITLE_TOUCH_HOVER_CLASS);
        activeTouchToken = null;
        activeTouchCue = null;
    };

    const setTouchHover = (cue: Element, token: Element | null) => {
        if (activeTouchCue === cue && activeTouchToken === token) {
            clearTouchHover();
            return;
        }
        if (activeTouchToken !== token) {
            activeTouchToken?.classList.remove(ASB_TOKEN_TOUCH_HOVER_CLASS);
            token?.classList.add(ASB_TOKEN_TOUCH_HOVER_CLASS);
            activeTouchToken = token;
        }
        if (activeTouchCue !== cue) {
            activeTouchCue?.classList.remove(ASB_SUBTITLE_TOUCH_HOVER_CLASS);
            cue.classList.add(ASB_SUBTITLE_TOUCH_HOVER_CLASS);
            activeTouchCue = cue;
        }
    };

    const sync = () => {
        const endpoints = nativeSelectionEndpoints(document, getShadowRoots());
        if (endpoints.length) clearTouchHover();
        const branchByWord = new Map<Element, Element>();
        const pin = (branch: Element | null) => {
            const word = branch?.parentElement;
            if (branch?.isConnected && word && !branchByWord.has(word)) branchByWord.set(word, branch);
        };
        pin(pressedBranch); // Pin before the browser starts dragging, so the first mouse move cannot hide the anchor.
        for (const node of endpoints) {
            pin(hoverBranchFor(node));
        }
        const branches = new Set(branchByWord.values());
        for (const branch of pinned) {
            if (!branches.has(branch)) branch.classList.remove(ASB_TOKEN_NATIVE_SELECTION_CLASS);
        }
        for (const branch of branches) {
            if (!pinned.has(branch)) branch.classList.add(ASB_TOKEN_NATIVE_SELECTION_CLASS);
        }
        pinned = branches;
    };

    const press = (event: MouseEvent) => {
        if (event.button !== 0) return;
        const target = event.composedPath()[0];
        pressedBranch = target instanceof Node ? hoverBranchFor(target) : null;
        if (pressedBranch || pinned.size) sync();
    };
    const release = () => {
        if (!pressedBranch) return;
        pressedBranch = null;
        sync();
    };

    const onPointerDown = (event: PointerEvent) => {
        if (event.pointerType !== 'touch' || !event.isPrimary) return;
        if (activeTouchCue && !activeTouchCue.isConnected) clearTouchHover();
        touchTap = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, timestamp: Date.now() };
    };
    const onPointerCancel = (event: PointerEvent) => {
        if (touchTap?.pointerId === event.pointerId) touchTap = null;
    };
    const onPointerMove = (event: PointerEvent) => {
        if (event.pointerType === 'mouse' && activeTouchCue) clearTouchHover();
    };
    const onPointerUp = (event: PointerEvent) => {
        if (event.pointerType !== 'touch' || touchTap?.pointerId !== event.pointerId) return;
        const tap = touchTap;
        touchTap = null;

        const moved = Math.hypot(event.clientX - tap.x, event.clientY - tap.y);
        if (moved > touchTapMaxMovePx || Date.now() - tap.timestamp > touchTapMaxDurationMs) return;
        if (nativeSelectionEndpoints(document, getShadowRoots()).length) {
            clearTouchHover();
            return;
        }

        const targetNode = event.composedPath()[0];
        const targetElement = targetNode instanceof Node ? elementForNode(targetNode) : null;
        if (targetElement?.closest(`[${ASB_TOKEN_ACTION_ATTRIBUTE}]`)) return;
        const cue = targetElement?.closest(touchHoverCueSelector) ?? null;
        if (!targetElement || !cue || !cueHasTouchHoverContent(cue)) {
            clearTouchHover();
            return;
        }
        setTouchHover(cue, touchTokenTargetFor(targetElement, cue));
    };

    const onBlur = () => {
        touchTap = null;
        release();
    };

    const copy = createSubtitleCopyHandler(document, () => nativeCopyRange(document, getShadowRoots()));

    document.addEventListener('mousedown', press, true);
    document.addEventListener('mouseup', release, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('pointercancel', onPointerCancel, true);
    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('selectionchange', sync);
    document.addEventListener('copy', copy);
    document.defaultView?.addEventListener('blur', onBlur);
    return () => {
        document.removeEventListener('mousedown', press, true);
        document.removeEventListener('mouseup', release, true);
        document.removeEventListener('pointerdown', onPointerDown, true);
        document.removeEventListener('pointerup', onPointerUp, true);
        document.removeEventListener('pointercancel', onPointerCancel, true);
        document.removeEventListener('pointermove', onPointerMove, true);
        document.removeEventListener('selectionchange', sync);
        document.removeEventListener('copy', copy);
        document.defaultView?.removeEventListener('blur', onBlur);
        clearTouchHover();
        for (const branch of pinned) branch.classList.remove(ASB_TOKEN_NATIVE_SELECTION_CLASS);
    };
};
