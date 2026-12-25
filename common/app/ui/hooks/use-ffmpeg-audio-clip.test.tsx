import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { getFfmpegMediaSource } from '@project/common/media-stream/ffmpeg-media-source';
import { useFfmpegMediaSource } from '@project/common/app/ui/hooks/use-ffmpeg-media-source';
import { TestHost } from '@project/common/audio-transcode/test-host';
import { useFfmpegAudioClip } from '@project/common/app/ui/hooks/use-ffmpeg-audio-clip';
import type { FfmpegAudioClipTarget } from '@project/common/app/ui/hooks/use-ffmpeg-audio-clip';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const box = (type: string, ...parts: Uint8Array[]) => {
    const bytes = new Uint8Array(8 + parts.reduce((size, part) => size + part.length, 0));
    new DataView(bytes.buffer).setUint32(0, bytes.length);
    bytes.set(
        [...type].map((character) => character.charCodeAt(0)),
        4
    );
    let offset = 8;
    for (const part of parts) {
        bytes.set(part, offset);
        offset += part.length;
    }
    return bytes;
};

const mp4WithAudio = (...formats: string[]) =>
    box(
        'moov',
        ...formats.map((format) =>
            box(
                'trak',
                box(
                    'mdia',
                    box('hdlr', new Uint8Array(8), new Uint8Array([115, 111, 117, 110])),
                    box('minf', box('stbl', box('stsd', new Uint8Array([0, 0, 0, 0, 0, 0, 0, 1]), box(format))))
                )
            )
        )
    );

const file = (id: string, formats = ['mp4a']) => new File([mp4WithAudio(...formats)], `${id}.mp4`);

const Harness = ({
    videoFile,
    host,
    target,
}: {
    videoFile: File | undefined;
    host: TestHost;
    target: FfmpegAudioClipTarget;
}) => {
    const source = useFfmpegMediaSource(videoFile, host);
    const clip = useFfmpegAudioClip(source, target);
    return <output data-source-key={clip?.source.key} data-track-index={clip?.trackIndex} />;
};

let container: HTMLDivElement;
let root: Root;

const output = () => container.querySelector('output')!;
const sourceKey = () => output().getAttribute('data-source-key');
const trackIndex = () => output().getAttribute('data-track-index');

const render = async (videoFile: File | undefined, host: TestHost, target: FfmpegAudioClipTarget) => {
    await act(async () => root.render(<Harness videoFile={videoFile} host={host} target={target} />));
};

const waitForSourceKey = async () => {
    const deadline = Date.now() + 2000;
    while (!sourceKey() && Date.now() < deadline) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
        });
    }
    expect(sourceKey()).toBeTruthy();
    return sourceKey()!;
};

beforeAll(() => {
    if (Blob.prototype.arrayBuffer === undefined) {
        Blob.prototype.arrayBuffer = function () {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as ArrayBuffer);
                reader.onerror = () => reject(reader.error);
                reader.readAsArrayBuffer(this);
            });
        };
    }
});

beforeEach(() => {
    root = createRoot((container = document.createElement('div')));
});

afterEach(async () => {
    await act(async () => root.unmount());
    vi.restoreAllMocks();
});

it('keeps the source available to history when capture is disabled without starting FFmpeg', async () => {
    const host = new TestHost();
    const openSpy = vi.spyOn(host, 'openAudioStream');
    const clipSpy = vi.spyOn(host, 'clipAudio');
    const mp4 = file('native-aac');

    await render(mp4, host, { mode: 'native', trackIndex: undefined });
    const key = await waitForSourceKey();
    expect(trackIndex()).toBe('0');
    const source = getFfmpegMediaSource(key);
    expect(source?.file).toBe(mp4);
    expect(openSpy).not.toHaveBeenCalled();
    expect(clipSpy).not.toHaveBeenCalled();

    await render(mp4, host, { mode: 'disabled' });
    expect(sourceKey()).toBeNull();
    expect(getFfmpegMediaSource(key)).toBe(source);

    await render(undefined, host, { mode: 'native', trackIndex: undefined });
    expect(sourceKey()).toBeNull();
    expect(getFfmpegMediaSource(key)).toBeUndefined();
});

it('reuses one registration across native and transcoded track changes', async () => {
    const host = new TestHost();
    const multi = file('multi', ['mp4a', 'mp4a']);

    await render(multi, host, { mode: 'native', trackIndex: 0 });
    const key = await waitForSourceKey();
    const source = getFfmpegMediaSource(key);
    expect(source?.file).toBe(multi);
    expect(trackIndex()).toBe('0');

    await render(multi, host, { mode: 'native', trackIndex: 1 });
    expect(trackIndex()).toBe('1');
    expect(sourceKey()).toBe(key);
    expect(getFfmpegMediaSource(key)).toBe(source);

    await render(multi, host, { mode: 'track', trackIndex: 0 });
    expect(trackIndex()).toBe('0');
    await render(multi, host, { mode: 'track', trackIndex: 1 });
    expect(trackIndex()).toBe('1');
    expect(sourceKey()).toBe(key);
    expect(getFfmpegMediaSource(key)).toBe(source);
});

it('invalidates the previous source when the file or host changes and on unmount', async () => {
    const host = new TestHost();
    const target = { mode: 'track', trackIndex: 0 } as const;
    await render(file('episode'), host, target);
    const firstKey = sourceKey()!;
    expect(getFfmpegMediaSource(firstKey)).toBeDefined();

    const replacement = file('episode');
    await render(replacement, host, target);
    const secondKey = sourceKey()!;
    expect(getFfmpegMediaSource(firstKey)).toBeUndefined();
    expect(getFfmpegMediaSource(secondKey)?.file).toBe(replacement);

    const replacementHost = new TestHost();
    await render(replacement, replacementHost, target);
    const thirdKey = sourceKey()!;
    expect(getFfmpegMediaSource(secondKey)).toBeUndefined();
    expect(getFfmpegMediaSource(thirdKey)?.clipAudio).toBe(replacementHost.clipAudio);

    await act(async () => root.render(null));
    expect(getFfmpegMediaSource(thirdKey)).toBeUndefined();
});

it('returns no clip when disabled or when the container has no FFmpeg-demuxable audio tracks', async () => {
    const host = new TestHost();
    await render(file('desktop-mp4'), host, { mode: 'disabled' });
    expect(sourceKey()).toBeNull();

    const standaloneMp3 = new File([new Uint8Array([0x49, 0x44, 0x33, 0x03])], 'a.mp3');
    await render(standaloneMp3, host, { mode: 'native', trackIndex: undefined });
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(sourceKey()).toBeNull();
});

it('selects the browser-playable track instead of an unplayable default track in native mode', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((mime) =>
        mime === 'audio/mp4; codecs="ac-3"' ? '' : 'probably'
    );
    const host = new TestHost();
    const mixed = file('mixed-native', ['ac-3', 'mp4a']);

    await render(mixed, host, { mode: 'native', trackIndex: undefined });
    await waitForSourceKey();
    expect(trackIndex()).toBe('1');
});
