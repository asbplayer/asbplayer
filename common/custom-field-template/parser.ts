import type { ExprFunction, ExprValue } from '@project/common/custom-field-template/functions';
import { expressionFunctions } from '@project/common/custom-field-template/functions';
import { contextValues } from '@project/common/custom-field-template/context';
import type { ContextValueName } from '@project/common/custom-field-template/context';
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

export interface ConditionalPart {
    readonly kind: 'conditional';
    readonly condition: Expr;
    readonly thenParts: readonly TemplatePart[];
    readonly elseParts: readonly TemplatePart[];
}

export type TemplatePart = TextPart | ExpressionPart | ConditionalPart;

export type Expr =
    | { readonly kind: 'literal'; readonly value: ExprValue }
    | { readonly kind: 'reference'; readonly name: ContextValueName }
    | { readonly kind: 'call'; readonly name: string; readonly args: readonly Expr[] }
    | { readonly kind: 'string'; readonly parts: readonly TemplatePart[] };

export type ParseTemplateResult =
    | { readonly ok: true; readonly parts: readonly TemplatePart[] }
    | { readonly ok: false; readonly errors: readonly string[] };

type ParseExpressionResult =
    | { readonly ok: true; readonly expr: Expr }
    | { readonly ok: false; readonly errors: readonly string[] };

export const MAX_INTERPOLATION_DEPTH = 3;
export const MAX_BLOCK_DEPTH = 32;
export const MAX_EXPRESSION_DEPTH = 64;

interface ParserState {
    readonly tokens: readonly ExpressionToken[];
    position: number;
    readonly errors: string[];
}

type BlockFrame =
    | {
          readonly kind: 'if';
          readonly condition: Expr;
          readonly thenParts: TemplatePart[];
          readonly elseParts: TemplatePart[];
          elseMode: boolean;
          readonly chained: boolean;
      }
    | {
          readonly kind: 'function';
          readonly name: string;
          readonly bodyParts: TemplatePart[];
      };

const describeToken = (token: ExpressionToken): string => `"${token.value}"`;

const isContextValueName = (name: string): name is ContextValueName => Object.hasOwn(contextValues, name);

const describeArity = (fn: ExprFunction): string =>
    fn.minArgs === fn.maxArgs ? `${fn.minArgs}` : `${fn.minArgs} to ${fn.maxArgs}`;

const functionFor = (name: string): ExprFunction | undefined =>
    Object.hasOwn(expressionFunctions, name) ? expressionFunctions[name] : undefined;

const parseString = (content: string, depth: number, state: ParserState): Expr | undefined => {
    if (!content.includes('{{')) return { kind: 'literal', value: content };

    const nested = parseTemplate(content, depth + 1);

    if (!nested.ok) {
        state.errors.push(...nested.errors);
        return undefined;
    }

    return { kind: 'string', parts: nested.parts };
};

