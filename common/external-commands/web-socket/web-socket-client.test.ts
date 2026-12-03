import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { WebSocketClient } from '@project/common/external-commands';
import type { SeekTimestampCommand, WebSocketClientOptions } from '@project/common/external-commands';
import openRpcDocument from '@project/common/external-commands/openrpc-document';
import { FakeWebSocket } from '@project/common/external-commands/web-socket/fake-web-socket';

const url = 'ws://example.com:1234/socket';

const command = (name: string, messageId: string, body: any = {}) => JSON.stringify({ command: name, messageId, body });
const jsonRpcRequest = (method: string, id: string, params: any = {}) =>
    JSON.stringify({ jsonrpc: '2.0', method, id, params });
const jsonRpcNotification = (method: string, params: any = {}) => JSON.stringify({ jsonrpc: '2.0', method, params });

const deferred = () => {
    let resolve!: () => void;
    let reject!: (error: any) => void;
    const promise = new Promise<void>((res, rej) => {
        resolve = () => res();
        reject = rej;
    });
    return { promise, resolve, reject };
};

let client: WebSocketClient;

const connect = async (options?: WebSocketClientOptions) => {
    client = new WebSocketClient(undefined, options);
    const bound = client.bind(url);
    const socket = FakeWebSocket.last;
    socket.open();
    await bound;
    return socket;
};

// Keep the spies suite-scoped because unbind rejections log on a later microtask.
beforeAll(() => {
    for (const method of ['log', 'info'] as const) {
        jest.spyOn(console, method).mockImplementation(() => undefined);
    }
});

afterAll(() => {
    jest.restoreAllMocks();
});

beforeEach(() => {
    FakeWebSocket.reset();
    (globalThis as any).WebSocket = FakeWebSocket;
});

afterEach(() => {
    client?.unbind();
    jest.useRealTimers();
});

describe('connection', () => {
    it('connects to the configured URL and pings on open', async () => {
        const socket = await connect();

        expect(socket.url).toEqual(url);
        expect(socket.sent).toEqual(['PING']);
    });

    it('resolves pending pings when a PONG is received', async () => {
        const socket = await connect();
        const pinged = client.ping();

        await socket.receive('PONG');

        await expect(pinged).resolves.toBeUndefined();
    });

    it('rejects a ping when the socket is not open', async () => {
        const socket = await connect();
        socket.readyState = socket.CLOSED;

        await expect(client.ping()).rejects.toEqual('Not connected');
    });
});

