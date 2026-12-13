import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
    CompiledTemplate,
    ContextValueName,
    Diagnostic,
    ExprContext,
    RenderResult,
} from '@project/common/custom-field-template';
import { TemplateRenderCache, compileTemplate } from '@project/common/custom-field-template';

export interface RenderedCustomFields {
    readonly values: Record<string, string>;
    readonly diagnostics: Record<string, readonly Diagnostic[]>;
    /** Context values that were empty, so an effectful call was skipped. */
    readonly unresolved: Record<string, readonly string[]>;
    /** Per field: present while that field's render is in flight. */
    readonly pending: Readonly<Record<string, true>>;
    /** Per field: not rendered yet because it may have side effects. */
    readonly deferred: Readonly<Record<string, true>>;
    readonly regenerate: (name: string) => void;
}

interface Options {
    /** Field name to template source. Fields without a source are manual and are ignored. */
    readonly templates: Readonly<Record<string, string | undefined>>;
    readonly context: ExprContext;
    /** Retained values are cleared when this changes, so a new card never shows the previous card's text. */
    readonly cardKey: string;
    /** Leave effectful templates unrendered until asked, e.g. when viewing history. */
    readonly deferEffectful?: boolean;
}

interface FieldBookkeeping {
    /** Signature of the result currently shown. A matching signature needs no render. */
    renderedSignature: string | undefined;
    /** Signature of the render that is already scheduled or in flight. */
    activeSignature: string | undefined;
    timer: ReturnType<typeof setTimeout> | undefined;
    /** Bumped when a render is superseded so a late result cannot overwrite a newer one. */
    generation: number;
    /** True once this field has rendered, so a deferred field only defers once. */
    generated: boolean;
}

interface RenderedState {
    readonly cardKey: string;
    readonly values: Record<string, string>;
    readonly diagnostics: Record<string, readonly Diagnostic[]>;
    readonly unresolved: Record<string, readonly string[]>;
    readonly pending: Record<string, true>;
    readonly deferred: Record<string, true>;
}

const emptyState = (cardKey: string): RenderedState => ({
    cardKey,
    values: {},
    diagnostics: {},
    unresolved: {},
    pending: {},
    deferred: {},
});
const emptyValues: Record<string, string> = {};
const emptyDiagnostics: Record<string, readonly Diagnostic[]> = {};
const emptyUnresolved: Record<string, readonly string[]> = {};
const emptyPending: Readonly<Record<string, true>> = {};
const emptyDeferred: Readonly<Record<string, true>> = {};

const signatureFor = (source: string, context: ExprContext, dependencies: readonly string[]): string =>
    JSON.stringify([source, dependencies.map((dependency) => context[dependency as ContextValueName])]);

