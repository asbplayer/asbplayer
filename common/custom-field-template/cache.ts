import type { ContextDependency, ExprContext } from '@project/common/custom-field-template/context';
import { dependencyValue } from '@project/common/custom-field-template/context';
import type { RenderResult } from '@project/common/custom-field-template/render';

const maxEntriesPerSource = 4;

const cacheKey = (source: string, context: ExprContext, dependencies: readonly ContextDependency[]): string =>
    JSON.stringify([
        source,
        [...dependencies].sort().map((dependency) => [dependency, dependencyValue(context, dependency)]),
        context.annotationsAvailable ?? null,
    ]);

export class TemplateRenderCache {
    private readonly entries = new Map<string, Map<string, RenderResult>>();

    get(source: string, context: ExprContext, dependencies: readonly ContextDependency[]): RenderResult | undefined {
        return this.entries.get(source)?.get(cacheKey(source, context, dependencies));
    }

    set(source: string, context: ExprContext, dependencies: readonly ContextDependency[], result: RenderResult): void {
        let entriesForSource = this.entries.get(source);

        if (entriesForSource === undefined) {
            entriesForSource = new Map();
            this.entries.set(source, entriesForSource);
        }

        entriesForSource.set(cacheKey(source, context, dependencies), result);

        while (entriesForSource.size > maxEntriesPerSource) {
            const oldestKey = entriesForSource.keys().next().value;

            if (oldestKey === undefined) break;

            entriesForSource.delete(oldestKey);
        }
    }

    evict(source: string): void {
        this.entries.delete(source);
    }

    clear(): void {
        this.entries.clear();
    }
}
