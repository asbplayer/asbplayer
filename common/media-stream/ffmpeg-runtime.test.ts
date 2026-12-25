/** @vitest-environment node */
import { expect, it, vi } from 'vitest';
import type { FfmpegRuntime, FfmpegSession, FfmpegSessionState } from '@project/ffmpeg';
import { createSharedPlaybackRuntimeAcquirer } from '@project/common/media-stream/ffmpeg-runtime';

const createFakeSession = (id: string, loadImpl?: (options?: { signal?: AbortSignal }) => Promise<FfmpegRuntime>) => {
    const runtime = { id } as unknown as FfmpegRuntime;
    let state: FfmpegSessionState = 'new';
    const dispose = vi.fn(() => {
        state = 'disposed';
    });
    const session: FfmpegSession = {
        id,
        get state() {
            return state;
        },
        load: vi.fn(async (options) => {
            if (loadImpl) return loadImpl(options);
            state = 'ready';
            return runtime;
        }),
        dispose,
    };
    return {
        session,
        runtime,
        dispose,
        setState: (next: FfmpegSessionState) => {
            state = next;
        },
    };
};

it('shares one session across concurrent callers and disposes it only after the last release', async () => {
    const created: ReturnType<typeof createFakeSession>[] = [];
    const acquire = createSharedPlaybackRuntimeAcquirer(() => {
        const fake = createFakeSession(`session-${created.length + 1}`);
        created.push(fake);
        return fake.session;
    });

    const first = await acquire(new AbortController().signal);
    const second = await acquire(new AbortController().signal);
    expect(created).toHaveLength(1);
    expect(first.sessionId).toBe('session-1');
    expect(second.sessionId).toBe('session-1');
    expect(first.runtime).toBe(second.runtime);

    // Double-releasing the first handle must not decrement the refcount twice.
    first.release();
    first.release();
    expect(created[0].dispose).not.toHaveBeenCalled();

    second.release();
    expect(created[0].dispose).toHaveBeenCalledTimes(1);

    // A subsequent acquire creates a fresh session.
    const third = await acquire(new AbortController().signal);
    expect(created).toHaveLength(2);
    expect(third.sessionId).toBe('session-2');
    third.release();
    expect(created[1].dispose).toHaveBeenCalledTimes(1);
});

it('recovers with a fresh session after a failed load or terminal session state', async () => {
    let attempt = 0;
    const created: ReturnType<typeof createFakeSession>[] = [];
    const acquire = createSharedPlaybackRuntimeAcquirer(() => {
        const index = ++attempt;
        const fake = createFakeSession(`session-${index}`, async () => {
            if (index === 1) {
                fake.setState('failed');
                throw new Error('WASM load failed');
            }
            fake.setState('ready');
            return fake.runtime;
        });
        created.push(fake);
        return fake.session;
    });

    await expect(acquire(new AbortController().signal)).rejects.toThrow('WASM load failed');
    expect(created[0].dispose).toHaveBeenCalledTimes(1);

    const recovered = await acquire(new AbortController().signal);
    expect(created).toHaveLength(2);
    expect(recovered.sessionId).toBe('session-2');
    recovered.release();
    expect(created[1].dispose).toHaveBeenCalledTimes(1);
});

it('rejects immediately without creating a session when the signal is already aborted', async () => {
    const createSession = vi.fn();
    const acquire = createSharedPlaybackRuntimeAcquirer(createSession);
    const controller = new AbortController();
    controller.abort();
    await expect(acquire(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(createSession).not.toHaveBeenCalled();
});
