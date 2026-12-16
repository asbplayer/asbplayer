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
    return Object.fromEntries([
        ...Object.entries(manualValues),
        ...Object.keys(templatedFields).map((name) => {
            const override = Object.hasOwn(overrides, name) ? overrides[name] : undefined;
            const rendered = Object.hasOwn(renderedValues, name) ? renderedValues[name] : undefined;

            return [name, override ?? rendered ?? ''] as const;
        }),
    ]);
}
