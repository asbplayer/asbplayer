import { describe, expect, it } from 'vitest';
import { TemplateRenderCache, compileTemplate } from '@project/common/custom-field-template';
import type { ContextDependency, ExprContext, RenderResult } from '@project/common/custom-field-template';
import { exprContext, subtitle } from '@project/common/custom-field-template/test-context';

const render = async (source: string, context: ExprContext): Promise<RenderResult> => {
    const compiled = compileTemplate(source);

    if (!compiled.ok) throw new Error(`Expected ${source} to compile: ${compiled.errors.join('; ')}`);

    return compiled.template.render(context);
};

const compileErrors = (source: string): readonly string[] => {
    const compiled = compileTemplate(source);

    expect(compiled.ok).toBe(false);

    return compiled.ok ? [] : compiled.errors;
};

describe('template scanning', () => {
    it('renders adjacent expressions', async () => {
        const result = await render(
            '{{ card_word }}{{ card_sentence }}',
            exprContext({ card_word: '猫', card_sentence: 'が好き' })
        );
        expect(result.value).toBe('猫が好き');
    });

    it('leaves single braces alone', async () => {
        const result = await render('a { b } c', exprContext());
        expect(result.value).toBe('a { b } c');
    });

    it('treats braces inside a string literal as text', async () => {
        const result = await render('{{ replace "a}}b" "}}" "!" }}', exprContext());
        expect(result.value).toBe('a!b');
    });

    it('ignores a closing delimiter inside a string literal', async () => {
        const result = await render('{{ replace "a}b" "}" "" }}', exprContext());
        expect(result.value).toBe('ab');
    });

    it('preserves newlines', async () => {
        const result = await render('line 1\n{{ card_word }}\nline 2', exprContext({ card_word: '猫' }));
        expect(result.value).toBe('line 1\n猫\nline 2');
    });

    it('renders an empty template as an empty string', async () => {
        const compiled = compileTemplate('');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) {
            expect(compiled.template.dependencies).toEqual([]);
            expect(compiled.template.debounceMs).toBe(0);
            expect((await compiled.template.render(exprContext())).value).toBe('');
        }
    });

    it('rejects an unterminated opening delimiter', () => {
        expect(compileErrors('before {{ card_word').join(' ')).toMatch(/Parse error on line 1/);
    });

    it('keeps a closing delimiter without an opening delimiter as text', async () => {
        const result = await render('before }} after', exprContext());
        expect(result.value).toBe('before }} after');
    });

    it('rejects an unterminated string literal', () => {
        expect(compileErrors('{{ "unterminated }}').join(' ')).toMatch(/Parse error on line 1/);
    });

    it('ignores comments', async () => {
        expect((await render('a{{! note }}b', exprContext())).value).toBe('ab');
        expect((await render('a{{!-- note --}}b', exprContext())).value).toBe('ab');
    });

    it('supports escaped opening delimiters', async () => {
        expect((await render('\\{{ card_word }}', exprContext({ card_word: '猫' }))).value).toBe('{{ card_word }}');
        expect((await render('\\\\{{ card_word }}', exprContext({ card_word: '猫' }))).value).toBe('\\猫');
    });
});

describe('rendering', () => {
    it('trims only the final rendered string', async () => {
        const result = await render('  {{ card_word }}  ', exprContext({ card_word: ' cat ' }));
        expect(result.value).toBe('cat');
    });

    it('keeps whitespace inside substituted values that is not at the boundary', async () => {
        const result = await render('[{{ card_word }}]', exprContext({ card_word: ' cat ' }));
        expect(result.value).toBe('[ cat ]');
    });

    it('substitutes an empty string for an empty value', async () => {
        const result = await render('a{{ card_definition }}b', exprContext());

        expect(result.value).toBe('ab');
        expect(result.diagnostics).toEqual([]);
    });

    it('renders the rest of the template when one value is empty', async () => {
        const result = await render('{{ card_definition }} {{ card_word }}', exprContext({ card_word: 'cat' }));

        expect(result.value).toBe('cat');
        expect(result.diagnostics).toEqual([]);
    });

    it('renders boolean and number results as strings', async () => {
        expect((await render('{{ and true true }}', exprContext())).value).toBe('true');
        expect((await render('{{ and true false }}', exprContext())).value).toBe('false');
        expect((await render('{{format "%s" 42}}', exprContext())).value).toBe('42');
    });

    it('decodes string literal escapes', async () => {
        expect((await render('{{ trim "a\\tb" }}', exprContext())).value).toBe('a\tb');
        expect((await render('{{ trim "a\\"b" }}', exprContext())).value).toBe('a"b');
        expect((await render('{{ trim "a\\\\b" }}', exprContext())).value).toBe('a\\b');
    });
});

