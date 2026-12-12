import type { Expr, TemplatePart } from '@project/common/custom-field-template/parser';
import type { ExprContextValues } from '@project/common/custom-field-template/context';
import { expressionFunctions, isTruthy } from '@project/common/custom-field-template/functions';

export interface Diagnostic {
    readonly message: string;
}

export interface RenderResult {
    readonly value: string;
    readonly diagnostics: readonly Diagnostic[];
}

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

class Evaluator {
    constructor(
        private readonly values: ExprContextValues,
        private readonly diagnostics: Diagnostic[]
    ) {}

    async renderParts(parts: readonly TemplatePart[]): Promise<string> {
        let value = '';

        for (const part of parts) {
            value += part.kind === 'text' ? part.value : await this.renderExpression(part.expr);
        }

        return value;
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
        if (name === 'if') {
            const condition = await this.renderExpression(args[0]);

            if (isTruthy(condition)) return this.renderExpression(args[1]);

            return args[2] === undefined ? '' : this.renderExpression(args[2]);
        }

        if (name === 'default') {
            const value = await this.renderExpression(args[0]);

            return isTruthy(value) ? value : this.renderExpression(args[1]);
        }

        const fn = expressionFunctions[name];

        if (fn === undefined) {
            this.diagnostics.push({ message: `Unknown function "${name}"` });
            return '';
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

    try {
        const evaluator = new Evaluator(values, diagnostics);
        const value = (await evaluator.renderParts(parts)).trim();
        return { value, diagnostics };
    } catch (e) {
        diagnostics.push({ message: `Render failed: ${errorMessage(e)}` });
        return { value: '', diagnostics };
    }
}
