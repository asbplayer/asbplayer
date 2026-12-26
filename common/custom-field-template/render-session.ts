import { TemplateRenderCache } from '@project/common/custom-field-template/cache';
import type { ContextDependency, ExprContext } from '@project/common/custom-field-template/context';
import { dependencyValue } from '@project/common/custom-field-template/context';
import type { FieldMap } from '@project/common/custom-field-template/field-map';

import type { Diagnostic, RenderResult } from '@project/common/custom-field-template/render';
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
    readonly templates: FieldMap<string | undefined>;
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

/**
 * Scheduling state for one field. Owns the timer and the generation counter so
 * a superseded render cannot overwrite a newer one.
 */
class FieldRenderState {
    /** Signature of the result currently shown. A matching signature needs no render. */
    renderedSignature: string | undefined;
    /** Signature of the render that is already scheduled or in flight. */
    inFlightSignature: string | undefined;
    /** In-flight render, so callers can join it instead of starting another. */
    inFlight: Promise<RenderResult> | undefined;
    deferUntilFirstRender = true;

    private timer: ReturnType<typeof setTimeout> | undefined;
    private generation = 0;

    constructor(readonly name: string) {}

    get rendering(): boolean {
        return this.inFlight !== undefined || this.inFlightSignature !== undefined;
    }

    isRendered(signature: string): boolean {
        return this.renderedSignature === signature;
    }

    hasInFlightSignature(signature: string): boolean {
        return this.inFlightSignature === signature;
    }

    markRendered(signature: string): void {
        this.renderedSignature = signature;
    }

    resetRendered(): void {
        this.renderedSignature = undefined;
    }

    /** Also bumps the generation, so a late result cannot commit. */
    cancel(): void {
        this.clearTimer();
        this.inFlightSignature = undefined;
        this.inFlight = undefined;
        ++this.generation;
    }

    /**
     * Starts a render now or after `debounceMs`. Returns the render when started now, and undefined while scheduled.
     * Calls `onResult` only when the finished render is still current.
     */
    launch(
        signature: string,
        debounceMs: number,
        createRender: () => Promise<RenderResult>,
        onResult: (result: RenderResult) => void
    ): Promise<RenderResult> | undefined {
        this.clearTimer();
        this.inFlightSignature = signature;

        if (debounceMs > 0) {
            this.timer = setTimeout(() => {
                void this.startNow(signature, createRender, onResult);
            }, debounceMs);

            return undefined;
        }

        return this.startNow(signature, createRender, onResult);
    }

    /** Records a compile failure as the shown result. */
    failToCompile(signature: string): void {
        this.clearTimer();
        this.inFlightSignature = undefined;
        this.renderedSignature = signature;
        ++this.generation;
    }

    private startNow(
        signature: string,
        createRender: () => Promise<RenderResult>,
        onResult: (result: RenderResult) => void
    ): Promise<RenderResult> {
        const generation = ++this.generation;

        this.clearTimer();
        this.inFlightSignature = signature;
        this.deferUntilFirstRender = false;

        const render = createRender();
        this.inFlight = render;

        void render.then((result) => {
            if (this.inFlight === render) this.inFlight = undefined;
            if (this.generation !== generation) return;

            this.inFlightSignature = undefined;
            onResult(result);
        });

        return render;
    }

    private clearTimer(): void {
        if (this.timer !== undefined) clearTimeout(this.timer);

        this.timer = undefined;
    }
}

const signatureFor = (source: string, context: ExprContext, dependencies: readonly ContextDependency[]): string =>
    JSON.stringify([source, dependencies.map((dependency) => dependencyValue(context, dependency))]);

// Null-prototype records keep user-defined field names such as `constructor`,
// `toString`, and `__proto__` from colliding with inherited Object members.
const emptyRecord = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

const copyRecord = <T>(record: Readonly<Record<string, T>>): Record<string, T> =>
    Object.assign(emptyRecord<T>(), record);

const withEntry = <T>(record: Readonly<Record<string, T>>, name: string, value: T): Record<string, T> => {
    const copy = copyRecord(record);
    copy[name] = value;
    return copy;
};

const withoutEntry = <T>(record: Readonly<Record<string, T>>, name: string): Record<string, T> => {
    const copy = copyRecord(record);
    delete copy[name];
    return copy;
};

const emptySnapshot = (): CustomFieldSnapshot => ({
    values: emptyRecord(),
    diagnostics: emptyRecord(),
    unresolved: emptyRecord(),
    pending: emptyRecord(),
    deferred: emptyRecord(),
});

/** The published snapshot and its listeners. Every update replaces the snapshot object. */
class CustomFieldSnapshotStore {
    private snapshot: CustomFieldSnapshot = emptySnapshot();
    private readonly listeners = new Set<() => void>();

