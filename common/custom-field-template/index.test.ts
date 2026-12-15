import { describe, expect, it } from 'vitest';
import { templatesMissingWordOrDefinition } from '@project/common/custom-field-template';

const emptyValues = { word: '', definition: '' };

describe('templatesMissingWordOrDefinition', () => {
    it('is false without templates', () => {
        expect(templatesMissingWordOrDefinition({}, emptyValues)).toBe(false);
        expect(templatesMissingWordOrDefinition({ Hint: '  ' }, emptyValues)).toBe(false);
    });

    it('ignores templates that do not read word or definition', () => {
        expect(templatesMissingWordOrDefinition({ Hint: '{{ sentence }}' }, emptyValues)).toBe(false);
    });

    it('is true for a missing word', () => {
        expect(templatesMissingWordOrDefinition({ Hint: '{{ word }}' }, emptyValues)).toBe(true);
        expect(templatesMissingWordOrDefinition({ Hint: '{{ trim("{{ word }}") }}' }, emptyValues)).toBe(true);
    });

    it('is true for a missing definition', () => {
        expect(templatesMissingWordOrDefinition({ Hint: '{{ definition }}' }, emptyValues)).toBe(true);
    });

    it('is false when the card supplies both values', () => {
        expect(
            templatesMissingWordOrDefinition(
                { Hint: '{{ word }} - {{ definition }}' },
                { word: 'cat', definition: 'a cat' }
            )
        ).toBe(false);
    });

    it('is true for a missing word even when the definition is supplied', () => {
        expect(
            templatesMissingWordOrDefinition(
                { Hint: '{{ word }} - {{ definition }}' },
                { word: '', definition: 'a cat' }
            )
        ).toBe(true);
    });

    it('counts values derived from the word', () => {
        expect(templatesMissingWordOrDefinition({ Hint: '{{ word_gloss }}' }, emptyValues)).toBe(true);
    });

    it('ignores templates that do not compile', () => {
        expect(templatesMissingWordOrDefinition({ Hint: '{{ nope }}' }, emptyValues)).toBe(false);
    });
});
