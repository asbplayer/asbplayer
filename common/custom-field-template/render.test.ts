import { describe, expect, it, vi } from 'vitest';
import { compileTemplate } from '@project/common/custom-field-template';
import { expressionFunctions } from '@project/common/custom-field-template/functions';
import type { ExprFunction } from '@project/common/custom-field-template/functions';
import { MAX_OUTPUT_LENGTH, renderParsedTemplate } from '@project/common/custom-field-template/render';
import { parse } from '@project/common/custom-field-template/handlebars';
import { compileTemplateUncached } from '@project/common/custom-field-template/template';
import { exprContext, subtitle } from '@project/common/custom-field-template/test-context';

const values = exprContext({
    card_word: '猫',
    card_definition: 'cat',
    card_sentence: '猫が好き',
    anki_deck: 'Japanese',
    surroundingWindow: {
        subtitles: [
            subtitle('前', 0, 10),
            subtitle('今', 20, 30),
            subtitle('次', 40, 50, {
                tokenization: {
                    tokens: [{ pos: [0, 1], states: [], readings: [{ pos: [0, 1], reading: 'つぎ' }] }],
                },
            }),
        ],
        cueIndex: 1,
    },
});

const render = async (source: string, context = values) => {
    const compiled = compileTemplate(source);

    if (!compiled.ok) throw new Error(`Expected ${source} to compile: ${compiled.errors.join('; ')}`);

    return compiled.template.render(context);
};

const renderValue = async (source: string, context = values) => (await render(source, context)).value;

