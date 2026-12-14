import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { AudioConversionState } from '@project/common/audio-transcode';
import type { TranscodedAudioPayload } from '@project/common';
import { useVideoLoadNotifications } from '@project/common/app/ui/hooks/use-video-load-notifications';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let video: HTMLVideoElement | undefined;
let readyState: number;
let networkState: number;
let error: MediaError | null;

const conversionFor = (state: AudioConversionState, conversionId = 1): TranscodedAudioPayload => {
    switch (state) {
        case 'idle':
            return { state: 'idle', required: false };
        case 'failed':
            return { state: 'failed', required: true };
        case 'pending':
            return { state: 'pending', required: false };
        case 'transcoding':
            return { state: 'transcoding', conversionId, required: true };
        case 'ready':
            return { state: 'ready', conversionId, audio: new Blob(['audio']), required: true };
    }
};

const Harness = ({
    source = 'blob:video',
    conversionState = 'idle',
    conversionId = 1,
    deferLoadDetection = false,
}: {
    source?: string;
    conversionState?: AudioConversionState;
    conversionId?: number;
    deferLoadDetection?: boolean;
}) => {
    const notices = useVideoLoadNotifications({
        video,
        source,
        conversion: conversionFor(conversionState, conversionId),
        deferLoadDetection,
    });
    return <output data-loading={notices.loading} data-conversion={notices.conversion} />;
};
const render = async (props = {}) => {
    await act(async () => root.render(<Harness {...props} />));
};
const advance = async (ms: number) => {
    await act(async () => vi.advanceTimersByTime(ms));
};
const notices = () => {
    const output = container.querySelector('output')!;
    return { loading: output.dataset.loading === 'true', conversion: output.dataset.conversion === 'true' };
};
const event = async (type: string) => {
    await act(async () => video!.dispatchEvent(new Event(type)));
};
const ready = async () => {
    readyState = HTMLMediaElement.HAVE_CURRENT_DATA;
    await event('loadeddata');
};

beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    root = createRoot(container);
    video = document.createElement('video');
    readyState = HTMLMediaElement.HAVE_NOTHING;
    networkState = HTMLMediaElement.NETWORK_LOADING;
    error = null;
    Object.defineProperties(video, {
        readyState: { get: () => readyState },
        networkState: { get: () => networkState },
        error: { get: () => error },
    });
});
afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
});

