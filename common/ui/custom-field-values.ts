import { FieldMap } from '@project/common/custom-field-template/field-map';

/**
 * Resolves displayed field values. Templated fields use the user's override,
 * then the latest render, otherwise empty. Fields without a template keep their
 * manual value. Manual values left on templated fields are ignored.
 */
export function resolveCustomFieldValues(
    manualValues: FieldMap<string>,
    overrides: FieldMap<string>,
    renderedValues: FieldMap<string>,
    templatedFields: FieldMap<string>
): FieldMap<string> {
    const resolved = new Map(manualValues.entries());

    for (const name of templatedFields.keys()) {
        const override = overrides.get(name);
        const rendered = renderedValues.get(name);

        resolved.set(name, override ?? rendered ?? '');
    }

    return FieldMap.fromEntries(resolved);
}

/** Only currently templated fields can have overrides; stale entries are ignored. */
export function templatedCustomFieldOverrides(
    overrides: FieldMap<string>,
    templatedFields: FieldMap<string>
): FieldMap<string> {
    return overrides.filter((_, name) => templatedFields.has(name));
}
