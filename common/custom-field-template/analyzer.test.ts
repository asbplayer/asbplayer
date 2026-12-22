import { describe, expect, it } from 'vitest';
import { compileTemplate } from '@project/common/custom-field-template';

const compileErrors = (source: string): readonly string[] => {
    const compiled = compileTemplate(source);

    expect(compiled.ok).toBe(false);

    return compiled.ok ? [] : compiled.errors;
};

const invalidSources: readonly (readonly [string, RegExp])[] = [
    ['{{ unknown }}', /Unknown identifier "unknown"/],
    ['{{ missing_function card_word }}', /Unknown function "missing_function"/],
    ['{{ constructor card_word }}', /Unknown function "constructor"/],
    ['{{ toString card_word }}', /Unknown function "toString"/],
    ['{{ trim }}', /Function "trim" expects 1 arguments, got 0/],
    ['{{ trim card_word card_word }}', /Function "trim" expects 1 arguments, got 2/],
    ['{{ replace card_word "a" }}', /Function "replace" expects 3 arguments, got 2/],
    ['{{ lower 1 2 3 }}', /Function "lower" expects 1 arguments, got 3/],
    ['{{ surrounding_subtitle }}', /expects 1 arguments, got 0/],
    ['{{ }}', /Parse error on line 1/],
    ['{{ card_word', /Parse error on line 1/],
    ['{{ card_word + 1 }}', /Parse error on line 1/],
    ['{{ Word }}', /Unknown identifier "Word"/],
    ['{{ surrounding }}', /Unknown identifier "surrounding"/],
    ['{{{ card_word }}}', /Unescaped mustaches are not supported/],
    ['{{& card_word}}', /Unescaped mustaches are not supported/],
    ['{{{ lower card_word }}}', /Unescaped mustaches are not supported/],
    ['{{#if card_word}}a', /Parse error on line 1/],
    ['{{else}}', /Parse error on line 1/],
    ['{{/if}}', /Parse error on line 1/],
    ['{{#each card_word}}a{{/each}}', /Unknown function "each"/],
    ['{{#with card_word}}a{{/with}}', /Unknown function "with"/],
    ['{{#unless card_word}}a{{/unless}}', /Unknown function "unless"/],
    ['{{ lookup card_word "x" }}', /Unknown function "lookup"/],
    ['{{ log card_word }}', /Unknown function "log"/],
    ['{{#if card_word}}a{{/foo}}', /doesn't match foo/],
    ['{{#missing}}a{{/missing}}', /Unknown function "missing"/],
    ['{{#replace}}a{{/replace}}', /Function "replace" cannot be used as a block/],
    ['{{#trim card_word}}a{{/trim}}', /Block function "trim" does not accept arguments/],
    ['{{#trim}}a{{/lower}}', /doesn't match lower/],
    ['{{#trim}}a', /Parse error on line 1/],
    ['{{#trim}}a{{else}}b{{/trim}}', /not allowed in \{\{#trim\}\}/],
    ['{{/trim}}', /Parse error on line 1/],
    ['{{^if card_word}}empty{{/if}}', /Inverted blocks are not supported/],
    ['{{^if card_word}}empty{{else}}full{{/if}}', /Inverted blocks are not supported/],
    ['{{#if}}a{{/if}}', /Function "if" expects 1 arguments, got 0/],
    ['{{#if card_word card_definition}}a{{/if}}', /Function "if" expects 1 arguments, got 2/],
    ['{{ prompt "x" }}', /Unknown function "prompt"/],
    ['{{#prompt}}x{{/prompt}}', /Unknown function "prompt"/],
    ['{{#each card_word}}a{{/each}}', /Unknown function "each"/],
    ['{{> partial}}', /Partials are not supported/],
    ['{{#> partial}}a{{/partial}}', /Partials are not supported/],
    ['{{#*inline "p"}}a{{/inline}}', /Decorators are not supported/],
    ['{{{{raw}}}}x{{{{/raw}}}}', /Raw blocks are not supported/],
    ['{{{{trim}}}}x{{{{/trim}}}}', /Raw blocks are not supported/],
    ['{{this}}', /Context references are not supported/],
    ['{{.}}', /Context references are not supported/],
    ['{{this.card_word}}', /Only single-segment paths are supported/],
    ['{{../card_word}}', /Parent references are not supported/],
    ['{{@root.card_word}}', /Data references are not supported/],
    ['{{@index}}', /Data references are not supported/],
    ['{{card_word.length}}', /Dotted paths are not supported/],
    ['{{ 42 }}', /Literal expressions are not supported/],
    ['{{ "x" }}', /Literal expressions are not supported/],
    ['{{ true }}', /Literal expressions are not supported/],
    ['{{ null }}', /Literal expressions are not supported/],
    ['{{ undefined }}', /Literal expressions are not supported/],
    ['{{ empty null }}', /Null and undefined literals are not supported/],
    ['{{ empty undefined }}', /Null and undefined literals are not supported/],
    ['{{ replace card_word "a" "b" extra=1 }}', /Hash arguments are not supported/],
    ['{{#if card_word as |x|}}a{{/if}}', /Block parameters are not supported/],
    ['{{ format }}', /Function "format" expects at least 1 arguments, got 0/],
    ['{{ format card_word }}', /Function "format" requires a string literal format/],
    ['{{ format "%s" }}', /format expects 1 values, got 0/],
    ['{{ format "x" card_word }}', /format expects 0 values, got 1/],
    ['{{ format "%d" card_word }}', /Invalid format placeholder "%d"/],
    ['{{ format "%" card_word }}', /Invalid format placeholder "%"/],
    ['{{ concat a=1 }}', /Hash arguments are not supported/],
    ['{{ (trim card_word) }}', /Parse error on line 1/],
];

describe('pre-parse limits', () => {
    it('rejects oversized templates before parsing', () => {
        const compiled = compileTemplate('x'.repeat(100_001));

        expect(compiled.ok).toBe(false);

        if (!compiled.ok) expect(compiled.errors.join(' ')).toMatch(/too long/);
    });

    it('rejects deeply nested blocks before parsing', () => {
        const source = `${'{{#if card_word}}'.repeat(2_000)}a${'{{/if}}'.repeat(2_000)}`;
        const compiled = compileTemplate(source);

        expect(compiled.ok).toBe(false);

        if (!compiled.ok) expect(compiled.errors.join(' ')).toMatch(/too many expressions/);
    });
});

describe('analyzer rejections', () => {
    it.each(invalidSources)('%s', (source: string, message: RegExp) => {
        expect(compileErrors(source).join(' ')).toMatch(message);
    });

    it('accepts format with matching placeholders and escaped percent', () => {
        expect(compileTemplate('{{ format "%s%%" card_word }}').ok).toBe(true);
        expect(compileTemplate('{{ format "%%" }}').ok).toBe(true);
    });

    it('accepts boolean, number, string and path literal params', () => {
        expect(compileTemplate('{{ eq true "true" }}').ok).toBe(true);
        expect(compileTemplate('{{ eq 42 "42" }}').ok).toBe(true);
        expect(compileTemplate('{{ trim card_word }}').ok).toBe(true);
    });

    it('rejects deeply nested calls instead of overflowing the stack', () => {
        const nested = `{{ ${'trim ('.repeat(70)}card_word${')'.repeat(70)} }}`;
        const errors = compileErrors(nested).join(' ');

        expect(errors).toMatch(/nested deeper than 64/);
    });

    it('rejects raw blocks after CR-only line endings', () => {
        expect(compileErrors('x\r{{{{trim}}}}x{{{{/trim}}}}').join(' ')).toMatch(/Raw blocks are not supported/);
    });

    it('counts else if chains toward the block depth limit', () => {
        const source = `{{#if card_word}}a${'{{else if card_word}}b'.repeat(40)}{{/if}}`;
        const compiled = compileTemplate(source);

        expect(compiled.ok).toBe(false);

        if (!compiled.ok) expect(compiled.errors.join(' ')).toMatch(/nested deeper than 32/);
    });
});
