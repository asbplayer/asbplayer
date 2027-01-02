import { contextReferenceName, pathName, stringLiteralValue } from '@project/common/custom-field-template/ast';
import { contextValues } from '@project/common/custom-field-template/context';
import type {
    ContextValueDefinition,
    ContextValueName,
    ExprContext,
} from '@project/common/custom-field-template/context';
import { expressionFunctions, functionFor, isTruthy } from '@project/common/custom-field-template/functions';
import type { ExprValue, FunctionRegistry } from '@project/common/custom-field-template/functions';
import { errorMessage, parse } from '@project/common/custom-field-template/handlebars';
import { missingAnnotationsDiagnostic } from '@project/common/custom-field-template/diagnostics';
import type { Diagnostic } from '@project/common/custom-field-template/diagnostics';

export type { Diagnostic, DiagnosticSeverity } from '@project/common/custom-field-template/diagnostics';

export const MAX_OUTPUT_LENGTH = 1_000_000;

const OUTPUT_LIMIT_MESSAGE = `Rendered output exceeds ${MAX_OUTPUT_LENGTH} characters`;

class OutputLimitError extends Error {
    constructor() {
        super(OUTPUT_LIMIT_MESSAGE);
    }
}

export interface RenderedCustomField {
    readonly value: string;
    readonly diagnostics: readonly Diagnostic[];
    /** Context values that were empty, so an effectful call was skipped. Sorted. */
    readonly unresolved: readonly string[];
}

/** Low-level rendering does not know which field owns the result. */
export type RenderResult = RenderedCustomField;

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

type WarningContent = Pick<Diagnostic, 'message' | 'locKey' | 'locParams' | 'subject'>;

const lineStartsFor = (source: string): readonly number[] => {
    const starts = [0];

    for (const match of source.matchAll(/\r\n?|\n/g)) {
        starts.push((match.index ?? 0) + match[0].length);
    }

    return starts;
};

const sourceOffset = (
    lineStarts: readonly number[],
    position: { readonly line: number; readonly column: number }
): number => (lineStarts[position.line - 1] ?? 0) + position.column;

/** Returns the original template text for a mustache or subexpression without its delimiters. */
const expressionSubject = (
    node: hbs.AST.Node,
    source: string | undefined,
    lineStarts: readonly number[]
): string | undefined => {
    if (source === undefined || node.loc === undefined) return undefined;

    const start = sourceOffset(lineStarts, node.loc.start);
    const end = sourceOffset(lineStarts, node.loc.end);
    if (end < start) return undefined;

    let text = source.slice(start, end);

    if (node.type === 'MustacheStatement') {
        if (text.startsWith('{{') && text.endsWith('}}')) {
            text = text.slice(2, -2);

            if (text.startsWith('~')) text = text.slice(1);
            if (text.endsWith('~')) text = text.slice(0, -1);
        }
    } else if (node.type === 'SubExpression') {
        if (text.startsWith('(') && text.endsWith(')')) text = text.slice(1, -1);
    }

    const trimmed = text.trim();
    return trimmed === '' ? undefined : trimmed;
};

const fallbackExpression = (expression: hbs.AST.Expression): string => {
    switch (expression.type) {
        case 'PathExpression':
            return (expression as hbs.AST.PathExpression).original ?? '';
        case 'StringLiteral':
            return JSON.stringify(stringLiteralValue(expression as hbs.AST.StringLiteral));
        case 'NumberLiteral':
            return String((expression as hbs.AST.NumberLiteral).value);
        case 'BooleanLiteral':
            return String((expression as hbs.AST.BooleanLiteral).value);
        case 'SubExpression': {
            const subExpression = expression as hbs.AST.SubExpression;
            const name = pathName(subExpression.path) ?? '';
            return fallbackCallSubject(name, subExpression.params);
        }
        default:
            return '';
    }
};

const fallbackCallSubject = (name: string, params: readonly hbs.AST.Expression[]): string =>
    params.length === 0 ? name : `${name}(${params.map(fallbackExpression).join(', ')})`;

class Renderer {
    private suppressedEffects = false;
    private readonly diagnosticKeys = new Set<string>();
    private readonly lineStarts: readonly number[];

