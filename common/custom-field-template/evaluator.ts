import type { ConditionalPart, Expr, TemplatePart } from '@project/common/custom-field-template/parser';
import type { ExprContextValues } from '@project/common/custom-field-template/context';
import { expressionFunctions, isTruthy } from '@project/common/custom-field-template/functions';

export interface Diagnostic {
    readonly message: string;
}

export interface RenderResult {
    readonly value: string;
    readonly diagnostics: readonly Diagnostic[];
    /** Context values that were empty, so an effectful call was skipped. Sorted. */
    readonly unresolved: readonly string[];
}

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Context values referenced anywhere inside the given expressions, including in nested templates. */
const referencedNames = (exprs: readonly Expr[]): ReadonlySet<string> => {
    const names = new Set<string>();

    function visitParts(parts: readonly TemplatePart[]): void {
        for (const part of parts) {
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
            case 'reference':
                names.add(expr.name);
                return;
            case 'string':
                visitParts(expr.parts);
                return;
            case 'call':
                for (const arg of expr.args) visitExpr(arg);
                return;
            case 'literal':
                return;
        }
    }

    for (const expr of exprs) visitExpr(expr);

    return names;
};

class Evaluator {
    constructor(
        private readonly values: ExprContextValues,
        private readonly diagnostics: Diagnostic[],
        private readonly unresolved: Set<string>
    ) {}

    async renderParts(parts: readonly TemplatePart[]): Promise<string> {
        let value = '';

        for (const part of parts) {
            if (part.kind === 'text') value += part.value;
            else if (part.kind === 'conditional') value += await this.renderConditional(part);
            else value += await this.renderExpression(part.expr);
        }

        return value;
    }

    private async renderConditional(part: ConditionalPart): Promise<string> {
        const condition = await this.renderExpression(part.condition);

        return this.renderParts(isTruthy(condition) ? part.thenParts : part.elseParts);
    }

    private async renderExpression(expr: Expr): Promise<string> {
        switch (expr.kind) {
            case 'literal':
                return expr.value;

            case 'reference': {
                const value = this.values.get(expr.name);

                if (value === undefined) {
                    this.diagnostics.push({ message: `No value for "${expr.name}"` });
                    return '';
                }

                return value;
            }

            case 'string':
                return this.renderParts(expr.parts);

            case 'call':
                return this.renderCall(expr.name, expr.args);
        }
    }

    private async renderCall(name: string, args: readonly Expr[]): Promise<string> {
        const fn = expressionFunctions[name];

        if (fn === undefined) {
            this.diagnostics.push({ message: `Unknown function "${name}"` });
            return '';
        }

        if (fn.requiresResolvedArguments) {
            for (const dependency of referencedNames(args)) {
                if ((this.values.get(dependency) ?? '') === '') {
                    this.unresolved.add(dependency);
                    return '';
                }
            }
        }

        const argValues: string[] = [];

        for (const arg of args) argValues.push(await this.renderExpression(arg));

        try {
            return await fn.call(argValues);
        } catch (e) {
            this.diagnostics.push({ message: `Function "${name}" failed: ${errorMessage(e)}` });
            return '';
        }
    }
}

export async function renderTemplateParts(
    parts: readonly TemplatePart[],
    values: ExprContextValues
): Promise<RenderResult> {
    const diagnostics: Diagnostic[] = [];
    const unresolved = new Set<string>();

    try {
        const evaluator = new Evaluator(values, diagnostics, unresolved);
        const value = (await evaluator.renderParts(parts)).trim();
        return { value, diagnostics, unresolved: [...unresolved].sort() };
    } catch (e) {
        diagnostics.push({ message: `Render failed: ${errorMessage(e)}` });
        return { value: '', diagnostics, unresolved: [...unresolved].sort() };
    }
}
