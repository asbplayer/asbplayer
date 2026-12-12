import type { FunctionSignature } from '@project/common/custom-field-template/functions';
import { functionSignatures, specialForms } from '@project/common/custom-field-template/functions';
import { contextValueNames } from '@project/common/custom-field-template/context';
import { scanTemplateSource, tokenizeExpression } from '@project/common/custom-field-template/lexer';
import type { ExpressionToken } from '@project/common/custom-field-template/lexer';

export interface TextPart {
    readonly kind: 'text';
    readonly value: string;
}

export interface ExpressionPart {
    readonly kind: 'expression';
    readonly expr: Expr;
}

export type TemplatePart = TextPart | ExpressionPart;

export type Expr =
    | { readonly kind: 'literal'; readonly value: string }
    | { readonly kind: 'reference'; readonly name: string }
    | { readonly kind: 'call'; readonly name: string; readonly args: readonly Expr[] }
    | { readonly kind: 'string'; readonly parts: readonly TemplatePart[] };

export type ParseTemplateResult =
    | { readonly ok: true; readonly parts: readonly TemplatePart[] }
    | { readonly ok: false; readonly errors: readonly string[] };

type ParseExpressionResult =
    | { readonly ok: true; readonly expr: Expr }
    | { readonly ok: false; readonly errors: readonly string[] };

export const MAX_INTERPOLATION_DEPTH = 3;

interface ParserState {
    readonly tokens: readonly ExpressionToken[];
    position: number;
    readonly errors: string[];
}

const describeToken = (token: ExpressionToken): string => `"${token.value}"`;

const describeArity = (signature: FunctionSignature): string =>
    signature.minArgs === signature.maxArgs ? `${signature.minArgs}` : `${signature.minArgs} to ${signature.maxArgs}`;

const signatureFor = (name: string): FunctionSignature | undefined => specialForms[name] ?? functionSignatures[name];

const parseString = (content: string, depth: number, state: ParserState): Expr | undefined => {
    if (!content.includes('{{')) return { kind: 'literal', value: content };

    const nested = parseTemplate(content, depth + 1);

    if (!nested.ok) {
        state.errors.push(...nested.errors);
        return undefined;
    }

    return { kind: 'string', parts: nested.parts };
};

const parseCall = (state: ParserState, name: string, depth: number): Expr | undefined => {
    ++state.position; // "("

    const args: Expr[] = [];

    if (state.tokens[state.position]?.kind === 'punct' && state.tokens[state.position].value === ')') {
        ++state.position;
    } else {
        while (true) {
            const arg = parseExpression(state, depth);

            if (arg === undefined) return undefined;

            args.push(arg);

            const next = state.tokens[state.position];

            if (next?.kind === 'punct' && next.value === ',') {
                ++state.position;
                continue;
            }

            if (next?.kind === 'punct' && next.value === ')') {
                ++state.position;
                break;
            }

            state.errors.push(
                next === undefined
                    ? 'Expected ")" but reached the end of the expression'
                    : `Expected ",", got ${describeToken(next)}`
            );
            return undefined;
        }
    }

    const signature = signatureFor(name);

    if (signature === undefined) {
        state.errors.push(`Unknown function "${name}"`);
        return undefined;
    }

    if (args.length < signature.minArgs || args.length > signature.maxArgs) {
        state.errors.push(`Function "${name}" expects ${describeArity(signature)} arguments, got ${args.length}`);
        return undefined;
    }

    return { kind: 'call', name, args };
};

const parseExpression = (state: ParserState, depth: number): Expr | undefined => {
    const token = state.tokens[state.position];

    if (token === undefined) {
        state.errors.push('Expected an expression');
        return undefined;
    }

    if (token.kind === 'number') {
        ++state.position;
        return { kind: 'literal', value: token.value };
    }

    if (token.kind === 'string') {
        ++state.position;
        return parseString(token.value, depth, state);
    }

    if (token.kind === 'punct') {
        if (token.value !== '(') {
            state.errors.push(`Expected an expression, got ${describeToken(token)}`);
            return undefined;
        }

        ++state.position;

        const inner = parseExpression(state, depth);

        if (inner === undefined) return undefined;

        const closing = state.tokens[state.position];

        if (closing?.kind !== 'punct' || closing.value !== ')') {
            state.errors.push(
                closing === undefined
                    ? 'Expected ")" but reached the end of the expression'
                    : `Expected ")", got ${describeToken(closing)}`
            );
            return undefined;
        }

        ++state.position;
        return inner;
    }

    ++state.position;

    const next = state.tokens[state.position];

    if (next?.kind === 'punct' && next.value === '(') return parseCall(state, token.value, depth);

    if (token.value === 'true' || token.value === 'false') return { kind: 'literal', value: token.value };

    if (!contextValueNames.has(token.value)) {
        state.errors.push(`Unknown identifier "${token.value}"`);
        return undefined;
    }

    return { kind: 'reference', name: token.value };
};

const parseExpressionSource = (source: string, depth: number): ParseExpressionResult => {
    const tokenized = tokenizeExpression(source);

    if (!tokenized.ok) return { ok: false, errors: [tokenized.error] };

    const state: ParserState = { tokens: tokenized.tokens, position: 0, errors: [] };
    const expr = parseExpression(state, depth);

    if (state.errors.length > 0) return { ok: false, errors: state.errors };

    if (expr === undefined) return { ok: false, errors: ['Expected an expression'] };

    const remaining = tokenized.tokens[state.position];

    if (remaining !== undefined) return { ok: false, errors: [`Unexpected ${describeToken(remaining)}`] };

    return { ok: true, expr };
};

export function parseTemplate(source: string, depth = 1): ParseTemplateResult {
    if (depth > MAX_INTERPOLATION_DEPTH) {
        return {
            ok: false,
            errors: [`String interpolation cannot be nested deeper than ${MAX_INTERPOLATION_DEPTH} levels`],
        };
    }

    const scanned = scanTemplateSource(source);

    if (!scanned.ok) return { ok: false, errors: [scanned.error] };

    const parts: TemplatePart[] = [];
    const errors: string[] = [];

    for (const part of scanned.parts) {
        if (part.kind === 'text') {
            parts.push(part);
            continue;
        }

        const parsed = parseExpressionSource(part.source, depth);

        if (!parsed.ok) {
            errors.push(...parsed.errors);
            continue;
        }

        parts.push({ kind: 'expression', expr: parsed.expr });
    }

    return errors.length > 0 ? { ok: false, errors } : { ok: true, parts };
}