    constructor(
        private readonly context: ExprContext,
        private readonly functions: FunctionRegistry,
        private readonly cache: Map<string, ExprValue>,
        private readonly diagnostics: Diagnostic[],
        private readonly unresolved: Set<string>,
        private readonly referenceScopes: Set<ContextValueName>[] = [],
        private readonly suppressEffects = false,
        private readonly source: string | undefined = undefined
    ) {
        this.lineStarts = source === undefined ? [] : lineStartsFor(source);
    }

    get effectsSuppressed(): boolean {
        return this.suppressedEffects;
    }

    private addDiagnostic(diagnostic: Diagnostic): void {
        const key =
            diagnostic.locKey !== undefined
                ? JSON.stringify([
                      diagnostic.severity,
                      diagnostic.locKey,
                      diagnostic.locParams ?? null,
                      diagnostic.subject ?? null,
                  ])
                : JSON.stringify([diagnostic.severity, diagnostic.message]);

        if (this.diagnosticKeys.has(key)) return;
        this.diagnosticKeys.add(key);
        this.diagnostics.push(diagnostic);
    }

    private warn(content: WarningContent | string): void {
        const warning: WarningContent = typeof content === 'string' ? { message: content } : content;
        this.addDiagnostic({ severity: 'warning', ...warning });
    }

    private readContext(name: string): string {
        if (Object.hasOwn(contextValues, name)) {
            const reference = name as ContextValueName;

            for (const scope of this.referenceScopes) scope.add(reference);

            const definition: ContextValueDefinition = contextValues[reference];

            if (definition.requiresAnnotations === true && this.context.annotationsAvailable === false) {
                this.warn(missingAnnotationsDiagnostic(reference));
            }
        }

        return contextValue(this.context, name);
    }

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
                if (reference !== undefined) return this.readContext(reference);

                const name = pathName(mustache.path);
                if (name === undefined) return '';

