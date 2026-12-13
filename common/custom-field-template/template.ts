import type { ContextValueName, ExprContext } from '@project/common/custom-field-template/context';
import type { RenderResult } from '@project/common/custom-field-template/evaluator';
import { renderTemplateParts } from '@project/common/custom-field-template/evaluator';
import { expressionFunctions } from '@project/common/custom-field-template/functions';
import type { Expr, TemplatePart } from '@project/common/custom-field-template/parser';
import { parseTemplate } from '@project/common/custom-field-template/parser';

export interface CompiledTemplate {
    readonly source: string;
    /** Sorted; every identifier anywhere in the AST, including inside string literals. */
    readonly dependencies: readonly ContextValueName[];
    /** Max debounceMs over every table function named anywhere in the AST. 0 when none. */
    readonly debounceMs: number;
    render(context: ExprContext): Promise<RenderResult>;
}

export type CompileResult =
    | { readonly ok: true; readonly template: CompiledTemplate }
    | { readonly ok: false; readonly errors: readonly string[] };

interface Analysis {
    readonly dependencies: readonly ContextValueName[];
    readonly debounceMs: number;
}

const analyze = (parts: readonly TemplatePart[]): Analysis => {
    const dependencies = new Set<ContextValueName>();
    let debounceMs = 0;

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

                for (const arg of expr.args) visitExpr(arg);
                return;
            }
        }
    }

    visitParts(parts);

    return { dependencies: [...dependencies].sort(), debounceMs };
};

export function compileTemplateUncached(source: string): CompileResult {
    const parsed = parseTemplate(source, 1);

    if (!parsed.ok) return { ok: false, errors: parsed.errors };

    const { dependencies, debounceMs } = analyze(parsed.parts);

    return {
        ok: true,
        template: {
            source,
            dependencies,
            debounceMs,
            render: (context) => renderTemplateParts(parsed.parts, context),
        },
    };
}
