import { describe, expect, it, vi } from 'vitest';
import type { Command, Message } from '@project/common';
import { createCommandDispatcher } from '@project/extension/src/handlers/command-dispatcher';
import type { CommandHandler } from '@project/extension/src/handlers/command-handler';

const handler = (
    sender: string | string[],
    command: string | null,
    handle: CommandHandler['handle'] = () => false
): CommandHandler => ({ sender, command, handle: vi.fn(handle) });

const message = (sender: string, command: string): Command<Message> => ({ sender, message: { command } });

describe('createCommandDispatcher', () => {
    it.each<[string, CommandHandler['handle']]>([
        ['false', () => false],
        ['undefined', () => undefined],
        // Async handlers return a promise, which does not keep the channel open.
        ['a promise', () => new Promise<void>(() => {})],
    ])('replies as soon as a handler returning %s returns', (_, handle) => {
        const sendResponse = vi.fn();
        const dispatch = createCommandDispatcher([handler('video', 'sync', handle)]);

        expect(dispatch(message('video', 'sync'), {}, sendResponse)).toBeUndefined();
        expect(sendResponse).toHaveBeenCalledExactlyOnceWith(undefined);
    });

    it('leaves the reply to a handler that returns true', () => {
        let reply!: (response?: unknown) => void;
        const sendResponse = vi.fn();
        const dispatch = createCommandDispatcher([
            handler('video', 'encode', (_command, _sender, sendResponse) => {
                reply = sendResponse;
                return true;
            }),
        ]);

        expect(dispatch(message('video', 'encode'), {}, sendResponse)).toBe(true);
        expect(sendResponse).not.toHaveBeenCalled();

        reply('encoded');
        expect(sendResponse).toHaveBeenCalledExactlyOnceWith('encoded');
    });

    it('does not reply twice to a handler that replied synchronously', () => {
        const sendResponse = vi.fn();
        const dispatch = createCommandDispatcher([
            handler('page', 'current-tab', (_command, _sender, sendResponse) => {
                sendResponse(7);
                return false;
            }),
        ]);

        dispatch(message('page', 'current-tab'), {}, sendResponse);

        expect(sendResponse).toHaveBeenCalledExactlyOnceWith(7);
    });

    it('replies with the error and logs it when a handler throws', () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        const sendResponse = vi.fn();
        const error = new Error('broken');
        const dispatch = createCommandDispatcher([
            handler('video', 'sync', () => {
                throw error;
            }),
        ]);

        expect(dispatch(message('video', 'sync'), {}, sendResponse)).toBeUndefined();
        expect(sendResponse).toHaveBeenCalledExactlyOnceWith({ asbplayerError: 'broken' });
        expect(consoleError).toHaveBeenCalledWith(expect.any(String), expect.any(String), error);
        consoleError.mockRestore();
    });

    it('prefers a specific handler over the catch-all regardless of registration order', () => {
        const catchAll = handler('app', null);
        const specific = handler(['app', 'popup'], 'settings-updated');
        const dispatch = createCommandDispatcher([catchAll, specific]);

        dispatch(message('app', 'settings-updated'), {}, () => {});
        dispatch(message('popup', 'settings-updated'), {}, () => {});
        dispatch(message('app', 'other'), {}, () => {});

        expect(specific.handle).toHaveBeenCalledTimes(2);
        expect(catchAll.handle).toHaveBeenCalledExactlyOnceWith(message('app', 'other'), {}, expect.any(Function));
    });

    it('leaves messages without a handler to other listeners', () => {
        const sendResponse = vi.fn();
        const dispatch = createCommandDispatcher([handler('app', 'settings-updated')]);

        expect(dispatch(message('app', 'other'), {}, sendResponse)).toBeUndefined();
        expect(dispatch(message('offscreen', 'settings-updated'), {}, sendResponse)).toBeUndefined();
        expect(dispatch(undefined as unknown as Command<Message>, {}, sendResponse)).toBeUndefined();
        expect(sendResponse).not.toHaveBeenCalled();
    });

    it.each([
        ['command', [handler('app', 'sync'), handler(['video', 'app'], 'sync')], "'sync' from 'app'"],
        ['catch-all', [handler('app', null), handler('app', null)], "catch-all handler for sender 'app'"],
    ])('rejects a second %s handler for the same sender', (_, handlers, error) => {
        expect(() => createCommandDispatcher(handlers)).toThrow(error);
    });
});