describe('command dispatch', () => {
    it('dispatches mine-subtitle and responds with the handler result', async () => {
        const socket = await connect();
        const onMineSubtitle = jest.fn(async () => true);
        client.setHandlers({ onMineSubtitle: onMineSubtitle });

        await socket.receive(command('mine-subtitle', 'm1', { fields: { Word: 'ねこ' }, postMineAction: 1 }));

        expect(onMineSubtitle).toHaveBeenCalledWith({
            command: 'mine-subtitle',
            messageId: 'm1',
            body: { fields: { Word: 'ねこ' }, postMineAction: 1 },
        });
        expect(socket.sentCommands).toEqual([{ command: 'response', messageId: 'm1', body: { published: true } }]);
    });

    it('does not respond to mine-subtitle when it is not handled', async () => {
        const socket = await connect();

        await socket.receive(command('mine-subtitle', 'm2', { fields: {}, postMineAction: 0 }));

        expect(socket.sentCommands).toEqual([]);
    });

    it('responds with published false when the mine-subtitle handler returns false', async () => {
        const socket = await connect();
        client.setHandlers({ onMineSubtitle: async () => false });

        await socket.receive(command('mine-subtitle', 'm3', { fields: {}, postMineAction: 0 }));

        expect(socket.sentCommands).toEqual([{ command: 'response', messageId: 'm3', body: { published: false } }]);
    });

    it('dispatches load-subtitles and responds with an empty body', async () => {
        const socket = await connect();
        const onLoadSubtitles = jest.fn(async () => {});
        client.setHandlers({ onLoadSubtitles: onLoadSubtitles });
        const files = [{ base64: 'AAA', name: 'a.srt' }];

        await socket.receive(command('load-subtitles', 'l1', { files }));

        expect(onLoadSubtitles).toHaveBeenCalledWith({
            command: 'load-subtitles',
            messageId: 'l1',
            body: { files },
        });
        expect(socket.sentCommands).toEqual([{ command: 'response', messageId: 'l1', body: {} }]);
    });

    it('does not respond to load-subtitles when it is not handled', async () => {
        const socket = await connect();

        await socket.receive(command('load-subtitles', 'l2', {}));

        expect(socket.sentCommands).toEqual([]);
    });

    it('dispatches seek-timestamp and responds with an empty body', async () => {
        const socket = await connect();
        const onSeekTimestamp = jest.fn(async () => {});
        client.setHandlers({ onSeekTimestamp: onSeekTimestamp });

        await socket.receive(command('seek-timestamp', 's1', { timestamp: 12.5, mediaId: 'abc' }));

        expect(onSeekTimestamp).toHaveBeenCalledWith({
            command: 'seek-timestamp',
            messageId: 's1',
            body: { timestamp: 12.5, mediaId: 'abc' },
        });
        expect(socket.sentCommands).toEqual([{ command: 'response', messageId: 's1', body: {} }]);
    });

    it('does not respond to seek-timestamp when it is not handled', async () => {
        const socket = await connect();

        await socket.receive(command('seek-timestamp', 's2', { timestamp: 1 }));

        expect(socket.sentCommands).toEqual([]);
    });

    it('dispatches get-bound-media and responds with the returned media', async () => {
        const socket = await connect();
        const media = [{ id: 'a', type: 'streaming' as const, loadedSubtitles: [], active: true }];
        client.setHandlers({ onGetBoundMedia: async () => media });

        await socket.receive(command('get-bound-media', 'b1'));

        expect(socket.sentCommands).toEqual([{ command: 'response', messageId: 'b1', body: { media } }]);
    });

    it('does not respond to get-bound-media when it is not handled', async () => {
        const socket = await connect();

        await socket.receive(command('get-bound-media', 'b2'));

        expect(socket.sentCommands).toEqual([]);
    });

    it('dispatches get-subtitles with the requested media and tracks', async () => {
        const socket = await connect();
        const subtitles = [{ text: 'ねこ', start: 0, end: 100, track: 1 }];
        const onGetSubtitles = jest.fn(async () => subtitles);
        client.setHandlers({ onGetSubtitles: onGetSubtitles });

        await socket.receive(command('get-subtitles', 'g1', { mediaId: 'abc', trackNumbers: [1] }));

        expect(onGetSubtitles).toHaveBeenCalledWith('abc', [1]);
        expect(socket.sentCommands).toEqual([{ command: 'response', messageId: 'g1', body: { subtitles } }]);
    });

    it('dispatches get-subtitles with undefined arguments when the body is empty', async () => {
        const socket = await connect();
        const onGetSubtitles = jest.fn(async () => []);
        client.setHandlers({ onGetSubtitles: onGetSubtitles });

        await socket.receive(command('get-subtitles', 'g2'));

        expect(onGetSubtitles).toHaveBeenCalledWith(undefined, undefined);
    });

    it('does not respond to get-subtitles when it is not handled', async () => {
        const socket = await connect();

        await socket.receive(command('get-subtitles', 'g3'));

        expect(socket.sentCommands).toEqual([]);
    });

    it('dispatches get-playback-state with the requested media', async () => {
        const socket = await connect();
        const playbackState = {
            currentTimeMs: 1500,
            paused: true,
            playbackRate: 1,
            subtitlesRevision: 3,
            sampledAt: 1700000000000,
        };
        const onGetPlaybackState = jest.fn(async () => playbackState);
        client.setHandlers({ onGetPlaybackState });

        await socket.receive(command('get-playback-state', 'p1', { mediaId: 'abc' }));

        expect(onGetPlaybackState).toHaveBeenCalledWith('abc');
        expect(socket.sentCommands).toEqual([{ command: 'response', messageId: 'p1', body: { playbackState } }]);
    });

    it('responds without a playback state when no media matches', async () => {
        const socket = await connect();
        client.setHandlers({ onGetPlaybackState: jest.fn(async () => undefined) });

        await socket.receive(command('get-playback-state', 'p2'));

        expect(socket.sentCommands).toEqual([
            { command: 'response', messageId: 'p2', body: { playbackState: undefined } },
        ]);
    });

    it('ignores unknown commands', async () => {
        const socket = await connect();

        await socket.receive(command('not-a-command', 'u1'));

        expect(socket.sentCommands).toEqual([]);
    });

    it('preserves the message ID exactly', async () => {
        const socket = await connect();
        const messageId = 'aBc-123_ねこ/#?';
        client.setHandlers({ onSeekTimestamp: async () => {} });

        await socket.receive(command('seek-timestamp', messageId, { timestamp: 0 }));

        expect(socket.sentCommands[0].messageId).toEqual(messageId);
    });

    it('does not respond when a handler rejects', async () => {
        const socket = await connect();
        client.setHandlers({
            onSeekTimestamp: async () => {
                throw new Error('handler failed');
            },
        });

        await expect(socket.receive(command('seek-timestamp', 's3', { timestamp: 0 }))).rejects.toThrow(
            'handler failed'
        );
        expect(socket.sentCommands).toEqual([]);
    });

    it('answers payloads that are not valid JSON with a parse error', async () => {
        const socket = await connect();

        await socket.receive('not json');

        expect(socket.sentCommands).toEqual([
            { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } },
        ]);
    });

    it('removes only the handlers a registration added when it is cleaned up', async () => {
        const socket = await connect();
        const unsetSeek = client.setHandlers({ onSeekTimestamp: async () => {} });
        const unsetLoad = client.setHandlers({ onLoadSubtitles: async () => {} });
        client.setHandlers({ onLoadSubtitles: async () => {} });

        unsetSeek();
        unsetLoad();
        await socket.receive(command('seek-timestamp', 's', { timestamp: 1 }));
        await socket.receive(command('load-subtitles', 'l', {}));

        expect(socket.sentCommands).toEqual([{ command: 'response', messageId: 'l', body: {} }]);
    });

    it('ignores commands outside the ones it was created to accept', async () => {
        const socket = await connect({ commands: ['seek-timestamp'] });
        client.setHandlers({ onSeekTimestamp: async () => {}, onGetBoundMedia: async () => [] });

        await socket.receive(command('get-bound-media', 'b'));
        await socket.receive(command('seek-timestamp', 's', { timestamp: 1 }));

        expect(socket.sentCommands).toEqual([{ command: 'response', messageId: 's', body: {} }]);
    });

    it('completes concurrent commands independently and out of order', async () => {
        const socket = await connect();
        const slow = deferred();
        const fast = deferred();
        client.setHandlers({
            onSeekTimestamp: async ({ messageId }: SeekTimestampCommand) => {
                await (messageId === 'slow' ? slow : fast).promise;
            },
        });

        const slowDispatch = socket.receive(command('seek-timestamp', 'slow', { timestamp: 1 }));
        const fastDispatch = socket.receive(command('seek-timestamp', 'fast', { timestamp: 2 }));

        fast.resolve();
        await fastDispatch;
        expect(socket.sentCommands.map((response) => response.messageId)).toEqual(['fast']);

        slow.resolve();
        await slowDispatch;
        expect(socket.sentCommands.map((response) => response.messageId)).toEqual(['fast', 'slow']);
    });
});