export function useRenderedCustomFields({
    templates,
    context,
    cardKey,
    deferEffectful,
}: Options): RenderedCustomFields {
    const bookkeeping = useRef<Record<string, FieldBookkeeping>>({});
    const cache = useRef(new TemplateRenderCache());
    const regenerateRequests = useRef(new Set<string>());
    const [regeneration, setRegeneration] = useState<number>(0);
    const [state, setState] = useState<RenderedState>(() => emptyState(cardKey));
    const currentCardKey = useRef(cardKey);

    useEffect(() => {
        const fields = bookkeeping.current;
        const reset = currentCardKey.current !== cardKey;

        if (reset) {
            currentCardKey.current = cardKey;

            for (const name of Object.keys(fields)) {
                if (fields[name].timer !== undefined) clearTimeout(fields[name].timer);
                ++fields[name].generation;
                delete fields[name];
            }

            cache.current.clear();
        }

        const templated: [string, string][] = [];

        for (const [name, source] of Object.entries(templates)) {
            if (source !== undefined) templated.push([name, source]);
        }

        const templatedNames = new Set(templated.map(([name]) => name));

        for (const name of Object.keys(fields)) {
            if (templatedNames.has(name)) continue;
            if (fields[name].timer !== undefined) clearTimeout(fields[name].timer);
            ++fields[name].generation;
            delete fields[name];
        }

        setState((previous) => {
            const kept = previous.cardKey === cardKey ? previous : emptyState(cardKey);
            const staleNames = Object.keys(kept.values).filter((name) => !templatedNames.has(name));

            if (staleNames.length === 0) return kept;

            const next: {
                cardKey: string;
                values: Record<string, string>;
                diagnostics: Record<string, readonly Diagnostic[]>;
                unresolved: Record<string, readonly string[]>;
                pending: Record<string, true>;
                deferred: Record<string, true>;
            } = {
                cardKey,
                values: { ...kept.values },
                diagnostics: { ...kept.diagnostics },
                unresolved: { ...kept.unresolved },
                pending: { ...kept.pending },
                deferred: { ...kept.deferred },
            };

            for (const name of staleNames) {
                delete next.values[name];
                delete next.diagnostics[name];
                delete next.unresolved[name];
                delete next.pending[name];
                delete next.deferred[name];
            }

            return next;
        });

        const markDeferred = (name: string) => {
            setState((previous) => {
                if (previous.deferred[name] === true) return previous;

                return { ...previous, deferred: { ...previous.deferred, [name]: true } };
            });
        };

        const commit = (name: string, field: FieldBookkeeping, generation: number, result: RenderResult) => {
            if (field.generation !== generation) return;

            field.activeSignature = undefined;
            setState((previous) => {
                const pending = { ...previous.pending };
                delete pending[name];
                const deferred = { ...previous.deferred };
                delete deferred[name];

                return {
                    cardKey,
                    values: { ...previous.values, [name]: result.value },
                    diagnostics: { ...previous.diagnostics, [name]: result.diagnostics },
                    unresolved: { ...previous.unresolved, [name]: result.unresolved },
                    pending,
                    deferred,
                };
            });
        };

        const clearUnresolved = (name: string) => {
            setState((previous) => {
                if (previous.unresolved[name] === undefined) return previous;

                const unresolved = { ...previous.unresolved };
                delete unresolved[name];
                return { ...previous, unresolved };
            });
        };

        const cancel = (name: string, field: FieldBookkeeping) => {
            if (field.timer !== undefined) clearTimeout(field.timer);

            field.timer = undefined;
            field.activeSignature = undefined;
            ++field.generation;

            setState((previous) => {
                if (previous.pending[name] === undefined) return previous;

                const pending = { ...previous.pending };
                delete pending[name];
                return { ...previous, pending };
            });
        };

        const startRender = (
            name: string,
            source: string,
            template: CompiledTemplate,
            signature: string,
            field: FieldBookkeeping
        ) => {
            const generation = ++field.generation;

            field.timer = undefined;
            field.activeSignature = signature;
            field.generated = true;
            clearUnresolved(name);

            const cached = cache.current.get(source, context, template.dependencies);

            if (cached !== undefined) {
                field.renderedSignature = signature;
                commit(name, field, generation, cached);
                return;
            }

            setState((previous) =>
                previous.pending[name] ? previous : { ...previous, pending: { ...previous.pending, [name]: true } }
            );

            void template.render(context).then((result) => {
                if (field.generation !== generation) return;
                cache.current.set(source, context, template.dependencies, result);
                field.renderedSignature = signature;
                commit(name, field, generation, result);
            });
        };

        for (const [name, source] of templated) {
            const field = (fields[name] ??= {
                renderedSignature: undefined,
                activeSignature: undefined,
                timer: undefined,
                generation: 0,
                generated: false,
            });
            const regenerate = regenerateRequests.current.delete(name);

            if (regenerate) {
                cancel(name, field);
                field.renderedSignature = undefined;
                cache.current.evict(source);
            }

            const compiled = compileTemplate(source);

            if (!compiled.ok) {
                const signature = signatureFor(source, context, []);

                if (!regenerate && field.renderedSignature === signature) continue;

                if (field.timer !== undefined) clearTimeout(field.timer);

                field.timer = undefined;
                field.activeSignature = undefined;
                field.renderedSignature = signature;

                const generation = ++field.generation;
                commit(name, field, generation, {
                    value: '',
                    diagnostics: compiled.errors.map((message) => ({ message })),
                    unresolved: [],
                });
                continue;
            }

            const { template } = compiled;

            if (!regenerate && deferEffectful && template.hasEffects && !field.generated) {
                markDeferred(name);
                continue;
            }

            const signature = signatureFor(source, context, template.dependencies);

            // An in-flight render must not overwrite the value we returned to.
            if (field.renderedSignature === signature) {
                if (field.activeSignature !== undefined) cancel(name, field);
                continue;
            }

            if (field.activeSignature === signature) continue;

            cancel(name, field);

            if (!regenerate && template.debounceMs > 0) {
                field.activeSignature = signature;
                clearUnresolved(name);
                field.timer = setTimeout(
                    () => startRender(name, source, template, signature, field),
                    template.debounceMs
                );
                continue;
            }

            startRender(name, source, template, signature, field);
        }

        regenerateRequests.current.clear();
    }, [templates, context, cardKey, regeneration, deferEffectful]);

    useEffect(() => {
        const fields = bookkeeping.current;

        return () => {
            for (const name of Object.keys(fields)) {
                if (fields[name].timer !== undefined) clearTimeout(fields[name].timer);
                ++fields[name].generation;
            }
        };
    }, []);

    const regenerate = useCallback((name: string) => {
        regenerateRequests.current.add(name);
        setRegeneration((previous) => previous + 1);
    }, []);

    const isCurrentCard = state.cardKey === cardKey;
    const valuesForCard = isCurrentCard ? state.values : emptyValues;
    const diagnosticsForCard = isCurrentCard ? state.diagnostics : emptyDiagnostics;
    const unresolvedForCard = isCurrentCard ? state.unresolved : emptyUnresolved;
    const pendingForCard = isCurrentCard ? state.pending : emptyPending;
    const deferredForCard = isCurrentCard ? state.deferred : emptyDeferred;

    return useMemo(
        () => ({
            values: valuesForCard,
            diagnostics: diagnosticsForCard,
            unresolved: unresolvedForCard,
            pending: pendingForCard,
            deferred: deferredForCard,
            regenerate,
        }),
        [valuesForCard, diagnosticsForCard, unresolvedForCard, pendingForCard, deferredForCard, regenerate]
    );
}
