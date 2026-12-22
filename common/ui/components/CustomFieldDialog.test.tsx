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

    it('does not replace plain text before the caret when inserting a suggestion', () => {
        const { textarea, suggestions } = renderDialog('hello');
        const word = suggestions().find((item) => item.textContent === 'card_word');

        act(() => word!.click());

        expect(textarea.value).toBe('hello{{ card_word }}');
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

    it('inserts the focused suggestion with enter', () => {
        const { textarea, suggestions } = renderDialog('S: ');

        const first = suggestions()[0];
        act(() => first.focus());
        expect(document.activeElement).toBe(first);

        act(() => {
            first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        });

        expect(textarea.value).toBe('S: {{ card_word }}');
    });

    it('returns to the editor for editing keys', () => {
        const { textarea, suggestions } = renderDialog('S: ');

        const first = suggestions()[0];
        act(() => first.focus());

        act(() => {
            first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
        });

        expect(textarea.value).toBe('S:');
    });

    it('inserts printable characters into the editor', () => {
        const { textarea, suggestions } = renderDialog('S: ');

        const first = suggestions()[0];
        act(() => first.focus());

        act(() => {
            first.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
        });

        expect(textarea.value).toBe('S: a');
    });

    it('moves the editor caret for arrow keys', async () => {
        const { textarea, suggestions } = renderDialog('S: ');

        const first = suggestions()[0];
        act(() => first.focus());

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

        const noteType = suggestions().find((item) => item.textContent === 'anki_note_type');

        expect(noteType).toBeDefined();

        act(() => {
            noteType!.focus();
            noteType!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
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

    it('does not offer suggestions inside a string literal', () => {
        const { textarea, suggestions } = renderDialog('');

        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(textarea, '{{ prompt "ca" }}');
            textarea.setSelectionRange(13, 13);
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });

        expect(suggestions()).toHaveLength(0);
    });

    it('does not offer suggestions inside a single-quoted string literal', () => {
        const { textarea, suggestions } = renderDialog('');

        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(textarea, "{{ prompt 'ca' }}");
            textarea.setSelectionRange(13, 13);
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });

        expect(suggestions()).toHaveLength(0);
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
            suggestions()[0]?.focus();
        });

        expect(document.activeElement?.textContent).toBe('card_word');
    });

    it('moves between suggestions with arrow keys and uses DOM order for tab stops', () => {
        const { textarea, suggestions, saveButton } = renderDialog('S: ');

        const items = suggestions();
        expect(items[0].tabIndex).toBe(0);
        expect(items[1].tabIndex).toBe(-1);

        act(() => items[0].focus());
        expect(document.activeElement).toBe(items[0]);

        act(() => {
            items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        });
        expect(document.activeElement).toBe(items[1]);
        expect(items[1].tabIndex).toBe(0);
        expect(items[0].tabIndex).toBe(-1);

        act(() => {
            items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        });
        expect(document.activeElement).toBe(items[0]);

        const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        act(() => {
            items[0].dispatchEvent(tabEvent);
        });
        expect(tabEvent.defaultPrevented).toBe(false);

        expect(textarea.compareDocumentPosition(items[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(items[0].compareDocumentPosition(saveButton()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        const cancelButton = Array.from(document.body.querySelectorAll<HTMLButtonElement>('button')).find(
            (button) => button.textContent === 'action.cancel'
        );
        expect(saveButton()!.compareDocumentPosition(cancelButton!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('preserves the selection and focuses the editor for paste shortcuts', () => {
        const { textarea, suggestions } = renderDialog('S: abc');

        act(() => {
            textarea.setSelectionRange(1, 3);
            textarea.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });

        const first = suggestions()[0];
        act(() => first.focus());
        expect(document.activeElement).toBe(first);

        act(() => {
            const event = new KeyboardEvent('keydown', {
                key: 'v',
                ctrlKey: true,
                bubbles: true,
                cancelable: true,
            });
            first.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(false);
        });

        expect(document.activeElement).toBe(textarea);
        expect(textarea.selectionStart).toBe(1);
        expect(textarea.selectionEnd).toBe(3);
    });

    it('does not intercept Escape from the suggestion list', () => {
        const { suggestions } = renderDialog('S: ');

        const first = suggestions()[0];
        act(() => first.focus());
        let defaultPrevented = false;

        act(() => {
            const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            first.dispatchEvent(event);
            defaultPrevented = event.defaultPrevented;
        });

        expect(defaultPrevented).toBe(false);
    });

    it('ignores IME composition keys in the suggestion list', () => {
        const { textarea, suggestions } = renderDialog('S: ');

        const first = suggestions()[0];
        act(() => first.focus());

        act(() => {
            const composing = new KeyboardEvent('keydown', {
                key: 'a',
                isComposing: true,
                bubbles: true,
                cancelable: true,
            });
            first.dispatchEvent(composing);
            expect(composing.defaultPrevented).toBe(false);

            const process = new KeyboardEvent('keydown', {
                key: 'Process',
                bubbles: true,
                cancelable: true,
            });
            first.dispatchEvent(process);
            expect(process.defaultPrevented).toBe(false);
        });

        expect(textarea.value).toBe('S: ');
    });

    it('skips the disabled save button in DOM tab order', () => {
        const { saveButton } = renderDialog('{{ unknown }}');

        expect(saveButton()?.disabled).toBe(true);

        const cancelButton = Array.from(document.body.querySelectorAll<HTMLButtonElement>('button')).find(
            (button) => button.textContent === 'action.cancel'
        );
        expect(saveButton()!.compareDocumentPosition(cancelButton!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
});
