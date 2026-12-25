import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { FfmpegSourcePayload } from '@project/common/protocol/message';
import { useFfmpegAudioClip } from '@project/common/app/ui/hooks/use-ffmpeg-audio-clip';
import { videoRequiresRemux } from '@project/common/media-probe';
import type { RemuxVideoTarget } from '@project/common/media-probe';
import { useRemuxedVideo } from '@project/common/app/ui/hooks/use-remuxed-video';

vi.mock('@project/common/media-probe', () => ({
    videoRequiresRemux: vi.fn(),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Harness = ({
    source,
    previousRemuxId,
    audioTrackIndex,
}: {
    source?: FfmpegSourcePayload;
    previousRemuxId?: number;
    audioTrackIndex?: number;
}) => {
    const remux = useRemuxedVideo(source);
    const clip = useFfmpegAudioClip(
        source,
        audioTrackIndex === undefined ? { mode: 'disabled' } : { mode: 'track', trackIndex: audioTrackIndex }
    );
    return (
        <>
            <output
                data-state={remux.state}
                data-remux-id={remux.remuxId}
                data-source-id={remux.source?.id ?? clip?.source.id}
                data-video-track={remux.trackIndex}
                data-audio-track={clip?.trackIndex}
                data-mime-type={remux.state === 'on-demand' ? remux.mimeType : undefined}
            />
            <button
                data-fail
                onClick={() => remux.remuxId !== undefined && remux.fail(remux.remuxId, new Error('boom'))}
            >
                Fail
            </button>
            <button
                data-fail-stale
                onClick={() => previousRemuxId !== undefined && remux.fail(previousRemuxId, new Error('stale'))}
            >
                Fail stale
            </button>
        </>
    );
};

let container: HTMLDivElement;
let root: Root;

const makeSource = (id: string): FfmpegSourcePayload => ({ id, file: new File(['mkv'], `${id}.mkv`) });

const output = () => container.querySelector('output')!;
const state = () => output().getAttribute('data-state');

const render = async (props: React.ComponentProps<typeof Harness>) => {
    await act(async () => root.render(<Harness {...props} />));
};

const flush = async () => {
    await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
    });
};

beforeEach(() => {
    root = createRoot((container = document.createElement('div')));
    vi.mocked(videoRequiresRemux).mockReset();
});

afterEach(async () => {
    await act(async () => root.unmount());
    vi.restoreAllMocks();
});

it('probes remux requirement using the source ID, ignores stale failures, and resets on unload', async () => {
    const probe = Promise.withResolvers<RemuxVideoTarget>();
    vi.mocked(videoRequiresRemux).mockReturnValueOnce(probe.promise);
    const first = makeSource('ep1');
    await render({ source: first });
    expect(state()).toBe('probing');

    await act(async () => {
        probe.resolve({ trackIndex: 0, codec: 'hevc', mimeType: 'video/mp4; codecs="hvc1.2.4.L150.90"' });
    });
    expect(state()).toBe('on-demand');
    const firstId = Number(output().getAttribute('data-remux-id'));
    expect(output().getAttribute('data-source-id')).toBe('ep1');
    expect(output().getAttribute('data-mime-type')).toBe('video/mp4; codecs="hvc1.2.4.L150.90"');
    expect(output().getAttribute('data-video-track')).toBe('0');
    expect(output().getAttribute('data-audio-track')).toBeNull();

    await render({ source: first, audioTrackIndex: 1 });
    expect(output().getAttribute('data-source-id')).toBe('ep1');
    expect(output().getAttribute('data-audio-track')).toBe('1');
    expect(output().getAttribute('data-video-track')).toBe('0');
    expect(videoRequiresRemux).toHaveBeenCalledTimes(1);

    vi.mocked(videoRequiresRemux).mockResolvedValueOnce({
        trackIndex: 0,
        codec: 'h264',
        mimeType: 'video/mp4; codecs="avc1.640028"',
    });
    await render({ source: makeSource('ep2'), previousRemuxId: firstId });
    await flush();
    expect(state()).toBe('on-demand');
    expect(output().getAttribute('data-source-id')).toBe('ep2');

    await act(async () => container.querySelector<HTMLButtonElement>('[data-fail-stale]')!.click());
    expect(state()).toBe('on-demand');

    await act(async () => container.querySelector<HTMLButtonElement>('[data-fail]')!.click());
    expect(state()).toBe('failed');

    await render({ source: undefined });
    expect(state()).toBe('idle');
});

it('aborts and ignores a late probe when the source changes', async () => {
    const probe = Promise.withResolvers<RemuxVideoTarget>();
    vi.mocked(videoRequiresRemux).mockReturnValueOnce(probe.promise).mockResolvedValueOnce(undefined);
    await render({ source: makeSource('episode-a'), audioTrackIndex: 0 });
    const signal = vi.mocked(videoRequiresRemux).mock.calls[0][1];

    await render({ source: makeSource('episode-b'), audioTrackIndex: 0 });
    expect(signal.aborted).toBe(true);
    await act(async () => {
        probe.resolve({ trackIndex: 0, codec: 'h264', mimeType: 'video/mp4' });
    });
    expect(state()).toBe('idle');
    expect(output().getAttribute('data-source-id')).toBe('episode-b');
});

it('falls back to idle when probing says remux is unnecessary or when probing throws', async () => {
    vi.mocked(videoRequiresRemux).mockResolvedValueOnce(undefined);
    await render({ source: makeSource('native-mp4'), audioTrackIndex: 0 });
    await flush();
    expect(state()).toBe('idle');
    expect(output().getAttribute('data-source-id')).toBe('native-mp4');
    expect(output().getAttribute('data-audio-track')).toBe('0');
    expect(output().getAttribute('data-video-track')).toBeNull();

    vi.mocked(videoRequiresRemux).mockRejectedValueOnce(new Error('corrupt header'));
    await render({ source: makeSource('corrupt') });
    await flush();
    expect(state()).toBe('idle');
});
