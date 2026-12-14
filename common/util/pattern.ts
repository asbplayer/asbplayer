/** Compiles a user- or config-supplied regex, returning undefined when it is invalid. */
export function parseRegExp(pattern: string): RegExp | undefined {
    try {
        return new RegExp(pattern);
    } catch {
        return undefined;
    }
}

export function isValidRegExp(pattern: string): boolean {
    return parseRegExp(pattern) !== undefined;
}

export function isValidCssSelector(selector: string): boolean {
    if (!selector) return true;
    try {
        document.createElement('div').matches(selector);
        return true;
    } catch {
        return false;
    }
}
