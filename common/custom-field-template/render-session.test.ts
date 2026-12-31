import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextDependency, Diagnostic, ExprContext } from '@project/common/custom-field-template';
import { FieldMap } from '@project/common/custom-field-template/field-map';
import { CustomFieldRenderSession } from '@project/common/custom-field-template/render-session';
import { exprContext, subtitle } from '@project/common/custom-field-template/test-context';

interface Outcome {
    value: string;
    diagnostics: Diagnostic[];
    unresolved: readonly string[];
}

const emptyResult = { value: '', diagnostics: [], unresolved: [] };
const valueResult = (value: string) => ({ value, diagnostics: [], unresolved: [] });

interface Behavior {
    dependencies: readonly ContextDependency[];
    debounceMs: number;
    hasEffects?: boolean;
    render: (context: ExprContext) => Promise<Outcome>;
}

const behaviors = new Map<string, Behavior>();

const compile = (source: string) => {
    const behavior = behaviors.get(source);

    if (behavior === undefined) throw new Error(`No behavior for ${source}`);

    return { ok: true as const, template: { source, hasEffects: false, ...behavior } };
};

const sessionFor = (options: { deferEffectful?: boolean } = {}) =>
    new CustomFieldRenderSession({ ...options, compile });

const show = (
    session: CustomFieldRenderSession,
    templates: Record<string, string | undefined>,
    values: Partial<ExprContext>
) => session.update({ templates: FieldMap.fromRecord<string | undefined>(templates), context: exprContext(values) });

const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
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
    dependencies: readonly ContextDependency[],
    value = (word: string) => `value:${word}`
): Behavior => ({
    dependencies,
    debounceMs: 0,
    render: async (context) => {
        const word = context.card_word;
        calls.push(word);
        return { value: value(word), diagnostics: [], unresolved: [] };
    },
});

beforeEach(() => {
    behaviors.clear();
});

afterEach(() => {
    vi.useRealTimers();
});

it('renders templated fields and ignores manual fields', async () => {
    behaviors.set('{{ card_word }}', recordingBehavior([], ['card_word']));
    const session = sessionFor();

    show(session, { templated: '{{ card_word }}', manual: undefined }, { card_word: 'cat' });
    await flush();

    expect(session.getSnapshot()).toMatchObject({
        fields: { templated: valueResult('value:cat') },
        pending: {},
        deferred: {},
    });
});

it.each(['constructor', 'toString', '__proto__'])('renders a field named %s', async (name) => {
    const calls: string[] = [];
    behaviors.set('{{ card_word }}', recordingBehavior(calls, ['card_word']));
    const session = sessionFor();
    const templates = Object.fromEntries([[name, '{{ card_word }}']]);

    show(session, templates, { card_word: 'cat' });
    await flush();

    const snapshot = session.getSnapshot();

    expect(snapshot.fields[name]).toEqual(valueResult('value:cat'));
    expect(snapshot.pending[name]).toBeUndefined();
    expect(await session.value(name).resolve()).toEqual(valueResult('value:cat'));
    expect(calls).toEqual(['cat']);
});

it('does not treat a manual field named constructor as templated', async () => {
    behaviors.set('{{ card_word }}', recordingBehavior([], ['card_word']));
    const session = sessionFor();

    show(session, { templated: '{{ card_word }}' }, { card_word: 'cat' });
    await flush();

    expect(await session.value('constructor').resolve()).toEqual(emptyResult);
});

it('does not read inherited members from snapshot records', async () => {
    const session = sessionFor();
    const snapshot = session.getSnapshot();

    expect(Object.hasOwn(snapshot.fields, 'toString')).toBe(false);
    expect(snapshot.fields['toString']).toBeUndefined();
    expect(snapshot.pending['toString']).toBeUndefined();
    expect(snapshot.deferred['constructor']).toBeUndefined();
    expect(await session.value('toString').resolve()).toEqual(emptyResult);
});

it('re-renders a surrounding template when the surrounding window changes', async () => {
    const calls: string[] = [];
    behaviors.set('{{ surrounding_subtitle(0) }}', {
        dependencies: ['surrounding'],
        debounceMs: 0,
        render: async (context) => {
            const text = context.surroundingWindow.subtitles[context.surroundingWindow.cueIndex]?.text ?? '';
            calls.push(text);
            return { value: text, diagnostics: [], unresolved: [] };
        },
    });
    const session = sessionFor();

    show(
        session,
        { templated: '{{ surrounding_subtitle(0) }}' },
        { surroundingWindow: { subtitles: [subtitle('first', 0, 100)], cueIndex: 0 } }
    );
    await flush();
    expect(session.getSnapshot().fields).toEqual({ templated: valueResult('first') });

    show(
        session,
        { templated: '{{ surrounding_subtitle(0) }}' },
        { surroundingWindow: { subtitles: [subtitle('second', 0, 100)], cueIndex: 0 } }
    );
    await flush();

    expect(calls).toEqual(['first', 'second']);
    expect(session.getSnapshot().fields).toEqual({ templated: valueResult('second') });
});

