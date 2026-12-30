import { describe, expect, it } from 'vitest';
import {
    FieldMap,
    renderCustomFieldTemplates,
    templatedCustomFieldSources,
    templatesMissingWordOrDefinition,
} from '@project/common/custom-field-template';
import type { FieldTemplateContext } from '@project/common/custom-field-template';
import { subtitle } from '@project/common/custom-field-template/test-context';

const emptyValues = { word: '', definition: '' };
const fieldMap = (record: Record<string, string | undefined>) => FieldMap.fromRecord<string | undefined>(record);
const fieldContext = (overrides: Partial<FieldTemplateContext> = {}): FieldTemplateContext => ({
    card: {
        subtitle: subtitle('cue', 0, 1),
        surroundingSubtitles: [],
        subtitleFileName: '',
        mediaTimestamp: 0,
    },
    text: '',
    word: '猫',
    definition: '',
    source: '',
    url: '',
    track1: '',
    track2: '',
    track3: '',
    deck: '',
    noteType: '',
    ...overrides,
});

describe('templatesMissingWordOrDefinition', () => {
    it('is false without templates', () => {
        expect(templatesMissingWordOrDefinition(fieldMap({}), emptyValues)).toBe(false);
        expect(templatesMissingWordOrDefinition(fieldMap({ Hint: '  ' }), emptyValues)).toBe(false);
    });

    it('ignores templates that do not read word or definition', () => {
        expect(templatesMissingWordOrDefinition(fieldMap({ Hint: '{{ card_sentence }}' }), emptyValues)).toBe(false);
    });

    it('is true for a missing word', () => {
        expect(templatesMissingWordOrDefinition(fieldMap({ Hint: '{{ card_word }}' }), emptyValues)).toBe(true);
        expect(
            templatesMissingWordOrDefinition(fieldMap({ Hint: '{{ trim (concat " " card_word) }}' }), emptyValues)
        ).toBe(true);
    });

    it('is true for a missing definition', () => {
        expect(templatesMissingWordOrDefinition(fieldMap({ Hint: '{{ card_definition }}' }), emptyValues)).toBe(true);
    });

    it('is false when the card supplies both values', () => {
        expect(
            templatesMissingWordOrDefinition(fieldMap({ Hint: '{{ card_word }} - {{ card_definition }}' }), {
                word: 'cat',
                definition: 'a cat',
            })
        ).toBe(false);
    });

    it('is true for a missing word even when the definition is supplied', () => {
        expect(
            templatesMissingWordOrDefinition(fieldMap({ Hint: '{{ card_word }} - {{ card_definition }}' }), {
                word: '',
                definition: 'a cat',
            })
        ).toBe(true);
    });

    it('counts values derived from the word', () => {
        expect(templatesMissingWordOrDefinition(fieldMap({ Hint: '{{ word_gloss }}' }), emptyValues)).toBe(true);
    });

    it('ignores templates that do not compile', () => {
        expect(templatesMissingWordOrDefinition(fieldMap({ Hint: '{{ nope }}' }), emptyValues)).toBe(false);
    });
});

describe('prototype-named custom fields', () => {
    it('does not treat a manual constructor field as templated', () => {
        const settings = Object.fromEntries([
            ['constructor', { order: 0, display: true }],
            ['__proto__', { order: 1, display: true, template: '{{ card_word }}' }],
        ]);
        const fields = Object.fromEntries([
            ['constructor', 'Word'],
            ['__proto__', 'Proto'],
        ]);

        const sources = templatedCustomFieldSources(settings, fields);

        expect(sources.has('constructor')).toBe(false);
        expect(sources.get('constructor')).toBeUndefined();
        expect(sources.has('__proto__')).toBe(true);
        expect(sources.get('__proto__')).toBe('{{ card_word }}');
    });

    it('omits templates for fields that no longer exist', () => {
        const settings = Object.fromEntries([
            ['Hint', { order: 0, display: true, template: '{{ card_word }}' }],
            ['Orphan', { order: 1, display: true, template: '{{ card_definition }}' }],
            ['__proto__', { order: 2, display: true, template: '{{ card_sentence }}' }],
        ]);
        const fields = Object.fromEntries([
            ['Hint', 'Hint'],
            ['__proto__', 'Proto'],
        ]);

        const sources = templatedCustomFieldSources(settings, fields);

        expect(sources.toRecord()).toEqual(
            Object.fromEntries([
                ['Hint', '{{ card_word }}'],
                ['__proto__', '{{ card_sentence }}'],
            ])
        );
        expect(sources.has('Orphan')).toBe(false);
    });

    it('keeps __proto__ and constructor output keys during direct rendering', async () => {
        const templates = Object.fromEntries([
            ['__proto__', '{{ card_word }}'],
            ['constructor', '{{ card_sentence }}'],
        ]);
        const rendered = await renderCustomFieldTemplates(fieldMap(templates), fieldContext());

        expect(rendered.has('__proto__')).toBe(true);
        expect(rendered.get('__proto__')?.value).toBe('猫');
        expect(rendered.has('constructor')).toBe(true);
        expect(rendered.get('constructor')?.value).toBe('');
        expect(Object.hasOwn(rendered.toRecord(), '__proto__')).toBe(true);
    });
});

describe('renderCustomFieldTemplates', () => {
    it('returns structured results for successful templates and omits manual fields', async () => {
        const rendered = await renderCustomFieldTemplates(
            fieldMap({
                Word: '{{ card_word }}',
                Empty: '   ',
                Manual: undefined,
                Definition: '{{ card_definition }}',
            }),
            fieldContext({ definition: 'cat' })
        );

        expect(rendered.toRecord()).toEqual({
            Word: { value: '猫', diagnostics: [], unresolved: [] },
            Definition: { value: 'cat', diagnostics: [], unresolved: [] },
        });
    });

    it('returns compile errors per field without preventing other renders', async () => {
        const rendered = await renderCustomFieldTemplates(
            fieldMap({
                Valid: '{{ card_word }}',
                Invalid: '{{ nope }}',
            }),
            fieldContext()
        );

        expect(rendered.get('Valid')).toEqual({ value: '猫', diagnostics: [], unresolved: [] });
        expect(rendered.get('Invalid')).toMatchObject({
            value: '',
            unresolved: [],
            diagnostics: [{ severity: 'error', message: 'Unknown identifier "nope"' }],
        });
    });
});
