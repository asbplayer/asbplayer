import { describe, expect, it } from 'vitest';
import { TemplateRenderCache, compileTemplate } from '@project/common/custom-field-template';
import type { RenderResult } from '@project/common/custom-field-template';

const render = async (source: string, values: ReadonlyMap<string, string>): Promise<RenderResult> => {
    const compiled = compileTemplate(source);

    if (!compiled.ok) throw new Error(`Expected ${source} to compile: ${compiled.errors.join('; ')}`);

    return compiled.template.render(values);
};

const compileErrors = (source: string): readonly string[] => {
    const compiled = compileTemplate(source);

    expect(compiled.ok).toBe(false);

    return compiled.ok ? [] : compiled.errors;
};

describe('template scanning', () => {
    it('renders adjacent expressions', async () => {
        const result = await render(
            '{{ word }}{{ sentence }}',
            new Map([
                ['word', '猫'],
                ['sentence', 'が好き'],
            ])
        );
        expect(result.value).toBe('猫が好き');
    });

    it('leaves single braces alone', async () => {
        const result = await render('a { b } c', new Map());
        expect(result.value).toBe('a { b } c');
    });

    it('treats braces inside a string literal as text', async () => {
        const result = await render('{{ replace("a}}b", "}}", "!") }}', new Map());
        expect(result.value).toBe('a!b');
    });

    it('ignores a closing delimiter inside a string literal', async () => {
        const result = await render('{{ replace("a}b", "}", "") }}', new Map());
        expect(result.value).toBe('ab');
    });

    it('preserves newlines', async () => {
        const result = await render('line 1\n{{ word }}\nline 2', new Map([['word', '猫']]));
        expect(result.value).toBe('line 1\n猫\nline 2');
    });

    it('renders an empty template as an empty string', async () => {
        const compiled = compileTemplate('');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) {
            expect(compiled.template.dependencies).toEqual([]);
            expect(compiled.template.debounceMs).toBe(0);
            expect((await compiled.template.render(new Map())).value).toBe('');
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
        const result = await render('  {{ word }}  ', new Map([['word', ' cat ']]));
        expect(result.value).toBe('cat');
    });

    it('keeps whitespace inside substituted values that is not at the boundary', async () => {
        const result = await render('[{{ word }}]', new Map([['word', ' cat ']]));
        expect(result.value).toBe('[ cat ]');
    });

    it('substitutes an empty string and reports a diagnostic for a missing value', async () => {
        const result = await render('a{{ definition }}b', new Map());

        expect(result.value).toBe('ab');
        expect(result.diagnostics).toHaveLength(1);
        expect(result.diagnostics[0].message).toContain('definition');
    });

    it('keeps rendering the rest of the template after a partial substitution', async () => {
        const result = await render('{{ definition }} {{ word }}', new Map([['word', 'cat']]));

        expect(result.value).toBe('cat');
        expect(result.diagnostics).toHaveLength(1);
    });
});

