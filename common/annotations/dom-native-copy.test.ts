import { describe, expect, it } from 'vitest';
import { ASB_SUBTITLE_COPY_CUE_ATTRIBUTE } from '@project/common/annotations/dom-annotations';
import { bindNativeTokenSelection } from '@project/common/annotations/dom-native-selection';

describe('native subtitle copy', () => {
    const copy = (target: EventTarget) => {
        const event = new Event('copy', { bubbles: true, cancelable: true, composed: true });
        const clipboardDataByType = new Map<string, string>();
        Object.defineProperty(event, 'clipboardData', {
            value: { setData: (type: string, value: string) => clipboardDataByType.set(type, value) },
        });
        target.dispatchEvent(event);
        return { handled: event.defaultPrevented, text: clipboardDataByType.get('text/plain') };
    };

    it('copies visible base text backward across cues, excluding ruby and inactive copies', () => {
        const container = document.createElement('div');
        container.innerHTML =
            `<span ${ASB_SUBTITLE_COPY_CUE_ATTRIBUTE}>` +
            '<ruby><b>alpha</b><rp>(</rp><rt>reading</rt><rp>)</rp></ruby> &amp; ' +
            '<span style="display: none">bravo</span><ruby>bravo<rt>frequency</rt></ruby><br>delta</span>' +
            `<br><span ${ASB_SUBTITLE_COPY_CUE_ATTRIBUTE}><ruby>charlie<rt>gloss</rt></ruby></span>`;
        document.body.append(container);
        const selection = document.getSelection()!;
        const unbind = bindNativeTokenSelection(document);
        try {
            const start = container.querySelector('b')!.firstChild!;
            const end = container.querySelectorAll('ruby')[2].firstChild!;
            selection.setBaseAndExtent(end, 3, start, 2);

            expect(copy(container)).toEqual({ handled: true, text: 'pha & bravo\ndelta\ncha' });
            expect(selection.anchorNode).toBe(end);
            expect(selection.focusOffset).toBe(2);
            unbind();
            expect(copy(container)).toEqual({ handled: false, text: undefined });
        } finally {
            selection.removeAllRanges();
            unbind();
            container.remove();
        }
    });

    it('leaves native copy alone when page text sits between two owned endpoints', () => {
        const container = document.createElement('div');
        container.innerHTML =
            `<span ${ASB_SUBTITLE_COPY_CUE_ATTRIBUTE}>first</span>` +
            '<span>page text</span>' +
            `<span ${ASB_SUBTITLE_COPY_CUE_ATTRIBUTE}>second</span>`;
        document.body.append(container);
        const selection = document.getSelection()!;
        const unbind = bindNativeTokenSelection(document);
        try {
            selection.setBaseAndExtent(container.firstChild!.firstChild!, 1, container.lastChild!.firstChild!, 2);
            expect(copy(container)).toEqual({ handled: false, text: undefined });
        } finally {
            selection.removeAllRanges();
            unbind();
            container.remove();
        }
    });

    it('leaves multiple selected ruby annotations to native copy even with a trailing line break', () => {
        const cue = document.createElement('span');
        cue.setAttribute(ASB_SUBTITLE_COPY_CUE_ATTRIBUTE, '');
        cue.innerHTML = '<ruby><ruby><ruby>base<rt>reading</rt></ruby><rt>42</rt></ruby><rt>gloss</rt></ruby><br>';
        document.body.append(cue);
        const selection = document.getSelection()!;
        const unbind = bindNativeTokenSelection(document);
        try {
            selection.setBaseAndExtent(cue.querySelector('rt')!.firstChild!, 0, cue, cue.childNodes.length);
            expect(selection.toString()).toBe('reading42gloss');
            expect(copy(cue)).toEqual({ handled: false, text: undefined });
        } finally {
            selection.removeAllRanges();
            unbind();
            cue.remove();
        }
    });

    it.each([
        { name: 'the selection is entirely inside a reading', marked: true },
        { name: 'the markup is not marked as an asbplayer subtitle cue', marked: false },
    ])('leaves native copy alone when $name', ({ marked }) => {
        const container = document.createElement('div');
        container.innerHTML = `<span ${marked ? ASB_SUBTITLE_COPY_CUE_ATTRIBUTE : ''}><ruby>base<rt>reading</rt></ruby></span>`;
        document.body.append(container);
        const selection = document.getSelection()!;
        const unbind = bindNativeTokenSelection(document);
        try {
            selection.selectAllChildren(marked ? container.querySelector('rt')! : container);
            expect(copy(container)).toEqual({ handled: false, text: undefined });
        } finally {
            selection.removeAllRanges();
            unbind();
            container.remove();
        }
    });

    it('copies a cue when the selection ends at offset 0 of adjacent non-subtitle text', () => {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = `<span ${ASB_SUBTITLE_COPY_CUE_ATTRIBUTE}><ruby>base<rt>reading</rt></ruby></span><span>next cell</span>`;
        document.body.append(wrapper);
        const cue = wrapper.firstElementChild as HTMLElement;
        const nextCell = wrapper.lastElementChild as HTMLElement;
        const selection = document.getSelection()!;
        const unbind = bindNativeTokenSelection(document);
        try {
            selection.setBaseAndExtent(cue.querySelector('ruby')!.firstChild!, 0, nextCell.firstChild!, 0);
            expect(copy(wrapper)).toEqual({ handled: true, text: 'base' });
        } finally {
            selection.removeAllRanges();
            unbind();
            wrapper.remove();
        }
    });

    it('leaves native copy alone when a selection crosses a shadow boundary', () => {
        const container = document.createElement('div');
        const firstCue = document.createElement('span');
        firstCue.setAttribute(ASB_SUBTITLE_COPY_CUE_ATTRIBUTE, '');
        firstCue.textContent = 'first';
        const host = document.createElement('div');
        host.attachShadow({ mode: 'open' }).textContent = 'shadow';
        const secondCue = document.createElement('span');
        secondCue.setAttribute(ASB_SUBTITLE_COPY_CUE_ATTRIBUTE, '');
        secondCue.textContent = 'second';
        container.append(firstCue, host, secondCue);
        document.body.append(container);
        const selection = document.getSelection()!;
        const unbind = bindNativeTokenSelection(document);
        try {
            selection.setBaseAndExtent(firstCue.firstChild!, 0, secondCue.firstChild!, 6);
            expect(copy(container)).toEqual({ handled: false, text: undefined });
        } finally {
            selection.removeAllRanges();
            unbind();
            container.remove();
        }
    });
});