    getSnapshot = (): CustomFieldSnapshot => this.snapshot;

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);

        return () => {
            this.listeners.delete(listener);
        };
    };

    value(name: string): string {
        return Object.hasOwn(this.snapshot.values, name) ? (this.snapshot.values[name] ?? '') : '';
    }

    isDeferred(name: string): boolean {
        return Object.hasOwn(this.snapshot.deferred, name) && this.snapshot.deferred[name] === true;
    }

    prune(keepNames: ReadonlySet<string>): void {
        const presentNames = new Set([
            ...Object.keys(this.snapshot.values),
            ...Object.keys(this.snapshot.diagnostics),
            ...Object.keys(this.snapshot.unresolved),
            ...Object.keys(this.snapshot.pending),
            ...Object.keys(this.snapshot.deferred),
        ]);
        const staleNames = [...presentNames].filter((name) => !keepNames.has(name));

        if (staleNames.length === 0) return;

        const values = copyRecord(this.snapshot.values);
        const diagnostics = copyRecord(this.snapshot.diagnostics);
        const unresolved = copyRecord(this.snapshot.unresolved);
        const pending = copyRecord(this.snapshot.pending);
        const deferred = copyRecord(this.snapshot.deferred);

        for (const name of staleNames) {
            delete values[name];
            delete diagnostics[name];
            delete unresolved[name];
            delete pending[name];
            delete deferred[name];
        }

        this.replace({ values, diagnostics, unresolved, pending, deferred });
    }

    commitResult(name: string, result: RenderResult): void {
        this.replace({
            ...this.snapshot,
            values: withEntry(this.snapshot.values, name, result.value),
            diagnostics: withEntry(this.snapshot.diagnostics, name, result.diagnostics),
            unresolved: withEntry(this.snapshot.unresolved, name, result.unresolved),
            pending: withoutEntry(this.snapshot.pending, name),
            deferred: withoutEntry(this.snapshot.deferred, name),
        });
    }

    markDeferred(name: string): void {
        if (Object.hasOwn(this.snapshot.deferred, name) && this.snapshot.deferred[name] === true) return;

        this.replace({ ...this.snapshot, deferred: withEntry(this.snapshot.deferred, name, true) });
    }

    markPending(name: string): void {
        if (Object.hasOwn(this.snapshot.pending, name)) return;

        this.replace({ ...this.snapshot, pending: withEntry(this.snapshot.pending, name, true) });
    }

    clearPending(name: string): void {
        if (!Object.hasOwn(this.snapshot.pending, name)) return;

        this.replace({ ...this.snapshot, pending: withoutEntry(this.snapshot.pending, name) });
    }

    clearUnresolved(name: string): void {
        if (!Object.hasOwn(this.snapshot.unresolved, name)) return;

        this.replace({ ...this.snapshot, unresolved: withoutEntry(this.snapshot.unresolved, name) });
    }

    dispose(): void {
        this.listeners.clear();

        if (Object.keys(this.snapshot.pending).length > 0) {
            this.replace({ ...this.snapshot, pending: emptyRecord() });
        }
    }

    private replace(next: CustomFieldSnapshot): void {
        if (next === this.snapshot) return;

        this.snapshot = next;

        for (const listener of this.listeners) listener();
    }
}

/**
 * Renders templated fields for one mined card: debounced while typing, one
 * render per dependency change, deferrable when the template has side effects.
 * Plain object so it can outlive the dialog and be tested without React.
 */
export class CustomFieldRenderSession {
    private readonly fields = new Map<string, FieldRenderState>();
    private readonly snapshots = new CustomFieldSnapshotStore();
    private readonly cache = new TemplateRenderCache();
    private readonly compiled = new Map<string, CompileResult>();
    private readonly forceRenderRequests = new Set<string>();
    private readonly deferEffectful: boolean;
    private readonly compile: (source: string) => CompileResult;
    private inputs: CustomFieldRenderInputs | undefined;

    constructor(options: CustomFieldRenderSessionOptions = {}) {
        this.deferEffectful = options.deferEffectful === true;
        this.compile = options.compile ?? compileTemplateUncached;
    }

    getSnapshot = (): CustomFieldSnapshot => this.snapshots.getSnapshot();

    subscribe = (listener: () => void): (() => void) => this.snapshots.subscribe(listener);

    update(inputs: CustomFieldRenderInputs): void {
        this.inputs = inputs;
        this.apply();
    }

    forceRender = (name: string): void => {
        this.forceRenderRequests.add(name);
        this.apply();
    };

