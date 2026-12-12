/** Context's string values. Passed as arguments to expression functions. */
export type ExprContextValues = { [key: string]: string };

/** Provides everything needed to evaluate an expression: the context values, and any services needed to evaluate expr functions. */
export class ExprContext {
    // TODO implementation
    values(): ExprContextValues {
        return {};
    }
}

interface RenderCache {
    ctxValues: ExprContextValues;
    renderValue: string;
}

const areCtxValuesEqual = (left: ExprContextValues, right: ExprContextValues): boolean => {
    const leftEntries = Object.entries(left);
    const rightEntries = Object.entries(right);

    if (leftEntries.length !== rightEntries.length) {
        return false;
    }

    for (const [key, leftValue] of leftEntries) {
        const rightValue = right[key];
        if (rightValue !== leftValue) {
            return false;
        }
    }

    for (const [key, rightValue] of rightEntries) {
        const leftValue = left[key];
        if (rightValue !== leftValue) {
            return false;
        }
    }

    return true;
};

export class CustomFieldTemplate {
    private readonly renderCache?: RenderCache;

    constructor(
        private readonly template: string,
        private ctx: ExprContext
    ) {}

    async render(): Promise<string> {
        if (this.renderCache && areCtxValuesEqual(this.ctx.values(), this.renderCache.ctxValues)) {
            return this.renderCache.renderValue;
        }
        // TODO: Replace each expression in the template with the expression's evaluated value and cache
        return 'TODO';
    }
}
