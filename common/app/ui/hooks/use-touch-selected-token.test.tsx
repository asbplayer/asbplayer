import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ASB_TOKEN_ACTION_ATTRIBUTE, ASB_TOKEN_CLASS } from '@project/common/annotations/dom-annotations';
import { useTouchSelectedToken } from '@project/common/app/ui/hooks/use-touch-selected-token';
import type { TouchSelectedToken } from '@project/common/ui/types';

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
    it('selects a tapped token, intercepts its synthetic click, keeps it while tapping actions, and dismisses on outside tap', async () => {
        let selected: TouchSelectedToken | null = null;
        const onRowClick = vi.fn();
        const onActionClick = vi.fn();

        const Harness = () => {
            const scopeRef = useRef<HTMLDivElement>(null);
            const { selectedToken } = useTouchSelectedToken({ enabled: true, scopeRef });
            selected = selectedToken;
            return (
                <div ref={scopeRef} onClick={onRowClick}>
                    <span data-track="0">
                        <span className={ASB_TOKEN_CLASS}>
                            <ruby>
                                食べる<rt>たべる</rt>
                            </ruby>
                        </span>
                        <span className={ASB_TOKEN_CLASS}>食べる</span>
                    </span>
                    <div {...{ [ASB_TOKEN_ACTION_ATTRIBUTE]: '' }}>
                        <button type="button" onClick={onActionClick}>
                            Mark
                        </button>
                    </div>
                    <div className="outside">Outside</div>
                </div>
            );
        };

        await act(async () => root.render(<Harness />));
        const [tokenEl, repeatedTokenEl] = container.querySelectorAll<HTMLElement>(`.${ASB_TOKEN_CLASS}`);
        const actionButton = container.querySelector<HTMLButtonElement>('button')!;
        const outsideEl = container.querySelector<HTMLElement>('.outside')!;

        // Touch tap on an annotated token selects it and intercepts the trailing synthetic click.
        await act(async () => {
            touchTap(tokenEl);
            tokenEl.click();
        });
        expect(selected).toEqual({ token: '食べる', track: 0, element: tokenEl });
        expect(onRowClick).not.toHaveBeenCalled();

        await act(async () => touchTap(repeatedTokenEl));
        expect(selected).toEqual({ token: '食べる', track: 0, element: repeatedTokenEl });
        await act(async () => touchTap(tokenEl));

        // Tapping an action control inside [data-asb-token-action] does not clear selection or block its click.
        await act(async () => {
            touchTap(actionButton);
            actionButton.click();
        });
        expect(selected).toEqual({ token: '食べる', track: 0, element: tokenEl });
        expect(onActionClick).toHaveBeenCalledTimes(1);

        // Tapping outside dismisses selection and allows the click to reach the row handler.
        await act(async () => {
            touchTap(outsideEl);
            outsideEl.click();
        });
        expect(selected).toBeNull();
        expect(onRowClick).toHaveBeenCalledTimes(2); // actionButton click bubbled + outsideEl click

        // Starting a native text selection clears touch selection.
        await act(async () => touchTap(tokenEl));
        expect(selected).toEqual({ token: '食べる', track: 0, element: tokenEl });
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
