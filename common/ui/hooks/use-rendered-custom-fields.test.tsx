import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { RenderedCustomFields } from '@project/common/ui/hooks/use-rendered-custom-fields';
import { useRenderedCustomFields } from '@project/common/ui/hooks/use-rendered-custom-fields';
import type { ContextValueName, ExprContext } from '@project/common/custom-field-template';
import { exprContext } from '@project/common/custom-field-template/test-context';

interface Outcome {
    value: string;
    diagnostics: { message: string }[];
    unresolved: readonly string[];
}

interface Behavior {
    dependencies: readonly ContextValueName[];
    debounceMs: number;
    hasEffects?: boolean;
    render: (context: ExprContext) => Promise<Outcome>;
}

const fake = vi.hoisted(() => {
    type Outcome = { value: string; diagnostics: { message: string }[]; unresolved: readonly string[] };
    interface Behavior {
        dependencies: readonly ContextValueName[];
        debounceMs: number;
        hasEffects?: boolean;
        render: (context: ExprContext) => Promise<Outcome>;
    }

    const behaviors = new Map<string, Behavior>();
    const cacheKey = (source: string, context: ExprContext, dependencies: readonly ContextValueName[]) =>
        JSON.stringify([source, dependencies.map((dependency) => context[dependency] ?? '')]);

    return {
        behaviors,
        compile(source: string) {
            const behavior = behaviors.get(source);

            if (behavior === undefined) throw new Error(`No behavior for ${source}`);

            return { ok: true, template: { source, hasEffects: false, ...behavior } };
        },
        cacheKey,
    };
});

