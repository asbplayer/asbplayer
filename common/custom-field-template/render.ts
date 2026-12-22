import { contextReferenceName, pathName } from '@project/common/custom-field-template/ast';
import { contextValues } from '@project/common/custom-field-template/context';
import type { ContextValueName, ExprContext } from '@project/common/custom-field-template/context';
import { expressionFunctions, functionFor, isTruthy } from '@project/common/custom-field-template/functions';
import type { ExprValue, FunctionRegistry } from '@project/common/custom-field-template/functions';
import { errorMessage, parse } from '@project/common/custom-field-template/handlebars';

export const MAX_OUTPUT_LENGTH = 1_000_000;

const OUTPUT_LIMIT_MESSAGE = `Rendered output exceeds ${MAX_OUTPUT_LENGTH} characters`;

class OutputLimitError extends Error {
    constructor() {
        super(OUTPUT_LIMIT_MESSAGE);
    }
}

export interface Diagnostic {
    readonly message: string;
}

export interface RenderResult {
    readonly value: string;
    readonly diagnostics: readonly Diagnostic[];
    /** Context values that were empty, so an effectful call was skipped. Sorted. */
    readonly unresolved: readonly string[];
}

/** Handlebars literals are typed; the old template language passed numbers as strings. */
const normalizeParam = (value: unknown): ExprValue => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value;
    if (value === undefined || value === null) return '';
    return String(value);
};

const contextValue = (context: ExprContext, name: string): string =>
    Object.hasOwn(context, name) ? ((context as unknown as Record<string, string>)[name] ?? '') : '';

const argsKey = (name: string, args: readonly ExprValue[]): string => JSON.stringify([name, args]);

const outputValue = (value: ExprValue): string => (typeof value === 'boolean' ? String(value) : value);

/** Context values referenced anywhere inside the given argument expressions. */
const referencedNames = (expressions: readonly hbs.AST.Expression[]): ReadonlySet<ContextValueName> => {
    const names = new Set<ContextValueName>();

    const visit = (expression: hbs.AST.Expression): void => {
        switch (expression.type) {
            case 'PathExpression': {
                const name = pathName(expression);
                if (name !== undefined) names.add(name as ContextValueName);
                return;
            }
            case 'SubExpression': {
                const subExpression = expression as hbs.AST.SubExpression;
                for (const param of subExpression.params) visit(param);
                return;
            }
            default:
                return;
        }
    };

    for (const expression of expressions) visit(expression);
    return names;
};

/** Context values referenced anywhere in a block body. */
const referencedNamesInProgram = (program: hbs.AST.Program | undefined): ReadonlySet<ContextValueName> => {
    const names = new Set<ContextValueName>();

    function visitExpression(expression: hbs.AST.Expression): void {
        switch (expression.type) {
            case 'PathExpression': {
                const name = pathName(expression);
                if (name !== undefined && Object.hasOwn(contextValues, name)) {
                    names.add(name as ContextValueName);
                }
                return;
            }
            case 'SubExpression': {
                const subExpression = expression as hbs.AST.SubExpression;
                for (const param of subExpression.params) visitExpression(param);
                return;
            }
            default:
                return;
        }
    }

    function visitStatement(statement: hbs.AST.Statement): void {
        switch (statement.type) {
            case 'MustacheStatement': {
                const mustache = statement as hbs.AST.MustacheStatement;
                const reference = contextReferenceName(mustache);
                if (reference !== undefined) {
                    names.add(reference as ContextValueName);
                    return;
                }
                for (const param of mustache.params) visitExpression(param);
                return;
            }
            case 'BlockStatement': {
                const block = statement as hbs.AST.BlockStatement;
                for (const param of block.params) visitExpression(param);
                visitProgram(block.program);
                visitProgram(block.inverse);
                return;
            }
            default:
                return;
        }
    }

    function visitProgram(programToVisit: hbs.AST.Program | undefined): void {
        if (programToVisit === undefined) return;
        for (const statement of programToVisit.body) visitStatement(statement);
    }

    visitProgram(program);
    return names;
};

class Renderer {
    constructor(
        private readonly context: ExprContext,
        private readonly functions: FunctionRegistry,
        private readonly cache: Map<string, ExprValue>,
        private readonly diagnostics: Diagnostic[],
        private readonly unresolved: Set<string>
    ) {}

    async renderProgram(program: hbs.AST.Program | undefined): Promise<string> {
        if (program === undefined) return '';

        let output = '';
        for (const statement of program.body) {
            output += await this.renderStatement(statement);
            if (output.length > MAX_OUTPUT_LENGTH) throw new OutputLimitError();
        }
        return output;
    }