                const subject =
                    expressionSubject(mustache, this.source, this.lineStarts) ??
                    fallbackCallSubject(name, mustache.params);
                return outputValue(await this.resolveCall(name, mustache.params, subject));
            }
            case 'BlockStatement': {
                const block = statement as hbs.AST.BlockStatement;
                const name = pathName(block.path);

                if (name === 'if') {
                    const condition = await this.resolveCondition(block.params[0]);
                    return this.renderProgram(isTruthy(condition) ? block.program : block.inverse);
                }

                if (name === undefined) return '';

                const fn = functionFor(this.functions, name);
                if (fn === undefined) return '';

                if (fn.requiresResolvedArguments === true && !this.suppressEffects) {
                    const previewReferences = new Set<ContextValueName>();
                    const previewDiagnostics: Diagnostic[] = [];
                    const preview = new Renderer(
                        this.context,
                        this.functions,
                        new Map<string, ExprValue>(),
                        previewDiagnostics,
                        new Set<string>(),
                        this.referenceScopes,
                        true,
                        this.source
                    );
                    this.referenceScopes.push(previewReferences);
                    let previewBody: string;
                    try {
                        previewBody = await preview.renderProgram(block.program);
                    } finally {
                        this.referenceScopes.pop();
                    }

                    if (preview.effectsSuppressed) {
                        if (this.markUnresolved(previewReferences)) return '';
                    } else {
                        for (const diagnostic of previewDiagnostics) this.addDiagnostic(diagnostic);
                        return outputValue(
                            await this.callHelper(name, [normalizeParam(previewBody)], previewReferences, name)
                        );
                    }
                }

                // A preview that suppressed effects falls through to a real render
                // when no reference was unresolved. Pure helpers in the body run
                // twice; preview diagnostics are discarded and the real pass owns them.
                return outputValue(await this.renderBlockHelper(name, block));
            }
            default:
                return '';
        }
    }

    private async renderBlockHelper(name: string, block: hbs.AST.BlockStatement): Promise<ExprValue> {
        const references = new Set<ContextValueName>();
        this.referenceScopes.push(references);
        let body: string;
        try {
            body = await this.renderProgram(block.program);
        } finally {
            this.referenceScopes.pop();
        }

        return this.callHelper(name, [normalizeParam(body)], references, name);
    }

    private markUnresolved(references: Iterable<ContextValueName>): boolean {
        let hasUnresolved = false;

        for (const dependency of references) {
            if (this.readContext(dependency) === '') {
                this.unresolved.add(dependency);
                hasUnresolved = true;
            }
        }

        return hasUnresolved;
    }

    private async resolveCondition(expression: hbs.AST.Expression | undefined): Promise<ExprValue> {
        // Control flow does not contribute the condition's values to the body's arguments.
        const parentScopes = this.referenceScopes.splice(0);
        try {
            return await this.resolveExpression(expression);
        } finally {
            this.referenceScopes.push(...parentScopes);
        }
    }

    private async resolveExpression(expression: hbs.AST.Expression | undefined): Promise<ExprValue> {
        if (expression === undefined) return '';

        switch (expression.type) {
            case 'StringLiteral':
                return stringLiteralValue(expression as hbs.AST.StringLiteral);
            case 'NumberLiteral':
                return String((expression as hbs.AST.NumberLiteral).value);
            case 'BooleanLiteral':
                return (expression as hbs.AST.BooleanLiteral).value;
            case 'PathExpression':
                return this.readContext(pathName(expression) ?? '');
            case 'SubExpression': {
                const subExpression = expression as hbs.AST.SubExpression;
                const name = pathName(subExpression.path);
                if (name === undefined) return '';

                const subject =
                    expressionSubject(subExpression, this.source, this.lineStarts) ??
                    fallbackCallSubject(name, subExpression.params);
                return this.resolveCall(name, subExpression.params, subject);
            }
            default:
                return '';
        }
    }

    private async resolveCall(
        name: string,
        params: readonly hbs.AST.Expression[],
        subject: string
    ): Promise<ExprValue> {
        const references = new Set<ContextValueName>();
        this.referenceScopes.push(references);
        try {
            const args: ExprValue[] = [];
            for (const param of params) args.push(await this.resolveExpression(param));

            return await this.callHelper(name, args, references, subject);
        } finally {
            this.referenceScopes.pop();
        }
    }

    private async callHelper(
        name: string,
        args: readonly ExprValue[],
        references: ReadonlySet<ContextValueName>,
        subject: string
    ): Promise<ExprValue> {
        const fn = functionFor(this.functions, name);
        if (fn === undefined) return '';

        if (this.suppressEffects && fn.effectful === true) {
            this.suppressedEffects = true;
            return '';
        }

        // Effectful calls are memoized for the rest of the render; pure calls run every time.
        const memoized = fn.effectful === true;
        const key = memoized ? argsKey(name, args) : '';

        if (memoized) {
            const cached = this.cache.get(key);
            if (cached !== undefined) return cached;
        }

        if (fn.requiresResolvedArguments === true && this.markUnresolved(references)) {
            if (memoized) this.cache.set(key, '');
            return '';
        }

        try {
            const value = normalizeParam(await fn.call(args, this.context));
            if (typeof value === 'string' && value.length > MAX_OUTPUT_LENGTH) throw new OutputLimitError();
            if (memoized) this.cache.set(key, value);
            const annotationsAvailable =
                fn.annotationsAvailable?.(args, this.context) ?? this.context.annotationsAvailable;
            if (fn.requiresAnnotations === true && annotationsAvailable === false) {
                this.warn(missingAnnotationsDiagnostic(subject));
            }
            const warning = fn.warning?.(args, this.context);
            if (warning !== undefined) this.warn(warning);
            return value;
        } catch (e) {
            if (e instanceof OutputLimitError) throw e;
            this.addDiagnostic({ severity: 'error', message: `Function "${name}" failed: ${errorMessage(e)}` });
            if (memoized) this.cache.set(key, '');
            return '';
        }
    }
}

export async function renderParsedTemplate(
    program: hbs.AST.Program,
    context: ExprContext,
    functions: FunctionRegistry = expressionFunctions,
    source?: string
): Promise<RenderResult> {
    const diagnostics: Diagnostic[] = [];
    const unresolved = new Set<string>();
    const cache = new Map<string, ExprValue>();

    try {
        const renderer = new Renderer(context, functions, cache, diagnostics, unresolved, [], false, source);
        const rendered = await renderer.renderProgram(program);

        return {
            value: rendered.trim(),
            diagnostics,
            unresolved: [...unresolved].sort(),
        };
    } catch (e) {
        diagnostics.push({
            severity: 'error',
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
        return await renderParsedTemplate(parse(source), context, functions, source);
    } catch (e) {
        return {
            value: '',
            diagnostics: [
                {
                    severity: 'error',
                    message: e instanceof OutputLimitError ? e.message : `Render failed: ${errorMessage(e)}`,
                },
            ],
            unresolved: [],
        };
    }
}
