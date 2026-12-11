import { TokenStatus } from '@project/common/settings';
import {
    ASB_SUBTITLE_KEY_ATTRIBUTE,
    ASB_TOKEN_FEEDBACK_ATTRIBUTE,
    ASB_TOKEN_START_ATTRIBUTE,
    tokenSelectionScopeFor,
} from '@project/common/annotations/dom-annotations';
import { parseTokenFromElement } from '@project/common/annotations/dom-hovered-token';
import type { ParsedToken } from '@project/common/annotations/dom-hovered-token';

const feedbackTimeoutMs = 5000;
const minimumInitialMarkerMs = 500;
const animationDurationMs = 650;
const ignoredMarkerSizePx = 24;
const pendingFeedback = new WeakMap<Element, Map<string, () => void>>();

/** Show the word's current status while waiting for its updated status to render. */
export const showTokenCollectionFeedback = ({ element, token }: ParsedToken, status: TokenStatus | null) => {
    const [previous, previousColor] = element.getAttribute(ASB_TOKEN_FEEDBACK_ATTRIBUTE)?.split(':') ?? [];
    if (!previous) return;

    const scope = tokenSelectionScopeFor(element);
    const cueKey = element.closest(`[${ASB_SUBTITLE_KEY_ATTRIBUTE}]`)?.getAttribute(ASB_SUBTITLE_KEY_ATTRIBUTE);
    const tokenStart = element.getAttribute(ASB_TOKEN_START_ATTRIBUTE);
    const view = element.ownerDocument.defaultView;
    if (!scope || !cueKey || tokenStart === null || !view || !element.isConnected) return;

    // The displayed cue and its hover variants can be rebuilt after a status change.
    const findWord = () => {
        if (!scope.isConnected) return;
        const cue = Array.from(scope.querySelectorAll(`[${ASB_SUBTITLE_KEY_ATTRIBUTE}]`)).find(
            (candidate) => candidate.getAttribute(ASB_SUBTITLE_KEY_ATTRIBUTE) === cueKey
        );
        if (!cue) return;
        // The mobile status menu can aria-hide the app while its action handler runs.
        // Hidden subtitle layout placeholders are inside the subtitle scope.
        const hiddenContainer = cue.closest('[aria-hidden="true"]');
        if (hiddenContainer && scope.contains(hiddenContainer)) return;

        return Array.from(cue.querySelectorAll<HTMLElement>(`[${ASB_TOKEN_FEEDBACK_ATTRIBUTE}]`)).find(
            (candidate) =>
                candidate.getAttribute(ASB_TOKEN_START_ATTRIBUTE) === tokenStart &&
                candidate.getClientRects().length > 0 &&
                parseTokenFromElement(candidate)?.token === token
        );
    };
    const word = findWord();
    if (!word) return;

    const key = JSON.stringify([cueKey, tokenStart]);
    const pending = pendingFeedback.get(scope) ?? new Map<string, () => void>();
    pendingFeedback.set(scope, pending);
    pending.get(key)?.();

    const marker = createMarker(word, previous === 'ignored' ? previous : previousColor);
    let minimumElapsed = false;
    let cancelFade: (() => void) | undefined;
    const checkForUpdate = () => {
        const updatedWord = findWord();
        if (!updatedWord) {
            cancel();
            return;
        }
        const feedback = updatedWord.getAttribute(ASB_TOKEN_FEEDBACK_ATTRIBUTE);
        if (!minimumElapsed || !feedback) return;

        const [next, color] = feedback.split(':');
        if (next === previous) {
            if (status !== null && (next === String(status) || next === 'ignored')) finish('stationary');
            return;
        }
        const ignored = next === 'ignored';
        if (status === null) {
            if (ignored === (previous === 'ignored')) return;
        } else if (ignored || (status !== TokenStatus.UNCOLLECTED && next !== String(status))) {
            return;
        }

        updateMarker(marker, updatedWord, ignored ? 'ignored' : color);
        finish('rise');
    };
    const observer = new MutationObserver(checkForUpdate);
    const minimumTimer = view.setTimeout(() => {
        minimumElapsed = true;
        checkForUpdate();
    }, minimumInitialMarkerMs);
    const timeoutTimer = view.setTimeout(() => {
        if (findWord()) finish('stationary');
        else cancel();
    }, feedbackTimeoutMs);

    const stopWaiting = () => {
        observer.disconnect();
        view.clearTimeout(minimumTimer);
        view.clearTimeout(timeoutTimer);
    };
    const removeMarker = () => {
        marker.remove();
        if (pending.get(key) === cancel) pending.delete(key);
    };
    const cancel = () => {
        stopWaiting();
        cancelFade?.();
        removeMarker();
    };
    const finish = (motion: 'rise' | 'stationary') => {
        stopWaiting();
        cancelFade = fadeMarker(marker, view, motion, removeMarker);
    };
    pending.set(key, cancel);
    observer.observe(scope, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-hidden', ASB_TOKEN_FEEDBACK_ATTRIBUTE],
    });
    // The marker is outside the subtitle scope. Watch its ancestors for removal of the player or list.
    for (
        let parent = scope.parentNode;
        parent;
        parent = parent instanceof ShadowRoot ? parent.host : parent.parentNode
    ) {
        observer.observe(parent, { childList: true });
    }
};

