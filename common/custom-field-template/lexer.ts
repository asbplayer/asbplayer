export type ExpressionToken =
    | { readonly kind: 'identifier'; readonly value: string }
    | { readonly kind: 'number'; readonly value: string }
    | { readonly kind: 'string'; readonly value: string }
    | { readonly kind: 'punct'; readonly value: '(' | ')' | ',' };

export type TokenizeResult =
    | { readonly ok: true; readonly tokens: readonly ExpressionToken[] }
    | { readonly ok: false; readonly error: string };

const isDigit = (c: string) => c >= '0' && c <= '9';
const isIdentifierStart = (c: string) => c >= 'a' && c <= 'z';
const isIdentifierPart = (c: string) => isIdentifierStart(c) || isDigit(c) || c === '_';
const isWhitespace = (c: string) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

const readString = (source: string, start: number): { readonly value: string; readonly end: number } | undefined => {
    let value = '';
    let i = start + 1;

    while (i < source.length) {
        const c = source[i];

        if (c === '\\') {
            const next = source[i + 1];

            if (next === '"' || next === '\\') {
                value += next;
                i += 2;
                continue;
            }

            value += c;
            ++i;
            continue;
        }

        if (c === '"') return { value, end: i + 1 };

        value += c;
        ++i;
    }

    return undefined;
};

export function tokenizeExpression(source: string): TokenizeResult {
    const tokens: ExpressionToken[] = [];
    let i = 0;

    while (i < source.length) {
        const c = source[i];

        if (isWhitespace(c)) {
            ++i;
            continue;
        }

        if (c === '(' || c === ')' || c === ',') {
            tokens.push({ kind: 'punct', value: c });
            ++i;
            continue;
        }

        if (c === '"') {
            const decoded = readString(source, i);

            if (decoded === undefined) return { ok: false, error: 'Unterminated string literal' };

            tokens.push({ kind: 'string', value: decoded.value });
            i = decoded.end;
            continue;
        }

        if (isIdentifierStart(c)) {
            let end = i + 1;

            while (end < source.length && isIdentifierPart(source[end])) ++end;

            tokens.push({ kind: 'identifier', value: source.slice(i, end) });
            i = end;
            continue;
        }

        if (isDigit(c) || (c === '-' && isDigit(source[i + 1] ?? ''))) {
            let end = c === '-' ? i + 2 : i + 1;

            while (end < source.length && isDigit(source[end])) ++end;

            tokens.push({ kind: 'number', value: source.slice(i, end) });
            i = end;
            continue;
        }

        return { ok: false, error: `Unexpected character "${c}"` };
    }

    return { ok: true, tokens };
}

export type TemplatePartSource =
    | { readonly kind: 'text'; readonly value: string }
    | { readonly kind: 'expression'; readonly source: string }
    | { readonly kind: 'open-if'; readonly source: string }
    | { readonly kind: 'else' }
    | { readonly kind: 'close-if' };

type ControlTag =
    | { readonly kind: 'open-if'; readonly source: string }
    | { readonly kind: 'else' }
    | { readonly kind: 'close-if' }
    | { readonly kind: 'error'; readonly error: string };

const parseControlTag = (body: string): ControlTag | undefined => {
    const trimmed = body.trim();

    if (trimmed === 'else') return { kind: 'else' };

    if (trimmed.startsWith('else ') || trimmed.startsWith('else(')) {
        return { kind: 'error', error: 'Only a bare {{else}} is supported; nest a {{#if}} instead' };
    }

    if (trimmed.startsWith('/')) {
        return trimmed === '/if'
            ? { kind: 'close-if' }
            : { kind: 'error', error: `Unknown block closer "{{${trimmed}}}"` };
    }

    if (trimmed.startsWith('#')) {
        if (trimmed === '#if' || /^#if[\s(]/.test(trimmed)) {
            return { kind: 'open-if', source: trimmed.slice('#if'.length) };
        }

        return { kind: 'error', error: `Unknown block "{{${trimmed}}}"` };
    }

    return undefined;
};

const isHorizontalWhitespace = (c: string) => c === ' ' || c === '\t' || c === '\r';

export type ScanResult =
    | { readonly ok: true; readonly parts: readonly TemplatePartSource[] }
    | { readonly ok: false; readonly error: string };

/**
 * Finds the `}}` that closes an expression, skipping over string literals so
 * that expressions like `replace(x, "}", "")` stay intact.
 */
const findExpressionEnd = (source: string, start: number): number | undefined => {
    let inString = false;
    let i = start;

    while (i < source.length) {
        const c = source[i];

        if (inString) {
            if (c === '\\') {
                i += 2;
                continue;
            }

            if (c === '"') inString = false;

            ++i;
            continue;
        }

        if (c === '"') {
            inString = true;
            ++i;
            continue;
        }

        if (c === '}' && source[i + 1] === '}') return i;

        ++i;
    }

    return undefined;
};

/**
 * Splits a template into text, expressions and control tags. A control tag that
 * is alone on its line contributes no text of its own: its indentation and its
 * trailing line ending are dropped. Expression tags never do this.
 */
export function scanTemplateSource(source: string): ScanResult {
    const parts: TemplatePartSource[] = [];
    let i = 0;
    let textStart = 0;

    while (i < source.length) {
        if (source.startsWith('{{', i)) {
            const end = findExpressionEnd(source, i + 2);

            if (end === undefined) return { ok: false, error: 'Unterminated "{{"' };

            const body = source.slice(i + 2, end);
            const control = parseControlTag(body);

            if (control === undefined) {
                if (i > textStart) parts.push({ kind: 'text', value: source.slice(textStart, i) });
                parts.push({ kind: 'expression', source: body });
                i = end + 2;
                textStart = i;
                continue;
            }

            if (control.kind === 'error') return { ok: false, error: control.error };

            let textEnd = i;
            const lineStart = source.lastIndexOf('\n', i - 1) + 1;

            if (lineStart >= textStart) {
                let onlyWhitespace = true;

                for (let j = lineStart; j < i; ++j) {
                    if (!isHorizontalWhitespace(source[j])) {
                        onlyWhitespace = false;
                        break;
                    }
                }

                if (onlyWhitespace) textEnd = lineStart;
            }

            if (textEnd > textStart) parts.push({ kind: 'text', value: source.slice(textStart, textEnd) });

            if (control.kind === 'else') parts.push({ kind: 'else' });
            else if (control.kind === 'close-if') parts.push({ kind: 'close-if' });
            else parts.push({ kind: 'open-if', source: control.source });

            let next = end + 2;
            let probe = next;

            while (probe < source.length && isHorizontalWhitespace(source[probe])) ++probe;

            if (source[probe] === '\n') next = probe + 1;

            i = next;
            textStart = i;
            continue;
        }

        if (source.startsWith('}}', i)) return { ok: false, error: 'Unexpected "}}" without a matching "{{"' };

        ++i;
    }

    if (textStart < source.length) parts.push({ kind: 'text', value: source.slice(textStart) });

    return { ok: true, parts };
}
