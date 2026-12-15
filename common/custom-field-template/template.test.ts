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
        const result = await render('{{ word }}{{ sentence }}', exprContext({ word: '猫', sentence: 'が好き' }));
        expect(result.value).toBe('猫が好き');
    });

    it('leaves single braces alone', async () => {
        const result = await render('a { b } c', exprContext());
        expect(result.value).toBe('a { b } c');
    });

    it('treats braces inside a string literal as text', async () => {
        const result = await render('{{ replace("a}}b", "}}", "!") }}', exprContext());
        expect(result.value).toBe('a!b');
    });

    it('ignores a closing delimiter inside a string literal', async () => {
        const result = await render('{{ replace("a}b", "}", "") }}', exprContext());
        expect(result.value).toBe('ab');
    });

    it('preserves newlines', async () => {
        const result = await render('line 1\n{{ word }}\nline 2', exprContext({ word: '猫' }));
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
        expect(compileErrors('before {{ word').join(' ')).toMatch(/Unterminated/);
    });

    it('rejects a closing delimiter without an opening delimiter', () => {
        expect(compileErrors('before }} after').join(' ')).toMatch(/Unexpected/);
    });

    it('rejects an unterminated string literal', () => {
        expect(compileErrors('{{ "unterminated }}').join(' ')).toMatch(/Unterminated/);
    });
});

describe('rendering', () => {
    it('trims only the final rendered string', async () => {
        const result = await render('  {{ word }}  ', exprContext({ word: ' cat ' }));
        expect(result.value).toBe('cat');
    });

    it('keeps whitespace inside substituted values that is not at the boundary', async () => {
        const result = await render('[{{ word }}]', exprContext({ word: ' cat ' }));
        expect(result.value).toBe('[ cat ]');
    });

    it('substitutes an empty string for an empty value', async () => {
        const result = await render('a{{ definition }}b', exprContext());

        expect(result.value).toBe('ab');
        expect(result.diagnostics).toEqual([]);
    });

    it('renders the rest of the template when one value is empty', async () => {
        const result = await render('{{ definition }} {{ word }}', exprContext({ word: 'cat' }));

        expect(result.value).toBe('cat');
        expect(result.diagnostics).toEqual([]);
    });
});

