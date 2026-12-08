import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ASB_TOKEN_ACTION_ATTRIBUTE, ASB_TOKEN_CLASS } from '@project/common/annotations/dom-annotations';
import { useTouchSelectedToken } from '@project/common/app/hooks/use-touch-selected-token';
import type { TouchSelectedToken } from '@project/common/app/hooks/use-touch-selected-token';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

const touchTap = (target: EventTarget, { pointerId = 1, clientX = 50, clientY = 50 } = {}) => {
    const down = new Event('pointerdown', { bubbles: true, cancelable: true }) as PointerEvent;
    Object.defineProperties(down, {
        pointerId: { value: pointerId },
        pointerType: { value: 'touch' },
        isPrimary: { value: true },
        clientX: { value: clientX },
        clientY: { value: clientY },
    });
    target.dispatchEvent(down);

    const up = new Event('pointerup', { bubbles: true, cancelable: true }) as PointerEvent;
    Object.defineProperties(up, {
        pointerId: { value: pointerId },
        pointerType: { value: 'touch' },
        isPrimary: { value: true },
        clientX: { value: clientX },
        clientY: { value: clientY },
    });
    target.dispatchEvent(up);
};

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
});

describe('useTouchSelectedToken', () => {
    it('selects a tapped token, keeps it while tapping action controls, and dismisses on outside tap', async () => {
        let selected: TouchSelectedToken | null = null;

        const Harness = () => {
            const scopeRef = useRef<HTMLDivElement>(null);
            const { selectedToken } = useTouchSelectedToken({ enabled: true, scopeRef });
            selected = selectedToken;
            return (
                <div ref={scopeRef}>
                    <span data-track="0">
                        <span className={ASB_TOKEN_CLASS}>
                            <ruby>
                                食べる<rt>たべる</rt>
                            </ruby>
                        </span>
                    </span>
                    <div {...{ [ASB_TOKEN_ACTION_ATTRIBUTE]: '' }}>
                        <button type="button">Mark</button>
                    </div>
                    <div className="outside">Outside</div>
                </div>
            );
        };

        await act(async () => root.render(<Harness />));
        const tokenEl = container.querySelector(`.${ASB_TOKEN_CLASS}`)!;
        const actionButton = container.querySelector('button')!;
        const outsideEl = container.querySelector('.outside')!;

        await act(async () => touchTap(tokenEl));
        expect(selected).toEqual({ token: '食べる', track: 0 });

        // Tapping an action control inside [data-asb-token-action] does not clear selection.
        await act(async () => touchTap(actionButton));
        expect(selected).toEqual({ token: '食べる', track: 0 });

        // Tapping outside dismisses selection.
        await act(async () => touchTap(outsideEl));
        expect(selected).toBeNull();

        // Starting a native text selection clears touch selection.
        await act(async () => touchTap(tokenEl));
        expect(selected).toEqual({ token: '食べる', track: 0 });
        const range = document.createRange();
        range.selectNodeContents(outsideEl);
        const selection = document.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
        await act(async () => {
            document.dispatchEvent(new Event('selectionchange'));
        });
        expect(selected).toBeNull();
        selection.removeAllRanges();
    });
});
