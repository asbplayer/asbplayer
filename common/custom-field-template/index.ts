import { buildExprContext, contextValues } from '@project/common/custom-field-template/context';
import type { ContextValueRequirement, FieldTemplateContext } from '@project/common/custom-field-template/context';
import { compileTemplateUncached } from '@project/common/custom-field-template/template';
import type { CustomAnkiFieldSettings } from '@project/common/settings/settings';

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
export type { Diagnostic, RenderResult } from '@project/common/custom-field-template/evaluator';
export { TemplateRenderCache } from '@project/common/custom-field-template/cache';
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
export function templatedCustomFieldSources(settings: CustomAnkiFieldSettings): Record<string, string> {
    return Object.fromEntries(
        Object.entries(settings)
            .filter(([, field]) => field.template !== undefined && field.template.trim() !== '')
            .map(([name, field]) => [name, field.template!] as const)
    );
}

/**
 * True when a template reads `word` or `definition` (or a value derived from
 * `word`) that `values` leaves empty. Callers skip a lookup that cannot help.
 */
export function templatesMissingWordOrDefinition(
    templates: Readonly<Record<string, string | undefined>>,
    values: { readonly word: string; readonly definition: string }
): boolean {
    for (const source of Object.values(templates)) {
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
    templates: Readonly<Record<string, string | undefined>>,
    field: FieldTemplateContext
): Promise<Record<string, string>> {
    const context = buildExprContext(field);
    const rendered: Record<string, string> = {};

    await Promise.all(
        Object.entries(templates).map(async ([name, source]) => {
            if (source === undefined || source.trim() === '') return;

            const compiled = compileTemplateUncached(source);
            rendered[name] = compiled.ok ? (await compiled.template.render(context)).value : '';
        })
    );

    return rendered;
}