const parseCall = (state: ParserState, name: string, depth: number, nesting: number): Expr | undefined => {
    ++state.position; // "("

    const args: Expr[] = [];

    if (state.tokens[state.position]?.kind === 'punct' && state.tokens[state.position].value === ')') {
        ++state.position;
    } else {
        while (true) {
            const arg = parseExpression(state, depth, nesting + 1);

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

    const fn = functionFor(name);

    if (fn === undefined) {
        state.errors.push(`Unknown function "${name}"`);
        return undefined;
    }

    if (args.length < fn.minArgs || args.length > fn.maxArgs) {
        state.errors.push(`Function "${name}" expects ${describeArity(fn)} arguments, got ${args.length}`);
        return undefined;
    }

    return { kind: 'call', name, args };
};

const parseExpression = (state: ParserState, depth: number, nesting: number): Expr | undefined => {
    if (nesting > MAX_EXPRESSION_DEPTH) {
        state.errors.push(`Expression cannot be nested deeper than ${MAX_EXPRESSION_DEPTH} levels`);
        return undefined;
    }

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

        const inner = parseExpression(state, depth, nesting + 1);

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

    if (next?.kind === 'punct' && next.value === '(') return parseCall(state, token.value, depth, nesting);

    if (token.value === 'true' || token.value === 'false') return { kind: 'literal', value: token.value === 'true' };

    if (!isContextValueName(token.value)) {
        state.errors.push(`Unknown identifier "${token.value}"`);
        return undefined;
    }

    return { kind: 'reference', name: token.value };
};

const parseExpressionSource = (source: string, depth: number): ParseExpressionResult => {
    const tokenized = tokenizeExpression(source);

    if (!tokenized.ok) return { ok: false, errors: [tokenized.error] };

    const state: ParserState = { tokens: tokenized.tokens, position: 0, errors: [] };
    const expr = parseExpression(state, depth, 0);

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

    const root: TemplatePart[] = [];
    const stack: BlockFrame[] = [];
    const errors: string[] = [];

    const currentParts = (): TemplatePart[] => {
        if (stack.length === 0) return root;

        const frame = stack[stack.length - 1];

        if (frame.kind === 'function') return frame.bodyParts;

        return frame.elseMode ? frame.elseParts : frame.thenParts;
    };

    for (const part of scanned.parts) {
        if (part.kind === 'text') {
            currentParts().push(part);
            continue;
        }

        if (part.kind === 'expression') {
            const parsed = parseExpressionSource(part.source, depth);

            if (!parsed.ok) {
                errors.push(...parsed.errors);
                continue;
            }

            currentParts().push({ kind: 'expression', expr: parsed.expr });
            continue;
        }

        if (part.kind === 'open-block') {
            if (stack.length >= MAX_BLOCK_DEPTH) {
                return {
                    ok: false,
                    errors: [...errors, `Blocks cannot be nested deeper than ${MAX_BLOCK_DEPTH} levels`],
                };
            }

            if (part.name === 'if') {
                const condition = parseExpressionSource(part.source, depth);

                if (!condition.ok) errors.push(...condition.errors);

                stack.push({
                    kind: 'if',
                    // A failed condition still opens a frame so the matching {{/if}} pairs.
                    condition: condition.ok ? condition.expr : { kind: 'literal', value: '' },
                    thenParts: [],
                    elseParts: [],
                    elseMode: false,
                    chained: false,
                });
            } else {
                const fn = functionFor(part.name);

                if (part.source.trim() !== '') {
                    errors.push(`Block function "${part.name}" does not accept arguments`);
                } else if (fn === undefined) {
                    errors.push(`Unknown function "${part.name}"`);
                } else if (fn.minArgs !== 1 || fn.maxArgs !== 1) {
                    errors.push(`Function "${part.name}" as a block expects ${describeArity(fn)} arguments, got 1`);
                }

                stack.push({
                    kind: 'function',
                    name: part.name,
                    bodyParts: [],
                });
            }

            continue;
        }

        if (part.kind === 'else-if') {
            if (stack.length >= MAX_BLOCK_DEPTH) {
                return {
                    ok: false,
                    errors: [...errors, `Blocks cannot be nested deeper than ${MAX_BLOCK_DEPTH} levels`],
                };
            }

            const frame = stack[stack.length - 1];

            if (frame === undefined) {
                errors.push('{{else if}} without a matching {{#if}}');
            } else if (frame.kind === 'function') {
                errors.push(`{{else if}} is not allowed in {{#${frame.name}}}`);
            } else if (frame.elseMode) {
                errors.push('Duplicate {{else}} in {{#if}}');
            } else {
                frame.elseMode = true;

                const condition = parseExpressionSource(part.source, depth);

                if (!condition.ok) errors.push(...condition.errors);

                stack.push({
                    kind: 'if',
                    // A failed condition still opens a frame so the matching {{/if}} pairs.
                    condition: condition.ok ? condition.expr : { kind: 'literal', value: '' },
                    thenParts: [],
                    elseParts: [],
                    elseMode: false,
                    chained: true,
                });
            }

            continue;
        }

        if (part.kind === 'else') {
            const frame = stack[stack.length - 1];

            if (frame === undefined) {
                errors.push('{{else}} without a matching {{#if}}');
            } else if (frame.kind === 'function') {
                errors.push(`{{else}} is not allowed in {{#${frame.name}}}`);
            } else if (frame.elseMode) {
                errors.push('Duplicate {{else}} in {{#if}}');
            } else {
                frame.elseMode = true;
            }

            continue;
        }

        const frame = stack.pop();

        if (frame === undefined) {
            errors.push(`{{/${part.name}}} without a matching {{#${part.name}}}`);
            continue;
        }

        const frameName = frame.kind === 'if' ? 'if' : frame.name;

        if (part.name !== frameName) {
            errors.push(`{{/${part.name}}} does not match {{#${frameName}}}`);
        }

        let currentFrame: BlockFrame = frame;

        for (;;) {
            const node: TemplatePart =
                currentFrame.kind === 'if'
                    ? {
                          kind: 'conditional',
                          condition: currentFrame.condition,
                          thenParts: currentFrame.thenParts,
                          elseParts: currentFrame.elseParts,
                      }
                    : {
                          kind: 'expression',
                          expr: {
                              kind: 'call',
                              name: currentFrame.name,
                              args: [{ kind: 'string', parts: currentFrame.bodyParts }],
                          },
                      };

            if (currentFrame.kind !== 'if' || !currentFrame.chained) {
                currentParts().push(node);
                break;
            }

            const parent = stack.pop();

            if (parent === undefined || parent.kind !== 'if') {
                currentParts().push(node);
                break;
            }

            parent.elseParts.push(node);
            currentFrame = parent;
        }
    }

    const unclosedNames = new Set<string>();

    for (const frame of stack) {
        const frameName = frame.kind === 'if' ? 'if' : frame.name;

        if (unclosedNames.has(frameName)) continue;

        unclosedNames.add(frameName);
        errors.push(`Unclosed {{#${frameName}}}`);
    }

    return errors.length > 0 ? { ok: false, errors } : { ok: true, parts: root };
}
