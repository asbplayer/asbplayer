/**
 * Runs a single prompt through the browser's built-in Prompt API. Each call gets
 * a throwaway session: prompts are independent, so there is no conversation to
 * preserve and no context window to exhaust.
 */

interface PromptSession {
    prompt(input: string, options?: { readonly signal?: AbortSignal }): Promise<string>;
    destroy(): void;
}

interface PromptLanguageModel {
    availability(): Promise<string>;
    create(options?: { readonly signal?: AbortSignal }): Promise<PromptSession>;
}

const builtInLanguageModel = (): PromptLanguageModel | undefined =>
    (globalThis as { LanguageModel?: PromptLanguageModel }).LanguageModel;

let tail: Promise<unknown> = Promise.resolve();

/**
 * Serializes prompt calls. On-device inference does not run sessions
 * concurrently, and callers may fire several prompts in the same tick.
 */
const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const result = tail.then(run, run);
    tail = result.catch(() => undefined);
    return result;
};

const runPrompt = async (text: string): Promise<string> => {
    const languageModel = builtInLanguageModel();

    if (languageModel === undefined) {
        throw new Error('The built-in AI Prompt API is not available in this browser');
    }

    const availability = await languageModel.availability();

    if (availability !== 'available') {
        throw new Error(
            availability === 'unavailable'
                ? 'The built-in AI model is not available on this device'
                : 'The built-in AI model has not finished downloading'
        );
    }

    const session = await languageModel.create();

    try {
        return (await session.prompt(text)).trim();
    } finally {
        session.destroy();
    }
};

export function promptText(text: string): Promise<string> {
    if (text.trim() === '') return Promise.resolve('');

    return serial(() => runPrompt(text));
}
