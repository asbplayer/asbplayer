import { TemplateRenderCache } from '@project/common/custom-field-template/cache';
import type { ContextDependency, ExprContext } from '@project/common/custom-field-template/context';
import { dependencyValue } from '@project/common/custom-field-template/context';
import type { Diagnostic, RenderResult } from '@project/common/custom-field-template/evaluator';
import { compileTemplateUncached } from '@project/common/custom-field-template/template';
import type { CompileResult, CompiledTemplate } from '@project/common/custom-field-template/template';

export interface CustomFieldRenderSessionOptions {
    /** Leave effectful templates unrendered until asked, e.g. when viewing history. */
    readonly deferEffectful?: boolean;
    /** Test seam; defaults to the template compiler. */
    readonly compile?: (source: string) => CompileResult;
}

export interface CustomFieldRenderInputs {
    /** Field name to template source. Fields without a source are manual and are ignored. */
    readonly templates: Readonly<Record<string, string | undefined>>;
    readonly context: ExprContext;
}

export interface CustomFieldSnapshot {
    readonly values: Record<string, string>;
    readonly diagnostics: Record<string, readonly Diagnostic[]>;
    /** Context values that were empty, so an effectful call was skipped. */
    readonly unresolved: Record<string, readonly string[]>;
    /** Per field: present while that field's render is scheduled or in flight. */
    readonly pending: Readonly<Record<string, true>>;
    /** Per field: not rendered yet because it may have side effects. */
    readonly deferred: Readonly<Record<string, true>>;
}

/** A field value the export path can materialize later, instead of blocking the dialog. */
export interface CustomFieldValue {
    /** Current value, joining or starting a render. */
    resolve(): Promise<string>;
}

/** Scheduling state for one field's render. */
interface FieldRenderState {
    readonly name: string;
    /** Signature of the result currently shown. A matching signature needs no render. */
    renderedSignature: string | undefined;
    /** Signature of the render that is already scheduled or in flight. */
    activeSignature: string | undefined;
    /** In-flight render, so callers can join it instead of starting another. */
    inFlight: Promise<RenderResult> | undefined;
    timer: ReturnType<typeof setTimeout> | undefined;
    /** Bumped when a render is superseded so a late result cannot overwrite a newer one. */
    generation: number;
    /** True once this field has rendered, so a deferred field only defers once. */
    generated: boolean;
}

const signatureFor = (source: string, context: ExprContext, dependencies: readonly ContextDependency[]): string =>
    JSON.stringify([source, dependencies.map((dependency) => dependencyValue(context, dependency))]);

const emptySnapshot = (): CustomFieldSnapshot => ({
    values: {},
    diagnostics: {},
    unresolved: {},
    pending: {},
    deferred: {},
});

/**
 * Renders templated fields for one mined card: debounced while typing, one
 * render per dependency change, deferrable when the template has side effects.
 * Plain object so it can outlive the dialog and be tested without React.
 */
export class CustomFieldRenderSession {
    private readonly fields: Record<string, FieldRenderState> = {};
    private readonly cache = new TemplateRenderCache();
    private readonly compiled = new Map<string, CompileResult>();
    private readonly regenerateRequests = new Set<string>();
    private readonly listeners = new Set<() => void>();
    private readonly deferEffectful: boolean;
    private readonly compile: (source: string) => CompileResult;
    private inputs: CustomFieldRenderInputs | undefined;
    private state: CustomFieldSnapshot;

    constructor(options: CustomFieldRenderSessionOptions = {}) {
        this.deferEffectful = options.deferEffectful === true;
        this.compile = options.compile ?? compileTemplateUncached;
        this.state = emptySnapshot();
    }

