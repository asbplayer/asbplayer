import { contextValues } from '@project/common/custom-field-template/context';
import type { ContextValueDefinition, ContextValueName } from '@project/common/custom-field-template/context';
import { expressionFunctions } from '@project/common/custom-field-template/functions';

export type CompletionKind = 'value' | 'function';

export interface TemplateCompletion {
    /** Identifier inserted into the template. */
    readonly name: string;
    /** Displayed in the suggestions list. Functions include their parameters. */
    readonly label: string;
    readonly kind: CompletionKind;
    /** Needs subtitle token annotations, so it is empty without dictionary tracks. */
    readonly requiresAnnotations: boolean;
}

export const templateCompletions: readonly TemplateCompletion[] = [
    ...(Object.entries(contextValues) as [ContextValueName, ContextValueDefinition][]).map(
        ([name, definition]): TemplateCompletion => ({
            name,
            label: name,
            kind: 'value',
            requiresAnnotations: definition.requiresAnnotations === true,
        })
    ),
    ...Object.entries(expressionFunctions).map(
        ([name, fn]): TemplateCompletion => ({
            name,
            label: fn.params === undefined ? name : `${name} ${fn.params.join(' ')}`,
            kind: 'function',
            requiresAnnotations: fn.requiresAnnotations === true,
        })
    ),
];

export interface CaretContext {
    /** True when the caret sits between an opening `{{` and its closing `}}`. */
    readonly inExpression: boolean;
    /** True inside a single- or double-quoted string literal. */
    readonly inString: boolean;
    /** Identifier characters immediately before the caret, when they form one. */
    readonly prefix: string;
    /** Index where `prefix` starts. */
    readonly prefixStart: number;
}

const identifierPart = (character: string): boolean => /[a-z0-9_]/.test(character);

// Handlebars unescapes pairs of backslashes; an odd run escapes the opening delimiter.
const isEscapedOpening = (text: string, index: number): boolean => {
    let backslashes = 0;

    for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor -= 1) {
        backslashes += 1;
    }

    return backslashes % 2 === 1;
};

export function caretContext(text: string, caret: number): CaretContext {
    let inExpression = false;
    let inString = false;
    let quote = '';
    let index = 0;

    while (index < caret) {
        const character = text[index];

        if (!inExpression) {
            if (character === '{' && text[index + 1] === '{') {
                if (!isEscapedOpening(text, index)) inExpression = true;

                index += 2;
                continue;
            }

            index += 1;
            continue;
        }

        if (inString) {
            if (character === '\\') {
                index += 2;
                continue;
            }

            if (character === quote) {
                inString = false;
                quote = '';
            }

            index += 1;
            continue;
        }

        if (character === '"' || character === "'") {
            inString = true;
            quote = character;
            index += 1;
            continue;
        }

        if (character === '}' && text[index + 1] === '}') {
            inExpression = false;
            index += 2;
            continue;
        }

        index += 1;
    }

    let prefixStart = caret;

    while (prefixStart > 0 && identifierPart(text[prefixStart - 1])) prefixStart -= 1;

    const candidate = text.slice(prefixStart, caret);
    const prefix = /^[a-z]/.test(candidate) ? candidate : '';

    return { inExpression, inString, prefix, prefixStart: prefix === '' ? caret : prefixStart };
}

export function filterCompletions(
    completions: readonly TemplateCompletion[],
    prefix: string
): readonly TemplateCompletion[] {
    const normalized = prefix.trim().toLowerCase();

    return normalized === '' ? completions : completions.filter((completion) => completion.name.startsWith(normalized));
}

export interface Insertion {
    readonly text: string;
    readonly caret: number;
}

export function insertCompletion(
    text: string,
    start: number,
    end: number,
    completion: TemplateCompletion,
    context: CaretContext
): Insertion {
    const inserted = completion.kind === 'function' ? `${completion.name} ` : completion.name;
    const insideCaret = inserted.length;
    const result = context.inExpression
        ? { text: inserted, caret: insideCaret }
        : { text: `{{ ${inserted} }}`, caret: insideCaret + 3 };

    return {
        text: text.slice(0, start) + result.text + text.slice(end),
        caret: start + result.caret,
    };
}