vi.mock('@project/common/custom-field-template', () => {
    class TemplateRenderCache {
        private readonly entries = new Map<string, Outcome>();

        get(source: string, context: ExprContext, dependencies: readonly ContextValueName[]) {
            return this.entries.get(fake.cacheKey(source, context, dependencies));
        }

        set(source: string, context: ExprContext, dependencies: readonly ContextValueName[], result: Outcome) {
            this.entries.set(fake.cacheKey(source, context, dependencies), result);
        }

        evict(source: string) {
            for (const key of this.entries.keys()) {
                if (JSON.parse(key)[0] === source) this.entries.delete(key);
            }
        }

        clear() {
            this.entries.clear();
        }
    }

    return { compileTemplate: (source: string) => fake.compile(source), TemplateRenderCache };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let latest: RenderedCustomFields | undefined;

interface HarnessProps {
    templates: Record<string, string | undefined>;
    context: ExprContext;
    cardKey: string;
    deferEffectful?: boolean;
}

const Harness = (props: HarnessProps) => {
    latest = useRenderedCustomFields(props);

    return (
        <output>
            {JSON.stringify({
                values: latest.values,
                diagnostics: latest.diagnostics,
                unresolved: latest.unresolved,
                pending: latest.pending,
                deferred: latest.deferred,
            })}
        </output>
    );
};

const displayed = () => JSON.parse(container.textContent!);

const show = async (
    templates: Record<string, string | undefined>,
    values: Partial<ExprContext>,
    cardKey = 'card-1',
    deferEffectful = false
) => {
    await act(async () =>
        root.render(
            <Harness
                templates={templates}
                context={exprContext(values)}
                cardKey={cardKey}
                deferEffectful={deferEffectful}
            />
        )
    );
};

const deferred = () => {
    let resolve!: (outcome: Outcome) => void;
    const promise = new Promise<Outcome>((resolvePromise) => {
        resolve = resolvePromise;
    });

    return { promise, resolve };
};

const recordingBehavior = (
    calls: string[],
    dependencies: readonly ContextValueName[],
    value = (word: string) => `value:${word}`
): Behavior => ({
    dependencies,
    debounceMs: 0,
    render: async (context) => {
        const word = context.word;
        calls.push(word);
        return { value: value(word), diagnostics: [], unresolved: [] };
    },
});

beforeEach(() => {
    fake.behaviors.clear();
    container = document.createElement('div');
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
});

it('renders templated fields and ignores manual fields', async () => {
    fake.behaviors.set('{{ word }}', recordingBehavior([], ['word']));
    await show({ templated: '{{ word }}', manual: undefined }, { word: 'cat' });

    expect(displayed()).toEqual({
        values: { templated: 'value:cat' },
        diagnostics: { templated: [] },
        unresolved: { templated: [] },
        pending: {},
        deferred: {},
    });
});

it('exposes unresolved values per field', async () => {
    fake.behaviors.set('{{ prompt("x") }}', {
        dependencies: [],
        debounceMs: 0,
        render: async () => ({ value: '', diagnostics: [], unresolved: ['word'] }),
    });
    await show({ templated: '{{ prompt("x") }}' }, { word: '' });

    expect(displayed().unresolved).toEqual({ templated: ['word'] });
});

it('drops the previous unresolved list when a new render starts', async () => {
    const requests: ReturnType<typeof deferred>[] = [];
    fake.behaviors.set('{{ word }}', {
        dependencies: ['word'],
        debounceMs: 0,
        render: () => {
            const request = deferred();
            requests.push(request);
            return request.promise;
        },
    });
    await show({ templated: '{{ word }}' }, { word: '' });
    await act(async () => requests[0].resolve({ value: '', diagnostics: [], unresolved: ['word'] }));
    expect(displayed().unresolved).toEqual({ templated: ['word'] });

    await show({ templated: '{{ word }}' }, { word: 'cat' });
    expect(displayed().unresolved).toEqual({});

    await act(async () => requests[1].resolve({ value: 'cat', diagnostics: [], unresolved: [] }));
    expect(displayed().unresolved).toEqual({ templated: [] });
});

it('defers effectful templates until asked', async () => {
    const calls: string[] = [];
    fake.behaviors.set('{{ prompt("x") }}', { ...recordingBehavior(calls, ['word']), hasEffects: true });
    await show({ templated: '{{ prompt("x") }}' }, { word: 'cat' }, 'card-1', true);

    expect(calls).toEqual([]);
    expect(displayed().deferred).toEqual({ templated: true });

    await act(async () => latest!.regenerate('templated'));

    expect(calls).toEqual(['cat']);
    expect(displayed().deferred).toEqual({});
});

it('renders a generated effectful template automatically on later changes', async () => {
    const calls: string[] = [];
    fake.behaviors.set('{{ prompt("x") }}', { ...recordingBehavior(calls, ['word']), hasEffects: true });
    await show({ templated: '{{ prompt("x") }}' }, { word: 'a' }, 'card-1', true);
    await act(async () => latest!.regenerate('templated'));

    await show({ templated: '{{ prompt("x") }}' }, { word: 'b' }, 'card-1', true);

    expect(calls).toEqual(['a', 'b']);
});

it('renders non-effectful templates normally when deferring', async () => {
    const calls: string[] = [];
    fake.behaviors.set('{{ word }}', recordingBehavior(calls, ['word']));
    await show({ templated: '{{ word }}' }, { word: 'cat' }, 'card-1', true);

    expect(calls).toEqual(['cat']);
    expect(displayed().deferred).toEqual({});
});

it('re-renders only when a declared dependency changes', async () => {
    const calls: string[] = [];
    fake.behaviors.set('{{ word }}', recordingBehavior(calls, ['word']));
    await show({ templated: '{{ word }}' }, { word: 'cat', definition: 'one' });
    await show({ templated: '{{ word }}' }, { word: 'cat', definition: 'two' });

    expect(calls).toEqual(['cat']);

    await show({ templated: '{{ word }}' }, { word: 'dog', definition: 'two' });

    expect(calls).toEqual(['cat', 'dog']);
    expect(displayed().values).toEqual({ templated: 'value:dog' });
});

it('waits for the template debounce, restarting it on each change', async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    fake.behaviors.set('{{ prompt(word) }}', { ...recordingBehavior(calls, ['word']), debounceMs: 1_000 });
    await show({ templated: '{{ prompt(word) }}' }, { word: 'a' });

    expect(calls).toEqual([]);

    await act(async () => vi.advanceTimersByTime(900));

    expect(calls).toEqual([]);

    await show({ templated: '{{ prompt(word) }}' }, { word: 'b' });
    await act(async () => vi.advanceTimersByTime(900));

    expect(calls).toEqual([]);

    await act(async () => vi.advanceTimersByTime(100));

    expect(calls).toEqual(['b']);
});

it('retains the previous value while a render is in flight and discards superseded results', async () => {
    const requests: ReturnType<typeof deferred>[] = [];
    fake.behaviors.set('{{ word }}', {
        dependencies: ['word'],
        debounceMs: 0,
        render: () => {
            const request = deferred();
            requests.push(request);
            return request.promise;
        },
    });
    await show({ templated: '{{ word }}' }, { word: 'a' });
    await act(async () => requests[0].resolve({ value: 'a', diagnostics: [], unresolved: [] }));

    expect(displayed().values).toEqual({ templated: 'a' });

    await show({ templated: '{{ word }}' }, { word: 'b' });
    expect(displayed()).toMatchObject({ values: { templated: 'a' }, pending: { templated: true } });

    await show({ templated: '{{ word }}' }, { word: 'c' });
    await act(async () => requests[1].resolve({ value: 'b', diagnostics: [], unresolved: [] }));

    expect(displayed()).toMatchObject({ values: { templated: 'a' }, pending: { templated: true } });

    await act(async () => requests[2].resolve({ value: 'c', diagnostics: [], unresolved: [] }));

    expect(displayed()).toMatchObject({ values: { templated: 'c' }, pending: {} });
});

it('does not commit a render after the values return to the value already shown', async () => {
    const requests: ReturnType<typeof deferred>[] = [];
    fake.behaviors.set('{{ word }}', {
        dependencies: ['word'],
        debounceMs: 0,
        render: () => {
            const request = deferred();
            requests.push(request);
            return request.promise;
        },
    });
    await show({ templated: '{{ word }}' }, { word: 'a' });
    await act(async () => requests[0].resolve({ value: 'a', diagnostics: [], unresolved: [] }));
    await show({ templated: '{{ word }}' }, { word: 'b' });
    await show({ templated: '{{ word }}' }, { word: 'a' });

    expect(requests).toHaveLength(2);

    await act(async () => requests[1].resolve({ value: 'b', diagnostics: [], unresolved: [] }));

    expect(displayed()).toMatchObject({ values: { templated: 'a' }, pending: {} });
});

it('clears retained values when the card changes', async () => {
    const requests: ReturnType<typeof deferred>[] = [];
    fake.behaviors.set('{{ word }}', {
        dependencies: ['word'],
        debounceMs: 0,
        render: () => {
            const request = deferred();
            requests.push(request);
            return request.promise;
        },
    });
    await show({ templated: '{{ word }}' }, { word: 'a' });
    await act(async () => requests[0].resolve({ value: 'card a', diagnostics: [], unresolved: [] }));
    await show({ templated: '{{ word }}' }, { word: 'a' }, 'card-2');

    expect(displayed().values).toEqual({});

    await act(async () => requests[1].resolve({ value: 'card b', diagnostics: [], unresolved: [] }));

    expect(displayed().values).toEqual({ templated: 'card b' });
});

it('reuses a cached result, including a diagnostic-only one, instead of rendering again', async () => {
    const calls: string[] = [];
    fake.behaviors.set('{{ word }}', {
        dependencies: ['word'],
        debounceMs: 0,
        render: async (context) => {
            calls.push(context.word);
            return { value: '', diagnostics: [{ message: 'failed' }], unresolved: [] };
        },
    });
    await show({ templated: '{{ word }}' }, { word: 'a' });
    await show({ templated: '{{ word }}' }, { word: 'b' });
    await show({ templated: '{{ word }}' }, { word: 'a' });

    expect(calls).toEqual(['a', 'b']);
    expect(displayed()).toMatchObject({
        values: { templated: '' },
        diagnostics: { templated: [{ message: 'failed' }] },
    });
});

it('renders again on regenerate even when nothing changed', async () => {
    const calls: string[] = [];
    fake.behaviors.set('{{ word }}', recordingBehavior(calls, ['word']));
    await show({ templated: '{{ word }}' }, { word: 'cat' });
    await act(async () => latest!.regenerate('templated'));

    expect(calls).toEqual(['cat', 'cat']);
});