describe('expression rendering', () => {
    it.each([
        ['plain text', 'plain text', 'plain text'],
        ['reference', '{{ card_word }}', '猫'],
        ['adjacent references', '{{ card_word }}{{ card_definition }}', '猫cat'],
        ['trim', '{{ trim "  spaced  " }}', 'spaced'],
        ['strip_html', '{{ strip_html "<b>bold</b> text" }}', 'bold text'],
        ['strip_html keeps plain comparisons', '{{ strip_html "a < b > c" }}', 'a < b > c'],
        ['strip_html removes comments', '{{ strip_html "a<!-- note -->b" }}', 'ab'],
        ['lower', '{{ lower "ABC猫" }}', 'abc猫'],
        ['replace', '{{ replace card_word "猫" "犬" }}', '犬'],
        ['replace with empty needle leaves the value alone', '{{ replace card_word "" "犬" }}', '猫'],
        ['replace keeps dollar sequences in the replacement', '{{ replace "a-b" "-" "$&" }}', 'a$&b'],
        ['replace inserts a newline escape', '{{ replace "a（b" "（" "\\n（" }}', 'a\n（b'],
        ['string escapes', '{{ concat "a\\tb\\rc\\"d\\\\e" }}', 'a\tb\rc"d\\e'],
        ['escaped backslash before n is literal', '{{ concat "\\\\n" }}', '\\n'],
        ['single-quoted string escapes', "{{ concat 'a\\'b\\nc' }}", "a'b\nc"],
        ['empty on empty string', '{{ empty "" }}', 'true'],
        ['zero is not empty', '{{ empty "0" }}', 'false'],
        ['zero is truthy', '{{#if "0"}}yes{{/if}}', 'yes'],
        ['the false literal is empty', '{{ empty false }}', 'true'],
        ['the true literal is truthy', '{{#if true}}yes{{/if}}', 'yes'],
        ['empty on text', '{{ empty card_word }}', 'false'],
        ['the false text is not empty', '{{ empty "false" }}', 'false'],
        ['the false text is truthy', '{{#if "false"}}yes{{/if}}', 'yes'],
        ['the false literal is falsey', '{{#if false}}yes{{else}}no{{/if}}', 'no'],
        ['eq matching', '{{ eq card_word "猫" }}', 'true'],
        ['eq distinguishes boolean from text', '{{ eq true "true" }}', 'false'],
        ['eq normalizes numbers to text', '{{ eq 0 "0" }}', 'true'],
        ['ne', '{{ ne card_word "犬" }}', 'true'],
        ['not', '{{ not (empty card_word) }}', 'true'],
        ['eq in if', '{{#if (eq card_word "猫")}}yes{{/if}}', 'yes'],
        ['ne in if', '{{#if (ne card_word "犬")}}yes{{/if}}', 'yes'],
        ['not in if', '{{#if (not (empty card_word))}}yes{{/if}}', 'yes'],
        ['and in if', '{{#if (and card_word card_definition)}}yes{{/if}}', 'yes'],
        ['or in if', '{{#if (or (empty card_word) card_definition)}}yes{{/if}}', 'yes'],
        ['block taken branch', '{{#if (empty card_definition)}}none{{else}}{{ card_definition }}{{/if}}', 'cat'],
        ['block present branch', '{{#if card_definition}}{{ card_word }}{{/if}}', '猫'],
        ['block with a false condition renders nothing', '{{#if (empty card_word)}}none{{/if}}', ''],
        ['conditional separator', '{{ card_word }}{{#if card_definition}} — {{/if}}{{ card_definition }}', '猫 — cat'],
        ['surrounding subtitle by offset', '{{ surrounding_subtitle 1 }}', '次'],
        ['surrounding subtitle by negative offset', '{{ surrounding_subtitle -1 }}', '前'],
        ['surrounding subtitle at the current cue', '{{ surrounding_subtitle 0 }}', '今'],
        [
            'surrounding subtitle furigana by index',
            '{{ surrounding_subtitle_furigana 1 }}',
            '<ruby>次<rt>つぎ</rt></ruby>',
        ],
        ['surrounding subtitle out of range', '{{ surrounding_subtitle 9 }}', ''],
        ['surrounding subtitle with a non-numeric index', '{{ surrounding_subtitle "x" }}', ''],
        ['nested blocks', '{{#if card_word}}{{#if card_definition}}{{ card_word }}{{/if}}{{/if}}', '猫'],
        [
            'else if chain',
            '{{#if (empty card_word)}}none{{else if (empty card_definition)}}no-def{{else}}both{{/if}}',
            'both',
        ],
        ['else if taken', '{{#if (empty card_word)}}none{{else if card_definition}}def{{else}}other{{/if}}', 'def'],
        ['else if as first branch', '{{#if (empty card_word)}}none{{else if card_word}}word{{/if}}', 'word'],
        ['block function', '{{#trim}}  {{ card_word }}  {{/trim}}', '猫'],
        ['block function on its own lines', '{{#trim}}\n{{ card_word }}\n{{/trim}}', '猫'],
        ['block function with nested if', '{{#lower}}{{#if card_word}}ABC{{/if}}{{/lower}}', 'abc'],
        ['block function inside if', '{{#if card_word}}{{#lower}}ABC{{/lower}}{{/if}}', 'abc'],
        [
            'block inside a string literal is text',
            '{{ trim "a{{#if card_word}}b{{/if}}c" }}',
            'a{{#if card_word}}b{{/if}}c',
        ],
        ['string literals do not interpolate', '{{ trim "with {{card_word}}." }}', 'with {{card_word}}.'],
        [
            'string literals passed as arguments do not interpolate',
            '{{ lower "{{card_definition}}!" }}',
            '{{card_definition}}!',
        ],
        ['format', '{{ format "%s-%s-%%" card_word "x" }}', '猫-x-%'],
        ['format with no placeholders', '{{ format "hello" }}', 'hello'],
        ['format with nested subexpression', '{{ format "[%s]" (lower "ABC") }}', '[abc]'],
        ['concat', '{{ concat "with " card_word "." }}', 'with 猫.'],
        ['concat with zero arguments', '{{ concat }}', ''],
        ['concat normalizes numbers and booleans', '{{ concat 1 true "x" }}', '1truex'],
        ['nested helper calls', '{{ trim (lower (replace card_word "猫" " CAT ")) }}', 'cat'],
    ])('%s', async (_name: string, source: string, expected: string) => {
        expect(await renderValue(source)).toBe(expected);
    });

    it('normalizes number literal arguments before calling a helper', async () => {
        expect(await renderValue('{{ eq card_word 0 }}', exprContext({ card_word: '0' }))).toBe('true');
    });

    it('keeps substituted values untrimmed', async () => {
        expect(await renderValue('[{{ lower "  X  " }}]')).toBe('[  x  ]');
    });

    it('does not evaluate the untaken else branch', async () => {
        const spy = vi.spyOn(expressionFunctions.replace, 'call');

        try {
            expect(await renderValue('{{#if card_word}}{{ card_word }}{{else}}{{ replace "a" "a" "b" }}{{/if}}')).toBe(
                '猫'
            );
            expect(spy).not.toHaveBeenCalled();
        } finally {
            spy.mockRestore();
        }
    });

    it('does not evaluate the untaken then branch', async () => {
        const spy = vi.spyOn(expressionFunctions.replace, 'call');

        try {
            expect(
                await renderValue('{{#if (empty card_word)}}{{ replace "a" "a" "b" }}{{else}}{{ card_word }}{{/if}}')
            ).toBe('猫');
            expect(spy).not.toHaveBeenCalled();
        } finally {
            spy.mockRestore();
        }
    });

    it('evaluates the taken else branch', async () => {
        const spy = vi.spyOn(expressionFunctions.replace, 'call');

        try {
            expect(
                await renderValue('{{#if (empty card_word)}}{{ card_word }}{{else}}{{ replace "a" "a" "b" }}{{/if}}')
            ).toBe('b');
            expect(spy).toHaveBeenCalledTimes(1);
        } finally {
            spy.mockRestore();
        }
    });

    it('evaluates and/or arguments eagerly', async () => {
        const spy = vi.spyOn(expressionFunctions.replace, 'call');

        try {
            expect(await renderValue('{{#if (and false (replace "a" "a" "b"))}}yes{{/if}}')).toBe('');
            expect(spy).toHaveBeenCalledTimes(1);
        } finally {
            spy.mockRestore();
        }
    });

    it('reports a throwing helper as a diagnostic and keeps rendering', async () => {
        const original = expressionFunctions.replace.call;

        try {
            (expressionFunctions.replace as { call: typeof original }).call = () => {
                throw new Error('boom');
            };

            const result = await render('{{ replace "a" "a" "b" }}{{ card_word }}');

            expect(result.value).toBe('猫');
            expect(result.diagnostics).toEqual([{ severity: 'error', message: 'Function "replace" failed: boom' }]);
        } finally {
            (expressionFunctions.replace as { call: typeof original }).call = original;
        }
    });
});

