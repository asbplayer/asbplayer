import { furiganaHtml } from '@project/common/custom-field-template/context';
import type { ExprContext, SurroundingSubtitles } from '@project/common/custom-field-template/context';
import { promptText } from '@project/common/custom-field-template/prompt';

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
    /** Parameter names for completion display. */
    readonly params?: readonly string[];
}

const exactlyOne = (parameter: string): FunctionSignature => ({ minArgs: 1, maxArgs: 1, params: [parameter] });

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
        // An empty `from` would insert the replacement between every character. The
        // function form keeps `$&` and friends in `to` literal.
        call: ([value, from, to]) => (from === '' ? value : value.replaceAll(from, () => to)),
    },
    lower: { call: ([value]) => value.toLowerCase() },
    empty: { call: ([value]) => String(!isTruthy(value)) },
    // Debounced so typing does not start a model call per keystroke. Skipped when
    // an interpolated value is empty; effectful, so history views must not run it.
    prompt: {
        call: ([text]) => promptText(text),
        debounceMs: 600,
        requiresResolvedArguments: true,
        effectful: true,
    },
    surrounding_subtitle: { call: ([index], context) => surroundingValue(context.surrounding, index, false) },
    surrounding_subtitle_furigana: {
        call: ([index], context) => surroundingValue(context.surrounding, index, true),
    },
};

export const functionSignatures: Readonly<Record<string, FunctionSignature>> = {
    trim: exactlyOne('value'),
    strip_html: exactlyOne('value'),
    replace: { minArgs: 3, maxArgs: 3, params: ['value', 'from', 'to'] },
    lower: exactlyOne('value'),
    empty: exactlyOne('value'),
    prompt: exactlyOne('text'),
    surrounding_subtitle: exactlyOne('offset'),
    surrounding_subtitle_furigana: exactlyOne('offset'),
};

/**
 * The language encodes booleans as the text `true`/`false`, so only an empty
 * string or `false` is falsey. `0` is a real value: pitch accent 0 and a cue
 * starting at 0 ms both exist.
 */
export function isTruthy(value: string): boolean {
    return value !== '' && value !== 'false';
}
