import { furiganaHtml } from '@project/common/custom-field-template/context';
import type { ExprContext, SurroundingSubtitles } from '@project/common/custom-field-template/context';

export interface ExprFunction {
    readonly call: (args: string[], context: ExprContext) => string | Promise<string>;
    readonly debounceMs?: number;
    /** Skip the call when any value its arguments reference is empty. */
    readonly requiresResolvedArguments?: boolean;
    /** Has side effects, so history views must not run it automatically. */
    readonly effectful?: boolean;
}

export interface FunctionSignature {
    readonly minArgs: number;
    readonly maxArgs: number;
}

const exactlyOne: FunctionSignature = { minArgs: 1, maxArgs: 1 };

/**
 * Resolves a relative subtitle offset: 0 is the mined cue, -1 the previous
 * line, 1 the next. Bounded by the surrounding window captured at mine time.
 */
const surroundingValue = (surrounding: SurroundingSubtitles, argument: string, furigana: boolean): string => {
    if (!/^-?\d+$/.test(argument)) return '';

    const offset = Number(argument);

    if (!Number.isSafeInteger(offset) || surrounding.cueIndex === -1) return '';

    const cue = surrounding.subtitles[surrounding.cueIndex + offset];

    if (cue === undefined) return '';

    return furigana ? furiganaHtml(cue.text, cue.tokenization) : cue.text;
};

export const expressionFunctions: Readonly<Record<string, ExprFunction>> = {
    trim: { call: ([value]) => value.trim() },
    strip_html: { call: ([value]) => value.replace(/<[^>]*>/g, '') },
    replace: {
        // An empty `from` would otherwise insert the replacement between every character.
        call: ([value, from, to]) => (from === '' ? value : value.replaceAll(from, to)),
    },
    lower: { call: ([value]) => value.toLowerCase() },
    empty: { call: ([value]) => String(!isTruthy(value)) },
    surrounding_subtitle: { call: ([index], context) => surroundingValue(context.surrounding, index, false) },
    surrounding_subtitle_furigana: {
        call: ([index], context) => surroundingValue(context.surrounding, index, true),
    },
    // `prompt` is intentionally absent while the built-in Prompt API integration
    // is paused. Restoring the entry here and in `functionSignatures` is all the
    // language needs. Mark it `effectful: true` so history views defer it. `prompt.ts`
    // and its tests are unchanged.
};

export const functionSignatures: Readonly<Record<string, FunctionSignature>> = {
    trim: exactlyOne,
    strip_html: exactlyOne,
    replace: { minArgs: 3, maxArgs: 3 },
    lower: exactlyOne,
    empty: exactlyOne,
    surrounding_subtitle: exactlyOne,
    surrounding_subtitle_furigana: exactlyOne,
};

export function isTruthy(value: string): boolean {
    return value !== '' && value !== '0' && value !== 'false';
}
