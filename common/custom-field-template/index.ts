import { buildExprContext, contextValues } from '@project/common/custom-field-template/context';
import type { ContextValueRequirement, FieldTemplateContext } from '@project/common/custom-field-template/context';
import { FieldMap } from '@project/common/custom-field-template/field-map';
import { compileTemplateUncached } from '@project/common/custom-field-template/template';
import type { AnkiSettings } from '@project/common/settings/settings';

export type {
    ContextDependency,
    ContextValueName,
    ContextValueRequirement,
    ExprContext,
    FieldTemplateContext,
    SurroundingSubtitles,
} from '@project/common/custom-field-template/context';
export { buildExprContext, contextValues } from '@project/common/custom-field-template/context';
export type {
    CaretContext,
    CompletionKind,
    Insertion,
    TemplateCompletion,
} from '@project/common/custom-field-template/completions';
export {
    caretContext,
    filterCompletions,
    insertCompletion,
    templateCompletions,
} from '@project/common/custom-field-template/completions';
export type { Diagnostic, RenderResult } from '@project/common/custom-field-template/render';
export { TemplateRenderCache } from '@project/common/custom-field-template/cache';
export { FieldMap } from '@project/common/custom-field-template/field-map';
export { compileTemplateUncached as compileTemplate } from '@project/common/custom-field-template/template';
export type { CompileResult, CompiledTemplate } from '@project/common/custom-field-template/template';
export { CustomFieldRenderSession } from '@project/common/custom-field-template/render-session';
export type {
    CustomFieldRenderInputs,
    CustomFieldRenderSessionOptions,
    CustomFieldSnapshot,
    CustomFieldValue,
} from '@project/common/custom-field-template/render-session';

/**
 * Non-empty template sources by custom field name. A field with no template, or
 * with a whitespace-only one, is manual.
 */
export function templatedCustomFieldSources(
    customAnkiFieldSettings: AnkiSettings['customAnkiFieldSettings'],
    customAnkiFields: AnkiSettings['customAnkiFields']
): FieldMap<string> {
    const sources: [string, string][] = [];

    for (const [name, field] of Object.entries(customAnkiFieldSettings)) {
        if (!Object.hasOwn(customAnkiFields, name)) continue;
        if (field.template !== undefined && field.template.trim() !== '') sources.push([name, field.template]);
    }

    return FieldMap.fromEntries(sources);
}

/**
 * True when a template reads `word` or `definition` (or a value derived from
 * `word`) that `values` leaves empty. Callers skip a lookup that cannot help.
 */
export function templatesMissingWordOrDefinition(
    templates: FieldMap<string | undefined>,
    values: { readonly word: string; readonly definition: string }
): boolean {
    for (const source of templates.values()) {
        if (source === undefined || source.trim() === '') continue;

        const compiled = compileTemplateUncached(source);

        if (!compiled.ok) continue;

        for (const dependency of compiled.template.dependencies) {
            if (dependency === 'surrounding') continue;

            const requires: readonly ContextValueRequirement[] = contextValues[dependency].requires;

            if (requires.includes('word') && values.word === '') return true;
            if (requires.includes('definition') && values.definition === '') return true;
        }
    }

    return false;
}

/**
 * Renders every non-empty template in `templates` against `field`. Used where
 * no dialog is involved, e.g. mining straight to Anki. Fields without a template
 * are omitted so the caller's manual values survive.
 */
export async function renderCustomFieldTemplates(
    templates: FieldMap<string | undefined>,
    field: FieldTemplateContext
): Promise<FieldMap<string>> {
    const context = buildExprContext(field);
    const entries = await Promise.all(
        [...templates.entries()].map(async ([name, source]): Promise<readonly [string, string] | undefined> => {
            if (source === undefined || source.trim() === '') return undefined;

            const compiled = compileTemplateUncached(source);
            return [name, compiled.ok ? (await compiled.template.render(context)).value : ''];
        })
    );

    return FieldMap.fromEntries(entries.filter((entry): entry is readonly [string, string] => entry !== undefined));
}
