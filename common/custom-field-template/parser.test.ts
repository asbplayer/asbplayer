import { describe, expect, it, vi } from 'vitest';
import { compileTemplate } from '@project/common/custom-field-template';
import { expressionFunctions } from '@project/common/custom-field-template/functions';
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

const render = async (source: string) => {
    const compiled = compileTemplate(source);

    if (!compiled.ok) throw new Error(`Expected ${source} to compile: ${compiled.errors.join('; ')}`);

    return compiled.template.render(values);
};

const renderValue = async (source: string) => (await render(source)).value;

const invalidSources: readonly (readonly [string, RegExp])[] = [
    ['{{ unknown }}', /Unknown identifier "unknown"/],
    ['{{ missing_function(card_word) }}', /Unknown function "missing_function"/],
    ['{{ constructor(card_word) }}', /Unknown function "constructor"/],
    ['{{ toString(card_word) }}', /Unexpected character "S"/],
    ['{{ trim() }}', /Function "trim" expects 1 arguments, got 0/],
    ['{{ trim(card_word, card_word) }}', /Function "trim" expects 1 arguments, got 2/],
    ['{{ replace(card_word, "a") }}', /Function "replace" expects 3 arguments, got 2/],
    ['{{ lower(1, 2, 3) }}', /Function "lower" expects 1 arguments, got 3/],
    ['{{ surrounding_subtitle() }}', /expects 1 arguments, got 0/],
    ['{{ }}', /Expected an expression/],
    ['{{ card_word', /Unterminated "\{\{"/],
    ['{{ card_word + 1 }}', /Unexpected character "\+"/],
    ['{{ Word }}', /Unexpected character "W"/],
    ['{{ surrounding }}', /Unknown identifier "surrounding"/],
    ['{{#if card_word}}a', /Unclosed \{\{#if\}\}/],
    ['{{else}}', /\{\{else\}\} without a matching \{\{#if\}\}/],
    ['{{/if}}', /\{\{\/if\}\} without a matching \{\{#if\}\}/],
    ['{{#if card_word}}a{{else}}b{{else}}c{{/if}}', /Duplicate \{\{else\}\}/],
    ['{{#each card_word}}a{{/each}}', /does not accept arguments/],
    ['{{#if card_word}}a{{/foo}}', /does not match \{\{#if\}\}/],
    ['{{#missing}}a{{/missing}}', /Unknown function "missing"/],
    ['{{#replace}}a{{/replace}}', /expects 3 arguments, got 1/],
    ['{{#trim card_word}}a{{/trim}}', /does not accept arguments/],
    ['{{#trim}}a{{/lower}}', /does not match \{\{#trim\}\}/],
    ['{{#trim}}a', /Unclosed \{\{#trim\}\}/],
    ['{{#trim}}a{{else}}b{{/trim}}', /not allowed in \{\{#trim\}\}/],
    ['{{/trim}}', /without a matching \{\{#trim\}\}/],
    ['{{else if}}', /without a matching \{\{#if\}\}/],
    ['{{#if card_word}}a{{else}}b{{else if card_word}}c{{/if}}', /Duplicate \{\{else\}\}/],
    ['{{#trim}}a{{else if card_word}}b{{/trim}}', /not allowed in \{\{#trim\}\}/],
    ['{{#if}}a{{/if}}', /Expected an expression/],
];

describe('expression parsing and rendering', () => {
    it.each([
        ['plain text', 'plain text'],
        ['reference', '{{ card_word }}', '猫'],
        ['adjacent references', '{{ card_word }}{{ card_definition }}', '猫cat'],
        ['parenthesized expression', '{{ (card_word) }}', '猫'],
        ['string literal', '{{ "hello" }}', 'hello'],
        ['empty string literal', '{{ "" }}', ''],
        ['number literal', '{{ 42 }}', '42'],
        ['negative number literal', '{{ -42 }}', '-42'],
        ['boolean literals', '{{ true }}{{ false }}', 'truefalse'],
        ['trim', '{{ trim("  spaced  ") }}', 'spaced'],
        ['strip_html', '{{ strip_html("<b>bold</b> text") }}', 'bold text'],
        ['strip_html keeps plain comparisons', '{{ strip_html("a < b > c") }}', 'a < b > c'],
        ['strip_html removes comments', '{{ strip_html("a<!-- note -->b") }}', 'ab'],
        ['lower', '{{ lower("ABC猫") }}', 'abc猫'],
        ['replace', '{{ replace(card_word, "猫", "犬") }}', '犬'],
        ['replace with empty needle leaves the value alone', '{{ replace(card_word, "", "犬") }}', '猫'],
        ['replace keeps dollar sequences in the replacement', '{{ replace("a-b", "-", "$&") }}', 'a$&b'],
        ['replace inserts a newline escape', '{{ replace("a（b", "（", "\\n（") }}', 'a\n（b'],
        ['string escapes', '{{ "a\\tb\\rc\\"d\\\\e" }}', 'a\tb\rc"d\\e'],
        ['empty on empty string', '{{ empty("") }}', 'true'],
        ['zero is not empty', '{{ empty("0") }}', 'false'],
        ['zero is truthy', '{{#if "0"}}yes{{/if}}', 'yes'],
        ['the false literal is empty', '{{ empty(false) }}', 'true'],
        ['the true literal is truthy', '{{#if true}}yes{{/if}}', 'yes'],
        ['empty on text', '{{ empty(card_word) }}', 'false'],
        ['the false text is not empty', '{{ empty("false") }}', 'false'],
        ['the false text is truthy', '{{#if "false"}}yes{{/if}}', 'yes'],
        ['the false literal is falsey', '{{#if false}}yes{{else}}no{{/if}}', 'no'],
        ['eq matching', '{{ eq(card_word, "猫") }}', 'true'],
        ['eq distinguishes boolean from text', '{{ eq(true, "true") }}', 'false'],
        ['eq in if', '{{#if (eq(card_word, "猫"))}}yes{{/if}}', 'yes'],
        ['ne in if', '{{#if ne(card_word, "犬")}}yes{{/if}}', 'yes'],
        ['not in if', '{{#if not(empty(card_word))}}yes{{/if}}', 'yes'],
        ['and in if', '{{#if and(card_word, card_definition)}}yes{{/if}}', 'yes'],
        ['or in if', '{{#if or(empty(card_word), card_definition)}}yes{{/if}}', 'yes'],
        ['block taken branch', '{{#if empty(card_definition)}}none{{else}}{{ card_definition }}{{/if}}', 'cat'],
        ['block present branch', '{{#if card_definition}}{{ card_word }}{{/if}}', '猫'],
        ['block with a false condition renders nothing', '{{#if empty(card_word)}}none{{/if}}', ''],
        ['conditional separator', '{{ card_word }}{{#if card_definition}} — {{/if}}{{ card_definition }}', '猫 — cat'],
        ['surrounding subtitle by offset', '{{ surrounding_subtitle(1) }}', '次'],
        ['surrounding subtitle by negative offset', '{{ surrounding_subtitle(-1) }}', '前'],
        ['surrounding subtitle at the current cue', '{{ surrounding_subtitle(0) }}', '今'],
        [
            'surrounding subtitle furigana by index',
            '{{ surrounding_subtitle_furigana(1) }}',
            '<ruby>次<rt>つぎ</rt></ruby>',
        ],
        ['surrounding subtitle out of range', '{{ surrounding_subtitle(9) }}', ''],
        ['surrounding subtitle with a non-numeric index', '{{ surrounding_subtitle("x") }}', ''],
        ['nested blocks', '{{#if card_word}}{{#if card_definition}}{{ card_word }}{{/if}}{{/if}}', '猫'],
        [
            'else if chain',
            '{{#if empty(card_word)}}none{{else if empty(card_definition)}}no-def{{else}}both{{/if}}',
            'both',
        ],
        ['else if taken', '{{#if empty(card_word)}}none{{else if card_definition}}def{{else}}other{{/if}}', 'def'],
        ['else if as first branch', '{{#if empty(card_word)}}none{{else if card_word}}word{{/if}}', 'word'],
        ['block function', '{{#trim}}  {{ card_word }}  {{/trim}}', '猫'],
        ['block function on its own lines', '{{#trim}}\n{{ card_word }}\n{{/trim}}', '猫'],
        ['block function with nested if', '{{#lower}}{{#if card_word}}ABC{{/if}}{{/lower}}', 'abc'],
        ['block function inside if', '{{#if card_word}}{{#lower}}ABC{{/lower}}{{/if}}', 'abc'],
        ['block inside a string', '{{ "a{{#if card_word}}b{{/if}}c" }}', 'abc'],
        ['interpolation inside a string', '{{ "with {{card_word}}." }}', 'with 猫.'],
        ['interpolation inside a function argument', '{{ lower("{{card_definition}}!") }}', 'cat!'],
    ])('%s', async (_name: string, source: string, expected?: string) => {
        expect(await renderValue(source)).toBe(expected ?? source);
    });

    it('keeps substituted values untrimmed', async () => {
        expect(await renderValue('[{{ "  x  " }}]')).toBe('[  x  ]');
    });

    it('does not evaluate the untaken else branch', async () => {
        const spy = vi.spyOn(expressionFunctions.replace, 'call');

        try {
            expect(
                await renderValue('{{#if card_word}}{{ card_word }}{{else}}{{ replace("a", "a", "b") }}{{/if}}')
            ).toBe('猫');
            expect(spy).not.toHaveBeenCalled();
        } finally {
            spy.mockRestore();
        }
    });

    it('does not evaluate the untaken then branch', async () => {
        const spy = vi.spyOn(expressionFunctions.replace, 'call');

        try {
            expect(
                await renderValue('{{#if empty(card_word)}}{{ replace("a", "a", "b") }}{{else}}{{ card_word }}{{/if}}')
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
                await renderValue('{{#if empty(card_word)}}{{ card_word }}{{else}}{{ replace("a", "a", "b") }}{{/if}}')
            ).toBe('b');
            expect(spy).toHaveBeenCalledTimes(1);
        } finally {
            spy.mockRestore();
        }
    });

    it('renders three levels of interpolation', async () => {
        expect(await renderValue(nestedInterpolation(3))).toBe('leaf');
    });

    it('rejects four levels of interpolation with the depth in the message', async () => {
        const compiled = compileTemplate(nestedInterpolation(4));

        expect(compiled.ok).toBe(false);

        if (!compiled.ok) expect(compiled.errors.join(' ')).toMatch(/3/);
    });

    it('rejects deeply nested calls instead of overflowing the stack', () => {
        const nested = `{{ ${'trim('.repeat(200)}card_word${')'.repeat(200)} }}`;
        const compiled = compileTemplate(nested);

        expect(compiled.ok).toBe(false);

        if (!compiled.ok) expect(compiled.errors.join(' ')).toMatch(/nested deeper than 64/);
    });

    it('counts else if chains toward the block depth limit', () => {
        const source = `{{#if card_word}}a${'{{else if card_word}}b'.repeat(40)}{{/if}}`;
        const compiled = compileTemplate(source);

        expect(compiled.ok).toBe(false);

        if (!compiled.ok) expect(compiled.errors.join(' ')).toMatch(/nested deeper than 32/);
    });

    it('rejects deeply parenthesized expressions instead of overflowing the stack', () => {
        const nested = `{{ ${'('.repeat(200)}card_word${')'.repeat(200)} }}`;
        const compiled = compileTemplate(nested);

        expect(compiled.ok).toBe(false);

        if (!compiled.ok) expect(compiled.errors.join(' ')).toMatch(/nested deeper than 64/);
    });
});

describe('invalid expressions', () => {
    it.each(invalidSources)('%s', (source: string, message: RegExp) => {
        const compiled = compileTemplate(source);

        expect(compiled.ok).toBe(false);

        if (!compiled.ok) expect(compiled.errors.join(' ')).toMatch(message);
    });

    it('reports nested unclosed if blocks once', () => {
        const compiled = compileTemplate('{{#if card_word}}{{#if card_word}}a');

        expect(compiled.ok).toBe(false);

        if (!compiled.ok) {
            expect(compiled.errors.filter((error) => error === 'Unclosed {{#if}}')).toHaveLength(1);
        }
    });
});

function nestedInterpolation(times: number): string {
    let source = 'leaf';

    for (let i = 0; i < times; ++i) {
        source = `{{ "${source.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}" }}`;
    }

    return source;
}
