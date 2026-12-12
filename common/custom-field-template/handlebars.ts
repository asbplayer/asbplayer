import type Handlebars from 'handlebars';

// Loading the type declarations brings the ambient `hbs.AST` namespace into scope.
export type HandlebarsModule = typeof Handlebars;

// Parse-only subpath: ~37 kB minified vs ~107 kB through the package root, which
// pulls in the compiler. Kept safe by the exact 4.7.10 pin; this path is internal.
// @ts-expect-error: handlebars ships declarations for its root module only.
import { parse as parseHandlebars } from 'handlebars/dist/cjs/handlebars/compiler/base.js';

export const parse = (source: string): hbs.AST.Program => parseHandlebars(source) as hbs.AST.Program;

export const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Handlebars appends ` - line:col` to parse errors; the dialog shows one message. */
export const formatCompileError = (error: unknown): string => {
    const message = errorMessage(error);
    const firstLine = message.split('\n')[0] ?? message;
    return firstLine.replace(/ - \d+:\d+$/, '');
};
