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
            requiresAnnotations: definition.requires.includes('annotations'),
        })
    ),
    ...Object.entries(expressionFunctions).map(
        ([name, fn]): TemplateCompletion => ({
            name,
            label: fn.params === undefined ? name : `${name}(${fn.params.join(', ')})`,
            kind: 'function',
            requiresAnnotations: fn.requires?.includes('annotations') === true,
        })
    ),
];

export interface CaretContext {
    /** True when the caret sits between an opening `{{` and its closing `}}`. */
    readonly inExpression: boolean;
    /**
     * True inside a double-quoted string literal. Such a string is itself a
     * template, so an inserted value needs its own braces.
     */
    readonly inString: boolean;
    /** Identifier characters immediately before the caret, when they form one. */
    readonly prefix: string;
    /** Index where `prefix` starts. */
    readonly prefixStart: number;
}

const identifierPart = (character: string): boolean => /[a-z0-9_]/.test(character);

interface ExpressionFrame {
    inString: boolean;
}

export function caretContext(text: string, caret: number): CaretContext {
    // One frame per `{{`, because a string literal can contain interpolated
    // templates of its own: `{{ prompt("define {{ word }}") }}`.
    const stack: ExpressionFrame[] = [];
    let index = 0;

    while (index < caret) {
        const character = text[index];
        const frame = stack[stack.length - 1];

        if (frame === undefined) {
            if (character === '{' && text[index + 1] === '{') {
                stack.push({ inString: false });
                index += 2;
                continue;
            }

            index += 1;
            continue;
        }

        if (frame.inString) {
            if (character === '\\') {
                index += 2;
                continue;
            }

            if (character === '"') {
                frame.inString = false;
                index += 1;
                continue;
            }

            if (character === '{' && text[index + 1] === '{') {
                stack.push({ inString: false });
                index += 2;
                continue;
            }

            index += 1;
            continue;
        }

        if (character === '"') {
            frame.inString = true;
            index += 1;
            continue;
        }

        if (character === '}' && text[index + 1] === '}') {
            stack.pop();
            index += 2;
            continue;
        }

        index += 1;
    }

    const inExpression = stack.length > 0;
    const inString = stack[stack.length - 1]?.inString ?? false;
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
    const inserted = completion.kind === 'function' ? `${completion.name}()` : completion.name;
    const insideCaret = completion.kind === 'function' ? completion.name.length + 1 : inserted.length;
    // A string literal inside an expression is itself a template, so it needs braces.
    const inExpressionCode = context.inExpression && !context.inString;
    const result = inExpressionCode
        ? { text: inserted, caret: insideCaret }
        : {
              text: `{{ ${inserted} }}`,
              caret: completion.kind === 'function' ? insideCaret + 3 : inserted.length + 6,
          };

    return {
        text: text.slice(0, start) + result.text + text.slice(end),
        caret: start + result.caret,
    };
}
