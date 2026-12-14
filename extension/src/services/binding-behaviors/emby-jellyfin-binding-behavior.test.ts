import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPageBindingBehavior } from '@/services/binding-behaviors';
import type { PageBindingBehavior, PageBindingBehaviorCallbacks } from '@/services/binding-behaviors';

const callbacks: PageBindingBehaviorCallbacks = {
    onSeekStarted() {},
    onSeeked() {},
    onSeekCanceled() {},
};

const dispatchPointer = (target: Element, type: string, init: PointerEventInit = {}) => {
    target.dispatchEvent(
        new PointerEvent(type, {
            bubbles: true,
            composed: true,
            pointerType: 'mouse',
            pointerId: 1,
            buttons: 1,
            ...init,
        })
    );
};

describe('Emby/Jellyfin subtitle drag selection', () => {
    const pagePointerMove = vi.fn();
    let behavior: PageBindingBehavior;
    let controls: HTMLElement;
    let subtitle: HTMLElement;

    beforeEach(() => {
        document.body.innerHTML = `
            <div class="asb-subtitles-container-bottom">
                <span data-asb-subtitle-copy-cue>Subtitle <span id="word">word</span>
                    <button data-asb-token-action>Collect</button>
                </span>
            </div>
            <button id="controls">Pause</button>
        `;
        controls = document.querySelector('#controls')!;
        subtitle = document.querySelector('[data-asb-subtitle-copy-cue]')!;
        document.addEventListener('pointermove', pagePointerMove);
        behavior = createPageBindingBehavior('embyJellyfin');
        behavior.bind(callbacks);
    });

    afterEach(() => {
        behavior.unbind();
        document.removeEventListener('pointermove', pagePointerMove);
        pagePointerMove.mockClear();
        document.body.replaceChildren();
    });

    it.each(['[data-asb-subtitle-copy-cue]', '#word'])(
        'keeps a drag from %s away from the player listener through mouseup',
        (anchor) => {
            dispatchPointer(document.querySelector(anchor)!, 'pointerdown');
            dispatchPointer(subtitle, 'pointermove');
            dispatchPointer(controls, 'pointermove');
            expect(pagePointerMove).not.toHaveBeenCalled();

            dispatchPointer(controls, 'pointerup', { buttons: 0 });
            dispatchPointer(controls, 'pointermove', { buttons: 0 });
            expect(pagePointerMove).toHaveBeenCalledOnce();
        }
    );

    it.each([
        ['player controls', '#controls', {}],
        ['annotation action', '[data-asb-token-action]', {}],
        ['secondary mouse button', '#word', { button: 2, buttons: 2 }],
        ['touch', '#word', { pointerType: 'touch' }],
    ] as const)('passes through pointer moves from %s', (_name, anchor, init) => {
        dispatchPointer(document.querySelector(anchor)!, 'pointerdown', init);
        dispatchPointer(subtitle, 'pointermove', init);
        expect(pagePointerMove).toHaveBeenCalledOnce();
    });

    it('resumes player pointer handling when a drag is canceled or the window loses focus', () => {
        dispatchPointer(subtitle, 'pointerdown');
        dispatchPointer(controls, 'pointercancel', { buttons: 0 });
        dispatchPointer(controls, 'pointermove');
        expect(pagePointerMove).toHaveBeenCalledOnce();

        dispatchPointer(subtitle, 'pointerdown');
        window.dispatchEvent(new FocusEvent('blur'));
        dispatchPointer(controls, 'pointermove');
        expect(pagePointerMove).toHaveBeenCalledTimes(2);
    });

    it('resumes pointer handling when the primary button is released during a multi-button drag', () => {
        dispatchPointer(subtitle, 'pointerdown');
        dispatchPointer(controls, 'pointermove', { buttons: 3 });
        expect(pagePointerMove).not.toHaveBeenCalled();

        dispatchPointer(controls, 'pointermove', { buttons: 2 });
        expect(pagePointerMove).toHaveBeenCalledOnce();
    });

    it('releases the drag if its subtitle overlay is removed', () => {
        dispatchPointer(subtitle, 'pointerdown');
        subtitle.parentElement!.remove();
        dispatchPointer(controls, 'pointermove');
        expect(pagePointerMove).toHaveBeenCalledOnce();
    });

    it('leaves drags alone after the page binding is removed', () => {
        behavior.unbind();
        dispatchPointer(subtitle, 'pointerdown');
        dispatchPointer(controls, 'pointermove');
        expect(pagePointerMove).toHaveBeenCalledOnce();
    });

    it('keeps an in-progress drag protected until the last video unbinds', () => {
        const secondVideoBehavior = createPageBindingBehavior('embyJellyfin');
        behavior.bind(callbacks);
        dispatchPointer(subtitle, 'pointerdown');
        try {
            secondVideoBehavior.bind(callbacks);
            behavior.unbind();
            behavior.unbind();
            dispatchPointer(controls, 'pointermove');
            expect(pagePointerMove).not.toHaveBeenCalled();

            secondVideoBehavior.unbind();
            dispatchPointer(controls, 'pointermove');
            expect(pagePointerMove).toHaveBeenCalledOnce();
        } finally {
            secondVideoBehavior.unbind();
        }
    });
});
