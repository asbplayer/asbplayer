import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { errorReply, request, requestFromTab, send, sendToTab } from '@project/extension/src/services/messaging';

const command = { sender: 'asbplayerv2', message: { command: 'get-logs' } };

let runtimeSendMessage: Mock;
let tabsSendMessage: Mock;

beforeEach(() => {
    runtimeSendMessage = vi.fn(async () => undefined);
    tabsSendMessage = vi.fn(async () => undefined);
    (globalThis as any).browser = {
        runtime: { sendMessage: runtimeSendMessage },
        tabs: { sendMessage: tabsSendMessage },
    };
});

afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as any).browser;
});

describe('send', () => {
    it.each([
        ['rejects', () => Promise.reject(new Error('Receiving end does not exist'))],
        [
            'throws',
            () => {
                throw new Error('Extension context invalidated');
            },
        ],
    ])('ignores a delivery that %s', async (_, deliver) => {
        const unhandled: unknown[] = [];
        const track = (reason: unknown) => unhandled.push(reason);
        process.on('unhandledRejection', track);
        // Plain functions: a vi.fn observes the promises it returns, which marks their rejections handled
        (globalThis as any).browser = { runtime: { sendMessage: deliver }, tabs: { sendMessage: deliver } };

        try {
            send(command);
            sendToTab(1, command);
            await new Promise((resolve) => setTimeout(resolve));

            expect(unhandled).toEqual([]);
        } finally {
            process.off('unhandledRejection', track);
        }
    });
});

describe('request', () => {
    it('resolves with the reply', async () => {
        runtimeSendMessage.mockResolvedValue({ lines: [] });

        await expect(request(command)).resolves.toEqual({ lines: [] });
    });

    it('rejects with the message of an error reply', async () => {
        runtimeSendMessage.mockResolvedValue(errorReply(new Error('Database closed')));

        await expect(request(command)).rejects.toThrow('Database closed');
    });

    it('rejects when the browser throws instead of returning a promise', async () => {
        runtimeSendMessage.mockImplementation(() => {
            throw new Error('Extension context invalidated');
        });

        await expect(request(command)).rejects.toThrow('Extension context invalidated');
    });

    it('rejects naming the command when no reply arrives within the default timeout', async () => {
        vi.useFakeTimers();
        runtimeSendMessage.mockReturnValue(new Promise(() => {}));

        const assertion = expect(request(command)).rejects.toThrow("No reply to 'get-logs' within 60000 ms");
        await vi.advanceTimersByTimeAsync(60_000);
        await assertion;
    });

    it('waits for as long as the receiver takes when the timeout is disabled', async () => {
        vi.useFakeTimers();
        let respond: (response: unknown) => void = () => {};
        runtimeSendMessage.mockReturnValue(new Promise((resolve) => (respond = resolve)));

        const reply = request(command, { timeoutMs: null });
        await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
        respond('encoded');

        await expect(reply).resolves.toBe('encoded');
    });
});

describe('requestFromTab', () => {
    it('asks the given frame of the tab', async () => {
        tabsSendMessage.mockResolvedValue(true);

        await expect(requestFromTab(3, command, { frameId: 0 })).resolves.toBe(true);
        expect(tabsSendMessage).toHaveBeenCalledWith(3, command, { frameId: 0 });
    });
});
