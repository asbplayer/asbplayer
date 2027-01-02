import { contextValues } from '@project/common/custom-field-template/context';
import type { ContextDependency, ContextValueName, ExprContext } from '@project/common/custom-field-template/context';
import { pathExpression, stringLiteralValue } from '@project/common/custom-field-template/ast';
import { expressionFunctions, functionFor } from '@project/common/custom-field-template/functions';
import type { ExprFunction, FunctionRegistry } from '@project/common/custom-field-template/functions';
import { errorMessage, formatCompileError, parse } from '@project/common/custom-field-template/handlebars';
import type { RenderResult } from '@project/common/custom-field-template/render';
import { renderParsedTemplate } from '@project/common/custom-field-template/render';

export interface CompiledTemplate {
    readonly source: string;
    /** Sorted. Identifiers in the AST plus `'surrounding'` for `surrounding_subtitle*` calls. */
    readonly dependencies: readonly ContextDependency[];
    /** Max debounceMs over every function in the AST. 0 when none. */
    readonly debounceMs: number;
    /** True when any reachable function has side effects. */
    readonly hasEffects: boolean;
    render(context: ExprContext): Promise<RenderResult>;
}

const MAX_BLOCK_DEPTH = 32;
const MAX_EXPR_DEPTH = 64;
const MAX_TEMPLATE_LENGTH = 100_000;
const MAX_TEMPLATE_TAG_COUNT = 1_024;

/** Cheap bounds checked before Handlebars parsing; the parser recurses without its own limits. */
const preflightError = (source: string): string | undefined => {
    if (source.length > MAX_TEMPLATE_LENGTH) {
        return `Template is too long (maximum ${MAX_TEMPLATE_LENGTH} characters)`;
    }

    let tags = 0;

    for (let index = 0; index < source.length; ++index) {
        if (
            source.charCodeAt(index) === 123 &&
            source.charCodeAt(index + 1) === 123 &&
            ++tags > MAX_TEMPLATE_TAG_COUNT
        ) {
            return `Template contains too many expressions (maximum ${MAX_TEMPLATE_TAG_COUNT})`;
        }
    }

    return undefined;
};

export type CompileResult =
    | { readonly ok: true; readonly template: CompiledTemplate }
    | { readonly ok: false; readonly errors: readonly string[] };

const describeArity = (fn: ExprFunction): string => {
    if (fn.maxArgs === undefined) return `at least ${fn.minArgs}`;
    if (fn.minArgs === fn.maxArgs) return String(fn.minArgs);
    return `${fn.minArgs} to ${fn.maxArgs}`;
};

const validateFormatParams = (params: readonly hbs.AST.Expression[], errors: string[]): void => {
    const format = params[0];

    if (format?.type !== 'StringLiteral') {
        errors.push('Function "format" requires a string literal format');
        return;
    }

    const formatValue = stringLiteralValue(format as hbs.AST.StringLiteral);
    let placeholders = 0;

    for (let index = 0; index < formatValue.length; ++index) {
        const character = formatValue[index];

        if (character !== '%') continue;

        const specifier = formatValue[index + 1];

        if (specifier === '%') {
            ++index;
        } else if (specifier === 's') {
            ++placeholders;
            ++index;
        } else {
            errors.push(`Invalid format placeholder "%${specifier ?? ''}"`);
            return;
        }
    }

    const supplied = params.length - 1;

    if (placeholders !== supplied) {
        errors.push(`format expects ${placeholders} values, got ${supplied}`);
    }
};

class Analyzer {
    readonly errors: string[] = [];
    private readonly dependencies = new Set<ContextDependency>();
    private debounceMs = 0;
    private hasEffects = false;
    private readonly lineStarts: number[] = [0];

    constructor(
        private readonly source: string,
        private readonly functions: FunctionRegistry
    ) {
        for (const match of source.matchAll(/\r\n?|\n/g)) {
            this.lineStarts.push((match.index ?? 0) + match[0].length);
        }
    }

    get analysis(): {
        readonly dependencies: readonly ContextDependency[];
        readonly debounceMs: number;
        readonly hasEffects: boolean;
    } {
        return {
            dependencies: [...this.dependencies].sort(),
            debounceMs: this.debounceMs,
            hasEffects: this.hasEffects,
        };
    }

    analyze(program: hbs.AST.Program): void {
        this.analyzeProgram(program, 0);
    }

    private recordCall(fn: ExprFunction): void {
        if (fn.debounceMs !== undefined) this.debounceMs = Math.max(this.debounceMs, fn.debounceMs);
        if (fn.effectful === true) this.hasEffects = true;
        for (const dependency of fn.requirements ?? []) this.dependencies.add(dependency);
    }