const createMarker = (word: HTMLElement, indicator: string) => {
    const doc = word.ownerDocument;
    const root = word.getRootNode();
    const host =
        (root instanceof ShadowRoot ? root.fullscreenElement : doc.fullscreenElement) ??
        (root instanceof ShadowRoot ? root : doc.body);
    const marker = doc.createElement('span');
    marker.setAttribute('aria-hidden', 'true');
    Object.assign(marker.style, {
        position: 'fixed',
        display: 'block',
        pointerEvents: 'none',
        zIndex: '2147483647',
    });
    updateMarker(marker, word, indicator);
    host.append(marker);
    return marker;
};

const updateMarker = (marker: HTMLElement, word: HTMLElement, indicator: string) => {
    const rect = word.getBoundingClientRect();
    const ignored = indicator === 'ignored';
    const size = ignored ? ignoredMarkerSizePx : 20;
    Object.assign(marker.style, {
        left: `${rect.left + (rect.width - size) / 2}px`,
        top: `${Math.max(4, rect.top - size - 4)}px`,
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: ignored ? '' : '50%',
        backgroundColor: ignored ? '' : indicator,
        boxShadow: ignored ? '' : '0 0 0 1px #000, 0 0 0 2px #fff',
    });
    if (ignored) marker.replaceChildren(ignoredIcon(marker.ownerDocument));
    else marker.replaceChildren();
};

const fadeMarker = (marker: HTMLElement, view: Window, motion: 'rise' | 'stationary', onFinished: () => void) => {
    if (!marker.animate) {
        const timer = view.setTimeout(onFinished, animationDurationMs);
        return () => view.clearTimeout(timer);
    }
    const rise = motion === 'rise' && !view.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animation = marker.animate(
        [{ opacity: 1 }, { opacity: 1, offset: 0.15 }, { opacity: 0, transform: rise ? 'translateY(-16px)' : 'none' }],
        { duration: animationDurationMs, easing: 'ease-out' }
    );
    void animation.finished.then(onFinished, onFinished);
    return () => animation.cancel();
};

const ignoredIcon = (doc: Document) => {
    const svgNamespace = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(svgNamespace, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(ignoredMarkerSizePx));
    svg.setAttribute('height', String(ignoredMarkerSizePx));
    svg.style.filter = 'drop-shadow(0 0 1px black) drop-shadow(0 0 1px black)';
    const path = doc.createElementNS(svgNamespace, 'path');
    path.setAttribute('fill', 'white');
    // Match the VisibilityOffOutlined icon in the mobile status menu.
    path.setAttribute(
        'd',
        'M12 6c3.79 0 7.17 2.13 8.82 5.5-.59 1.22-1.42 2.27-2.41 3.12l1.41 1.41c1.39-1.23 2.49-2.77 3.18-4.53C21.27 7.11 17 4 12 4c-1.27 0-2.49.2-3.64.57l1.65 1.65C10.66 6.09 11.32 6 12 6m-1.07 1.14L13 9.21c.57.25 1.03.71 1.28 1.28l2.07 2.07c.08-.34.14-.7.14-1.07C16.5 9.01 14.48 7 12 7c-.37 0-.72.05-1.07.14M2.01 3.87l2.68 2.68C3.06 7.83 1.77 9.53 1 11.5 2.73 15.89 7 19 12 19c1.52 0 2.98-.29 4.32-.82l3.42 3.42 1.41-1.41L3.42 2.45zm7.5 7.5 2.61 2.61c-.04.01-.08.02-.12.02-1.38 0-2.5-1.12-2.5-2.5 0-.05.01-.08.01-.13m-3.4-3.4 1.75 1.75c-.23.55-.36 1.15-.36 1.78 0 2.48 2.02 4.5 4.5 4.5.63 0 1.23-.13 1.77-.36l.98.98c-.88.24-1.8.38-2.75.38-3.79 0-7.17-2.13-8.82-5.5.7-1.43 1.72-2.61 2.93-3.53'
    );
    svg.append(path);
    return svg;
};
