import { describe, expect, it } from 'vitest';
import {
    caretContext,
    filterCompletions,
    insertCompletion,
    templateCompletions,
} from '@project/common/custom-field-template';
import type { CaretContext, TemplateCompletion } from '@project/common/custom-field-template';

const completion = (name: string, kind: TemplateCompletion['kind'] = 'value'): TemplateCompletion => ({
    name,
    label: name,
    kind,
    requiresAnnotations: false,
});

const caret = (inExpression: boolean, inString = false): CaretContext => ({
    inExpression,
    inString,
    prefix: '',
    prefixStart: 0,
});

describe('caretContext', () => {
    it('reports an identifier prefix inside an expression', () => {
        expect(caretContext('{{ de', 5)).toEqual({
            inExpression: true,
            inString: false,
            prefix: 'de',
            prefixStart: 3,
        });
    });

    it('reports no expression for plain text', () => {
        expect(caretContext('hello', 5)).toEqual({
            inExpression: false,
            inString: false,
            prefix: 'hello',
            prefixStart: 0,
        });
    });

    it('ignores a prefix that does not start with a letter', () => {
        expect(caretContext('{{ 1', 4)).toEqual({
            inExpression: true,
            inString: false,
            prefix: '',
            prefixStart: 4,
        });
    });

    it('treats an unterminated expression as still open', () => {
        expect(caretContext('a {{', 4).inExpression).toBe(true);
    });

    it('does not close the expression on braces inside a string literal', () => {
        const text = '{{ replace(x, "}}", "") }}';
        const insideString = text.indexOf('"}}') + 1;

        expect(caretContext(text, insideString).inExpression).toBe(true);
        expect(caretContext(text, text.length).inExpression).toBe(false);
    });

    it('reports a string literal inside an expression', () => {
        const text = '{{ prompt("de") }}';

        expect(caretContext(text, 13)).toEqual({
            inExpression: true,
            inString: true,
            prefix: 'de',
            prefixStart: 11,
        });
        expect(caretContext(text, text.length).inString).toBe(false);
    });

    it('reports code inside an interpolation within a string', () => {
        const text = '{{ prompt("define {{ wor") }}';

        expect(caretContext(text, text.indexOf('wor') + 3)).toEqual({
            inExpression: true,
            inString: false,
            prefix: 'wor',
            prefixStart: text.indexOf('wor'),
        });
    });

    it('reports a string literal inside an interpolation within a string', () => {
        const text = '{{ prompt("x {{ replace(\\"a\\", \\"b\\") }} y") }}';

        expect(caretContext(text, text.indexOf('\\"a\\"') + 2)).toMatchObject({
            inExpression: true,
            inString: true,
        });
    });

    it('tracks underscores and digits in a prefix', () => {
        expect(caretContext('{{ surrounding_sub', 18).prefix).toBe('surrounding_sub');
    });
});

describe('filterCompletions', () => {
    it('filters by prefix', () => {
        const labels = filterCompletions(templateCompletions, 'de').map((entry) => entry.label);

        expect(labels).toContain('definition');
        expect(labels).toContain('deck');
        expect(labels).not.toContain('word');
    });

    it('returns everything for an empty filter', () => {
        expect(filterCompletions(templateCompletions, '')).toHaveLength(templateCompletions.length);
    });

    it('offers prompt with its parameter', () => {
        expect(templateCompletions.find((entry) => entry.name === 'prompt')?.label).toBe('prompt(text)');
    });

    it('labels functions with their parameters', () => {
        expect(templateCompletions.find((entry) => entry.name === 'trim')?.label).toBe('trim(value)');
    });

    it('marks annotation-backed completions', () => {
        const byName = new Map(templateCompletions.map((entry) => [entry.name, entry]));

        expect(byName.get('word_reading')?.requiresAnnotations).toBe(true);
        expect(byName.get('word')?.requiresAnnotations).toBe(false);
        expect(byName.get('surrounding_subtitle_furigana')?.requiresAnnotations).toBe(true);
        expect(byName.get('surrounding_subtitle')?.requiresAnnotations).toBe(false);
    });
});

describe('insertCompletion', () => {
    it('wraps a value outside an expression', () => {
        expect(insertCompletion('S: ', 3, 3, completion('word'), caret(false))).toEqual({
            text: 'S: {{ word }}',
            caret: 13,
        });
    });

    it('inserts a bare value inside an expression', () => {
        expect(insertCompletion('{{ wo', 3, 5, completion('word'), caret(true))).toEqual({
            text: '{{ word',
            caret: 7,
        });
    });

    it('inserts a function call with the caret inside the parens', () => {
        expect(insertCompletion('{{ ', 3, 3, completion('replace', 'function'), caret(true))).toEqual({
            text: '{{ replace()',
            caret: 11,
        });
    });

    it('wraps a function call outside an expression', () => {
        expect(insertCompletion('', 0, 0, completion('replace', 'function'), caret(false))).toEqual({
            text: '{{ replace() }}',
            caret: 11,
        });
    });

    it('replaces a selection', () => {
        expect(insertCompletion('{{ wo!', 3, 6, completion('word'), caret(true))).toEqual({
            text: '{{ word',
            caret: 7,
        });
    });

    it('wraps a value inside a string literal in an expression', () => {
        expect(insertCompletion('{{ prompt("") }}', 11, 11, completion('word'), caret(true, true))).toEqual({
            text: '{{ prompt("{{ word }}") }}',
            caret: 21,
        });
    });

    it('wraps a function call inside a string literal in an expression', () => {
        expect(
            insertCompletion('{{ prompt("") }}', 11, 11, completion('replace', 'function'), caret(true, true))
        ).toEqual({
            text: '{{ prompt("{{ replace() }}") }}',
            caret: 22,
        });
    });

    it('replaces a prefix inside a string literal', () => {
        expect(insertCompletion('{{ prompt("de") }}', 11, 13, completion('definition'), caret(true, true))).toEqual({
            text: '{{ prompt("{{ definition }}") }}',
            caret: 27,
        });
    });
});
