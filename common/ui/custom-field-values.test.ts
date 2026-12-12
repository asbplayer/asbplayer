import { expect, it } from 'vitest';
import { FieldMap } from '@project/common/custom-field-template/field-map';
import { resolveCustomFieldValues, templatedCustomFieldOverrides } from '@project/common/ui/custom-field-values';

const templates = FieldMap.fromRecord({ Hint: '{{ card_word }}', Note: '{{ card_definition }}' });

it('keeps manual values for fields without a template', () => {
    expect(
        resolveCustomFieldValues(
            FieldMap.fromRecord({ Extra: 'typed' }),
            FieldMap.empty(),
            FieldMap.empty(),
            templates
        ).toRecord()
    ).toEqual({
        Extra: 'typed',
        Hint: '',
        Note: '',
    });
});

it('prefers an override over the rendered value', () => {
    const resolved = resolveCustomFieldValues(
        FieldMap.empty(),
        FieldMap.fromRecord({ Hint: 'edited' }),
        FieldMap.fromRecord({ Hint: 'rendered', Note: 'another render' }),
        templates
    );

    expect(resolved.toRecord()).toEqual({ Hint: 'edited', Note: 'another render' });
});

it('keeps a prototype-named templated field as an own entry', () => {
    const resolved = resolveCustomFieldValues(
        FieldMap.empty(),
        FieldMap.empty(),
        FieldMap.fromRecord(Object.fromEntries([['__proto__', 'rendered']])),
        FieldMap.fromRecord(Object.fromEntries([['__proto__', '{{ card_word }}']]))
    );

    expect(resolved.has('__proto__')).toBe(true);
    expect(resolved.get('__proto__')).toBe('rendered');
    expect(Object.hasOwn(resolved.toRecord(), '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(resolved.toRecord())).toBe(Object.prototype);
});

it('drops a manual value left over for a field that now has a template', () => {
    const resolved = resolveCustomFieldValues(
        FieldMap.fromRecord({ Hint: 'stale manual', Extra: 'typed' }),
        FieldMap.empty(),
        FieldMap.empty(),
        templates
    );

    expect(resolved.get('Hint')).toBe('');
    expect(resolved.get('Extra')).toBe('typed');
});

it('drops overrides for fields that are no longer templated', () => {
    expect(
        templatedCustomFieldOverrides(FieldMap.fromRecord({ Hint: 'edited', Extra: 'stale' }), templates).toRecord()
    ).toEqual({ Hint: 'edited' });
});

it('keeps prototype-named overrides only when the field is templated', () => {
    const templated = FieldMap.fromRecord(Object.fromEntries([['__proto__', '{{ card_word }}']]));
    const overrides = FieldMap.fromRecord(
        Object.fromEntries([
            ['__proto__', 'edited'],
            ['toString', 'stale'],
        ])
    );

    const active = templatedCustomFieldOverrides(overrides, templated);

    expect(active.toRecord()).toEqual(Object.fromEntries([['__proto__', 'edited']]));
    expect(active.has('toString')).toBe(false);
});
