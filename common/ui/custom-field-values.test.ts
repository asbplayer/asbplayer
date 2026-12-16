import { expect, it } from 'vitest';
import { resolveCustomFieldValues } from '@project/common/ui/custom-field-values';

const templates = { Hint: '{{ card_word }}', Note: '{{ card_definition }}' };

it('keeps manual values for fields without a template', () => {
    expect(resolveCustomFieldValues({ Extra: 'typed' }, {}, {}, templates)).toEqual({
        Extra: 'typed',
        Hint: '',
        Note: '',
    });
});

it('prefers an override over the rendered value', () => {
    const resolved = resolveCustomFieldValues(
        {},
        { Hint: 'edited' },
        { Hint: 'rendered', Note: 'another render' },
        templates
    );

    expect(resolved).toEqual({ Hint: 'edited', Note: 'another render' });
});

it('keeps a prototype-named templated field as an own property', () => {
    const resolved = resolveCustomFieldValues(
        {},
        {},
        Object.fromEntries([['__proto__', 'rendered']]),
        Object.fromEntries([['__proto__', '{{ card_word }}']])
    );

    expect(Object.hasOwn(resolved, '__proto__')).toBe(true);
    expect(resolved['__proto__']).toBe('rendered');
    expect(Object.getPrototypeOf(resolved)).toBe(Object.prototype);
});

it('drops a manual value left over for a field that now has a template', () => {
    const resolved = resolveCustomFieldValues({ Hint: 'stale manual', Extra: 'typed' }, {}, {}, templates);

    expect(resolved.Hint).toBe('');
    expect(resolved.Extra).toBe('typed');
});
