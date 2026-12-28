import { afterEach, expect, it, vi } from 'vitest';
import UiFrame from '@project/extension/src/services/ui-frame';

vi.mock('@project/extension/src/services/build-flags', () => ({ isFirefoxBuild: false }));

const announceReady = (frame: HTMLIFrameElement) => {
    window.dispatchEvent(
        new MessageEvent('message', {
            source: frame.contentWindow,
            data: { sender: 'asbplayer-frame', message: { command: 'ready', frameId: 'child' } },
        })
    );
};

afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
});

it('hides a new frame and makes concurrent callers wait for the same ready child', async () => {
    const child = Promise.withResolvers<HTMLIFrameElement>();
    const frame = new UiFrame(async (element) => {
        child.resolve(element);
    });
    try {
        const first = frame.bind();
        const second = frame.bind();
        const client = frame.client();
        const element = await child.promise;
        frame.show();
        expect(frame.hidden).toBe(true);
        expect(frame.clientIfLoaded).toBeUndefined();
        expect(document.querySelectorAll('iframe')).toHaveLength(1);

        announceReady(element);
        await expect(Promise.all([first, second])).resolves.toEqual([true, false]);
        expect(await client).toBe(frame.clientIfLoaded);
        frame.show();
        expect(frame.hidden).toBe(false);
    } finally {
        frame.unbind();
    }
});

it('accepts readiness sent during initialization and allows a retry after a timeout', async () => {
    vi.useFakeTimers();
    let childShouldReply = false;
    const frame = new UiFrame(async (element) => {
        if (childShouldReply) announceReady(element);
    });
    try {
        const result = expect(frame.bind()).rejects.toMatchObject({ name: 'TimeoutError' });
        await vi.advanceTimersByTimeAsync(10_000);
        await result;
        expect(frame.clientIfLoaded).toBeUndefined();
        expect(document.querySelector('iframe')).toBeNull();

        childShouldReply = true;
        await expect(frame.bind()).resolves.toBe(true);
        expect(frame.clientIfLoaded).toBeDefined();
    } finally {
        frame.unbind();
    }
});

it('rejects pending callers when a frame is removed', async () => {
    const frame = new UiFrame(async () => {});
    const binding = expect(frame.bind()).rejects.toMatchObject({ name: 'AbortError' });
    const client = expect(frame.client()).rejects.toMatchObject({ name: 'AbortError' });
    frame.unbind();
    await Promise.all([binding, client]);
    expect(document.querySelector('iframe')).toBeNull();
    expect(frame.clientIfLoaded).toBeUndefined();
});
