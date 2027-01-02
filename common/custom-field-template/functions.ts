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
    /** Omitted or undefined means unbounded. */
    readonly maxArgs?: number;
    /** Parameter names for completion display. */
    readonly params?: readonly string[];
    /** Requirements beyond the arguments. */
    readonly requirements?: readonly ContextDependency[];
    readonly requiresAnnotations?: boolean;
    /** Overrides the card-level annotation availability check for this helper. */
    readonly annotationsAvailable?: (args: readonly ExprValue[], context: ExprContext) => boolean;
    readonly debounceMs?: number;
    /** Skip the call when any value its arguments reference is empty. */
    readonly requiresResolvedArguments?: boolean;
    /** Has side effects, so history views must not run it automatically. */
    readonly effectful?: boolean;
    /**
     * Helper-specific warning for invalid runtime state. Missing-annotation warnings
     * are emitted separately for functions with `requiresAnnotations`; do not return
     * them here or the renderer will report both.
     */
    readonly warning?: (args: readonly ExprValue[], context: ExprContext) => string | undefined;
}

export type FunctionRegistry = Readonly<Record<string, ExprFunction>>;

export const functionFor = (functions: FunctionRegistry, name: string): ExprFunction | undefined =>
    Object.hasOwn(functions, name) ? functions[name] : undefined;

const exactlyOne = (parameter: string): Pick<ExprFunction, 'minArgs' | 'maxArgs' | 'params'> => ({
    minArgs: 1,
    maxArgs: 1,
    params: [parameter],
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

const surroundingWarning = (surrounding: SurroundingSubtitles, argument: string): string | undefined => {
    if (!/^-?\d+$/.test(argument) || !Number.isSafeInteger(Number(argument))) {
        return 'Surrounding subtitle offset must be an integer';
    }

    if (surrounding.cueIndex === -1) return 'Surrounding subtitle is unavailable';

    const offset = Number(argument);
    const cue = surrounding.subtitles[surrounding.cueIndex + offset];

    if (cue === undefined) return `Surrounding subtitle offset ${offset} is out of range`;

    return undefined;
};

const surroundingFuriganaAnnotationsAvailable = (surrounding: SurroundingSubtitles, argument: string): boolean => {
    if (!/^-?\d+$/.test(argument) || !Number.isSafeInteger(Number(argument)) || surrounding.cueIndex === -1) {
        return true;
    }

    const cue = surrounding.subtitles[surrounding.cueIndex + Number(argument)];
    return cue === undefined || cue.tokenization !== undefined;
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
    // Variadic: the literal format defines how many values are consumed.
    format: {
        minArgs: 1,
        params: ['template', '...values'],
        call: ([format, ...values]) => {
            const template = text(format);
            let result = '';
            let next = 0;

            for (let index = 0; index < template.length; ++index) {
                const character = template[index];

                if (character === '%' && template[index + 1] === '%') {
                    result += '%';
                    ++index;
                } else if (character === '%' && template[index + 1] === 's') {
                    result += next < values.length ? text(values[next]) : '';
                    ++next;
                    ++index;
                } else {
                    result += character;
                }
            }

            return result;
        },
    },
    // Variadic: dynamic composition, zero or more values.
    concat: {
        minArgs: 0,
        params: ['...values'],
        call: (args) => args.map(text).join(''),
    },
    lower: { ...exactlyOne('value'), call: ([value]) => text(value).toLowerCase() },
    empty: { ...exactlyOne('value'), call: ([value]) => !isTruthy(value) },
    eq: { ...exactlyTwo('a', 'b'), call: ([a, b]) => a === b },
    ne: { ...exactlyTwo('a', 'b'), call: ([a, b]) => a !== b },
    and: { ...exactlyTwo('a', 'b'), call: ([a, b]) => isTruthy(a) && isTruthy(b) },
    or: { ...exactlyTwo('a', 'b'), call: ([a, b]) => isTruthy(a) || isTruthy(b) },
    not: { ...exactlyOne('value'), call: ([value]) => !isTruthy(value) },
    // `prompt` is absent until the LLM integration lands. Restoring the entry here
    // is all the language needs: its async call is awaited by the renderer. Mark
    // it `effectful`, `requiresResolvedArguments` and give it a debounce so
    // history views defer it.
    surrounding_subtitle: {
        ...exactlyOne('offset'),
        requirements: ['surrounding'],
        call: ([index], context) => surroundingValue(context.surroundingWindow, text(index), false),
        warning: ([index], context) => surroundingWarning(context.surroundingWindow, text(index)),
    },
    surrounding_subtitle_furigana: {
        ...exactlyOne('offset'),
        requirements: ['surrounding'],
        requiresAnnotations: true,
        annotationsAvailable: ([index], context) =>
            surroundingFuriganaAnnotationsAvailable(context.surroundingWindow, text(index)),
        call: ([index], context) => surroundingValue(context.surroundingWindow, text(index), true),
        warning: ([index], context) => surroundingWarning(context.surroundingWindow, text(index)),
    },
};

/**
 * Only `false` and the empty string are falsey. `0` is a real value. Pitch
 * accent 0 and a cue starting at 0 ms both exist.
 */
export function isTruthy(value: ExprValue): boolean {
    return typeof value === 'boolean' ? value : value !== '';
}
