import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CustomField from '@project/common/ui/components/CustomField';
import type { Diagnostic } from '@project/common/custom-field-template';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({
        t: (key: string, options?: { values?: string }) =>
            options?.values === undefined ? key : `${key}:${options.values}`,
    }),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('CustomField', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root.unmount());
        container.remove();
    });

    const renderField = (props: {
        text: string;
        pending?: boolean;
        overrideValue?: string;
        templated?: boolean;
        diagnostics?: readonly Diagnostic[];
        unresolved?: readonly string[];
        deferred?: boolean;
        onGenerate?: () => void;
    }) => {
        const onOverrideChange = props.templated === false ? undefined : vi.fn();
        const onTextChange = vi.fn();

        act(() => {
            root.render(
                <CustomField
                    name="Hint"
                    text={props.text}
                    pending={props.pending}
                    overrideValue={props.overrideValue}
                    onOverrideChange={onOverrideChange}
                    onOverrideClear={onOverrideChange === undefined ? undefined : vi.fn()}
                    diagnostics={props.diagnostics}
                    unresolved={props.unresolved}
                    deferred={props.deferred}
                    onGenerate={props.onGenerate}
                    onTextChange={onTextChange}
                />
            );
        });

        return {
            textarea: container.querySelector('textarea') as HTMLTextAreaElement,
            buttons: container.querySelectorAll('button'),
            progress: container.querySelector('[role="progressbar"]'),
            helperText: container.querySelector('.MuiFormHelperText-root'),
            onTextChange,
        };
    };

    it('keeps the field editable and free of adornments for a manual field', () => {
        const { textarea, buttons, progress } = renderField({ text: 'typed', templated: false });

        expect(textarea.readOnly).toBe(false);
        expect(buttons).toHaveLength(0);
        expect(progress).toBeNull();
    });

    it('ignores a stale override when the field is manual', () => {
        const { textarea, buttons, onTextChange } = renderField({
            text: 'manual',
            overrideValue: 'stale override',
            templated: false,
        });

        expect(textarea.readOnly).toBe(false);
        expect(textarea.value).toBe('manual');
        expect(buttons).toHaveLength(0);

        act(() => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(textarea, 'edited');
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });

        expect(onTextChange).toHaveBeenCalledWith('Hint', 'edited');
    });

    it('renders a computed value read-only with an edit affordance', () => {
        const { textarea, buttons, progress } = renderField({ text: 'computed' });

        expect(textarea.readOnly).toBe(true);
        expect(textarea.value).toBe('computed');
        expect(buttons).toHaveLength(1);
        expect(progress).toBeNull();
    });

    it('keeps the edit affordance reachable while the field is rendering', () => {
        const { textarea, buttons, progress } = renderField({ text: 'previous', pending: true });

        expect(progress).not.toBeNull();
        expect(buttons).toHaveLength(1);
        expect(textarea.readOnly).toBe(true);
    });

    it('shows which values a skipped prompt requires', () => {
        const { helperText } = renderField({ text: '', unresolved: ['sentence', 'word'] });

        expect(helperText?.textContent).toBe('customField.requires:sentence, word');
    });

    it('shows no helper text without unresolved values', () => {
        const { helperText } = renderField({ text: 'computed', unresolved: [] });

        expect(helperText).toBeNull();
    });

    it('shows the first diagnostic as an error', () => {
        const { helperText } = renderField({
            text: '',
            diagnostics: [
                { severity: 'error', message: 'Unknown function "nope"' },
                { severity: 'error', message: 'Render failed: boom' },
            ],
        });

        expect(helperText?.textContent).toBe('Unknown function "nope"');
        expect(helperText?.classList.contains('Mui-error')).toBe(true);
    });

    it('localizes a warning with its original template subject', () => {
        const { helperText } = renderField({
            text: '',
            diagnostics: [
                {
                    severity: 'warning',
                    message: 'Annotations are unavailable for "word_gloss"',
                    locKey: 'customField.requiresAnnotationsSettings',
                    subject: 'word_gloss',
                },
            ],
        });

        expect(helperText?.textContent).toBe('word_gloss: customField.requiresAnnotationsSettings');
        expect(helperText?.classList.contains('Mui-error')).toBe(false);
    });

    it('shows warnings without marking the field as an error', () => {
        const { helperText } = renderField({
            text: '',
            diagnostics: [{ severity: 'warning', message: 'Template skipped an empty value' }],
        });

        expect(helperText?.textContent).toBe('Template skipped an empty value');
        expect(helperText?.classList.contains('Mui-error')).toBe(false);
    });

    it('prefers an error over a warning when both are present', () => {
        const { helperText } = renderField({
            text: '',
            diagnostics: [
                { severity: 'warning', message: 'Warning message' },
                { severity: 'error', message: 'Error message' },
            ],
        });

        expect(helperText?.textContent).toBe('Error message');
        expect(helperText?.classList.contains('Mui-error')).toBe(true);
    });

    it('prefers a diagnostic over the unresolved helper text', () => {
        const { helperText } = renderField({
            text: '',
            diagnostics: [{ severity: 'error', message: 'Function "prompt" failed: no model' }],
            unresolved: ['word'],
        });

        expect(helperText?.textContent).toBe('Function "prompt" failed: no model');
    });

    it('hides the diagnostic while the user has overridden the value', () => {
        const { helperText } = renderField({
            text: 'computed',
            overrideValue: 'typed',
            diagnostics: [{ severity: 'error', message: 'Unknown function "nope"' }],
        });

        expect(helperText).toBeNull();
    });

    it('shows a re-render action for a deferred template', () => {
        const onGenerate = vi.fn();
        const { buttons, progress } = renderField({ text: '', deferred: true, onGenerate });

        expect(progress).toBeNull();
        expect(buttons).toHaveLength(1);
        expect(buttons[0].getAttribute('aria-label')).toBe('customField.rerender');

        act(() => buttons[0].click());

        expect(onGenerate).toHaveBeenCalledTimes(1);
    });

    it('disables the re-render action while a render is pending', () => {
        const onGenerate = vi.fn();
        const { buttons, progress } = renderField({ text: '', pending: true, deferred: true, onGenerate });

        expect(progress).not.toBeNull();
        expect(buttons).toHaveLength(1);
        expect(buttons[0].disabled).toBe(true);

        act(() => buttons[0].click());

        expect(onGenerate).not.toHaveBeenCalled();
    });

    it('keeps the clear affordance reachable while an override is rendering', () => {
        const { textarea, buttons, progress } = renderField({
            text: 'computed',
            overrideValue: 'edited',
            pending: true,
        });

        expect(progress).not.toBeNull();
        expect(buttons).toHaveLength(1);
        expect(textarea.readOnly).toBe(false);
        expect(textarea.value).toBe('edited');
    });
});
