import { describe, expect, it } from 'vitest';
import {
    caretContext,
    filterCompletions,
    insertCompletion,
    templateCompletions,
} from '@project/common/custom-field-template';
import type { TemplateCompletion } from '@project/common/custom-field-template';

const completion = (name: string, kind: TemplateCompletion['kind'] = 'value'): TemplateCompletion => ({
    name,
    label: name,
    kind,
    requiresAnnotations: false,
});

describe('caretContext', () => {
    it('reports an identifier prefix inside an expression', () => {
        expect(caretContext('{{ de', 5)).toEqual({ inExpression: true, prefix: 'de', prefixStart: 3 });
    });

    it('reports no expression for plain text', () => {
        expect(caretContext('hello', 5)).toEqual({ inExpression: false, prefix: 'hello', prefixStart: 0 });
    });

    it('ignores a prefix that does not start with a letter', () => {
        expect(caretContext('{{ 1', 4)).toEqual({ inExpression: true, prefix: '', prefixStart: 4 });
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

    it('does not offer prompt while it is disabled', () => {
        expect(templateCompletions.map((entry) => entry.name)).not.toContain('prompt');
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
        expect(insertCompletion('S: ', 3, 3, completion('word'), false)).toEqual({
            text: 'S: {{ word }}',
            caret: 13,
        });
    });

    it('inserts a bare value inside an expression', () => {
        expect(insertCompletion('{{ wo', 3, 5, completion('word'), true)).toEqual({
            text: '{{ word',
            caret: 7,
        });
    });

    it('inserts a function call with the caret inside the parens', () => {
        expect(insertCompletion('{{ ', 3, 3, completion('replace', 'function'), true)).toEqual({
            text: '{{ replace()',
            caret: 11,
        });
    });

    it('wraps a function call outside an expression', () => {
        expect(insertCompletion('', 0, 0, completion('replace', 'function'), false)).toEqual({
            text: '{{ replace() }}',
            caret: 11,
        });
    });

    it('replaces a selection', () => {
        expect(insertCompletion('{{ wo!', 3, 6, completion('word'), true)).toEqual({
            text: '{{ word',
            caret: 7,
        });
    });
});
