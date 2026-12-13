import { compileTemplateUncached } from '@project/common/custom-field-template/template';
import type { CompileResult } from '@project/common/custom-field-template/template';
import { buildExprContext } from '@project/common/custom-field-template/context';
import type { FieldTemplateContext } from '@project/common/custom-field-template/context';
import type { CustomAnkiFieldSettings } from '@project/common/settings/settings';

export type {
    ContextValueName,
    ExprContext,
    FieldTemplateContext,
    SurroundingSubtitles,
} from '@project/common/custom-field-template/context';
export { buildExprContext, contextValueNames } from '@project/common/custom-field-template/context';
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
export type { CompileResult, CompiledTemplate } from '@project/common/custom-field-template/template';

const compiledTemplates = new Map<string, CompileResult>();

/**
 * Non-empty template sources by custom field name. A field with no template, or
 * with a whitespace-only one, is manual.
 */
export function templatedCustomFieldSources(settings: CustomAnkiFieldSettings): Record<string, string> {
    const templated: Record<string, string> = {};

    for (const [name, field] of Object.entries(settings)) {
        if (field.template !== undefined && field.template.trim() !== '') templated[name] = field.template;
    }

    return templated;
}

export function compileTemplate(source: string): CompileResult {
    const cached = compiledTemplates.get(source);

    if (cached !== undefined) return cached;

    const result = compileTemplateUncached(source);
    compiledTemplates.set(source, result);
    return result;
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

            const compiled = compileTemplate(source);
            rendered[name] = compiled.ok ? (await compiled.template.render(context)).value : '';
        })
    );

    return rendered;
}
