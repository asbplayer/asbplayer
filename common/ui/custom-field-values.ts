/**
 * Values for a field with a template come from the user's override or the latest
 * render. Manual fields keep whatever the user typed. A manual value left over
 * from before the field gained a template is dropped, so a stale edit cannot
 * shadow the render.
 */
export function resolveCustomFieldValues(
    manualValues: Readonly<Record<string, string>>,
    overrides: Readonly<Record<string, string>>,
    renderedValues: Readonly<Record<string, string>>,
    templatedFields: Readonly<Record<string, string | undefined>>
): Record<string, string> {
    const resolved: Record<string, string> = { ...manualValues };

    for (const name of Object.keys(templatedFields)) {
        resolved[name] = overrides[name] ?? renderedValues[name] ?? '';
    }

    return resolved;
}
