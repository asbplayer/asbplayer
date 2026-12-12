import { contextValues } from '@project/common/custom-field-template/context';

type PathLike = hbs.AST.PathExpression | hbs.AST.Literal | hbs.AST.SubExpression;

export const pathExpression = (path: PathLike): hbs.AST.PathExpression | undefined =>
    path.type === 'PathExpression' ? (path as hbs.AST.PathExpression) : undefined;

export const pathName = (path: PathLike): string | undefined => pathExpression(path)?.parts[0];

/** The context value name when a statement is a plain `{{ value }}` reference. */
export const contextReferenceName = (mustache: hbs.AST.MustacheStatement): string | undefined => {
    const name = pathName(mustache.path);

    return mustache.params.length === 0 && name !== undefined && Object.hasOwn(contextValues, name) ? name : undefined;
};

// Handlebars only unescapes the matching quote; the other escapes stay raw in the AST.
export const stringLiteralValue = (literal: hbs.AST.StringLiteral): string => {
    const value = literal.value;
    let result = '';

    for (let index = 0; index < value.length; ++index) {
        const character = value[index];

        if (character !== '\\') {
            result += character;
            continue;
        }

        const next = value[index + 1];

        switch (next) {
            case 'n':
                result += '\n';
                ++index;
                break;
            case 't':
                result += '\t';
                ++index;
                break;
            case 'r':
                result += '\r';
                ++index;
                break;
            case '\\':
                result += '\\';
                ++index;
                break;
            default:
                result += character;
                break;
        }
    }

    return result;
};