    private analyzeProgram(program: hbs.AST.Program, blockDepth: number): void {
        if (program.blockParams !== undefined && program.blockParams.length > 0) {
            this.errors.push('Block parameters are not supported');
        }

        for (const statement of program.body) this.analyzeStatement(statement, blockDepth);
    }

    private analyzeStatement(statement: hbs.AST.Statement, blockDepth: number): void {
        switch (statement.type) {
            case 'ContentStatement':
            case 'CommentStatement':
                return;
            case 'MustacheStatement':
                this.analyzeMustache(statement as hbs.AST.MustacheStatement);
                return;
            case 'BlockStatement':
                this.analyzeBlock(statement as hbs.AST.BlockStatement, blockDepth);
                return;
            case 'PartialStatement':
            case 'PartialBlockStatement':
                this.errors.push('Partials are not supported');
                return;
            case 'Decorator':
            case 'DecoratorBlock':
                this.errors.push('Decorators are not supported');
                return;
            default:
                this.errors.push(`Unsupported template syntax "${statement.type}"`);
                return;
        }
    }

    private pathName(path: hbs.AST.PathExpression): string | undefined {
        if (path.data) {
            this.errors.push('Data references are not supported');
            return undefined;
        }

        if (path.depth !== 0) {
            this.errors.push('Parent references are not supported');
            return undefined;
        }

        if (path.parts.length === 0) {
            this.errors.push('Context references are not supported');
            return undefined;
        }

        if (path.parts.length !== 1) {
            this.errors.push('Dotted paths are not supported');
            return undefined;
        }

        const name = path.parts[0];

        if (name === undefined || name === '' || path.original !== name) {
            this.errors.push('Only single-segment paths are supported');
            return undefined;
        }

        return name;
    }

    private rejectHash(hash: hbs.AST.Hash | undefined): boolean {
        if (hash !== undefined && hash.pairs.length > 0) {
            this.errors.push('Hash arguments are not supported');
            return true;
        }

        return false;
    }

    private analyzeMustache(statement: hbs.AST.MustacheStatement): void {
        if (statement.escaped === false) {
            this.errors.push('Unescaped mustaches are not supported');
            return;
        }

        if (this.rejectHash(statement.hash)) return;

        const path = pathExpression(statement.path);

        if (path === undefined) {
            this.errors.push(
                statement.path.type === 'SubExpression'
                    ? 'Subexpressions cannot be used as statements'
                    : 'Literal expressions are not supported'
            );
            return;
        }

        const name = this.pathName(path);
        if (name === undefined) return;

        if (statement.params.length === 0) {
            if (Object.hasOwn(contextValues, name)) {
                this.dependencies.add(name as ContextValueName);
                return;
            }

            const fn = functionFor(this.functions, name);

            if (fn === undefined) {
                this.errors.push(`Unknown identifier "${name}"`);
                return;
            }

            this.validateCall(name, fn, statement.params, 0);
            return;
        }

        const fn = functionFor(this.functions, name);

        if (fn === undefined) {
            this.errors.push(`Unknown function "${name}"`);
            return;
        }

        this.validateCall(name, fn, statement.params, 0);
    }

    private validateCall(name: string, fn: ExprFunction, params: readonly hbs.AST.Expression[], depth: number): void {
        this.recordCall(fn);

        const count = params.length;
        const belowMin = count < fn.minArgs;
        const aboveMax = fn.maxArgs !== undefined && count > fn.maxArgs;

        if (belowMin || aboveMax) {
            this.errors.push(`Function "${name}" expects ${describeArity(fn)} arguments, got ${count}`);
        }

        if (name === 'format') this.validateFormat(params);

        for (const param of params) this.analyzeExpression(param, depth);
    }

    private validateFormat(params: readonly hbs.AST.Expression[]): void {
        validateFormatParams(params, this.errors);
    }

    private analyzeExpression(expression: hbs.AST.Expression, depth: number): void {
        switch (expression.type) {
            case 'StringLiteral':
            case 'NumberLiteral':
            case 'BooleanLiteral':
                return;
            case 'PathExpression': {
                const name = this.pathName(expression as hbs.AST.PathExpression);
                if (name === undefined) return;

                if (!Object.hasOwn(contextValues, name)) {
                    this.errors.push(`Unknown identifier "${name}"`);
                    return;
                }

                this.dependencies.add(name as ContextValueName);
                return;
            }
            case 'SubExpression':
                this.analyzeSubExpression(expression as hbs.AST.SubExpression, depth);
                return;
            case 'UndefinedLiteral':
            case 'NullLiteral':
                this.errors.push('Null and undefined literals are not supported');
                return;
            default:
                this.errors.push(`Unsupported expression "${expression.type}"`);
                return;
        }
    }