describe('output limit', () => {
    it('reports a diagnostic when a helper result exceeds the cap', async () => {
        const huge: ExprFunction = {
            minArgs: 0,
            maxArgs: 0,
            call: () => 'x'.repeat(MAX_OUTPUT_LENGTH + 1),
        };
        const compiled = compileTemplateUncached('{{huge}}', { ...expressionFunctions, huge });

        if (!compiled.ok) throw new Error(compiled.errors.join('; '));

        const result = await compiled.template.render(exprContext());

        expect(result.value).toBe('');
        expect(result.diagnostics).toEqual([
            { severity: 'error', message: `Rendered output exceeds ${MAX_OUTPUT_LENGTH} characters` },
        ]);
    });

    it('caps accumulated output across statements', async () => {
        const half: ExprFunction = {
            minArgs: 0,
            maxArgs: 0,
            call: () => 'x'.repeat(600_000),
        };
        const compiled = compileTemplateUncached('{{half}}{{half}}', { ...expressionFunctions, half });

        if (!compiled.ok) throw new Error(compiled.errors.join('; '));

        const result = await compiled.template.render(exprContext());

        expect(result.value).toBe('');
        expect(result.diagnostics).toEqual([
            { severity: 'error', message: `Rendered output exceeds ${MAX_OUTPUT_LENGTH} characters` },
        ]);
    });

    it('stops nested replace amplification before it grows unbounded', async () => {
        let expression = 'concat "a"';
        for (let level = 0; level < 21; ++level) expression = `replace (${expression}) "a" "aa"`;
        const result = await render(`{{ ${expression} }}`);

        expect(result.value).toBe('');
        expect(result.diagnostics).toEqual([
            { severity: 'error', message: `Rendered output exceeds ${MAX_OUTPUT_LENGTH} characters` },
        ]);
    });
});