    private async renderStatement(statement: hbs.AST.Statement): Promise<string> {
        switch (statement.type) {
            case 'ContentStatement':
                return (statement as hbs.AST.ContentStatement).value;
            case 'CommentStatement':
                return '';
            case 'MustacheStatement': {
                const mustache = statement as hbs.AST.MustacheStatement;
                const reference = contextReferenceName(mustache);
                if (reference !== undefined) return contextValue(this.context, reference);

                const name = pathName(mustache.path);
                if (name === undefined) return '';

                return outputValue(await this.resolveCall(name, mustache.params));
            }
            case 'BlockStatement': {
                const block = statement as hbs.AST.BlockStatement;
                const name = pathName(block.path);

                if (name === 'if') {
                    const condition = await this.resolveExpression(block.params[0]);
                    return this.renderProgram(isTruthy(condition) ? block.program : block.inverse);
                }

                if (name === undefined) return '';

                const body = await this.renderProgram(block.program);
                return outputValue(
                    await this.callHelper(name, [normalizeParam(body)], referencedNamesInProgram(block.program))
                );
            }
            default:
                return '';
        }
    }

    private async resolveExpression(expression: hbs.AST.Expression | undefined): Promise<ExprValue> {
        if (expression === undefined) return '';

        switch (expression.type) {
            case 'StringLiteral':
                return (expression as hbs.AST.StringLiteral).value;
            case 'NumberLiteral':
                return String((expression as hbs.AST.NumberLiteral).value);
            case 'BooleanLiteral':
                return (expression as hbs.AST.BooleanLiteral).value;
            case 'PathExpression':
                return contextValue(this.context, pathName(expression) ?? '');
            case 'SubExpression': {
                const subExpression = expression as hbs.AST.SubExpression;
                const name = pathName(subExpression.path);
                return name === undefined ? '' : this.resolveCall(name, subExpression.params);
            }
            default:
                return '';
        }
    }

    private async resolveCall(name: string, params: readonly hbs.AST.Expression[]): Promise<ExprValue> {
        const args: ExprValue[] = [];
        for (const param of params) args.push(await this.resolveExpression(param));

        return this.callHelper(name, args, referencedNames(params));
    }

    private async callHelper(
        name: string,
        args: readonly ExprValue[],
        references: ReadonlySet<ContextValueName>
    ): Promise<ExprValue> {
        const fn = functionFor(this.functions, name);
        if (fn === undefined) return '';

        // Effectful calls are memoized for the rest of the render; pure calls run every time.
        const memoized = fn.effectful === true;
        const key = memoized ? argsKey(name, args) : '';

        if (memoized) {
            const cached = this.cache.get(key);
            if (cached !== undefined) return cached;
        }

        if (fn.requiresResolvedArguments === true) {
            for (const dependency of references) {
                if (contextValue(this.context, dependency) === '') {
                    this.unresolved.add(dependency);
                    if (memoized) this.cache.set(key, '');
                    return '';
                }
            }
        }

        try {
            const value = normalizeParam(await fn.call(args, this.context));
            if (typeof value === 'string' && value.length > MAX_OUTPUT_LENGTH) throw new OutputLimitError();
            if (memoized) this.cache.set(key, value);
            return value;
        } catch (e) {
            if (e instanceof OutputLimitError) throw e;
            this.diagnostics.push({ message: `Function "${name}" failed: ${errorMessage(e)}` });
            if (memoized) this.cache.set(key, '');
            return '';
        }
    }
}

export async function renderParsedTemplate(
    program: hbs.AST.Program,
    context: ExprContext,
    functions: FunctionRegistry = expressionFunctions
): Promise<RenderResult> {
    const diagnostics: Diagnostic[] = [];
    const unresolved = new Set<string>();
    const cache = new Map<string, ExprValue>();

    try {
        const renderer = new Renderer(context, functions, cache, diagnostics, unresolved);
        const rendered = await renderer.renderProgram(program);

        return {
            value: rendered.trim(),
            diagnostics,
            unresolved: [...unresolved].sort(),
        };
    } catch (e) {
        diagnostics.push({
            message: e instanceof OutputLimitError ? e.message : `Render failed: ${errorMessage(e)}`,
        });
        return { value: '', diagnostics, unresolved: [...unresolved].sort() };
    }
}

export async function renderTemplate(
    source: string,
    context: ExprContext,
    functions: FunctionRegistry = expressionFunctions
): Promise<RenderResult> {
    try {
        return await renderParsedTemplate(parse(source), context, functions);
    } catch (e) {
        return {
            value: '',
            diagnostics: [
                {
                    message: e instanceof OutputLimitError ? e.message : `Render failed: ${errorMessage(e)}`,
                },
            ],
            unresolved: [],
        };
    }
}
