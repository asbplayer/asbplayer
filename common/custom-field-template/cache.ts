import type { ExprContextValues } from '@project/common/custom-field-template/context';
import type { RenderResult } from '@project/common/custom-field-template/evaluator';

const maxEntriesPerSource = 4;

const cacheKey = (source: string, values: ExprContextValues, dependencies: readonly string[]): string =>
    JSON.stringify([source, [...dependencies].sort().map((dependency) => [dependency, values.get(dependency) ?? ''])]);

export class TemplateRenderCache {
    private readonly entries = new Map<string, Map<string, RenderResult>>();

    get(source: string, values: ExprContextValues, dependencies: readonly string[]): RenderResult | undefined {
        return this.entries.get(source)?.get(cacheKey(source, values, dependencies));
    }

    set(source: string, values: ExprContextValues, dependencies: readonly string[], result: RenderResult): void {
        let entriesForSource = this.entries.get(source);

        if (entriesForSource === undefined) {
            entriesForSource = new Map();
            this.entries.set(source, entriesForSource);
        }

        entriesForSource.set(cacheKey(source, values, dependencies), result);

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