describe('JSON-RPC command dispatch', () => {
    it('dispatches a JSON-RPC request and responds with a result', async () => {
        const socket = await connect();
        const onMineSubtitle = jest.fn(async () => true);
        client.setHandlers({ onMineSubtitle });

        await socket.receive(jsonRpcRequest('mine-subtitle', 'm1', { fields: { Word: 'ねこ' }, postMineAction: 1 }));

        expect(onMineSubtitle).toHaveBeenCalledWith({
            command: 'mine-subtitle',
            messageId: 'm1',
            body: { fields: { Word: 'ねこ' }, postMineAction: 1 },
        });
        expect(socket.sentCommands).toEqual([{ jsonrpc: '2.0', id: 'm1', result: { published: true } }]);
    });

    it('dispatches a JSON-RPC notification without responding', async () => {
        const socket = await connect();
        const onMineSubtitle = jest.fn(async () => false);
        client.setHandlers({ onMineSubtitle });

        await socket.receive(jsonRpcNotification('mine-subtitle', { fields: {}, postMineAction: 2 }));

        expect(onMineSubtitle).toHaveBeenCalled();
        expect(socket.sentCommands).toEqual([]);
    });

    it('answers unknown JSON-RPC methods with method not found', async () => {
        const socket = await connect();

        await socket.receive(jsonRpcRequest('not-a-command', 'u1'));

        expect(socket.sentCommands).toEqual([
            { jsonrpc: '2.0', id: 'u1', error: { code: -32601, message: 'Method not found' } },
        ]);
    });

    it('answers unhandled JSON-RPC methods with method not found', async () => {
        const socket = await connect();

        await socket.receive(jsonRpcRequest('get-bound-media', 'b1'));

        expect(socket.sentCommands).toEqual([
            { jsonrpc: '2.0', id: 'b1', error: { code: -32601, message: 'Method not found' } },
        ]);
    });

    it('answers invalid JSON-RPC params with invalid params', async () => {
        const socket = await connect();
        const onMineSubtitle = jest.fn(async () => true);
        client.setHandlers({ onMineSubtitle });

        await socket.receive(jsonRpcRequest('mine-subtitle', 'm2', { fields: {}, postMineAction: 99 }));

        expect(onMineSubtitle).not.toHaveBeenCalled();
        expect(socket.sentCommands[0]).toMatchObject({
            jsonrpc: '2.0',
            id: 'm2',
            error: { code: -32602, message: 'Invalid params' },
        });
    });

    it('answers handler failures with an internal error', async () => {
        const socket = await connect();
        client.setHandlers({
            onSeekTimestamp: async () => {
                throw new Error('handler failed');
            },
        });

        await socket.receive(jsonRpcRequest('seek-timestamp', 's1', { timestamp: 0 }));

        expect(socket.sentCommands).toEqual([
            {
                jsonrpc: '2.0',
                id: 's1',
                error: { code: -32603, message: 'Internal error', data: 'handler failed' },
            },
        ]);
    });

    it('answers handler results that violate the result schema with an internal error', async () => {
        const socket = await connect();
        client.setHandlers({
            onGetBoundMedia: async () => [{ id: 1 } as any],
        });

        await socket.receive(jsonRpcRequest('get-bound-media', 'b1'));

        expect(socket.sentCommands[0]).toMatchObject({
            jsonrpc: '2.0',
            id: 'b1',
            error: { code: -32603, message: 'Internal error' },
        });
    });

    it('does not answer a JSON-RPC notification when the handler rejects', async () => {
        const socket = await connect();
        client.setHandlers({
            onSeekTimestamp: async () => {
                throw new Error('handler failed');
            },
        });

        await socket.receive(jsonRpcNotification('seek-timestamp', { timestamp: 0 }));

        expect(socket.sentCommands).toEqual([]);
    });

    it('ignores JSON-RPC commands outside the ones it was created to accept', async () => {
        const socket = await connect({ commands: ['seek-timestamp'] });
        client.setHandlers({ onSeekTimestamp: async () => {}, onGetBoundMedia: async () => [] });

        await socket.receive(jsonRpcRequest('get-bound-media', 'b2'));
        await socket.receive(jsonRpcRequest('seek-timestamp', 's2', { timestamp: 1 }));

        expect(socket.sentCommands).toEqual([{ jsonrpc: '2.0', id: 's2', result: {} }]);
    });

    it('answers client-info with the supported protocols', async () => {
        const socket = await connect({ commands: ['seek-timestamp'] });

        await socket.receive(jsonRpcRequest('client-info', 'probe'));

        expect(socket.sentCommands).toEqual([{ jsonrpc: '2.0', id: 'probe', result: { protocols: ['jsonrpc-2.0'] } }]);
    });

    it('does not answer client-info notifications', async () => {
        const socket = await connect();

        await socket.receive(jsonRpcNotification('client-info'));

        expect(socket.sentCommands).toEqual([]);
    });

    it('answers rpc.discover even when the commands filter is active', async () => {
        const socket = await connect({ commands: ['seek-timestamp'] });

        await socket.receive(jsonRpcRequest('rpc.discover', 'probe'));

        expect(socket.sentCommands).toEqual([
            {
                jsonrpc: '2.0',
                id: 'probe',
                result: openRpcDocument,
            },
        ]);
    });

    it('does not answer rpc.discover notifications', async () => {
        const socket = await connect();

        await socket.receive(jsonRpcNotification('rpc.discover'));

        expect(socket.sentCommands).toEqual([]);
    });

    it('ignores JSON-RPC responses', async () => {
        const socket = await connect();

        await socket.receive(JSON.stringify({ jsonrpc: '2.0', id: 'r1', result: {} }));

        expect(socket.sentCommands).toEqual([]);
    });

    it('answers invalid JSON-RPC envelopes with invalid request', async () => {
        const socket = await connect();

        await socket.receive(JSON.stringify({ jsonrpc: '2.0', method: 'seek-timestamp', id: 1 }));

        expect(socket.sentCommands).toEqual([
            { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } },
        ]);
    });

    it('answers valid JSON that is not an object with invalid request', async () => {
        const socket = await connect();

        await socket.receive('null');
        await socket.receive('[]');

        expect(socket.sentCommands).toEqual([
            { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } },
            { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } },
        ]);
    });
});

