import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { OnDemandMediaStream } from '@project/common/media-stream/ffmpeg-runtime';
import type { MediaTimeRange } from '@project/common/playback/media/media';
import { useMediaSourceWindow } from '@project/common/app/ui/hooks/use-media-source-window';
import type { ActiveOnDemandStreamRequest } from '@project/common/app/ui/hooks/use-media-source-window';
import * as mediaSourceWindowModule from '@project/common/media-stream/media-source-window';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let latestUrl: string | undefined;
let buffered: (MediaTimeRange | undefined)[];
let errors: { streamId: number; error: unknown }[];

const Harness = ({
    request,
    element,
    hostKey,
}: {
    request: ActiveOnDemandStreamRequest | undefined;
    element: HTMLMediaElement | null | undefined;
    hostKey: unknown;
}) => {
    latestUrl = useMediaSourceWindow({
        request,
        element,
        hostKey,
        logCategory: 'test/stream',
        getBufferPlan: () => undefined,
        onBuffered: (range) => buffered.push(range),
        onError: (streamId, error) => errors.push({ streamId, error }),
    });
    return null;
};

const makeStream = (): OnDemandMediaStream => ({
    durationMs: 30_000,
    initSegment: new ArrayBuffer(4),
    readChunk: vi.fn(async () => ({ endMs: 30_000, eof: true, data: new ArrayBuffer(0) })),
    seek: vi.fn(async () => {}),
    dispose: vi.fn(),
});

beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    latestUrl = undefined;
    buffered = [];
    errors = [];
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

it('opens a MediaSource window, revokes and clears its URL on element detach, and re-opens on reattach', async () => {
    const windowDisposes: ReturnType<typeof vi.fn>[] = [];
    let urlCounter = 0;
    vi.spyOn(mediaSourceWindowModule, 'createMediaSourceWindow').mockImplementation((options) => {
        const dispose = vi.fn();
        windowDisposes.push(dispose);
        options.onBuffered({ startMs: 0, endMs: 10_000 });
        return { url: `blob:ms-${++urlCounter}`, dispose };
    });

    const streams: OnDemandMediaStream[] = [];
    const request: ActiveOnDemandStreamRequest = {
        id: 1,
        mimeType: 'audio/webm; codecs="opus"',
        open: vi.fn(async () => {
            const stream = makeStream();
            streams.push(stream);
            return stream;
        }),
    };
    const hostKey = {};
    const audio1 = document.createElement('audio');

    // Delayed attach: no element yet -> nothing opened.
    await act(async () => root.render(<Harness request={request} element={null} hostKey={hostKey} />));
    expect(latestUrl).toBeUndefined();
    expect(request.open).not.toHaveBeenCalled();

    // Element attaches -> opens stream and returns URL.
    await act(async () => root.render(<Harness request={request} element={audio1} hostKey={hostKey} />));
    expect(latestUrl).toBe('blob:ms-1');
    expect(buffered.at(-1)).toEqual({ startMs: 0, endMs: 10_000 });

    // Element detaches -> disposes stream/window, clears URL, clears buffered range.
    await act(async () => root.render(<Harness request={request} element={null} hostKey={hostKey} />));
    expect(latestUrl).toBeUndefined();
    expect(buffered.at(-1)).toBeUndefined();
    expect(windowDisposes[0]).toHaveBeenCalledTimes(1);
    expect(streams[0].dispose).toHaveBeenCalledTimes(1);

    // Reattaching opens a fresh URL instead of returning the revoked blob:ms-1.
    const audio2 = document.createElement('audio');
    await act(async () => root.render(<Harness request={request} element={audio2} hostKey={hostKey} />));
    expect(latestUrl).toBe('blob:ms-2');
    expect(errors).toEqual([]);
});

it('disposes an opened stream if unmounted while open is still in flight', async () => {
    let resolveOpen!: (stream: OnDemandMediaStream) => void;
    const stream = makeStream();
    const request: ActiveOnDemandStreamRequest = {
        id: 2,
        mimeType: 'audio/webm; codecs="opus"',
        open: () =>
            new Promise((resolve) => {
                resolveOpen = resolve;
            }),
    };
    const audio = document.createElement('audio');
    await act(async () => root.render(<Harness request={request} element={audio} hostKey="host" />));
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => resolveOpen(stream));

    expect(stream.dispose).toHaveBeenCalledTimes(1);
    expect(errors).toEqual([]);
});

it('forwards open failures and MediaSourceWindow runtime errors with the stream id', async () => {
    const openError = new Error('open failed');
    const audio = document.createElement('audio');
    await act(async () =>
        root.render(
            <Harness
                request={{
                    id: 3,
                    mimeType: 'audio/webm; codecs="opus"',
                    open: async () => {
                        throw openError;
                    },
                }}
                element={audio}
                hostKey="host"
            />
        )
    );
    expect(errors).toEqual([{ streamId: 3, error: openError }]);

    const runtimeError = new Error('buffer failed');
    vi.spyOn(mediaSourceWindowModule, 'createMediaSourceWindow').mockImplementation((options) => {
        queueMicrotask(() => options.onError(runtimeError));
        return { url: 'blob:ms-err', dispose: vi.fn() };
    });
    await act(async () =>
        root.render(
            <Harness
                request={{ id: 4, mimeType: 'audio/webm; codecs="opus"', open: async () => makeStream() }}
                element={audio}
                hostKey="host"
            />
        )
    );
    expect(errors).toContainEqual({ streamId: 4, error: runtimeError });
});
