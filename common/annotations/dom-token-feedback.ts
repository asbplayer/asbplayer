import type { TFunction } from 'i18next';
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
const labelDurationMs = 1500;
const ignoredFeedback = 'ignored';
const pendingFeedback = new WeakMap<Element, Map<string, () => void>>();

/**
 * Once the word renders the requested change, briefly labels it above the word, such as "Unknown → Learning".
 * Nothing is shown if the change doesn't render, the same as with coloring on.
 */
export const showTokenCollectionFeedback = (
    { element, token }: ParsedToken,
    status: TokenStatus | null,
    t: TFunction
) => {
    const previous = element.getAttribute(ASB_TOKEN_FEEDBACK_ATTRIBUTE);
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
    if (!findWord()) return;

    const key = JSON.stringify([cueKey, tokenStart]);
    const pending = pendingFeedback.get(scope) ?? new Map<string, () => void>();
    pendingFeedback.set(scope, pending);
    pending.get(key)?.();

    let label: HTMLElement | undefined;
    const stopWaiting = () => {
        observer.disconnect();
        view.clearTimeout(timeout);
    };
    const cancel = () => {
        stopWaiting();
        label?.remove();
        if (pending.get(key) === cancel) pending.delete(key);
    };
    const checkForUpdate = () => {
        const word = findWord();
        if (!word) {
            cancel();
            return;
        }
        const next = word.getAttribute(ASB_TOKEN_FEEDBACK_ATTRIBUTE);
        if (!next || !changeWasRendered(statusOf(previous), statusOf(next), status)) return;

        stopWaiting();
        label = createLabel(word, statusOf(next) === statusOf(previous) ? [next] : [previous, next], view, t);
        fadeOut(label, view, cancel);
    };
    const observer = new MutationObserver(checkForUpdate);
    const timeout = view.setTimeout(cancel, feedbackTimeoutMs);
    pending.set(key, cancel);
    observer.observe(scope, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-hidden', ASB_TOKEN_FEEDBACK_ATTRIBUTE],
    });
    checkForUpdate(); // Nothing re-renders when the word already shows the requested status
};

/** The status in a feedback attribute, which holds either "ignored" or "status:color". */
const statusOf = (feedback: string) => feedback.split(':')[0];

/** Whether the rendered word shows the requested status, or the toggled Ignored state when `status` is null. */
const changeWasRendered = (previous: string, next: string, status: TokenStatus | null) => {
    if (status === null) return (next === ignoredFeedback) !== (previous === ignoredFeedback);
    if (next === previous) return next === String(status) || next === ignoredFeedback; // Ignored hides the status
    // Removing the local status can reveal a status from another source.
    return next !== ignoredFeedback && (status === TokenStatus.UNCOLLECTED || next === String(status));
};

const createLabel = (word: HTMLElement, feedbacks: readonly string[], view: Window, t: TFunction) => {
    const doc = word.ownerDocument;
    const root = word.getRootNode();
    const host =
        (root instanceof ShadowRoot ? root.fullscreenElement : doc.fullscreenElement) ??
        (root instanceof ShadowRoot ? root : doc.body);
    const label = doc.createElement('span');
    label.setAttribute('aria-hidden', 'true');
    Object.assign(label.style, {
        position: 'fixed',
        display: 'block',
        pointerEvents: 'none',
        zIndex: '2147483647',
        whiteSpace: 'nowrap',
        padding: '2px 8px 4px',
        borderRadius: '4px',
        backgroundColor: 'rgba(0, 0, 0, 0.85)',
        color: '#fff',
        font: '600 14px/1.5 sans-serif',
    });
    feedbacks.forEach((feedback, index) => {
        if (index) label.append(' → ');
        const [status, color] = feedback.split(':');
        const part = doc.createElement('span');
        if (status === ignoredFeedback) {
            part.textContent = t('settings.dictionaryTokenStateIgnored');
        } else {
            part.textContent = t(`settings.dictionaryTokenStatus${status}`);
            part.style.borderBottom = `3px solid ${color}`; // Status colors such as blue are unreadable as text on black
        }
        label.append(part);
    });
    host.append(label);

    const wordRect = word.getBoundingClientRect();
    const labelRect = label.getBoundingClientRect();
    const maxLeft = view.innerWidth - labelRect.width - 4;
    const left = Math.min(wordRect.left + (wordRect.width - labelRect.width) / 2, maxLeft);
    label.style.left = `${Math.max(4, left)}px`;
    label.style.top = `${Math.max(4, wordRect.top - labelRect.height - 4)}px`;
    return label;
};

const fadeOut = (label: HTMLElement, view: Window, onFinished: () => void) => {
    if (!label.animate) {
        view.setTimeout(onFinished, labelDurationMs);
        return;
    }
    const animation = label.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], {
        duration: labelDurationMs,
        easing: 'ease-in',
    });
    void animation.finished.then(onFinished, onFinished);
};
