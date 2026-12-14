import { expect, it } from 'vitest';
import { LogProvider } from '@project/common/util/log';
import AsbplayerV2ToVideoCommandForwardingHandler from '@project/extension/src/handlers/asbplayerv2/asbplayer-v2-to-video-command-forwarding-handler';
import { createCommandDispatcher } from '@project/extension/src/handlers/command-dispatcher';
import AppendLogsHandler from '@project/extension/src/handlers/asbplayerv2/append-logs-handler';
import GetLogsHandler from '@project/extension/src/handlers/asbplayerv2/get-logs-handler';
import { MockStorageArea } from '@project/extension/src/services/mock-storage-area';
import { SessionLogStorage } from '@project/extension/src/services/session-log-storage';

it('stores app and extension messages in the same session log history', async () => {
    const store = new SessionLogStorage(new MockStorageArea());
    const provider = new LogProvider(store);
    // The catch-all for the same sender is registered first: specific handlers must still win.
    const dispatch = createCommandDispatcher([
        new AsbplayerV2ToVideoCommandForwardingHandler(),
        new AppendLogsHandler(store),
        new GetLogsHandler(store, provider),
    ]);
    const request = (message: any) =>
        new Promise<unknown>((resolve) => {
            expect(dispatch({ sender: 'asbplayerv2', message }, {}, resolve)).toBe(true);
        });
    const appLine = { timestamp: 1, label: 'app', level: 'info' as const, msg: 'app' };
    const extensionLine = { timestamp: 2, label: 'extension', level: 'warning' as const, msg: 'extension' };

    await request({ command: 'append-logs', lines: [appLine] });
    await request({ command: 'append-logs', lines: [extensionLine] });

    expect(await request({ command: 'get-logs' })).toEqual({ lines: [appLine, extensionLine] });
    expect(dispatch({ sender: 'external-page', message: { command: 'get-logs' } }, {}, () => {})).toBeUndefined();
    expect((await store.getLogs()).lines).toEqual([appLine, extensionLine]);
});