describe('compilation', () => {
    it('collects dependencies from expressions and interpolated strings, sorted', () => {
        const compiled = compileTemplate('{{ word }}{{ trim("{{ deck }}") }}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.dependencies).toEqual(['deck', 'word']);
    });

    it('reports zero debounce without effectful functions', () => {
        const compiled = compileTemplate('{{ word }}');

        if (compiled.ok) expect(compiled.template.debounceMs).toBe(0);
    });

    it('exposes the original source', () => {
        const compiled = compileTemplate('hello {{ word }}');

        if (compiled.ok) expect(compiled.template.source).toBe('hello {{ word }}');
    });

    it('caches compiled templates by source', () => {
        const first = compileTemplate('{{ word }}');
        const second = compileTemplate('{{ word }}');

        expect(first.ok).toBe(true);
        expect(second.ok).toBe(true);

        if (first.ok && second.ok) expect(first.template).toBe(second.template);
    });
});

describe('blocks', () => {
    it('renders the matching branch inline', async () => {
        const result = await render('{{#if word}}A{{else}}B{{/if}}', new Map([['word', 'cat']]));
        expect(result.value).toBe('A');
    });

    it('renders the else branch when the condition is falsey', async () => {
        const result = await render('{{#if word}}A{{else}}B{{/if}}', new Map());
        expect(result.value).toBe('B');
    });

    it('drops a block tag that is alone on its line, including its indentation', async () => {
        const result = await render('x\n  {{#if word}}\n  A\n  {{/if}}\ny', new Map([['word', 'cat']]));

        expect(result.value).toBe('x\n  A\ny');
    });

    it('keeps the line ending of an expression tag', async () => {
        const result = await render('{{ word }}\na', new Map([['word', '猫']]));

        expect(result.value).toBe('猫\na');
    });

    it('keeps surrounding text on a line with inline block tags', async () => {
        const result = await render('a {{#if word}}b{{/if}} c', new Map([['word', 'cat']]));

        expect(result.value).toBe('a b c');
    });

    it('handles CRLF line endings around block tags', async () => {
        const result = await render('{{#if word}}\r\nA\r\n{{/if}}', new Map([['word', 'cat']]));

        expect(result.value).toBe('A');
    });

    it('collects dependencies from the condition and both branches', () => {
        const compiled = compileTemplate('{{#if word}}{{ definition }}{{else}}{{ sentence }}{{/if}}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.dependencies).toEqual(['definition', 'sentence', 'word']);
    });

    // `prompt` is the only function that carries a debounce, and it is currently
    // disabled. Restore this test when the integration resumes.
    it.skip('debounces when an untaken branch prompts', () => {
        const compiled = compileTemplate('{{#if word}}x{{else}}{{ prompt("y") }}{{/if}}');

        expect(compiled.ok).toBe(true);

        if (compiled.ok) expect(compiled.template.debounceMs).toBeGreaterThan(0);
    });
});

describe('TemplateRenderCache', () => {
    const result = (value: string): RenderResult => ({ value, diagnostics: [], unresolved: [] });

    it('returns undefined for a miss and the stored result for a hit', () => {
        const cache = new TemplateRenderCache();
        const values = new Map([['word', 'cat']]);

        expect(cache.get('{{ word }}', values, ['word'])).toBeUndefined();

        cache.set('{{ word }}', values, ['word'], result('cat'));

        expect(cache.get('{{ word }}', values, ['word'])).toEqual(result('cat'));
    });

    it('keys on the dependency values only', () => {
        const cache = new TemplateRenderCache();
        const dependencies = ['word'];
        const values = new Map([
            ['word', 'cat'],
            ['unrelated', 'one'],
        ]);

        cache.set('{{ word }}', values, dependencies, result('cat'));

        const changedUnrelated = new Map([
            ['word', 'cat'],
            ['unrelated', 'two'],
        ]);
        expect(cache.get('{{ word }}', changedUnrelated, dependencies)).toEqual(result('cat'));

        const changedDependency = new Map([['word', 'dog']]);
        expect(cache.get('{{ word }}', changedDependency, dependencies)).toBeUndefined();
    });

    it('keys on the source', () => {
        const cache = new TemplateRenderCache();
        const values = new Map([['word', 'cat']]);

        cache.set('{{ word }}', values, ['word'], result('cat'));

        expect(cache.get('{{ word }}!', values, ['word'])).toBeUndefined();
    });

    it('evicts the oldest entry when a source exceeds four entries', () => {
        const cache = new TemplateRenderCache();
        const dependencies = ['word'];
        const words = ['a', 'b', 'c', 'd', 'e'];

        for (const word of words) {
            cache.set('{{ word }}', new Map([['word', word]]), dependencies, result(word));
        }

        expect(cache.get('{{ word }}', new Map([['word', 'a']]), dependencies)).toBeUndefined();
        expect(cache.get('{{ word }}', new Map([['word', 'e']]), dependencies)).toEqual(result('e'));
    });

    it('evicts and clears entries', () => {
        const cache = new TemplateRenderCache();
        const values = new Map([['word', 'cat']]);

        cache.set('one', values, ['word'], result('one'));
        cache.set('two', values, ['word'], result('two'));

        cache.evict('one');

        expect(cache.get('one', values, ['word'])).toBeUndefined();
        expect(cache.get('two', values, ['word'])).toEqual(result('two'));

        cache.clear();

        expect(cache.get('two', values, ['word'])).toBeUndefined();
    });
});