    /**
     * A value for the export path. Returns the shown value when current, joins an
     * in-flight render, and otherwise renders immediately rather than waiting for
     * the debounce. A deferred field renders only if the user already asked for it.
     */
    value(name: string): CustomFieldValue {
        const inputs = this.inputs;
        const shown = this.snapshots.value(name);
        const field = this.fields.get(name);
        const rendering = field !== undefined && field.rendering;
        const deferred = this.snapshots.isDeferred(name) && !rendering;

        return {
            resolve: () => (deferred ? Promise.resolve(shown) : this.renderValue(name, inputs)),
        };
    }

    /** Cancels scheduled and in-flight work. The session stays usable. */
    dispose = (): void => {
        for (const field of this.fields.values()) {
            field.cancel();
        }

        this.forceRenderRequests.clear();
        this.cache.clear();
        this.compiled.clear();
        this.snapshots.dispose();
    };

    private compiledTemplate(source: string): CompileResult {
        const cached = this.compiled.get(source);

        if (cached !== undefined) return cached;

        const result = this.compile(source);
        this.compiled.set(source, result);
        return result;
    }

    private async renderValue(name: string, inputs: CustomFieldRenderInputs | undefined): Promise<string> {
        const shown = this.snapshots.value(name);

        if (inputs === undefined) return shown;

        const source = inputs.templates.get(name);

        if (source === undefined || source.trim() === '') return shown;

        const compiled = this.compiledTemplate(source);

        if (!compiled.ok) return '';

        const { template } = compiled;
        const signature = signatureFor(source, inputs.context, template.dependencies);
        const field = this.ensureField(name);

        if (field.isRendered(signature) && field.inFlightSignature === undefined) {
            return this.snapshots.value(name);
        }

        if (field.inFlight !== undefined && field.hasInFlightSignature(signature)) {
            return (await field.inFlight).value;
        }

        this.cancelRender(field);

        const render = this.startRender(field, source, template, signature, inputs.context);

        return render === undefined ? shown : (await render).value;
    }

    private apply(): void {
        const inputs = this.inputs;

        if (inputs === undefined) return;

        const { templates, context } = inputs;

        const templated: [string, string][] = [];

        for (const [name, source] of templates.entries()) {
            if (source !== undefined) templated.push([name, source]);
        }

        const templatedNames = new Set(templated.map(([name]) => name));

        for (const [name, field] of this.fields) {
            if (templatedNames.has(name)) continue;

            field.cancel();
            this.fields.delete(name);
        }

        this.snapshots.prune(templatedNames);

        for (const [name, source] of templated) {
            const field = this.ensureField(name);
            const forceRender = this.forceRenderRequests.delete(name);

            if (forceRender) {
                this.cancelRender(field);
                field.resetRendered();
                this.cache.evict(source);
            }

            const compiled = this.compiledTemplate(source);

            if (!compiled.ok) {
                const signature = signatureFor(source, context, []);

                if (!forceRender && field.isRendered(signature)) continue;

                field.failToCompile(signature);
                this.snapshots.commitResult(name, {
                    value: '',
                    diagnostics: compiled.errors.map((message) => ({ message })),
                    unresolved: [],
                });
                continue;
            }

            const { template } = compiled;

            if (!forceRender && this.deferEffectful && template.hasEffects && field.deferUntilFirstRender) {
                this.snapshots.markDeferred(name);
                continue;
            }

            const signature = signatureFor(source, context, template.dependencies);

            // Returning to the shown value supersedes any pending render.
            if (field.isRendered(signature)) {
                if (field.inFlightSignature !== undefined) this.cancelRender(field);
                continue;
            }

            if (field.hasInFlightSignature(signature)) continue;

            this.cancelRender(field);

            void this.startRender(field, source, template, signature, context, forceRender ? 0 : template.debounceMs);
        }

        this.forceRenderRequests.clear();
    }

    private ensureField(name: string): FieldRenderState {
        const existing = this.fields.get(name);

        if (existing !== undefined) return existing;

        const field = new FieldRenderState(name);
        this.fields.set(name, field);
        return field;
    }

    private cancelRender(field: FieldRenderState): void {
        field.cancel();
        this.snapshots.clearPending(field.name);
    }

    private startRender(
        field: FieldRenderState,
        source: string,
        template: CompiledTemplate,
        signature: string,
        context: ExprContext,
        debounceMs = 0
    ): Promise<RenderResult> | undefined {
        const name = field.name;

        this.snapshots.clearUnresolved(name);

        return field.launch(
            signature,
            debounceMs,
            () => {
                const cached = this.cache.get(source, context, template.dependencies);

                if (cached !== undefined) return Promise.resolve(cached);

                this.snapshots.markPending(name);

                return template.render(context);
            },
            (result) => {
                this.cache.set(source, context, template.dependencies, result);
                field.markRendered(signature);
                this.snapshots.commitResult(name, result);
            }
        );
    }
}
