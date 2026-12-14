import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CustomFieldDialog from '@project/common/ui/components/CustomFieldDialog';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('CustomFieldDialog suggestions', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        window.matchMedia = vi.fn().mockReturnValue({
            matches: false,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        });
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    const renderDialog = (initialTemplate: string) => {
        act(() =>
            root.render(
                <CustomFieldDialog
                    open
                    name="Hint"
                    initialTemplate={initialTemplate}
                    language="en"
                    onSave={vi.fn()}
                    onClose={vi.fn()}
                />
            )
        );

        return {
            textarea: document.body.querySelector<HTMLTextAreaElement>('textarea')!,
            suggestions: () => Array.from(document.body.querySelectorAll<HTMLElement>('.MuiListItemButton-root')),
        };
    };

    it('inserts a suggestion at the caret', () => {
        const { textarea, suggestions } = renderDialog('S: ');
        const word = suggestions().find((item) => item.textContent === 'word');

        expect(word).toBeDefined();

        act(() => word!.click());

        expect(textarea.value).toBe('S: {{ word }}');
    });

    it('focuses the list with tab and inserts with enter', () => {
        const { textarea, suggestions } = renderDialog('S: ');

        act(() => {
            textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        });

        const first = suggestions()[0];
        expect(document.activeElement).toBe(first);

        act(() => {
            first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        });

        expect(textarea.value).toBe('S: {{ word }}');
    });

    it('returns to the editor for editing keys', () => {
        const { textarea, suggestions } = renderDialog('S: ');

        act(() => {
            textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        });

        const first = suggestions()[0];

        act(() => {
            first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
        });

        expect(textarea.value).toBe('S:');
    });

    it('inserts printable characters into the editor', () => {
        const { textarea, suggestions } = renderDialog('S: ');

        act(() => {
            textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        });

        const first = suggestions()[0];

        act(() => {
            first.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        });

        expect(textarea.value).toBe('S: a');
    });

    it('moves the editor caret for arrow keys', async () => {
        const { textarea, suggestions } = renderDialog('S: ');

        act(() => {
            textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        });

        const first = suggestions()[0];

        await act(async () => {
            first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
            await new Promise((resolve) => requestAnimationFrame(resolve));
        });

        expect(textarea.value).toBe('S: ');
        expect(textarea.selectionStart).toBe(2);
    });

    it('marks annotation-backed suggestions', () => {
        const { suggestions } = renderDialog('');

        const reading = suggestions().find((item) => item.textContent?.startsWith('word_reading'));
        const word = suggestions().find((item) => item.textContent === 'word');

        expect(reading?.textContent).toContain('customField.requiresAnnotations');
        expect(word?.textContent).not.toContain('customField.requiresAnnotations');
    });

    it('filters by the in-progress word inside an expression', () => {
        const { textarea, suggestions } = renderDialog('');

        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(textarea, '{{ de');
            textarea.setSelectionRange(5, 5);
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });

        const labels = suggestions().map((item) => item.textContent);

        expect(labels).toContain('definition');
        expect(labels).not.toContain('word');
    });

    it('wraps a suggestion in braces inside a string literal', () => {
        const { textarea, suggestions } = renderDialog('');

        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(textarea, '{{ prompt("") }}');
            textarea.setSelectionRange(11, 11);
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });

        const word = suggestions().find((item) => item.textContent === 'word');

        expect(word).toBeDefined();

        act(() => word!.click());

        expect(textarea.value).toBe('{{ prompt("{{ word }}") }}');
    });

    it('does not double-wrap a suggestion inside an interpolation within a string', () => {
        const template = '{{ prompt("about {{ wor") }}';
        const { textarea, suggestions } = renderDialog('');

        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(textarea, template);
            textarea.setSelectionRange(template.indexOf('wor') + 3, template.indexOf('wor') + 3);
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });

        const word = suggestions().find((item) => item.textContent === 'word');

        expect(word).toBeDefined();

        act(() => word!.click());

        expect(textarea.value).toBe('{{ prompt("about {{ word") }}');
    });

    it('refreshes the filter when the caret moves without typing', () => {
        const { textarea, suggestions } = renderDialog('');

        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(textarea, '{{ de');
            textarea.setSelectionRange(5, 5);
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(suggestions().map((item) => item.textContent)).not.toContain('word');

        // Move the caret out of the identifier.
        act(() => {
            textarea.setSelectionRange(2, 2);
            textarea.dispatchEvent(new Event('select', { bubbles: true }));
            textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }));
        });

        act(() => {
            textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        });

        expect(document.activeElement?.textContent).toBe('word');
    });

    it('does not trap tab on the last suggestion', () => {
        const { textarea, suggestions } = renderDialog('S: ');

        act(() => {
            textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        });

        const items = suggestions();
        let lastTabPrevented = false;

        act(() => {
            for (let index = 0; index < items.length - 1; ++index) {
                items[index].dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
            }
            expect(document.activeElement).toBe(items[items.length - 1]);
            lastTabPrevented = !items[items.length - 1].dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
            );
        });

        // Tab stays untouched past the last item.
        expect(lastTabPrevented).toBe(false);
    });
});