it('re-renders when annotation availability changes even if dependency values stay the same', async () => {
    const calls: boolean[] = [];
    behaviors.set('{{ word_gloss }}', {
        dependencies: ['word_gloss'],
        debounceMs: 0,
        render: async (context) => {
            const available = context.annotationsAvailable !== false;
            calls.push(available);
            return {
                value: '',
                diagnostics: available ? [] : [{ severity: 'warning', message: 'Requires annotations' }],
                unresolved: [],
            };
        },
    });
    const session = sessionFor();

    show(session, { templated: '{{ word_gloss }}' }, { annotationsAvailable: false, word_gloss: '' });
    await flush();
    expect(session.getSnapshot().fields).toMatchObject({
        templated: { diagnostics: [{ severity: 'warning', message: 'Requires annotations' }] },
    });

    show(session, { templated: '{{ word_gloss }}' }, { annotationsAvailable: true, word_gloss: '' });
    await flush();

    expect(calls).toEqual([false, true]);
    expect(session.getSnapshot().fields).toEqual({ templated: emptyResult });
});

it('exposes unresolved values per field', async () => {
    behaviors.set('{{ prompt("x") }}', {
        dependencies: [],
        debounceMs: 0,
        render: async () => ({ value: '', diagnostics: [], unresolved: ['card_word'] }),
    });
    const session = sessionFor();

    show(session, { templated: '{{ prompt("x") }}' }, { card_word: '' });
    await flush();

    expect(session.getSnapshot().fields).toEqual({ templated: { ...emptyResult, unresolved: ['card_word'] } });
});

it('drops the previous unresolved list when a new render starts', async () => {
    const requests: ReturnType<typeof deferred>[] = [];
    behaviors.set('{{ card_word }}', {
        dependencies: ['card_word'],
        debounceMs: 0,
        render: () => {
            const request = deferred();
            requests.push(request);
            return request.promise;
        },
    });
    const session = sessionFor();

    show(session, { templated: '{{ card_word }}' }, { card_word: '' });
    requests[0].resolve({ value: '', diagnostics: [], unresolved: ['card_word'] });
    await flush();
    expect(session.getSnapshot().fields).toEqual({ templated: { ...emptyResult, unresolved: ['card_word'] } });

    show(session, { templated: '{{ card_word }}' }, { card_word: 'cat' });
    expect(session.getSnapshot().fields).toEqual({ templated: emptyResult });

    requests[1].resolve({ value: 'cat', diagnostics: [], unresolved: [] });
    await flush();
    expect(session.getSnapshot().fields).toEqual({ templated: valueResult('cat') });
});

it('defers effectful templates until asked', async () => {
    const calls: string[] = [];
    behaviors.set('{{ prompt("x") }}', { ...recordingBehavior(calls, ['card_word']), hasEffects: true });
    const session = sessionFor({ deferEffectful: true });

    show(session, { templated: '{{ prompt("x") }}' }, { card_word: 'cat' });

    expect(calls).toEqual([]);
    expect(session.getSnapshot().deferred).toEqual({ templated: true });

    session.forceRender('templated');
    await flush();

    expect(calls).toEqual(['cat']);
    expect(session.getSnapshot().deferred).toEqual({});
});

it('renders a generated effectful template automatically on later changes', async () => {
    const calls: string[] = [];
    behaviors.set('{{ prompt("x") }}', { ...recordingBehavior(calls, ['card_word']), hasEffects: true });
    const session = sessionFor({ deferEffectful: true });

    show(session, { templated: '{{ prompt("x") }}' }, { card_word: 'a' });
    session.forceRender('templated');
    await flush();

    show(session, { templated: '{{ prompt("x") }}' }, { card_word: 'b' });
    await flush();

    expect(calls).toEqual(['a', 'b']);
});

it('renders non-effectful templates normally when deferring', async () => {
    const calls: string[] = [];
    behaviors.set('{{ card_word }}', recordingBehavior(calls, ['card_word']));
    const session = sessionFor({ deferEffectful: true });

    show(session, { templated: '{{ card_word }}' }, { card_word: 'cat' });
    await flush();

    expect(calls).toEqual(['cat']);
    expect(session.getSnapshot().deferred).toEqual({});
});

