import { describe, expect, it, vi } from 'vitest';
import { compileTemplate } from '@project/common/custom-field-template';
import { expressionFunctions } from '@project/common/custom-field-template/functions';
import { exprContext, subtitle } from '@project/common/custom-field-template/test-context';

const values = exprContext({
    word: '猫',
    definition: 'cat',
    sentence: '猫が好き',
    deck: 'Japanese',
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
    ['{{ missing_function(word) }}', /Unknown function "missing_function"/],
    ['{{ constructor(word) }}', /Unknown function "constructor"/],
    ['{{ toString(word) }}', /Unexpected character "S"/],
    ['{{ trim() }}', /Function "trim" expects 1 arguments, got 0/],
    ['{{ trim(word, word) }}', /Function "trim" expects 1 arguments, got 2/],
    ['{{ replace(word, "a") }}', /Function "replace" expects 3 arguments, got 2/],
    ['{{ lower(1, 2, 3) }}', /Function "lower" expects 1 arguments, got 3/],
    ['{{ surrounding_subtitle() }}', /expects 1 arguments, got 0/],
    ['{{ }}', /Expected an expression/],
    ['{{ word', /Unterminated "\{\{"/],
    ['{{ word + 1 }}', /Unexpected character "\+"/],
    ['{{ Word }}', /Unexpected character "W"/],
    ['{{ surrounding }}', /Unknown identifier "surrounding"/],
    ['{{#if word}}a', /Unclosed \{\{#if\}\}/],
    ['{{else}}', /\{\{else\}\} without a matching \{\{#if\}\}/],
    ['{{/if}}', /\{\{\/if\}\} without a matching \{\{#if\}\}/],
    ['{{#if word}}a{{else}}b{{else}}c{{/if}}', /Duplicate \{\{else\}\}/],
    ['{{#each word}}a{{/each}}', /Unknown block/],
    ['{{#if word}}a{{/foo}}', /Unknown block closer/],
    ['{{else if word}}', /Only a bare \{\{else\}\}/],
    ['{{#if}}a{{/if}}', /Expected an expression/],
];

describe('expression parsing and rendering', () => {
    it.each([
        ['plain text', 'plain text'],
        ['reference', '{{ word }}', '猫'],
        ['adjacent references', '{{ word }}{{ definition }}', '猫cat'],
        ['parenthesized expression', '{{ (word) }}', '猫'],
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
        ['replace', '{{ replace(word, "猫", "犬") }}', '犬'],
        ['replace with empty needle leaves the value alone', '{{ replace(word, "", "犬") }}', '猫'],
        ['replace keeps dollar sequences in the replacement', '{{ replace("a-b", "-", "$&") }}', 'a$&b'],
        ['empty on empty string', '{{ empty("") }}', 'true'],
        ['zero is not empty', '{{ empty("0") }}', 'false'],
        ['zero is truthy', '{{#if "0"}}yes{{/if}}', 'yes'],
        ['the false literal is empty', '{{ empty(false) }}', 'true'],
        ['the true literal is truthy', '{{#if true}}yes{{/if}}', 'yes'],
        ['empty on text', '{{ empty(word) }}', 'false'],
        ['block taken branch', '{{#if empty(definition)}}none{{else}}{{ definition }}{{/if}}', 'cat'],
        ['block present branch', '{{#if definition}}{{ word }}{{/if}}', '猫'],
        ['block with a false condition renders nothing', '{{#if empty(word)}}none{{/if}}', ''],
        ['conditional separator', '{{ word }}{{#if definition}} — {{/if}}{{ definition }}', '猫 — cat'],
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
        ['nested blocks', '{{#if word}}{{#if definition}}{{ word }}{{/if}}{{/if}}', '猫'],
        ['block inside a string', '{{ "a{{#if word}}b{{/if}}c" }}', 'abc'],
        ['interpolation inside a string', '{{ "with {{word}}." }}', 'with 猫.'],
        ['interpolation inside a function argument', '{{ lower("{{definition}}!") }}', 'cat!'],
    ])('%s', async (_name: string, source: string, expected?: string) => {
        expect(await renderValue(source)).toBe(expected ?? source);
    });

    it('keeps substituted values untrimmed', async () => {
        expect(await renderValue('[{{ "  x  " }}]')).toBe('[  x  ]');
    });

    it('does not evaluate the untaken else branch', async () => {
        const spy = vi.spyOn(expressionFunctions.replace, 'call');

        try {
            expect(await renderValue('{{#if word}}{{ word }}{{else}}{{ replace("a", "a", "b") }}{{/if}}')).toBe('猫');
            expect(spy).not.toHaveBeenCalled();
        } finally {
            spy.mockRestore();
        }
    });

    it('does not evaluate the untaken then branch', async () => {
        const spy = vi.spyOn(expressionFunctions.replace, 'call');

        try {
            expect(await renderValue('{{#if empty(word)}}{{ replace("a", "a", "b") }}{{else}}{{ word }}{{/if}}')).toBe(
                '猫'
            );
            expect(spy).not.toHaveBeenCalled();
        } finally {
            spy.mockRestore();
        }
    });

    it('evaluates the taken else branch', async () => {
        const spy = vi.spyOn(expressionFunctions.replace, 'call');

        try {
            expect(await renderValue('{{#if empty(word)}}{{ word }}{{else}}{{ replace("a", "a", "b") }}{{/if}}')).toBe(
                'b'
            );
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
        const nested = `{{ ${'trim('.repeat(200)}word${')'.repeat(200)} }}`;
        const compiled = compileTemplate(nested);

        expect(compiled.ok).toBe(false);

        if (!compiled.ok) expect(compiled.errors.join(' ')).toMatch(/nested deeper than 64/);
    });

    it('rejects deeply parenthesized expressions instead of overflowing the stack', () => {
        const nested = `{{ ${'('.repeat(200)}word${')'.repeat(200)} }}`;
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
});

function nestedInterpolation(times: number): string {
    let source = 'leaf';

    for (let i = 0; i < times; ++i) {
        source = `{{ "${source.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}" }}`;
    }

    return source;
}
