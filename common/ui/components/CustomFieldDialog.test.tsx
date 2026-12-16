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

    const renderDialog = (
        initialTemplate: string,
        props: { settingsHref?: string; annotationsEnabled?: boolean; existingNames?: readonly string[] } = {}
    ) => {
        const onSave = vi.fn();

        act(() =>
            root.render(
                <CustomFieldDialog
                    open
                    name="Hint"
                    existingNames={props.existingNames ?? ['Hint', 'Word']}
                    initialTemplate={initialTemplate}
                    language="en"
                    settingsHref={props.settingsHref ?? 'https://example.com/?view=settings'}
                    annotationsEnabled={props.annotationsEnabled ?? true}
                    onSave={onSave}
                    onClose={vi.fn()}
                />
            )
        );

        return {
            onSave,
            nameInput: document.body.querySelector<HTMLInputElement>('input')!,
            saveButton: () =>
                Array.from(document.body.querySelectorAll<HTMLButtonElement>('button')).find(
                    (button) => button.textContent === 'action.save'
                ),
            textarea: document.body.querySelector<HTMLTextAreaElement>('textarea')!,
            suggestions: () => Array.from(document.body.querySelectorAll<HTMLElement>('.MuiListItemButton-root')),
        };
    };

    const setInputValue = (input: HTMLInputElement, value: string) => {
        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
            setter?.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
    };

    it('inserts a suggestion at the caret', () => {
        const { textarea, suggestions } = renderDialog('S: ');
        const word = suggestions().find((item) => item.textContent === 'card_word');

        expect(word).toBeDefined();

        act(() => word!.click());

        expect(textarea.value).toBe('S: {{ card_word }}');
    });

    it('saves with the renamed field', () => {
        const { nameInput, onSave, saveButton } = renderDialog('');

        setInputValue(nameInput, ' Renamed ');
        act(() => saveButton()?.click());

        expect(onSave).toHaveBeenCalledWith('Renamed', undefined);
    });

    it('disables save for a duplicate or blank field name', () => {
        const { nameInput, saveButton } = renderDialog('');

        expect(saveButton()?.disabled).toBe(false);

        setInputValue(nameInput, 'Word');
        expect(saveButton()?.disabled).toBe(true);

        setInputValue(nameInput, '   ');
        expect(saveButton()?.disabled).toBe(true);

        setInputValue(nameInput, 'Hint');
        expect(saveButton()?.disabled).toBe(false);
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

        expect(textarea.value).toBe('S: {{ card_word }}');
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

    it('hides the annotation label and keeps suggestions enabled when annotations are enabled', () => {
        const { suggestions } = renderDialog('', { annotationsEnabled: true });

        const reading = suggestions().find((item) => item.textContent?.startsWith('word_reading'));
        const word = suggestions().find((item) => item.textContent === 'card_word');

        expect(reading?.textContent).not.toContain('customField.requiresAnnotations');
        expect(reading?.getAttribute('aria-disabled')).toBeNull();
        expect(word?.textContent).not.toContain('customField.requiresAnnotations');
    });

    it('disables annotation-backed suggestions and links to annotation settings when annotations are disabled', () => {
        const { textarea, suggestions } = renderDialog('', {
            settingsHref: 'https://example.com/?view=settings',
            annotationsEnabled: false,
        });

        const reading = suggestions().find((item) => item.textContent?.startsWith('word_reading'));
        const word = suggestions().find((item) => item.textContent === 'card_word');

        expect(reading?.getAttribute('aria-disabled')).toBe('true');
        expect(word?.getAttribute('aria-disabled')).toBeNull();

        const link = document.body.querySelector<HTMLAnchorElement>('a[href$="#annotation"]');

        expect(link).not.toBeNull();
        expect(link?.getAttribute('href')).toBe('https://example.com/?view=settings#annotation');
        expect(link?.target).toBe('_blank');
        expect(link?.tabIndex).toBe(-1);
        expect(link?.getAttribute('aria-label')).toBe('customField.requiresAnnotationsSettings');

        act(() => {
            link?.click();
        });

        expect(textarea.value).toBe('');

        const noteType = suggestions().find((item) => item.textContent === 'note_type');

        act(() => {
            noteType?.focus();
            noteType?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
        });

        expect(document.activeElement?.textContent).toContain('trim');
    });

    it('keeps the annotation label as static text when annotations are enabled', () => {
        renderDialog('', {
            settingsHref: 'https://example.com/?view=settings',
            annotationsEnabled: true,
        });

        expect(document.body.querySelector('a[href$="#annotation"]')).toBeNull();
    });

    it('filters by the in-progress word inside an expression', () => {
        const { textarea, suggestions } = renderDialog('');

        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(textarea, '{{ card_d');
            textarea.setSelectionRange(9, 9);
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });

        const labels = suggestions().map((item) => item.textContent);

        expect(labels).toContain('card_definition');
        expect(labels).not.toContain('card_word');
    });

    it('wraps a suggestion in braces inside a string literal', () => {
        const { textarea, suggestions } = renderDialog('');

        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(textarea, '{{ prompt("") }}');
            textarea.setSelectionRange(11, 11);
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });

        const word = suggestions().find((item) => item.textContent === 'card_word');

        expect(word).toBeDefined();

        act(() => word!.click());

        expect(textarea.value).toBe('{{ prompt("{{ card_word }}") }}');
    });

    it('does not double-wrap a suggestion inside an interpolation within a string', () => {
        const template = '{{ prompt("about {{ card_wor") }}';
        const { textarea, suggestions } = renderDialog('');

        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(textarea, template);
            textarea.setSelectionRange(template.indexOf('wor') + 3, template.indexOf('wor') + 3);
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });

        const word = suggestions().find((item) => item.textContent === 'card_word');

        expect(word).toBeDefined();

        act(() => word!.click());

        expect(textarea.value).toBe('{{ prompt("about {{ card_word") }}');
    });

    it('refreshes the filter when the caret moves without typing', () => {
        const { textarea, suggestions } = renderDialog('');

        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(textarea, '{{ card_d');
            textarea.setSelectionRange(9, 9);
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(suggestions().map((item) => item.textContent)).not.toContain('card_word');

        // Move the caret out of the identifier.
        act(() => {
            textarea.setSelectionRange(2, 2);
            textarea.dispatchEvent(new Event('select', { bubbles: true }));
            textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }));
        });

        act(() => {
            textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        });

        expect(document.activeElement?.textContent).toBe('card_word');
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
