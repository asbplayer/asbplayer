import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import {
    ASB_GLOSS_POPUP_CLASS,
    ASB_SUBTITLE_TOUCH_HOVER_CLASS,
    ASB_TOKEN_ACTION_ATTRIBUTE,
    ASB_TOKEN_BASE_CLASS,
    ASB_TOKEN_HIGHLIGHT_CLASS,
    ASB_TOKEN_HOVER_CLASS,
    ASB_TOKEN_HOVER_CUE_CLASS,
    ASB_TOKEN_HOVER_WORD_CLASS,
    ASB_TOKEN_NATIVE_SELECTION_CLASS,
    ASB_TOKEN_ON_CUE_HOVER_CLASS,
    ASB_TOKEN_ON_WORD_HOVER_CLASS,
    ASB_TOKEN_TOUCH_HOVER_CLASS,
} from '@project/common/annotations/dom-annotations';
import { bindNativeTokenSelection, clearTouchHoverInRoot } from '@project/common/annotations/dom-native-selection';

describe('native token selection', () => {
    it.each([false, true])('pins both ends of a cross-cue selection (backward: %s)', (backward) => {
        const subtitles = document.createElement('div');
        subtitles.innerHTML = ['first', 'second']
            .map(
                (
                    word
                ) => `<span class="asb-subtitles"><span class="${ASB_TOKEN_HOVER_CLASS} ${ASB_TOKEN_HOVER_WORD_CLASS}">
                <span class="${ASB_TOKEN_BASE_CLASS}">${word}</span>
                <span class="${ASB_TOKEN_ON_WORD_HOVER_CLASS}">${word}</span>
            </span></span>`
            )
            .join(' ');
        document.body.append(subtitles);
        const unbind = bindNativeTokenSelection(document);
        const selection = document.getSelection()!;
        const endpoints = Array.from(subtitles.querySelectorAll(`.${ASB_TOKEN_ON_WORD_HOVER_CLASS}`));
        const [start, end] = backward ? [...endpoints].reverse() : endpoints;
        const pins = () => Array.from(subtitles.querySelectorAll(`.${ASB_TOKEN_NATIVE_SELECTION_CLASS}`));

        try {
            start.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
            expect(pins()).toEqual([start]);

            selection.setBaseAndExtent(start.firstChild!, 1, end.firstChild!, 2);
            document.dispatchEvent(new Event('selectionchange'));
            end.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
            expect(pins()).toEqual(endpoints);

            selection.removeAllRanges();
            document.dispatchEvent(new Event('selectionchange'));
            expect(pins()).toEqual([]);
        } finally {
            selection.removeAllRanges();
            unbind();
            subtitles.remove();
        }
    });

    it.each([
        { api: 'composed range', canPin: true },
        { api: 'legacy Chrome', canPin: true },
        { api: 'neither API', canPin: false },
    ])('handles shadow subtitle selection with $api', ({ api, canPin }) => {
        const host = document.createElement('div');
        const root = host.attachShadow({ mode: 'open' });
        root.innerHTML = ['first', 'second']
            .map(
                (word) => `<span class="${ASB_TOKEN_HOVER_CLASS}">
                    <span class="${ASB_TOKEN_ON_WORD_HOVER_CLASS}">${word}</span>
                </span>`
            )
            .join(' ');
        document.body.append(host);
        let shadowRoots: ShadowRoot[] = [];
        const unbind = bindNativeTokenSelection(document, () => shadowRoots);
        shadowRoots = [root]; // The extension discovers video roots after binding.
        const selection = document.getSelection()!;
        const endpoints = Array.from(root.querySelectorAll(`.${ASB_TOKEN_ON_WORD_HOVER_CLASS}`));
        const [start, end] = endpoints;
        const anchorNode = start.firstChild!;
        const focusNode = end.firstChild!;
        const pins = () => Array.from(root.querySelectorAll(`.${ASB_TOKEN_NATIVE_SELECTION_CLASS}`));

        // jsdom has no shadow selection APIs. Simulate the browser exposing the actual endpoints
        // through a composed range or the root's selection, but not through the document selection.
        Object.defineProperty(selection, 'getComposedRanges', {
            configurable: true,
            value:
                api === 'composed range'
                    ? ({ shadowRoots: roots }: { shadowRoots: readonly ShadowRoot[] }) =>
                          roots.includes(root)
                              ? [{ startContainer: anchorNode, endContainer: focusNode, collapsed: false }]
                              : []
                    : undefined,
        });
        if (api === 'legacy Chrome') {
            Object.defineProperty(root, 'getSelection', {
                value: () => ({ anchorNode, focusNode, isCollapsed: false }),
            });
        }

        try {
            selection.collapse(document.body, 0);
            start.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
            document.dispatchEvent(new Event('selectionchange'));
            end.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true }));
            expect(pins()).toEqual(canPin ? endpoints : []);

            shadowRoots = [];
            document.dispatchEvent(new Event('selectionchange'));
            expect(pins()).toEqual([]);

            shadowRoots = [root];
            document.dispatchEvent(new Event('selectionchange'));
            expect(pins()).toEqual(canPin ? endpoints : []);

            selection.removeAllRanges();
            document.dispatchEvent(new Event('selectionchange'));
            expect(pins()).toEqual([]);
        } finally {
            selection.removeAllRanges();
            Reflect.deleteProperty(selection, 'getComposedRanges');
            unbind();
            host.remove();
        }
    });

    it('releases the branch after a click without a text selection', () => {
        const cue = document.createElement('span');
        cue.innerHTML = `<span class="${ASB_TOKEN_HOVER_CLASS}">
            <span class="${ASB_TOKEN_ON_WORD_HOVER_CLASS}">word</span>
        </span>`;
        document.body.append(cue);
        const unbind = bindNativeTokenSelection(document);
        const branch = cue.querySelector(`.${ASB_TOKEN_ON_WORD_HOVER_CLASS}`)!;
        try {
            branch.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
            expect(cue.querySelector(`.${ASB_TOKEN_NATIVE_SELECTION_CLASS}`)).toBe(branch);
            branch.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
            expect(cue.querySelector(`.${ASB_TOKEN_NATIVE_SELECTION_CLASS}`)).toBeNull();
        } finally {
            unbind();
            cue.remove();
        }
    });
});