it('re-renders only when a declared dependency changes', async () => {
    const calls: string[] = [];
    behaviors.set('{{ card_word }}', recordingBehavior(calls, ['card_word']));
    const session = sessionFor();

    show(session, { templated: '{{ card_word }}' }, { card_word: 'cat', card_definition: 'one' });
    await flush();
    show(session, { templated: '{{ card_word }}' }, { card_word: 'cat', card_definition: 'two' });
    await flush();

    expect(calls).toEqual(['cat']);

    show(session, { templated: '{{ card_word }}' }, { card_word: 'dog', card_definition: 'two' });
    await flush();

    expect(calls).toEqual(['cat', 'dog']);
    expect(session.getSnapshot().fields).toEqual({ templated: valueResult('value:dog') });
});

it('waits for the template debounce, restarting it on each change', async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    behaviors.set('{{ prompt(card_word) }}', { ...recordingBehavior(calls, ['card_word']), debounceMs: 1_000 });
    const session = sessionFor();

    show(session, { templated: '{{ prompt(card_word) }}' }, { card_word: 'a' });
    expect(calls).toEqual([]);

    await vi.advanceTimersByTimeAsync(900);
    expect(calls).toEqual([]);

    show(session, { templated: '{{ prompt(card_word) }}' }, { card_word: 'b' });
    await vi.advanceTimersByTimeAsync(900);
    expect(calls).toEqual([]);

    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toEqual(['b']);
});

it('retains the previous value while a render is in flight and discards superseded results', async () => {
    const requests: ReturnType<typeof deferred>[] = [];
    behaviors.set('{{ card_word }}', {
        dependencies: ['card_word'],
        debounceMs: 0,
        render: () => {
            const request = deferred();
            requests.push(request);
            return request.promise;
        },
    });
    const session = sessionFor();

    show(session, { templated: '{{ card_word }}' }, { card_word: 'a' });
    requests[0].resolve({ value: 'a', diagnostics: [], unresolved: [] });
    await flush();
    expect(session.getSnapshot().fields).toEqual({ templated: valueResult('a') });

    show(session, { templated: '{{ card_word }}' }, { card_word: 'b' });
    expect(session.getSnapshot()).toMatchObject({
        fields: { templated: valueResult('a') },
        pending: { templated: true },
    });

    show(session, { templated: '{{ card_word }}' }, { card_word: 'c' });
    requests[1].resolve({ value: 'b', diagnostics: [], unresolved: [] });
    await flush();

    expect(session.getSnapshot()).toMatchObject({
        fields: { templated: valueResult('a') },
        pending: { templated: true },
    });

    requests[2].resolve({ value: 'c', diagnostics: [], unresolved: [] });
    await flush();

    expect(session.getSnapshot()).toMatchObject({ fields: { templated: valueResult('c') }, pending: {} });
});

it('does not commit a render after the values return to the value already shown', async () => {
    const requests: ReturnType<typeof deferred>[] = [];
    behaviors.set('{{ card_word }}', {
        dependencies: ['card_word'],
        debounceMs: 0,
        render: () => {
            const request = deferred();
            requests.push(request);
            return request.promise;
        },
    });
    const session = sessionFor();

    show(session, { templated: '{{ card_word }}' }, { card_word: 'a' });
    requests[0].resolve({ value: 'a', diagnostics: [], unresolved: [] });
    await flush();
    show(session, { templated: '{{ card_word }}' }, { card_word: 'b' });
    show(session, { templated: '{{ card_word }}' }, { card_word: 'a' });

    expect(requests).toHaveLength(2);

    requests[1].resolve({ value: 'b', diagnostics: [], unresolved: [] });
    await flush();

    expect(session.getSnapshot()).toMatchObject({ fields: { templated: valueResult('a') }, pending: {} });
});

it('reuses a cached result, including a diagnostic-only one, instead of rendering again', async () => {
    const calls: string[] = [];
    behaviors.set('{{ card_word }}', {
        dependencies: ['card_word'],
        debounceMs: 0,
        render: async (context) => {
            calls.push(context.card_word);
            return { value: '', diagnostics: [{ severity: 'error', message: 'failed' }], unresolved: [] };
        },
    });
    const session = sessionFor();

    show(session, { templated: '{{ card_word }}' }, { card_word: 'a' });
    await flush();
    show(session, { templated: '{{ card_word }}' }, { card_word: 'b' });
    await flush();
    show(session, { templated: '{{ card_word }}' }, { card_word: 'a' });
    await flush();

    expect(calls).toEqual(['a', 'b']);
    expect(session.getSnapshot()).toMatchObject({
        fields: { templated: { value: '', diagnostics: [{ severity: 'error', message: 'failed' }], unresolved: [] } },
    });
});