it('detects slow video without audio conversion after three seconds and waits for its first frame', async () => {
    await render();
    await advance(2_999);
    expect(notices()).toEqual({ loading: false, conversion: false });
    await advance(1);
    expect(notices()).toEqual({ loading: true, conversion: false });
    readyState = HTMLMediaElement.HAVE_METADATA;
    await event('loadedmetadata');
    await advance(12_000);
    expect(notices()).toEqual({ loading: true, conversion: false });
    await ready();
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it.each([false, true])(
    'keeps delayed notices until t=10s when the video is ready at t=4s (conversion: %s)',
    async (conversionActive) => {
        await render({ conversionState: conversionActive ? 'transcoding' : 'idle' });
        await advance(3_000);
        expect(notices()).toEqual({ loading: true, conversion: conversionActive });
        await advance(1_000);
        await ready();
        await advance(5_999);
        expect(notices()).toEqual({ loading: true, conversion: conversionActive });
        await advance(1);
        expect(notices()).toEqual({ loading: false, conversion: false });
    }
);

it('hides conversion at t=10s even when the video remains unready until t=15s', async () => {
    await render({ conversionState: 'transcoding' });
    await advance(9_999);
    expect(notices()).toEqual({ loading: true, conversion: true });
    await advance(1);
    expect(notices()).toEqual({ loading: true, conversion: false });
    await advance(5_000);
    await ready();
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it.each([0, 2_999])('hides conversion at t=5s without a delayed notice when video is ready after %s ms', async (ms) => {
    await render({ conversionState: 'transcoding' });
    expect(notices()).toEqual({ loading: false, conversion: true });
    await advance(ms);
    await ready();
    await advance(4_999 - ms);
    expect(notices()).toEqual({ loading: false, conversion: true });
    await advance(1);
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it('does not reset notification deadlines when conversion starts or finishes', async () => {
    await render();
    await advance(2_000);
    await render({ conversionState: 'transcoding' });
    await advance(1_000);
    expect(notices()).toEqual({ loading: true, conversion: true });
    await render({ conversionState: 'ready' });
    expect(notices()).toEqual({ loading: true, conversion: true });
    await advance(7_000);
    expect(notices()).toEqual({ loading: true, conversion: false });
});

it('can remove a failed conversion notice without hiding the delayed video notice', async () => {
    await render({ conversionState: 'transcoding' });
    await advance(3_000);
    await render({ conversionState: 'failed' });
    expect(notices()).toEqual({ loading: true, conversion: false });
    await ready();
    await advance(7_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it('gives a new file its own deadlines and cancels the previous file timers', async () => {
    await render({ conversionState: 'transcoding' });
    await advance(4_000);
    await render({ source: 'blob:next-video' });
    expect(notices()).toEqual({ loading: false, conversion: false });
    await advance(2_999);
    expect(notices().loading).toBe(false);
    await advance(1);
    await ready();
    await advance(3_000);
    expect(notices().loading).toBe(true); // The previous file's t=10s must not close this notice.
    await advance(3_999);
    expect(notices().loading).toBe(true);
    await advance(1);
    expect(notices().loading).toBe(false);
});

it.each([0, 3_000, 10_000])('clears notices on a video error after %s ms', async (ms) => {
    await render({ conversionState: 'transcoding' });
    await advance(ms);
    error = { code: 4, message: 'Unsupported video' } as MediaError;
    await event('error');
    expect(notices()).toEqual({ loading: false, conversion: false });
    await advance(10_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it('times a new video load without reviving an expired conversion notice', async () => {
    readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
    await render({ conversionState: 'transcoding' });
    await advance(5_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
    readyState = HTMLMediaElement.HAVE_NOTHING;
    await event('loadstart');
    expect(notices()).toEqual({ loading: false, conversion: false });
    await advance(3_000);
    expect(notices()).toEqual({ loading: true, conversion: false });
});

it('checks current readiness when a browser has already decoded a frame without delivering its event', async () => {
    await render({ conversionState: 'transcoding' });
    readyState = HTMLMediaElement.HAVE_CURRENT_DATA;
    await advance(3_000);
    expect(notices()).toEqual({ loading: false, conversion: true });
    await advance(2_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it('does not treat later buffering as an initial load delay', async () => {
    await render();
    await advance(3_000);
    await ready();
    readyState = HTMLMediaElement.HAVE_METADATA;
    await event('waiting');
    await advance(7_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it('waits for a video element before starting either notice', async () => {
    const element = video;
    video = undefined;
    await render({ conversionState: 'transcoding' });
    await advance(10_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
    video = element;
    await render({ conversionState: 'transcoding' });
    await advance(3_000);
    expect(notices()).toEqual({ loading: true, conversion: true });
});

it('waits for actual loading before detecting a delay and does not restart conversion feedback on delayed Play', async () => {
    networkState = HTMLMediaElement.NETWORK_EMPTY;
    await render({ conversionState: 'transcoding' });
    expect(notices()).toEqual({ loading: false, conversion: true });
    await advance(4_999);
    expect(notices()).toEqual({ loading: false, conversion: true });
    await advance(1);
    expect(notices()).toEqual({ loading: false, conversion: false });
    await advance(15_000);
    expect(notices()).toEqual({ loading: false, conversion: false });

    networkState = HTMLMediaElement.NETWORK_LOADING;
    await event('loadstart');
    expect(notices()).toEqual({ loading: false, conversion: false });
    await advance(200);
    await ready();
    await advance(10_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it('still detects a genuinely slow load that starts after the conversion notice expires', async () => {
    networkState = HTMLMediaElement.NETWORK_EMPTY;
    await render({ conversionState: 'transcoding' });
    await advance(20_000);
    networkState = HTMLMediaElement.NETWORK_LOADING;
    await event('loadstart');
    await advance(2_999);
    expect(notices()).toEqual({ loading: false, conversion: false });
    await advance(1);
    expect(notices()).toEqual({ loading: true, conversion: false });
    await advance(20_000);
    expect(notices()).toEqual({ loading: true, conversion: false });
    await ready();
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it('detects an already-started idle load with no metadata instead of treating it as deferred playback', async () => {
    networkState = HTMLMediaElement.NETWORK_IDLE;
    await render({ conversionState: 'transcoding' });
    await advance(3_000);
    expect(notices()).toEqual({ loading: true, conversion: true });
    await advance(7_000);
    expect(notices()).toEqual({ loading: true, conversion: false });
    await advance(54_000);
    expect(notices().loading).toBe(true);
    await ready();
    expect(notices().loading).toBe(false);
});

it('shows a fresh 5s conversion notice when switching audio tracks later on the same video', async () => {
    await render();
    await ready();
    await advance(60_000);
    expect(notices()).toEqual({ loading: false, conversion: false });

    await render({ conversionState: 'transcoding', conversionId: 1 });
    expect(notices()).toEqual({ loading: false, conversion: true });
    await advance(4_999);
    expect(notices()).toEqual({ loading: false, conversion: true });
    await advance(1);
    expect(notices()).toEqual({ loading: false, conversion: false });

    await render({ conversionState: 'transcoding', conversionId: 2 });
    expect(notices()).toEqual({ loading: false, conversion: true });
    await advance(5_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it('does not show a conversion notice when mounting with audio that is already ready', async () => {
    await render({ conversionState: 'ready', conversionId: 1 });
    await ready();
    expect(notices()).toEqual({ loading: false, conversion: false });
    await advance(5_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it('suppresses slow-load detection while awaiting an explicit play gesture and starts timing once dismissed', async () => {
    networkState = HTMLMediaElement.NETWORK_IDLE;
    await render({ conversionState: 'transcoding', deferLoadDetection: true });
    expect(notices()).toEqual({ loading: false, conversion: true });
    await event('loadstart');
    await advance(5_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
    await advance(10_000);
    expect(notices()).toEqual({ loading: false, conversion: false });

    // Dismissing the play overlay starts a fresh 3s delay timer rather than flashing immediately.
    networkState = HTMLMediaElement.NETWORK_LOADING;
    await render({ conversionState: 'transcoding', deferLoadDetection: false });
    expect(notices()).toEqual({ loading: false, conversion: false });
    await advance(2_999);
    expect(notices()).toEqual({ loading: false, conversion: false });
    await advance(1);
    expect(notices()).toEqual({ loading: true, conversion: false });
    await ready();
    await advance(7_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
});

it('does not flash a slow-load notice if the video loads quickly after dismissing deferred play', async () => {
    networkState = HTMLMediaElement.NETWORK_IDLE;
    await render({ deferLoadDetection: true });
    await event('loadstart');
    await advance(10_000);
    expect(notices()).toEqual({ loading: false, conversion: false });

    networkState = HTMLMediaElement.NETWORK_LOADING;
    await render({ deferLoadDetection: false });
    await advance(200);
    await ready();
    await advance(10_000);
    expect(notices()).toEqual({ loading: false, conversion: false });
});