describe('render warnings', () => {
    it('warns when a surrounding subtitle offset is invalid or out of range', async () => {
        const context = exprContext({
            surroundingWindow: { subtitles: [subtitle('only', 0, 10)], cueIndex: 0 },
        });

        const outOfRange = await render('{{ surrounding_subtitle 5 }}', context);
        expect(outOfRange.value).toBe('');
        expect(outOfRange.diagnostics).toEqual([
            { severity: 'warning', message: 'Surrounding subtitle offset 5 is out of range' },
        ]);

        const nonNumeric = await render('{{ surrounding_subtitle "x" }}', context);
        expect(nonNumeric.value).toBe('');
        expect(nonNumeric.diagnostics).toEqual([
            { severity: 'warning', message: 'Surrounding subtitle offset must be an integer' },
        ]);
    });

    it('warns when annotation-backed values or helpers are used without annotations', async () => {
        const context = exprContext({
            annotationsAvailable: false,
            word_reading: '',
            subtitle_furigana: '',
            surroundingWindow: { subtitles: [subtitle('next', 0, 10)], cueIndex: 0 },
        });

        const result = await render(
            '{{ word_reading }} {{ subtitle_furigana }} {{ surrounding_subtitle_furigana 0 }}',
            context
        );

        expect(result.value).toBe('');
        expect(result.diagnostics).toEqual([
            {
                severity: 'warning',
                message: 'Annotations are unavailable for "word_reading"',
                locKey: 'customField.requiresAnnotationsSettings',
                subject: 'word_reading',
            },
            {
                severity: 'warning',
                message: 'Annotations are unavailable for "subtitle_furigana"',
                locKey: 'customField.requiresAnnotationsSettings',
                subject: 'subtitle_furigana',
            },
            {
                severity: 'warning',
                message: 'Annotations are unavailable for "surrounding_subtitle_furigana 0"',
                locKey: 'customField.requiresAnnotationsSettings',
                subject: 'surrounding_subtitle_furigana 0',
            },
        ]);
    });

    it('does not warn for surrounding furigana when the target cue has tokenization', async () => {
        const context = exprContext({
            annotationsAvailable: false,
            surroundingWindow: {
                subtitles: [
                    subtitle('next', 0, 10, {
                        tokenization: {
                            tokens: [{ pos: [0, 1], states: [], readings: [{ pos: [0, 1], reading: 'つぎ' }] }],
                        },
                    }),
                ],
                cueIndex: 0,
            },
        });

        const result = await render('{{ surrounding_subtitle_furigana 0 }}', context);

        expect(result.value).toBe('<ruby>n<rt>つぎ</rt></ruby>ext');
        expect(result.diagnostics).toEqual([]);
    });

    it('warns for any function that requires annotations', async () => {
        const annotated: ExprFunction = {
            minArgs: 0,
            maxArgs: 0,
            requiresAnnotations: true,
            call: () => '',
        };
        const compiled = compileTemplateUncached('{{ annotated }}', { ...expressionFunctions, annotated });

        if (!compiled.ok) throw new Error(compiled.errors.join('; '));

        const result = await compiled.template.render(exprContext({ annotationsAvailable: false }));

        expect(result.value).toBe('');
        expect(result.diagnostics).toEqual([
            {
                severity: 'warning',
                message: 'Annotations are unavailable for "annotated"',
                locKey: 'customField.requiresAnnotationsSettings',
                subject: 'annotated',
            },
        ]);
    });

    it('preserves the original template expression as the warning subject', async () => {
        const context = exprContext({
            annotationsAvailable: false,
            surroundingWindow: {
                subtitles: [subtitle('now', 0, 10), subtitle('next', 20, 30)],
                cueIndex: 0,
            },
        });
        const source = '{{\n  surrounding_subtitle_furigana   "1"\n}}';

        const result = await render(source, context);

        expect(result.diagnostics).toEqual([
            {
                severity: 'warning',
                message: 'Annotations are unavailable for "surrounding_subtitle_furigana   "1""',
                locKey: 'customField.requiresAnnotationsSettings',
                subject: 'surrounding_subtitle_furigana   "1"',
            },
        ]);
    });

    it('preserves the original text of nested subexpressions', async () => {
        const context = exprContext({
            annotationsAvailable: false,
            surroundingWindow: {
                subtitles: [subtitle('now', 0, 10), subtitle('next', 20, 30)],
                cueIndex: 0,
            },
        });

        const result = await render('{{ format "%s" (surrounding_subtitle_furigana "1") }}', context);

        expect(result.diagnostics).toEqual([
            {
                severity: 'warning',
                message: 'Annotations are unavailable for "surrounding_subtitle_furigana "1""',
                locKey: 'customField.requiresAnnotationsSettings',
                subject: 'surrounding_subtitle_furigana "1"',
            },
        ]);
    });

    it('falls back to a reconstructed subject without template source', async () => {
        const annotated: ExprFunction = {
            minArgs: 1,
            maxArgs: 1,
            requiresAnnotations: true,
            call: () => '',
        };
        const result = await renderParsedTemplate(
            parse('{{ annotated "a b" }}'),
            exprContext({ annotationsAvailable: false }),
            { ...expressionFunctions, annotated }
        );

        expect(result.diagnostics).toEqual([
            {
                severity: 'warning',
                message: 'Annotations are unavailable for "annotated("a b")"',
                locKey: 'customField.requiresAnnotationsSettings',
                subject: 'annotated("a b")',
            },
        ]);
    });
});
