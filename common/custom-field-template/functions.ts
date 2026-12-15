import { furiganaHtml } from '@project/common/custom-field-template/context';
import type {
    ContextDependency,
    ExprContext,
    SurroundingSubtitles,
} from '@project/common/custom-field-template/context';

export interface ExprFunction {
    readonly call: (args: string[], context: ExprContext) => string | Promise<string>;
    readonly minArgs: number;
    readonly maxArgs: number;
    /** Parameter names for completion display. */
    readonly params?: readonly string[];
    readonly requiresAnnotations?: boolean;
    /** Dependencies beyond the arguments. */
    readonly dependencies?: readonly ContextDependency[];
    readonly debounceMs?: number;
    /** Skip the call when any value its arguments reference is empty. */
    readonly requiresResolvedArguments?: boolean;
    /** Has side effects, so history views must not run it automatically. */
    readonly effectful?: boolean;
}

const exactlyOne = (
    parameter: string,
    requiresAnnotations = false
): Pick<ExprFunction, 'minArgs' | 'maxArgs' | 'params' | 'requiresAnnotations'> => ({
    minArgs: 1,
    maxArgs: 1,
    params: [parameter],
    ...(requiresAnnotations ? { requiresAnnotations } : {}),
});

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
    trim: { ...exactlyOne('value'), call: ([value]) => value.trim() },
    // Require a tag-like `<letter…>` (or a comment) so plain text like `a < b > c` survives.
    strip_html: {
        ...exactlyOne('value'),
        call: ([value]) => value.replace(/<!--[\s\S]*?-->|<\/?[A-Za-z][^>]*>/g, ''),
    },
    replace: {
        minArgs: 3,
        maxArgs: 3,
        params: ['value', 'from', 'to'],
        // An empty `from` would insert the replacement between every character. The
        // function form keeps `$&` and friends in `to` literal.
        call: ([value, from, to]) => (from === '' ? value : value.replaceAll(from, () => to)),
    },
    lower: { ...exactlyOne('value'), call: ([value]) => value.toLowerCase() },
    empty: { ...exactlyOne('value'), call: ([value]) => String(!isTruthy(value)) },
    // `prompt` is absent until the LLM integration lands. Restoring the entry here
    // is all the language needs. Mark it `effectful` and give it a debounce so
    // history views defer it.
    surrounding_subtitle: {
        ...exactlyOne('offset'),
        dependencies: ['surrounding'],
        call: ([index], context) => surroundingValue(context.surroundingWindow, index, false),
    },
    surrounding_subtitle_furigana: {
        ...exactlyOne('offset', true),
        dependencies: ['surrounding'],
        call: ([index], context) => surroundingValue(context.surroundingWindow, index, true),
    },
};

/**
 * The language encodes booleans as the text `true`/`false`, so only an empty
 * string or `false` is falsey. `0` is a real value: pitch accent 0 and a cue
 * starting at 0 ms both exist.
 */
export function isTruthy(value: string): boolean {
    return value !== '' && value !== 'false';
}