describe('reconnect and unbind', () => {
    it('reconnects and rejects pending pings when no PONG arrives', async () => {
        jest.useFakeTimers();
        const socket = await connect();
        const pinged = client.ping();

        jest.advanceTimersByTime(10000);

        await expect(pinged).rejects.toEqual('Timed out');
        expect(FakeWebSocket.instances).toHaveLength(2);
        expect(socket.readyState).toEqual(socket.CLOSED);

        // Let the replacement connection finish so unbind has nothing left pending.
        FakeWebSocket.last.open();
    });

    it('pings on the interval while PONGs keep arriving', async () => {
        jest.useFakeTimers();
        const socket = await connect();

        await socket.receive('PONG');
        jest.advanceTimersByTime(10000);

        expect(FakeWebSocket.instances).toHaveLength(1);
        expect(socket.sent).toEqual(['PING', 'PING']);
    });

    it('closes the socket and rejects pending pings on unbind', async () => {
        const socket = await connect();
        const pinged = client.ping();

        client.unbind();

        await expect(pinged).rejects.toEqual('Disconnecting');
        expect(socket.readyState).toEqual(socket.CLOSED);
        expect(client.socket).toBeUndefined();
    });

    it('does not log an error during expected teardown', async () => {
        const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
        await connect();

        client.unbind();
        await Promise.resolve();
        await Promise.resolve();

        expect(errors).not.toHaveBeenCalled();
        errors.mockRestore();
    });

    it('stops the ping interval on unbind', async () => {
        jest.useFakeTimers();
        const socket = await connect();

        client.unbind();
        jest.advanceTimersByTime(30000);

        expect(FakeWebSocket.instances).toHaveLength(1);
        expect(socket.sent).toEqual(['PING']);
    });
});
