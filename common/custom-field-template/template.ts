import type { ContextDependency, ExprContext } from '@project/common/custom-field-template/context';
import type { RenderResult } from '@project/common/custom-field-template/evaluator';
import { renderTemplateParts } from '@project/common/custom-field-template/evaluator';
import { expressionFunctions } from '@project/common/custom-field-template/functions';
import type { Expr, TemplatePart } from '@project/common/custom-field-template/parser';
import { parseTemplate } from '@project/common/custom-field-template/parser';

export interface CompiledTemplate {
    readonly source: string;
    /** Sorted. Identifiers in the AST, including string literals, plus `'surrounding'` for `surrounding_subtitle*` calls. */
    readonly dependencies: readonly ContextDependency[];
    /** Max debounceMs over every table function in the AST. 0 when none. */
    readonly debounceMs: number;
    /** True when any reachable function has side effects. */
    readonly hasEffects: boolean;
    render(context: ExprContext): Promise<RenderResult>;
}

export type CompileResult =
    | { readonly ok: true; readonly template: CompiledTemplate }
    | { readonly ok: false; readonly errors: readonly string[] };

interface Analysis {
    readonly dependencies: readonly ContextDependency[];
    readonly debounceMs: number;
    readonly hasEffects: boolean;
}

const analyze = (parts: readonly TemplatePart[]): Analysis => {
    const dependencies = new Set<ContextDependency>();
    let debounceMs = 0;
    let hasEffects = false;

    function visitParts(list: readonly TemplatePart[]): void {
        for (const part of list) {
            if (part.kind === 'expression') {
                visitExpr(part.expr);
            } else if (part.kind === 'conditional') {
                visitExpr(part.condition);
                visitParts(part.thenParts);
                visitParts(part.elseParts);
            }
        }
    }

    function visitExpr(expr: Expr): void {
        switch (expr.kind) {
            case 'literal':
                return;

            case 'reference':
                dependencies.add(expr.name);
                return;

            case 'string':
                visitParts(expr.parts);
                return;

            case 'call': {
                const fn = expressionFunctions[expr.name];

                if (fn?.debounceMs !== undefined) debounceMs = Math.max(debounceMs, fn.debounceMs);
                if (fn?.effectful === true) hasEffects = true;
                for (const requirement of fn?.requires ?? []) {
                    if (requirement !== 'annotations') dependencies.add(requirement);
                }

                for (const arg of expr.args) visitExpr(arg);
                return;
            }
        }
    }

    visitParts(parts);

    return { dependencies: [...dependencies].sort(), debounceMs, hasEffects };
};

export function compileTemplateUncached(source: string): CompileResult {
    const parsed = parseTemplate(source, 1);

    if (!parsed.ok) return { ok: false, errors: parsed.errors };

    const { dependencies, debounceMs, hasEffects } = analyze(parsed.parts);

    return {
        ok: true,
        template: {
            source,
            dependencies,
            debounceMs,
            hasEffects,
            render: (context) => renderTemplateParts(parsed.parts, context),
        },
    };
}