    getSnapshot = (): CustomFieldSnapshot => this.state;

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);

        return () => {
            this.listeners.delete(listener);
        };
    };

    update(inputs: CustomFieldRenderInputs): void {
        this.inputs = inputs;
        this.apply();
    }

    regenerate = (name: string): void => {
        this.regenerateRequests.add(name);
        this.apply();
    };

    /**
     * A value for the export path. Returns the shown value when current, joins an
     * in-flight render, and otherwise renders immediately rather than waiting for
     * the debounce. A deferred field renders only if the user already asked for it.
     */
    value(name: string): CustomFieldValue {
        const inputs = this.inputs;
        const shown = this.state.values[name] ?? '';
        const field = this.fields[name];
        const rendering = field !== undefined && (field.inFlight !== undefined || field.activeSignature !== undefined);
        const deferred = this.state.deferred[name] === true && !rendering;

        return {
            resolve: () => (deferred ? Promise.resolve(shown) : this.renderValue(name, inputs)),
        };
    }

    /** Cancels scheduled and in-flight work. The session stays usable. */
    dispose = (): void => {
        for (const name of Object.keys(this.fields)) {
            const field = this.fields[name];

            if (field.timer !== undefined) clearTimeout(field.timer);

            field.timer = undefined;
            field.activeSignature = undefined;
            field.inFlight = undefined;
            ++field.generation;
        }

        this.regenerateRequests.clear();
        this.listeners.clear();

        if (Object.keys(this.state.pending).length > 0) {
            this.replaceState({ ...this.state, pending: {} });
        }
    };

    private compiledTemplate(source: string): CompileResult {
        const cached = this.compiled.get(source);

        if (cached !== undefined) return cached;

        const result = this.compile(source);
        this.compiled.set(source, result);
        return result;
    }

    private async renderValue(name: string, inputs: CustomFieldRenderInputs | undefined): Promise<string> {
        const shown = this.state.values[name] ?? '';

        if (inputs === undefined) return shown;

        const source = inputs.templates[name];

        if (source === undefined || source.trim() === '') return shown;

        const compiled = this.compiledTemplate(source);

        if (!compiled.ok) return '';

        const { template } = compiled;
        const signature = signatureFor(source, inputs.context, template.dependencies);
        const field = this.ensureField(name);

        if (field.renderedSignature === signature && field.activeSignature === undefined) {
            return this.state.values[name] ?? shown;
        }

        if (field.inFlight !== undefined && field.activeSignature === signature) {
            return (await field.inFlight).value;
        }

        this.cancel(field);

        return (await this.startRender(field, source, template, signature, inputs.context)).value;
    }

    private replaceState(next: CustomFieldSnapshot): void {
        if (next === this.state) return;

        this.state = next;

        for (const listener of this.listeners) listener();
    }

    private apply(): void {
        const inputs = this.inputs;

        if (inputs === undefined) return;

        const { templates, context } = inputs;

        const templated: [string, string][] = [];

        for (const [name, source] of Object.entries(templates)) {
            if (source !== undefined) templated.push([name, source]);
        }

        const templatedNames = new Set(templated.map(([name]) => name));

        for (const name of Object.keys(this.fields)) {
            if (templatedNames.has(name)) continue;

            const field = this.fields[name];

            if (field.timer !== undefined) clearTimeout(field.timer);
            ++field.generation;
            delete this.fields[name];
        }

        this.replaceState(this.pruneState(templatedNames));

        for (const [name, source] of templated) {
            const field = this.ensureField(name);
            const regenerate = this.regenerateRequests.delete(name);

            if (regenerate) {
                this.cancel(field);
                field.renderedSignature = undefined;
                this.cache.evict(source);
            }

            const compiled = this.compiledTemplate(source);

            if (!compiled.ok) {
                const signature = signatureFor(source, context, []);

                if (!regenerate && field.renderedSignature === signature) continue;

                if (field.timer !== undefined) clearTimeout(field.timer);

                field.timer = undefined;
                field.activeSignature = undefined;
                field.renderedSignature = signature;

                const generation = ++field.generation;
                this.commit(field, generation, {
                    value: '',
                    diagnostics: compiled.errors.map((message) => ({ message })),
                    unresolved: [],
                });
                continue;
            }

            const { template } = compiled;

            if (!regenerate && this.deferEffectful && template.hasEffects && !field.generated) {
                this.markDeferred(name);
                continue;
            }

            const signature = signatureFor(source, context, template.dependencies);

            // Returning to the shown value supersedes any pending render.
            if (field.renderedSignature === signature) {
                if (field.activeSignature !== undefined) this.cancel(field);
                continue;
            }

            if (field.activeSignature === signature) continue;

            this.cancel(field);

            if (!regenerate && template.debounceMs > 0) {
                field.activeSignature = signature;
                this.clearUnresolved(name);
                field.timer = setTimeout(
                    () => void this.startRender(field, source, template, signature, context),
                    template.debounceMs
                );
                continue;
            }

            void this.startRender(field, source, template, signature, context);
        }

        this.regenerateRequests.clear();
    }

    private pruneState(templatedNames: ReadonlySet<string>): CustomFieldSnapshot {
        const presentNames = new Set([
            ...Object.keys(this.state.values),
            ...Object.keys(this.state.diagnostics),
            ...Object.keys(this.state.unresolved),
            ...Object.keys(this.state.pending),
            ...Object.keys(this.state.deferred),
        ]);
        const staleNames = [...presentNames].filter((name) => !templatedNames.has(name));

        if (staleNames.length === 0) return this.state;

        const values = { ...this.state.values };
        const diagnostics = { ...this.state.diagnostics };
        const unresolved = { ...this.state.unresolved };
        const pending: Record<string, true> = { ...this.state.pending };
        const deferred: Record<string, true> = { ...this.state.deferred };

        for (const name of staleNames) {
            delete values[name];
            delete diagnostics[name];
            delete unresolved[name];
            delete pending[name];
            delete deferred[name];
        }

        return { values, diagnostics, unresolved, pending, deferred };
    }

    private markDeferred(name: string): void {
        if (this.state.deferred[name] === true) return;

        this.replaceState({ ...this.state, deferred: { ...this.state.deferred, [name]: true } });
    }

    private commit(field: FieldRenderState, generation: number, result: RenderResult): void {
        if (field.generation !== generation) return;

        field.activeSignature = undefined;

        const name = field.name;
        const pending = { ...this.state.pending };
        delete pending[name];
        const deferred = { ...this.state.deferred };
        delete deferred[name];

        this.replaceState({
            ...this.state,
            values: { ...this.state.values, [name]: result.value },
            diagnostics: { ...this.state.diagnostics, [name]: result.diagnostics },
            unresolved: { ...this.state.unresolved, [name]: result.unresolved },
            pending,
            deferred,
        });
    }

    private clearUnresolved(name: string): void {
        if (this.state.unresolved[name] === undefined) return;

        const unresolved = { ...this.state.unresolved };
        delete unresolved[name];
        this.replaceState({ ...this.state, unresolved });
    }

    private ensureField(name: string): FieldRenderState {
        return (this.fields[name] ??= {
            name,
            renderedSignature: undefined,
            activeSignature: undefined,
            inFlight: undefined,
            timer: undefined,
            generation: 0,
            generated: false,
        });
    }

    private cancel(field: FieldRenderState): void {
        if (field.timer !== undefined) clearTimeout(field.timer);

        field.timer = undefined;
        field.activeSignature = undefined;
        field.inFlight = undefined;
        ++field.generation;

        if (this.state.pending[field.name] === undefined) return;

        const pending = { ...this.state.pending };
        delete pending[field.name];
        this.replaceState({ ...this.state, pending });
    }

    private startRender(
        field: FieldRenderState,
        source: string,
        template: CompiledTemplate,
        signature: string,
        context: ExprContext
    ): Promise<RenderResult> {
        const generation = ++field.generation;
        const name = field.name;

        field.timer = undefined;
        field.activeSignature = signature;
        field.generated = true;
        this.clearUnresolved(name);

        const cached = this.cache.get(source, context, template.dependencies);

        if (cached !== undefined) {
            field.renderedSignature = signature;
            this.commit(field, generation, cached);
            return Promise.resolve(cached);
        }

        if (this.state.pending[name] === undefined) {
            this.replaceState({ ...this.state, pending: { ...this.state.pending, [name]: true } });
        }

        const render = template.render(context);
        field.inFlight = render;

        void render.then((result) => {
            if (field.inFlight === render) field.inFlight = undefined;
            if (field.generation !== generation) return;

            this.cache.set(source, context, template.dependencies, result);
            field.renderedSignature = signature;
            this.commit(field, generation, result);
        });

        return render;
    }
}