describe('compilation', () => {
    it('collects dependencies from expressions and helper arguments, sorted', () => {
        const compiled = compileTemplate('{{ card_word }}{{ trim (concat " " anki_deck) }}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.dependencies).toEqual(['anki_deck', 'card_word']);
    });

    it('does not collect dependencies from string literals', () => {
        const compiled = compileTemplate('{{ trim "{{ anki_deck }}" }}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.dependencies).toEqual([]);
    });

    it('reports zero debounce and no effects without effectful functions', () => {
        const compiled = compileTemplate('{{ card_word }}');

        if (compiled.ok) {
            expect(compiled.template.debounceMs).toBe(0);
            expect(compiled.template.hasEffects).toBe(false);
        }
    });

    it('records the surrounding window as a dependency', () => {
        const compiled = compileTemplate('{{ surrounding_subtitle -1 }}{{ card_word }}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.dependencies).toEqual(['card_word', 'surrounding']);
    });

    it('collects dependencies from block function bodies', () => {
        const compiled = compileTemplate('{{#lower}}{{ card_word }}{{ surrounding_subtitle 1 }}{{/lower}}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.dependencies).toEqual(['card_word', 'surrounding']);
    });

    it('exposes the original source', () => {
        const compiled = compileTemplate('hello {{ card_word }}');

        if (compiled.ok) expect(compiled.template.source).toBe('hello {{ card_word }}');
    });
});

describe('blocks', () => {
    it('renders the matching branch inline', async () => {
        const result = await render('{{#if card_word}}A{{else}}B{{/if}}', exprContext({ card_word: 'cat' }));
        expect(result.value).toBe('A');
    });

    it('renders the else branch when the condition is falsey', async () => {
        const result = await render('{{#if card_word}}A{{/if}}', exprContext());
        expect(result.value).toBe('');
    });

    it('drops a block tag that is alone on its line, including its indentation', async () => {
        const result = await render('x\n  {{#if card_word}}\n  A\n  {{/if}}\ny', exprContext({ card_word: 'cat' }));

        expect(result.value).toBe('x\n  A\ny');
    });

    it('keeps the line ending of an expression tag', async () => {
        const result = await render('{{ card_word }}\na', exprContext({ card_word: '猫' }));

        expect(result.value).toBe('猫\na');
    });

    it('keeps surrounding text on a line with inline block tags', async () => {
        const result = await render('a {{#if card_word}}b{{/if}} c', exprContext({ card_word: 'cat' }));

        expect(result.value).toBe('a b c');
    });

    it('handles CRLF line endings around block tags', async () => {
        const result = await render('{{#if card_word}}\r\nA\r\n{{/if}}', exprContext({ card_word: 'cat' }));

        expect(result.value).toBe('A');
    });

    it('collects dependencies from the condition and both branches', () => {
        const compiled = compileTemplate('{{#if card_word}}{{ card_definition }}{{else}}{{ card_sentence }}{{/if}}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) {
            expect(compiled.template.dependencies).toEqual(['card_definition', 'card_sentence', 'card_word']);
        }
    });

    // `prompt` is disabled until the LLM integration lands. Restore these with the function.
    it.skip('debounces when an untaken branch prompts', () => {
        const compiled = compileTemplate('{{#if card_word}}x{{else}}{{ prompt (format "y") }}{{/if}}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.debounceMs).toBeGreaterThan(0);
    });

    it.skip('marks prompt templates as effectful', () => {
        const compiled = compileTemplate('{{#if card_word}}x{{else}}{{ prompt (format "y") }}{{/if}}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.hasEffects).toBe(true);
    });
});

describe('TemplateRenderCache', () => {
    const result = (value: string): RenderResult => ({ value, diagnostics: [], unresolved: [] });

    it('returns undefined for a miss and the stored result for a hit', () => {
        const cache = new TemplateRenderCache();
        const values = exprContext({ card_word: 'cat' });

        expect(cache.get('{{ card_word }}', values, ['card_word'])).toBeUndefined();

        cache.set('{{ card_word }}', values, ['card_word'], result('cat'));

        expect(cache.get('{{ card_word }}', values, ['card_word'])).toEqual(result('cat'));
    });

    it('keys on the dependency values only', () => {
        const cache = new TemplateRenderCache();
        const dependencies: ContextDependency[] = ['card_word'];
        const values = exprContext({ card_word: 'cat', card_definition: 'one' });

        cache.set('{{ card_word }}', values, dependencies, result('cat'));

        const changedNonDependency = exprContext({ card_word: 'cat', card_definition: 'two' });
        expect(cache.get('{{ card_word }}', changedNonDependency, dependencies)).toEqual(result('cat'));

        const changedDependency = exprContext({ card_word: 'dog', card_definition: 'one' });
        expect(cache.get('{{ card_word }}', changedDependency, dependencies)).toBeUndefined();
    });

    it('keys on annotation availability', () => {
        const cache = new TemplateRenderCache();
        const enabled = exprContext({ card_word: '', annotationsAvailable: true });
        const disabled = exprContext({ card_word: '', annotationsAvailable: false });

        cache.set('{{ word_gloss }}', disabled, ['word_gloss'], result('disabled'));

        expect(cache.get('{{ word_gloss }}', disabled, ['word_gloss'])).toEqual(result('disabled'));
        expect(cache.get('{{ word_gloss }}', enabled, ['word_gloss'])).toBeUndefined();
    });

    it('keys the surrounding dependency on the surrounding window', () => {
        const cache = new TemplateRenderCache();
        const source = '{{ surrounding_subtitle 0 }}';
        const first = exprContext({ surroundingWindow: { subtitles: [subtitle('first', 0, 100)], cueIndex: 0 } });

        cache.set(source, first, ['surrounding'], result('first'));

        expect(cache.get(source, first, ['surrounding'])).toEqual(result('first'));

        const second = exprContext({ surroundingWindow: { subtitles: [subtitle('second', 0, 100)], cueIndex: 0 } });
        expect(cache.get(source, second, ['surrounding'])).toBeUndefined();
        // No dependency, no hit.
        expect(cache.get(source, second, [])).toBeUndefined();
    });

    it('keys on the source', () => {
        const cache = new TemplateRenderCache();
        const values = exprContext({ card_word: 'cat' });

        cache.set('{{ card_word }}', values, ['card_word'], result('cat'));

        expect(cache.get('{{ card_word }}!', values, ['card_word'])).toBeUndefined();
    });

    it('evicts the oldest entry when a source exceeds four entries', () => {
        const cache = new TemplateRenderCache();
        const dependencies: ContextDependency[] = ['card_word'];
        const words = ['a', 'b', 'c', 'd', 'e'];

        for (const word of words) {
            cache.set('{{ card_word }}', exprContext({ card_word: word }), dependencies, result(word));
        }

        expect(cache.get('{{ card_word }}', exprContext({ card_word: 'a' }), dependencies)).toBeUndefined();
        expect(cache.get('{{ card_word }}', exprContext({ card_word: 'e' }), dependencies)).toEqual(result('e'));
    });

    it('evicts and clears entries', () => {
        const cache = new TemplateRenderCache();
        const values = exprContext({ card_word: 'cat' });

        cache.set('one', values, ['card_word'], result('one'));
        cache.set('two', values, ['card_word'], result('two'));

        cache.evict('one');

        expect(cache.get('one', values, ['card_word'])).toBeUndefined();
        expect(cache.get('two', values, ['card_word'])).toEqual(result('two'));

        cache.clear();

        expect(cache.get('two', values, ['card_word'])).toBeUndefined();
    });
});
