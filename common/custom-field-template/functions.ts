import { furiganaHtml } from '@project/common/custom-field-template/context';
import type {
    ContextDependency,
    ExprContext,
    SurroundingSubtitles,
} from '@project/common/custom-field-template/context';

export type ExprValue = string | boolean;

export interface ExprFunction {
    readonly call: (args: readonly ExprValue[], context: ExprContext) => ExprValue | Promise<ExprValue>;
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

const text = (value: ExprValue): string => String(value);

const exactlyTwo = (first: string, second: string): Pick<ExprFunction, 'minArgs' | 'maxArgs' | 'params'> => ({
    minArgs: 2,
    maxArgs: 2,
    params: [first, second],
});

export const expressionFunctions: Readonly<Record<string, ExprFunction>> = {
    trim: { ...exactlyOne('value'), call: ([value]) => text(value).trim() },
    // Require a tag-like `<letter…>` (or a comment) so plain text like `a < b > c` survives.
    strip_html: {
        ...exactlyOne('value'),
        call: ([value]) => text(value).replace(/<!--[\s\S]*?-->|<\/?[A-Za-z][^>]*>/g, ''),
    },
    replace: {
        minArgs: 3,
        maxArgs: 3,
        params: ['value', 'from', 'to'],
        // An empty `from` would insert the replacement between every character. The
        // function form keeps `$&` and friends in `to` literal.
        call: ([value, from, to]) => {
            const valueText = text(value);
            const fromText = text(from);

            return fromText === '' ? valueText : valueText.replaceAll(fromText, () => text(to));
        },
    },
    lower: { ...exactlyOne('value'), call: ([value]) => text(value).toLowerCase() },
    empty: { ...exactlyOne('value'), call: ([value]) => !isTruthy(value) },
    eq: { ...exactlyTwo('a', 'b'), call: ([a, b]) => a === b },
    ne: { ...exactlyTwo('a', 'b'), call: ([a, b]) => a !== b },
    and: { ...exactlyTwo('a', 'b'), call: ([a, b]) => isTruthy(a) && isTruthy(b) },
    or: { ...exactlyTwo('a', 'b'), call: ([a, b]) => isTruthy(a) || isTruthy(b) },
    not: { ...exactlyOne('value'), call: ([value]) => !isTruthy(value) },
    // `prompt` is absent until the LLM integration lands. Restoring the entry here
    // is all the language needs. Mark it `effectful` and give it a debounce so
    // history views defer it.
    surrounding_subtitle: {
        ...exactlyOne('offset'),
        dependencies: ['surrounding'],
        call: ([index], context) => surroundingValue(context.surroundingWindow, text(index), false),
    },
    surrounding_subtitle_furigana: {
        ...exactlyOne('offset', true),
        dependencies: ['surrounding'],
        call: ([index], context) => surroundingValue(context.surroundingWindow, text(index), true),
    },
};

/**
 * Only `false` and the empty string are falsey. `0` is a real value. Pitch
 * accent 0 and a cue starting at 0 ms both exist.
 */
export function isTruthy(value: ExprValue): boolean {
    return typeof value === 'boolean' ? value : value !== '';
}
