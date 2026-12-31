import { describe, expect, it, vi } from 'vitest';
import { expressionFunctions } from '@project/common/custom-field-template/functions';
import type { ExprFunction, ExprValue } from '@project/common/custom-field-template/functions';
import { compileTemplateUncached } from '@project/common/custom-field-template/template';
import { exprContext } from '@project/common/custom-field-template/test-context';

const asyncHelper = (
    call: (args: readonly ExprValue[]) => Promise<ExprValue> | ExprValue,
    overrides: Partial<ExprFunction> = {}
): ExprFunction => ({
    minArgs: 1,
    maxArgs: 1,
    effectful: true,
    requiresResolvedArguments: true,
    debounceMs: 600,
    call: (args) => call(args),
    ...overrides,
});

const compileWith = (source: string, ask: ExprFunction, extra: Record<string, ExprFunction> = {}) => {
    const functions = { ...expressionFunctions, ask, ...extra };
    const compiled = compileTemplateUncached(source, functions);

    if (!compiled.ok) throw new Error(compiled.errors.join('; '));

    return compiled.template;
};

describe('async helpers', () => {
    it('awaits an async helper inline', async () => {
        const template = compileWith(
            '{{ ask "hello" }}',
            asyncHelper(async () => 'answer')
        );
        const result = await template.render(exprContext());

        expect(result).toEqual({ value: 'answer', diagnostics: [], unresolved: [] });
    });

    it('descends only the taken branch', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return String(input).toUpperCase();
        });
        const template = compileWith('{{#if card_word}}{{ask "yes"}}{{else}}{{ask "no"}}{{/if}}', ask);

        const taken = await template.render(exprContext({ card_word: 'cat' }));
        expect(taken.value).toBe('YES');
        expect(calls).toEqual(['yes']);

        const fallback = await template.render(exprContext({ card_word: '' }));
        expect(fallback.value).toBe('NO');
        expect(calls).toEqual(['yes', 'no']);
    });

    it('resolves a helper in an if condition and gates the branch on its result', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return String(input) === 'yes' ? 'truthy' : '';
        });
        const template = compileWith('{{#if (ask "yes")}}taken{{else}}other{{/if}}', ask);

        const result = await template.render(exprContext());
        expect(result.value).toBe('taken');
        expect(calls).toEqual(['yes']);
    });

    it('awaits nested async helper arguments bottom-up', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return `[${String(input)}]`;
        });
        const template = compileWith('{{ ask (ask "inner") }}', ask);

        const result = await template.render(exprContext());
        expect(result.value).toBe('[[inner]]');
        expect(calls).toEqual(['inner', '[inner]']);
    });

    it('awaits async helpers inside pure helper arguments and block bodies', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return String(input).toUpperCase();
        });
        const template = compileWith('{{ trim (ask "a") }}|{{#lower}}{{ask "b"}}{{/lower}}', ask);

        const result = await template.render(exprContext());

        expect(result.value).toBe('A|b');
        expect(calls).toEqual(['a', 'b']);
    });

    it('calls pure helpers once in async helper arguments and block bodies', async () => {
        let calls = 0;
        const pure: ExprFunction = {
            minArgs: 1,
            maxArgs: 1,
            call: ([value]) => {
                ++calls;
                return String(value);
            },
        };
        const ask = asyncHelper(async ([input]) => `[${String(input)}]`);
        const template = compileWith('{{ ask (pure "a") }}|{{#ask}}{{pure "b"}}{{/ask}}', ask, { pure });

        expect((await template.render(exprContext())).value).toBe('[a]|[b]');
        expect(calls).toBe(2);
    });

    it('skips a call when a referenced context value is empty', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return 'answer';
        });
        const template = compileWith('{{ ask (format "%s-%s" card_word card_sentence) }}|{{ card_definition }}', ask);

        const result = await template.render(
            exprContext({ card_word: '', card_sentence: 'sentence', card_definition: 'cat' })
        );

        expect(result.value).toBe('|cat');
        expect(result.unresolved).toEqual(['card_word']);
        expect(calls).toEqual([]);
    });

    it('records every empty dependency referenced in the arguments', async () => {
        const ask = asyncHelper(async () => 'answer');
        const template = compileWith('{{ ask (format "%s/%s" card_word card_sentence) }}', ask);
        const result = await template.render(exprContext({ card_word: '', card_sentence: '' }));

        expect(result.value).toBe('');
        expect(result.unresolved).toEqual(['card_sentence', 'card_word']);
    });

    it('does not record missing dependencies from an untaken branch', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return 'answer';
        });
        const template = compileWith('{{#if card_word}}ok{{else}}{{ask (format "%s" card_sentence)}}{{/if}}', ask);

        const result = await template.render(exprContext({ card_word: 'cat', card_sentence: '' }));

        expect(result.value).toBe('ok');
        expect(result.unresolved).toEqual([]);
        expect(calls).toEqual([]);
    });

    it('deduplicates identical calls within one render', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return `answer:${String(input)}`;
        });
        const template = compileWith('{{ask "x"}}|{{ask "x"}}|{{ask "y"}}', ask);

        const result = await template.render(exprContext());

        expect(result.value).toBe('answer:x|answer:x|answer:y');
        expect(calls).toEqual(['x', 'y']);
    });

    it('does not share the cache across renders', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async () => {
            calls.push('call');
            return `value:${calls.length}`;
        });
        const template = compileWith('{{ask "x"}}', ask);

        expect((await template.render(exprContext())).value).toBe('value:1');
        expect((await template.render(exprContext())).value).toBe('value:2');
        expect(calls).toEqual(['call', 'call']);
    });

    it('resolves calls in source order and awaits each before starting the next', async () => {
        const events: string[] = [];
        const resolvers: Array<() => void> = [];
        const ask = asyncHelper(
            ([input]) =>
                new Promise<string>((resolve) => {
                    events.push(`start:${String(input)}`);
                    resolvers.push(() => {
                        events.push(`finish:${String(input)}`);
                        resolve(String(input));
                    });
                })
        );
        const template = compileWith('{{ask "one"}}-{{ask "two"}}', ask);
        const render = template.render(exprContext());

        await Promise.resolve();
        await Promise.resolve();
        expect(events).toEqual(['start:one']);

        resolvers[0]?.();
        await vi.waitFor(() => expect(events).toEqual(['start:one', 'finish:one', 'start:two']));

        resolvers[1]?.();
        expect((await render).value).toBe('one-two');
    });

    it('turns helper rejections into diagnostics and keeps rendering', async () => {
        const ask = asyncHelper(async () => {
            throw new Error('model unavailable');
        });
        const template = compileWith('{{ ask "x" }}{{ card_word }}', ask);

        const result = await template.render(exprContext({ card_word: '猫' }));

        expect(result.value).toBe('猫');
        expect(result.diagnostics).toEqual([
            { severity: 'error', message: 'Function "ask" failed: model unavailable' },
        ]);
    });

    it('reports pure-helper errors once in a single pass', async () => {
        const ask = asyncHelper(async ([input]) => `got:${String(input)}`);
        const broken: ExprFunction = {
            minArgs: 0,
            maxArgs: 0,
            call: () => {
                throw new Error('boom');
            },
        };
        const template = compileWith('{{ ask (broken) }}', ask, { broken });

        const result = await template.render(exprContext());

        expect(result.value).toBe('got:');
        expect(result.diagnostics).toEqual([{ severity: 'error', message: 'Function "broken" failed: boom' }]);
    });

    it('collects debounce and effect metadata from untaken branches', () => {
        const ask = asyncHelper(async () => 'answer');
        const template = compileWith('{{#if card_word}}x{{else}}{{ ask "x" }}{{/if}}', ask);

        expect(template.debounceMs).toBe(600);
        expect(template.hasEffects).toBe(true);
        expect(template.dependencies).toEqual(['card_word']);
    });

    it('supports block form and passes the rendered body verbatim', async () => {
        const inputs: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            inputs.push(String(input));
            return `[${String(input)}]`;
        });
        const template = compileWith('x{{#ask}}  hello  {{/ask}}y', ask);

        const result = await template.render(exprContext());

        expect(result.value).toBe('x[  hello  ]y');
        expect(inputs).toEqual(['  hello  ']);
    });

    it('renders values and conditionals in a block body before calling the helper', async () => {
        const ask = asyncHelper(async ([input]) => `ask(${String(input)})`);
        const template = compileWith(
            '{{#ask}}{{#if (eq card_definition "cat")}}Define {{card_word}}{{else}}none{{/if}}{{/ask}}',
            ask
        );

        expect((await template.render(exprContext({ card_word: '猫', card_definition: 'cat' }))).value).toBe(
            'ask(Define 猫)'
        );
        expect((await template.render(exprContext({ card_word: '猫', card_definition: 'dog' }))).value).toBe(
            'ask(none)'
        );
    });

    it('renders pure helpers in a block body', async () => {
        const ask = asyncHelper(async ([input]) => `ask(${String(input)})`);
        const template = compileWith('{{#ask}}{{ lower "ABC" }}{{/ask}}', ask);

        expect((await template.render(exprContext())).value).toBe('ask(abc)');
    });

    it('tracks only the taken branch and emitted values in block bodies', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return `ask(${String(input)})`;
        });
        const template = compileWith(
            '{{#ask}}{{#if card_word}}{{card_word}}{{else}}{{card_sentence}}{{/if}}{{/ask}}',
            ask
        );

        const fallback = await template.render(exprContext({ card_word: '', card_sentence: 'fallback' }));
        expect(fallback.value).toBe('ask(fallback)');
        expect(fallback.unresolved).toEqual([]);

        const taken = await template.render(exprContext({ card_word: 'cat', card_sentence: '' }));
        expect(taken.value).toBe('ask(cat)');
        expect(taken.unresolved).toEqual([]);
        expect(calls).toEqual(['fallback', 'cat']);
    });

    it('does not run nested effectful helpers when the outer block is unresolved', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return `ask(${String(input)})`;
        });
        const template = compileWith('{{#ask}}{{card_word}}{{ask "inner"}}{{/ask}}', ask);

        const result = await template.render(exprContext({ card_word: '' }));

        expect(result.value).toBe('');
        expect(result.unresolved).toEqual(['card_word']);
        expect(calls).toEqual([]);
    });

    it('skips a block call when a value referenced in the body is empty', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return 'answer';
        });
        const template = compileWith('{{#ask}}Define {{card_word}}{{/ask}}', ask);

        const result = await template.render(exprContext({ card_word: '' }));

        expect(result.value).toBe('');
        expect(result.unresolved).toEqual(['card_word']);
        expect(calls).toEqual([]);
    });

    it('resolves nested helpers inside a block body bottom-up', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return `(${String(input)})`;
        });
        const template = compileWith('{{#ask}}{{ask "inner"}}{{/ask}}', ask);

        const result = await template.render(exprContext());

        expect(result.value).toBe('((inner))');
        expect(calls).toEqual(['inner', '(inner)']);
    });

    it('deduplicates identical block and inline calls within one render', async () => {
        const calls: string[] = [];
        const ask = asyncHelper(async ([input]) => {
            calls.push(String(input));
            return `(${String(input)})`;
        });
        const template = compileWith('{{#ask}}x{{/ask}}{{ask "x"}}{{#ask}}x{{/ask}}', ask);

        const result = await template.render(exprContext());

        expect(result.value).toBe('(x)(x)(x)');
        expect(calls).toEqual(['x']);
    });

    it('deduplicates repeated pure-helper errors across calls and preview passes', async () => {
        const ask = asyncHelper(async ([input]) => `ask(${String(input)})`);
        const broken: ExprFunction = {
            minArgs: 0,
            maxArgs: 0,
            call: () => {
                throw new Error('boom');
            },
        };
        const template = compileWith('{{ broken }}{{#ask}}{{broken}}{{/ask}}', ask, { broken });

        const result = await template.render(exprContext());

        expect(result.value).toBe('ask()');
        expect(result.diagnostics).toEqual([{ severity: 'error', message: 'Function "broken" failed: boom' }]);
    });

    it('reports pure-helper errors in a block body once', async () => {
        const ask = asyncHelper(async ([input]) => `ask(${String(input)})`);
        const broken: ExprFunction = {
            minArgs: 0,
            maxArgs: 0,
            call: () => {
                throw new Error('boom');
            },
        };
        const template = compileWith('{{#ask}}a{{broken}}b{{/ask}}', ask, { broken });

        const result = await template.render(exprContext());

        expect(result.value).toBe('ask(ab)');
        expect(result.diagnostics).toEqual([{ severity: 'error', message: 'Function "broken" failed: boom' }]);
    });

    it('rejects inline arguments and else on block helpers', () => {
        const ask = asyncHelper(async () => 'answer');
        const functions = { ...expressionFunctions, ask };
        const withArgs = compileTemplateUncached('{{#ask "x"}}body{{/ask}}', functions);
        const withElse = compileTemplateUncached('{{#ask}}a{{else}}b{{/ask}}', functions);

        expect(withArgs.ok).toBe(false);
        if (!withArgs.ok) expect(withArgs.errors.join(' ')).toMatch(/does not accept arguments/);
        expect(withElse.ok).toBe(false);
        if (!withElse.ok) expect(withElse.errors.join(' ')).toMatch(/not allowed in \{\{#ask\}\}/);
    });
});
