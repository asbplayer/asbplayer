import { describe, expect, it } from 'vitest';
import { cardTextFieldValuesFromAnkiFields } from '@project/common/external-commands/util';

const settings = (overrides: Partial<Parameters<typeof cardTextFieldValuesFromAnkiFields>[0]> = {}) => ({
    wordField: 'Word',
    definitionField: 'Definition',
    sentenceField: 'Sentence',
    customAnkiFields: {
        Hint: 'Hint',
        Extra: 'Extra',
    },
    customAnkiFieldSettings: {
        Hint: { order: 0, display: true, template: '{{ card_word }}' },
        Extra: { order: 1, display: true },
    },
    ...overrides,
});

describe('cardTextFieldValuesFromAnkiFields', () => {
    it('maps built-in and manual custom fields', () => {
        expect(
            cardTextFieldValuesFromAnkiFields(settings(), {
                Word: 'ねこ',
                Definition: 'cat',
                Sentence: '猫がいる',
                Extra: 'note',
            })
        ).toEqual({
            word: 'ねこ',
            definition: 'cat',
            text: '猫がいる',
            customFieldValues: { Extra: 'note' },
        });
    });

    it('maps values for templated custom fields to overrides', () => {
        expect(
            cardTextFieldValuesFromAnkiFields(settings(), {
                Word: 'ねこ',
                Hint: 'supplied hint',
                Extra: 'note',
            })
        ).toEqual({
            word: 'ねこ',
            definition: undefined,
            text: undefined,
            customFieldValues: { Extra: 'note' },
            customFieldOverrides: { Hint: 'supplied hint' },
        });
    });

    it('keeps prototype-named fields and values as own properties', () => {
        const result = cardTextFieldValuesFromAnkiFields(
            settings({
                customAnkiFields: Object.fromEntries([
                    ['__proto__', 'ProtoField'],
                    ['Hint', 'Hint'],
                ]),
                customAnkiFieldSettings: Object.fromEntries([
                    ['__proto__', { order: 0, display: true, template: '{{ card_word }}' }],
                ]),
            }),
            Object.fromEntries([
                ['ProtoField', 'value'],
                ['Hint', 'manual hint'],
            ])
        );

        expect(Object.hasOwn(result.customFieldValues!, 'Hint')).toBe(true);
        expect(result.customFieldValues?.['Hint']).toBe('manual hint');
        expect(Object.hasOwn(result.customFieldOverrides!, '__proto__')).toBe(true);
        expect(result.customFieldOverrides?.['__proto__']).toBe('value');
    });
});
