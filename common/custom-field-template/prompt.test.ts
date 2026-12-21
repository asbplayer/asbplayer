import { afterEach, describe, expect, it, vi } from 'vitest';
import { promptText } from '@project/common/custom-field-template/prompt';
import { compileTemplate } from '@project/common/custom-field-template';
import { exprContext } from '@project/common/custom-field-template/test-context';

interface FakeSession {
    readonly prompt: ReturnType<typeof vi.fn>;
    readonly destroy: ReturnType<typeof vi.fn>;
}

const installLanguageModel = (options: {
    availability?: string;
    prompt?: (input: string) => Promise<string>;
}): { create: ReturnType<typeof vi.fn>; sessions: FakeSession[] } => {
    const sessions: FakeSession[] = [];
    const create = vi.fn(async () => {
        const session: FakeSession = {
            prompt: vi.fn(options.prompt ?? (async (input: string) => input)),
            destroy: vi.fn(),
        };
        sessions.push(session);
        return session;
    });

    vi.stubGlobal('LanguageModel', {
        availability: vi.fn(async () => options.availability ?? 'available'),
        create,
    });

    return { create, sessions };
};

const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((resolver) => {
        resolve = resolver;
    });
    return { promise, resolve };
};

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('promptText', () => {
    it('runs one throwaway session and trims the result', async () => {
        const fake = installLanguageModel({ prompt: async () => '  hello  ' });

        await expect(promptText('say hello')).resolves.toBe('hello');
        expect(fake.create).toHaveBeenCalledTimes(1);
        expect(fake.sessions).toHaveLength(1);
        expect(fake.sessions[0].destroy).toHaveBeenCalledTimes(1);
    });

    it('does not call the model for an empty prompt', async () => {
        const fake = installLanguageModel({});

        await expect(promptText('   ')).resolves.toBe('');
        expect(fake.create).not.toHaveBeenCalled();
    });

    it('reports a missing Prompt API', async () => {
        await expect(promptText('hi')).rejects.toThrow('not available in this browser');
    });

    it('reports an unavailable model', async () => {
        installLanguageModel({ availability: 'unavailable' });

        await expect(promptText('hi')).rejects.toThrow('not available on this device');
    });

    it('reports a model that is still downloading', async () => {
        installLanguageModel({ availability: 'downloadable' });

        await expect(promptText('hi')).rejects.toThrow('has not finished downloading');
    });

    it('serializes concurrent prompts', async () => {
        const first = deferred<string>();
        const fake = installLanguageModel({
            prompt: (input) => (input === 'one' ? first.promise : Promise.resolve('two')),
        });

        const one = promptText('one');
        const two = promptText('two');

        await vi.waitFor(() => expect(fake.create).toHaveBeenCalledTimes(1));
        expect(fake.sessions).toHaveLength(1);

        first.resolve('done');

        await expect(one).resolves.toBe('done');
        await expect(two).resolves.toBe('two');
        expect(fake.create).toHaveBeenCalledTimes(2);
    });
});

// Skipped while the LLM integration is disabled. Restore these with the `prompt`
// registration and the final test below.
describe.skip('prompt in templates', () => {
    it('interpolates the prompt text and renders the result', async () => {
        installLanguageModel({ prompt: async (input) => `answer: ${input}` });
        const compiled = compileTemplate('{{ prompt (format "define %s" card_word) }}');

        if (!compiled.ok) throw new Error(compiled.errors.join(', '));

        const result = await compiled.template.render(exprContext({ card_word: '猫' }));

        expect(result.value).toBe('answer: define 猫');
        expect(result.diagnostics).toEqual([]);
    });

    it('is debounced', () => {
        const compiled = compileTemplate('{{ prompt "x" }}');

        if (!compiled.ok) throw new Error(compiled.errors.join(', '));

        expect(compiled.template.debounceMs).toBeGreaterThan(0);
    });

    it('renders empty with a diagnostic when the model is unavailable', async () => {
        const compiled = compileTemplate('{{ prompt "x" }}');

        if (!compiled.ok) throw new Error(compiled.errors.join(', '));

        const result = await compiled.template.render(exprContext());

        expect(result.value).toBe('');
        expect(result.diagnostics[0]?.message).toContain('not available in this browser');
    });

    it('requires exactly one argument', () => {
        expect(compileTemplate('{{ prompt }}').ok).toBe(false);
        expect(compileTemplate('{{ prompt "a" "b" }}').ok).toBe(false);
    });
});

describe.skip('prompt dependencies', () => {
    const compiledPrompt = (source: string) => {
        const compiled = compileTemplate(source);

        if (!compiled.ok) throw new Error(compiled.errors.join(', '));

        return compiled.template;
    };

    it('does not run when an interpolated value is empty', async () => {
        const fake = installLanguageModel({});
        const template = compiledPrompt('{{ prompt (format "define %s" card_word) }}');

        const result = await template.render(exprContext({ card_word: '' }));

        expect(result.value).toBe('');
        expect(result.unresolved).toEqual(['card_word']);
        expect(fake.create).not.toHaveBeenCalled();
    });

    it('does not run when a referenced value is missing', async () => {
        const fake = installLanguageModel({});
        const template = compiledPrompt('{{ prompt (format "define %s in %s" card_word card_sentence) }}');

        const result = await template.render(exprContext({ card_word: '猫' }));

        expect(result.value).toBe('');
        expect(result.unresolved).toEqual(['card_sentence']);
        expect(fake.create).not.toHaveBeenCalled();
    });

    it('does not run when the empty value is referenced inside a block', async () => {
        const fake = installLanguageModel({});
        const template = compiledPrompt('{{ prompt (format "about %s" card_word) }}');

        const result = await template.render(exprContext({ card_word: '' }));

        expect(result.value).toBe('');
        expect(result.unresolved).toEqual(['card_word']);
        expect(fake.create).not.toHaveBeenCalled();
    });

    it('runs when the prompt references no values', async () => {
        const fake = installLanguageModel({ prompt: async (input) => input });
        const template = compiledPrompt('{{ prompt "hello" }}');

        const result = await template.render(exprContext({ card_definition: '' }));

        expect(result.value).toBe('hello');
        expect(result.unresolved).toEqual([]);
        expect(fake.create).toHaveBeenCalledTimes(1);
    });

    it('ignores empty values outside the prompt', async () => {
        installLanguageModel({ prompt: async (input) => `answer: ${input}` });
        const template = compiledPrompt('{{ prompt "hi" }}{{ card_definition }}');

        const result = await template.render(exprContext({ card_definition: '' }));

        expect(result.value).toBe('answer: hi');
    });
});

it('is not exposed to templates while the LLM integration is disabled', () => {
    const compiled = compileTemplate('{{ prompt "hi" }}');

    expect(compiled.ok).toBe(false);

    if (!compiled.ok) expect(compiled.errors.join(' ')).toContain('Unknown function "prompt"');
});