const dispatchPointer = (
    target: EventTarget,
    type: 'pointerdown' | 'pointerup' | 'pointermove' | 'pointercancel',
    {
        pointerType = 'touch',
        pointerId = 1,
        isPrimary = true,
        clientX = 10,
        clientY = 10,
    }: {
        pointerType?: string;
        pointerId?: number;
        isPrimary?: boolean;
        clientX?: number;
        clientY?: number;
    } = {}
) => {
    const event = new MouseEvent(type, { bubbles: true, composed: true, clientX, clientY });
    Object.defineProperties(event, {
        pointerType: { value: pointerType },
        pointerId: { value: pointerId },
        isPrimary: { value: isPrimary },
    });
    target.dispatchEvent(event);
};

const tapTouch = (target: EventTarget, x = 10, y = 10) => {
    dispatchPointer(target, 'pointerdown', { clientX: x, clientY: y });
    dispatchPointer(target, 'pointerup', { clientX: x, clientY: y });
};

describe('touch hover annotations', () => {
    it('reveals cue and word hover annotations on tap, switches words, toggles off, and clears outside', () => {
        const style = document.createElement('style');
        style.textContent = readFileSync(join(__dirname, '../app/components/subtitles.css'), 'utf8');
        const container = document.createElement('div');
        container.innerHTML = `<span class="asbplayer-subtitles">
            <span class="${ASB_TOKEN_HOVER_CLASS} ${ASB_TOKEN_HOVER_CUE_CLASS} ${ASB_TOKEN_HOVER_WORD_CLASS}" data-word="first">
                <span class="${ASB_TOKEN_BASE_CLASS}">語学</span>
                <span class="${ASB_TOKEN_ON_CUE_HOVER_CLASS}">語学(cue)</span>
                <span class="${ASB_TOKEN_ON_WORD_HOVER_CLASS}">語学(word)</span>
            </span>
            <span class="${ASB_TOKEN_HOVER_CLASS} ${ASB_TOKEN_HOVER_CUE_CLASS} ${ASB_TOKEN_HOVER_WORD_CLASS}" data-word="second">
                <span class="${ASB_TOKEN_BASE_CLASS}">学習</span>
                <span class="${ASB_TOKEN_ON_CUE_HOVER_CLASS}">学習(cue)</span>
                <span class="${ASB_TOKEN_ON_WORD_HOVER_CLASS}">学習(word)</span>
            </span>
        </span><div ${ASB_TOKEN_ACTION_ATTRIBUTE}><button id="action"></button></div><div id="outside"></div>`;
        document.head.append(style);
        document.body.append(container);
        const unbind = bindNativeTokenSelection(document);

        const cue = container.querySelector('.asbplayer-subtitles')!;
        const firstWord = container.querySelector('[data-word="first"]')!;
        const secondWord = container.querySelector('[data-word="second"]')!;
        const firstBase = firstWord.querySelector(`.${ASB_TOKEN_BASE_CLASS}`)!;
        const firstWordHover = firstWord.querySelector(`.${ASB_TOKEN_ON_WORD_HOVER_CLASS}`)!;
        const secondCueHover = secondWord.querySelector(`.${ASB_TOKEN_ON_CUE_HOVER_CLASS}`)!;
        const actionButton = container.querySelector('#action')!;
        const outside = container.querySelector('#outside')!;

        try {
            // Initially only base text is displayed.
            expect(getComputedStyle(firstBase).display).not.toBe('none');
            expect(getComputedStyle(firstWordHover).display).toBe('none');

            // Tap first word -> reveals word hover on first word and cue hover on second word.
            tapTouch(firstBase);
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(true);
            expect(firstWord.classList.contains(ASB_TOKEN_TOUCH_HOVER_CLASS)).toBe(true);
            expect(getComputedStyle(firstBase).display).toBe('none');
            expect(getComputedStyle(firstWordHover).display).toBe('inline');
            expect(getComputedStyle(secondCueHover).display).toBe('inline');

            // Tap second word -> moves word hover to second word.
            tapTouch(secondCueHover);
            expect(firstWord.classList.contains(ASB_TOKEN_TOUCH_HOVER_CLASS)).toBe(false);
            expect(secondWord.classList.contains(ASB_TOKEN_TOUCH_HOVER_CLASS)).toBe(true);

            // Tap second word again -> toggles touch hover off.
            tapTouch(secondWord.querySelector(`.${ASB_TOKEN_ON_WORD_HOVER_CLASS}`)!);
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(false);
            expect(secondWord.classList.contains(ASB_TOKEN_TOUCH_HOVER_CLASS)).toBe(false);

            // Re-activate, tap an inline token action control (preserves hover), then tap outside -> clears touch hover.
            tapTouch(firstBase);
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(true);
            tapTouch(actionButton);
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(true);
            expect(firstWord.classList.contains(ASB_TOKEN_TOUCH_HOVER_CLASS)).toBe(true);
            tapTouch(outside);
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(false);
            expect(firstWord.classList.contains(ASB_TOKEN_TOUCH_HOVER_CLASS)).toBe(false);
        } finally {
            unbind();
            container.remove();
            style.remove();
        }
    });

    it('handles blurred cues, gloss popups, highlights, shadow roots, drag filtering, and cache cleanup', () => {
        const host = document.createElement('div');
        const shadow = host.attachShadow({ mode: 'open' });
        shadow.innerHTML = `<span class="asbplayer-subtitles asbplayer-subtitles-blurred">
            <span class="${ASB_TOKEN_HIGHLIGHT_CLASS}">
                <span class="${ASB_GLOSS_POPUP_CLASS}" data-asb-gloss="study">語学</span>
            </span>
        </span>`;
        document.body.append(host);
        const unbind = bindNativeTokenSelection(document, () => [shadow]);
        const cue = shadow.querySelector('.asbplayer-subtitles')!;
        const highlight = shadow.querySelector(`.${ASB_TOKEN_HIGHLIGHT_CLASS}`)!;
        const popup = shadow.querySelector(`.${ASB_GLOSS_POPUP_CLASS}`)!;

        try {
            // Touch drag (>10px) is ignored.
            dispatchPointer(popup, 'pointerdown', { clientX: 10, clientY: 10 });
            dispatchPointer(popup, 'pointerup', { clientX: 40, clientY: 10 });
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(false);

            // Mouse pointer is ignored.
            dispatchPointer(popup, 'pointerdown', { pointerType: 'mouse' });
            dispatchPointer(popup, 'pointerup', { pointerType: 'mouse' });
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(false);

            // Touch tap inside shadow root activates cue and outer highlight target (which also shows gloss popup).
            tapTouch(popup);
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(true);
            expect(highlight.classList.contains(ASB_TOKEN_TOUCH_HOVER_CLASS)).toBe(true);

            // Moving a real mouse clears touch hover so mouse :hover takes over cleanly.
            dispatchPointer(document.body, 'pointermove', { pointerType: 'mouse' });
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(false);
            expect(highlight.classList.contains(ASB_TOKEN_TOUCH_HOVER_CLASS)).toBe(false);

            // clearTouchHoverInRoot removes classes from a cached cue node, and re-tapping that reused node activates immediately.
            tapTouch(popup);
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(true);
            clearTouchHoverInRoot(cue);
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(false);
            expect(highlight.classList.contains(ASB_TOKEN_TOUCH_HOVER_CLASS)).toBe(false);
            tapTouch(popup);
            expect(cue.classList.contains(ASB_SUBTITLE_TOUCH_HOVER_CLASS)).toBe(true);
            expect(highlight.classList.contains(ASB_TOKEN_TOUCH_HOVER_CLASS)).toBe(true);
        } finally {
            unbind();
            host.remove();
        }
    });
});