it('clears deferred state when a template is removed', () => {
    behaviors.set('{{ prompt("x") }}', { ...recordingBehavior([], []), hasEffects: true });
    const session = sessionFor({ deferEffectful: true });

    show(session, { templated: '{{ prompt("x") }}' }, {});
    expect(session.getSnapshot().deferred).toEqual({ templated: true });

    show(session, {}, {});
    expect(session.getSnapshot().deferred).toEqual({});
});

it('renders again on forceRender even when nothing changed', async () => {
    const calls: string[] = [];
    behaviors.set('{{ card_word }}', recordingBehavior(calls, ['card_word']));
    const session = sessionFor();

    show(session, { templated: '{{ card_word }}' }, { card_word: 'cat' });
    await flush();
    session.forceRender('templated');
    await flush();

    expect(calls).toEqual(['cat', 'cat']);
});

it('reports compile errors as an empty value with diagnostics', async () => {
    const session = new CustomFieldRenderSession({ compile: () => ({ ok: false, errors: ['bad template'] }) });

    show(session, { templated: 'whatever' }, {});

    expect(session.getSnapshot()).toMatchObject({
        fields: {
            templated: { value: '', diagnostics: [{ severity: 'error', message: 'bad template' }], unresolved: [] },
        },
    });
    await expect(session.value('templated').resolve()).resolves.toEqual({
        value: '',
        diagnostics: [{ severity: 'error', message: 'bad template' }],
        unresolved: [],
    });
});

it('keeps the snapshot identity when an update changes nothing', async () => {
    const calls: string[] = [];
    behaviors.set('{{ card_word }}', recordingBehavior(calls, ['card_word']));
    const session = sessionFor();

    show(session, { templated: '{{ card_word }}' }, { card_word: 'cat' });
    await flush();

    const snapshot = session.getSnapshot();

    show(session, { templated: '{{ card_word }}' }, { card_word: 'cat' });

    expect(session.getSnapshot()).toBe(snapshot);
    expect(calls).toEqual(['cat']);
});

it('compiles each source once per session', async () => {
    const compiles: string[] = [];
    behaviors.set('{{ card_word }}', recordingBehavior([], ['card_word']));
    const session = new CustomFieldRenderSession({
        compile: (source) => {
            compiles.push(source);
            return compile(source);
        },
    });

    show(session, { templated: '{{ card_word }}' }, { card_word: 'a' });
    await flush();
    show(session, { templated: '{{ card_word }}' }, { card_word: 'b' });
    await flush();

    expect(compiles).toEqual(['{{ card_word }}']);
});

