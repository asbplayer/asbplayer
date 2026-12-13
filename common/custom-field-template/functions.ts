import { promptText } from '@project/common/custom-field-template/prompt';

export interface ExprFunction {
    readonly call: (args: string[]) => string | Promise<string>;
    readonly debounceMs?: number;
}

export interface FunctionSignature {
    readonly minArgs: number;
    readonly maxArgs: number;
}

const exactlyOne: FunctionSignature = { minArgs: 1, maxArgs: 1 };

export const expressionFunctions: Readonly<Record<string, ExprFunction>> = {
    trim: { call: ([value]) => value.trim() },
    strip_html: { call: ([value]) => value.replace(/<[^>]*>/g, '') },
    replace: {
        // An empty `from` would otherwise insert the replacement between every character.
        call: ([value, from, to]) => (from === '' ? value : value.replaceAll(from, to)),
    },
    lower: { call: ([value]) => value.toLowerCase() },
    empty: { call: ([value]) => String(!isTruthy(value)) },
    // Debounced so that typing in the dialog does not start a model call per keystroke.
    prompt: { call: ([text]) => promptText(text), debounceMs: 600 },
};

/** Special forms receive their arguments unevaluated and decide what to evaluate. */
export const specialForms: Readonly<Record<string, FunctionSignature>> = {
    if: { minArgs: 2, maxArgs: 3 },
    default: { minArgs: 2, maxArgs: 2 },
};

export const functionSignatures: Readonly<Record<string, FunctionSignature>> = {
    trim: exactlyOne,
    strip_html: exactlyOne,
    replace: { minArgs: 3, maxArgs: 3 },
    lower: exactlyOne,
    empty: exactlyOne,
    prompt: exactlyOne,
};

export function isTruthy(value: string): boolean {
    return value !== '' && value !== '0' && value !== 'false';
}