describe('compilation', () => {
    it('collects dependencies from expressions and interpolated strings, sorted', () => {
        const compiled = compileTemplate('{{ word }}{{ trim("{{ deck }}") }}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.dependencies).toEqual(['deck', 'word']);
    });

    it('reports zero debounce and no effects without effectful functions', () => {
        const compiled = compileTemplate('{{ word }}');

        if (compiled.ok) {
            expect(compiled.template.debounceMs).toBe(0);
            expect(compiled.template.hasEffects).toBe(false);
        }
    });

    it('records the surrounding window as a dependency', () => {
        const compiled = compileTemplate('{{ surrounding_subtitle(-1) }}{{ word }}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.dependencies).toEqual(['surrounding', 'word']);
    });

    it('collects dependencies from block function bodies', () => {
        const compiled = compileTemplate('{{#lower}}{{ word }}{{ surrounding_subtitle(1) }}{{/lower}}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.dependencies).toEqual(['surrounding', 'word']);
    });

    it('exposes the original source', () => {
        const compiled = compileTemplate('hello {{ word }}');

        if (compiled.ok) expect(compiled.template.source).toBe('hello {{ word }}');
    });
});

describe('blocks', () => {
    it('renders the matching branch inline', async () => {
        const result = await render('{{#if word}}A{{else}}B{{/if}}', exprContext({ word: 'cat' }));
        expect(result.value).toBe('A');
    });

    it('renders the else branch when the condition is falsey', async () => {
        const result = await render('{{#if word}}A{{else}}B{{/if}}', exprContext());
        expect(result.value).toBe('B');
    });

    it('drops a block tag that is alone on its line, including its indentation', async () => {
        const result = await render('x\n  {{#if word}}\n  A\n  {{/if}}\ny', exprContext({ word: 'cat' }));

        expect(result.value).toBe('x\n  A\ny');
    });

    it('keeps the line ending of an expression tag', async () => {
        const result = await render('{{ word }}\na', exprContext({ word: '猫' }));

        expect(result.value).toBe('猫\na');
    });

    it('keeps surrounding text on a line with inline block tags', async () => {
        const result = await render('a {{#if word}}b{{/if}} c', exprContext({ word: 'cat' }));

        expect(result.value).toBe('a b c');
    });

    it('handles CRLF line endings around block tags', async () => {
        const result = await render('{{#if word}}\r\nA\r\n{{/if}}', exprContext({ word: 'cat' }));

        expect(result.value).toBe('A');
    });

    it('collects dependencies from the condition and both branches', () => {
        const compiled = compileTemplate('{{#if word}}{{ definition }}{{else}}{{ sentence }}{{/if}}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.dependencies).toEqual(['definition', 'sentence', 'word']);
    });

    // `prompt` is the only function that carries a debounce and effects, and it is
    // disabled until the LLM integration lands. Restore these with the function.
    it.skip('debounces when an untaken branch prompts', () => {
        const compiled = compileTemplate('{{#if word}}x{{else}}{{ prompt("y") }}{{/if}}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.debounceMs).toBeGreaterThan(0);
    });

    it.skip('marks prompt templates as effectful', () => {
        const compiled = compileTemplate('{{#if word}}x{{else}}{{ prompt("y") }}{{/if}}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.hasEffects).toBe(true);
    });
});

describe('TemplateRenderCache', () => {
    const result = (value: string): RenderResult => ({ value, diagnostics: [], unresolved: [] });

    it('returns undefined for a miss and the stored result for a hit', () => {
        const cache = new TemplateRenderCache();
        const values = exprContext({ word: 'cat' });

        expect(cache.get('{{ word }}', values, ['word'])).toBeUndefined();

        cache.set('{{ word }}', values, ['word'], result('cat'));

        expect(cache.get('{{ word }}', values, ['word'])).toEqual(result('cat'));
    });

    it('keys on the dependency values only', () => {
        const cache = new TemplateRenderCache();
        const dependencies: ContextDependency[] = ['word'];
        const values = exprContext({ word: 'cat', definition: 'one' });

        cache.set('{{ word }}', values, dependencies, result('cat'));

        const changedNonDependency = exprContext({ word: 'cat', definition: 'two' });
        expect(cache.get('{{ word }}', changedNonDependency, dependencies)).toEqual(result('cat'));

        const changedDependency = exprContext({ word: 'dog', definition: 'one' });
        expect(cache.get('{{ word }}', changedDependency, dependencies)).toBeUndefined();
    });

    it('keys the surrounding dependency on the surrounding window', () => {
        const cache = new TemplateRenderCache();
        const source = '{{ surrounding_subtitle(0) }}';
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
        const values = exprContext({ word: 'cat' });

        cache.set('{{ word }}', values, ['word'], result('cat'));

        expect(cache.get('{{ word }}!', values, ['word'])).toBeUndefined();
    });

    it('evicts the oldest entry when a source exceeds four entries', () => {
        const cache = new TemplateRenderCache();
        const dependencies: ContextDependency[] = ['word'];
        const words = ['a', 'b', 'c', 'd', 'e'];

        for (const word of words) {
            cache.set('{{ word }}', exprContext({ word }), dependencies, result(word));
        }

        expect(cache.get('{{ word }}', exprContext({ word: 'a' }), dependencies)).toBeUndefined();
        expect(cache.get('{{ word }}', exprContext({ word: 'e' }), dependencies)).toEqual(result('e'));
    });

    it('evicts and clears entries', () => {
        const cache = new TemplateRenderCache();
        const values = exprContext({ word: 'cat' });

        cache.set('one', values, ['word'], result('one'));
        cache.set('two', values, ['word'], result('two'));

        cache.evict('one');

        expect(cache.get('one', values, ['word'])).toBeUndefined();
        expect(cache.get('two', values, ['word'])).toEqual(result('two'));

        cache.clear();

        expect(cache.get('two', values, ['word'])).toBeUndefined();
    });
});