    private analyzeSubExpression(expression: hbs.AST.SubExpression, depth: number): void {
        if (depth >= MAX_EXPR_DEPTH) {
            this.errors.push(`Expressions cannot be nested deeper than ${MAX_EXPR_DEPTH} levels`);
            return;
        }

        if (this.rejectHash(expression.hash)) return;

        const path = pathExpression(expression.path);

        if (path === undefined) {
            this.errors.push('Literal expressions are not supported');
            return;
        }

        const name = this.pathName(path);
        if (name === undefined) return;

        const fn = functionFor(this.functions, name);

        if (fn === undefined) {
            this.errors.push(`Unknown function "${name}"`);
            return;
        }

        this.validateCall(name, fn, expression.params, depth + 1);
    }

    private sourceOffset(start: hbs.AST.SourceLocation['start']): number {
        return (this.lineStarts[start.line - 1] ?? 0) + start.column;
    }

    private isRawBlock(statement: hbs.AST.BlockStatement): boolean {
        return this.source.startsWith('{{{{', this.sourceOffset(statement.loc.start));
    }

    private isInvertedBlock(statement: hbs.AST.BlockStatement): boolean {
        return /^\{\{~?\^/.test(this.source.slice(this.sourceOffset(statement.loc.start)));
    }

    private analyzeBlock(statement: hbs.AST.BlockStatement, blockDepth: number): void {
        if (this.isRawBlock(statement)) {
            this.errors.push('Raw blocks are not supported');
            return;
        }

        // An inverted block (`{{^if ...}}`) has no main program (or swaps the
        // program and inverse); it is not part of the supported subset.
        if (statement.program === undefined || this.isInvertedBlock(statement)) {
            this.errors.push('Inverted blocks are not supported');
            return;
        }

        if (blockDepth >= MAX_BLOCK_DEPTH) {
            this.errors.push(`Blocks cannot be nested deeper than ${MAX_BLOCK_DEPTH} levels`);
            return;
        }

        if (this.rejectHash(statement.hash)) return;

        const path = pathExpression(statement.path);

        if (path === undefined) {
            this.errors.push('Literal expressions are not supported');
            return;
        }

        const name = this.pathName(path);
        if (name === undefined) return;

        if (name === 'if') {
            if (statement.params.length !== 1) {
                this.errors.push(`Function "if" expects 1 arguments, got ${statement.params.length}`);
            }

            for (const param of statement.params) this.analyzeExpression(param, 0);
            this.analyzeProgram(statement.program, blockDepth + 1);
            if (statement.inverse !== undefined) this.analyzeProgram(statement.inverse, blockDepth + 1);
            return;
        }

        const fn = functionFor(this.functions, name);

        if (fn === undefined) {
            this.errors.push(`Unknown function "${name}"`);
            return;
        }

        if (statement.params.length > 0) {
            this.errors.push(`Block function "${name}" does not accept arguments`);
            return;
        }

        const singleArg = fn.minArgs === 1 && fn.maxArgs === 1;

        if (!singleArg) {
            this.errors.push(`Function "${name}" cannot be used as a block`);
            return;
        }

        if (statement.inverse !== undefined) {
            this.errors.push(`{{else}} is not allowed in {{#${name}}}`);
            return;
        }

        this.recordCall(fn);
        this.analyzeProgram(statement.program, blockDepth + 1);
    }
}

export function compileTemplateUncached(
    source: string,
    functions: FunctionRegistry = expressionFunctions
): CompileResult {
    const preflight = preflightError(source);

    if (preflight !== undefined) return { ok: false, errors: [preflight] };

    let program: hbs.AST.Program;

    try {
        program = parse(source);
    } catch (e) {
        return { ok: false, errors: [formatCompileError(e)] };
    }

    const analyzer = new Analyzer(source, functions);

    try {
        analyzer.analyze(program);
    } catch (e) {
        return { ok: false, errors: [`Template analysis failed: ${errorMessage(e)}`] };
    }

    if (analyzer.errors.length > 0) return { ok: false, errors: analyzer.errors };

    const { dependencies, debounceMs, hasEffects } = analyzer.analysis;

    return {
        ok: true,
        template: {
            source,
            dependencies,
            debounceMs,
            hasEffects,
            render: (context) => renderParsedTemplate(program, context, functions, source),
        },
    };
}
