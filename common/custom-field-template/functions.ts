export interface ExprFunction {
    readonly call: (args: string[]) => string | Promise<string>;
    readonly debounceMs?: number;
    /** Skip the call when any value its arguments reference is empty. */
    readonly requiresResolvedArguments?: boolean;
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
    // `prompt` is intentionally absent while the built-in Prompt API integration
    // is paused. Restoring the entry here and in `functionSignatures` is all the
    // language needs; `prompt.ts` and its tests are unchanged.
};

export const functionSignatures: Readonly<Record<string, FunctionSignature>> = {
    trim: exactlyOne,
    strip_html: exactlyOne,
    replace: { minArgs: 3, maxArgs: 3 },
    lower: exactlyOne,
    empty: exactlyOne,
};

export function isTruthy(value: string): boolean {
    return value !== '' && value !== '0' && value !== 'false';
}
