import { afterEach, expect, it } from 'vitest';
import type { Command, Message } from '@project/common';
import type { DictionaryDB } from '@project/common/dictionary-db/dictionary-db';
import type TabRegistry from '@project/extension/src/services/tab-registry';
import { createCommandDispatcher } from '@project/extension/src/handlers/command-dispatcher';
import DictionaryHandler from '@project/extension/src/handlers/dictionary/dictionary-handler';
import { request } from '@project/extension/src/services/messaging';

/**
 * Delivers runtime messages to the background and settles with its reply, as the browser does when the
 * background is the only receiver that replies.
 */
const connectBackground = (dictionaryDB: Partial<DictionaryDB>) => {
    const dispatch = createCommandDispatcher([new DictionaryHandler(dictionaryDB as DictionaryDB, {} as TabRegistry)]);
    (globalThis as any).browser = {
        runtime: {
            sendMessage: (command: Command<Message>) => new Promise((resolve) => dispatch(command, {}, resolve)),
        },
    };
};

afterEach(() => {
    delete (globalThis as any).browser;
});

const getBulk = {
    sender: 'asbplayer-dictionary',
    message: { command: 'dictionary-get-bulk', profile: undefined, track: 0, tokens: ['語'] },
};

it('replies with the result of a dictionary operation', async () => {
    connectBackground({ getBulk: async () => ({}) });

    await expect(request(getBulk)).resolves.toEqual({});
});

it('rejects the request with the reason a dictionary operation failed', async () => {
    connectBackground({
        getBulk: async () => {
            throw new Error('Database closed');
        },
    });

    await expect(request(getBulk)).rejects.toThrow('Database closed');
});