describe('value for export', () => {
    it('returns the shown result without rendering when it is current', async () => {
        const calls: string[] = [];
        behaviors.set('{{ card_word }}', recordingBehavior(calls, ['card_word']));
        const session = sessionFor();

        show(session, { templated: '{{ card_word }}' }, { card_word: 'cat' });
        await flush();

        await expect(session.value('templated').resolve()).resolves.toEqual(valueResult('value:cat'));
        expect(calls).toEqual(['cat']);
    });

    it('returns diagnostics and unresolved data with the resolved value', async () => {
        behaviors.set('{{ card_word }}', {
            dependencies: ['card_word'],
            debounceMs: 0,
            render: async () => ({
                value: '',
                diagnostics: [{ severity: 'error', message: 'failed' }],
                unresolved: ['card_word'],
            }),
        });
        const session = sessionFor();

        show(session, { templated: '{{ card_word }}' }, { card_word: '' });
        await flush();

        await expect(session.value('templated').resolve()).resolves.toEqual({
            value: '',
            diagnostics: [{ severity: 'error', message: 'failed' }],
            unresolved: ['card_word'],
        });
    });

    it('joins a render that is already in flight', async () => {
        const requests: ReturnType<typeof deferred>[] = [];
        behaviors.set('{{ card_word }}', {
            dependencies: ['card_word'],
            debounceMs: 0,
            render: () => {
                const request = deferred();
                requests.push(request);
                return request.promise;
            },
        });
        const session = sessionFor();

        show(session, { templated: '{{ card_word }}' }, { card_word: 'a' });

        const resolved = session.value('templated').resolve();
        requests[0].resolve({ value: 'joined', diagnostics: [], unresolved: [] });

        await expect(resolved).resolves.toEqual(valueResult('joined'));
        expect(requests).toHaveLength(1);
    });

    it('starts a debounced render immediately', async () => {
        vi.useFakeTimers();
        const calls: string[] = [];
        behaviors.set('{{ prompt(card_word) }}', { ...recordingBehavior(calls, ['card_word']), debounceMs: 1_000 });
        const session = sessionFor();

        show(session, { templated: '{{ prompt(card_word) }}' }, { card_word: 'a' });

        await expect(session.value('templated').resolve()).resolves.toEqual(valueResult('value:a'));
        expect(calls).toEqual(['a']);

        await vi.advanceTimersByTimeAsync(2_000);
        expect(calls).toEqual(['a']);
    });

    it('does not render a deferred template', async () => {
        const calls: string[] = [];
        behaviors.set('{{ prompt("x") }}', { ...recordingBehavior(calls, ['card_word']), hasEffects: true });
        const session = sessionFor({ deferEffectful: true });

        show(session, { templated: '{{ prompt("x") }}' }, { card_word: 'cat' });

        await expect(session.value('templated').resolve()).resolves.toEqual(emptyResult);
        expect(calls).toEqual([]);
    });

    it('resolves a deferred field once a re-render is running', async () => {
        const requests: ReturnType<typeof deferred>[] = [];
        behaviors.set('{{ prompt("x") }}', {
            dependencies: ['card_word'],
            debounceMs: 0,
            hasEffects: true,
            render: () => {
                const request = deferred();
                requests.push(request);
                return request.promise;
            },
        });
        const session = sessionFor({ deferEffectful: true });

        show(session, { templated: '{{ prompt("x") }}' }, { card_word: 'cat' });
        session.forceRender('templated');

        const resolved = session.value('templated').resolve();
        requests[0].resolve({ value: 'forced', diagnostics: [], unresolved: [] });

        await expect(resolved).resolves.toEqual(valueResult('forced'));
    });

    it('starts one render when several exports resolve the same field', async () => {
        vi.useFakeTimers();
        const requests: ReturnType<typeof deferred>[] = [];
        behaviors.set('{{ prompt(card_word) }}', {
            dependencies: ['card_word'],
            debounceMs: 1_000,
            render: () => {
                const request = deferred();
                requests.push(request);
                return request.promise;
            },
        });
        const session = sessionFor();

        show(session, { templated: '{{ prompt(card_word) }}' }, { card_word: 'a' });

        const first = session.value('templated').resolve();
        const second = session.value('templated').resolve();

        expect(requests).toHaveLength(1);

        requests[0].resolve({ value: 'once', diagnostics: [], unresolved: [] });

        await expect(first).resolves.toEqual(valueResult('once'));
        await expect(second).resolves.toEqual(valueResult('once'));
    });
});

describe('dispose', () => {
    it('cancels a scheduled render', async () => {
        vi.useFakeTimers();
        const calls: string[] = [];
        behaviors.set('{{ prompt(card_word) }}', { ...recordingBehavior(calls, ['card_word']), debounceMs: 1_000 });
        const session = sessionFor();

        show(session, { templated: '{{ prompt(card_word) }}' }, { card_word: 'a' });
        session.dispose();

        await vi.advanceTimersByTimeAsync(2_000);

        expect(calls).toEqual([]);
    });

    it('renders again after disposal', async () => {
        vi.useFakeTimers();
        const calls: string[] = [];
        behaviors.set('{{ prompt(card_word) }}', { ...recordingBehavior(calls, ['card_word']), debounceMs: 1_000 });
        const session = sessionFor();

        show(session, { templated: '{{ prompt(card_word) }}' }, { card_word: 'a' });
        session.dispose();
        show(session, { templated: '{{ prompt(card_word) }}' }, { card_word: 'a' });

        await vi.advanceTimersByTimeAsync(1_000);

        expect(calls).toEqual(['a']);
    });

    it('ignores a result that arrives after disposal', async () => {
        const request = deferred();
        behaviors.set('{{ card_word }}', {
            dependencies: ['card_word'],
            debounceMs: 0,
            render: () => request.promise,
        });
        const session = sessionFor();

        show(session, { templated: '{{ card_word }}' }, { card_word: 'a' });
        session.dispose();
        request.resolve({ value: 'late', diagnostics: [], unresolved: [] });
        await flush();

        expect(session.getSnapshot().fields).toEqual({});
    });
});
