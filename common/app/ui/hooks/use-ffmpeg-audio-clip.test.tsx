import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { FileWithId } from '@project/common/file-selector';
import { getFfmpegAudioClipSource, hasFfmpegAudioClipSource } from '@project/common/audio-transcode';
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

const file = (id: string, formats = ['mp4a']): FileWithId => ({
    id,
    file: new File([mp4WithAudio(...formats)], `${id}.mp4`),
});

const Harness = ({
    videoFile,
    host,
    target,
}: {
    videoFile?: FileWithId;
    host?: TestHost;
    target: FfmpegAudioClipTarget;
}) => {
    const clip = useFfmpegAudioClip({ videoFile, host, target });
    return <output data-clip-key={clip?.clipKey} data-track-index={clip?.trackIndex} />;
};

let container: HTMLDivElement;
let root: Root;

const output = () => container.querySelector('output')!;
const clipKey = () => output().getAttribute('data-clip-key');
const trackIndex = () => output().getAttribute('data-track-index');

const render = async (videoFile: FileWithId | undefined, host: TestHost | undefined, target: FfmpegAudioClipTarget) => {
    await act(async () => root.render(<Harness videoFile={videoFile} host={host} target={target} />));
};

const waitForClipKey = async (predicate: (key: string | null) => boolean) => {
    const deadline = Date.now() + 2000;
    while (!predicate(clipKey()) && Date.now() < deadline) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
        });
    }
    expect(predicate(clipKey())).toBe(true);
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

it('lazily registers an FFmpeg clip source for native MP4s without loading FFmpeg until clipped', async () => {
    const host = new TestHost();
    const openSpy = vi.spyOn(host, 'openAudioStream');
    const clipSpy = vi.spyOn(host, 'clipAudio');
    const mp4 = file('native-aac');

    await render(mp4, host, { mode: 'native', trackIndex: undefined });
    await waitForClipKey((key) => Boolean(key));

    const key = clipKey()!;
    expect(trackIndex()).toBe('0');
    expect(hasFfmpegAudioClipSource(key)).toBe(true);
    expect(getFfmpegAudioClipSource(key)?.trackIndex).toBe(0);
    expect(openSpy).not.toHaveBeenCalled();
    expect(clipSpy).not.toHaveBeenCalled();

    // Disabling stops returning a clip for new mines while keeping prior copy-history keys alive.
    await render(mp4, host, { mode: 'disabled' });
    expect(clipKey()).toBeNull();
    expect(hasFfmpegAudioClipSource(key)).toBe(true);

    await render(undefined, host, { mode: 'native', trackIndex: undefined });
    expect(clipKey()).toBeNull();
    expect(hasFfmpegAudioClipSource(key)).toBe(false);
});

it('registers resolved transcoded tracks directly and reuses keys across mode and track switches', async () => {
    const host = new TestHost();
    const multi = file('multi-transcoded', ['mp4a', 'ec-3']);

    // Native playback registers track 0 lazily.
    await render(multi, host, { mode: 'native', trackIndex: 0 });
    await waitForClipKey((key) => Boolean(key));
    const key0 = clipKey()!;
    expect(trackIndex()).toBe('0');

    // Switching to transcoded mode on track 0 reuses the existing registration without creating a duplicate.
    await render(multi, host, { mode: 'track', trackIndex: 0 });
    expect(clipKey()).toBe(key0);
    expect(trackIndex()).toBe('0');

    // Switching to transcoded track 1 registers a new key while keeping track 0 alive for copy history.
    await render(multi, host, { mode: 'track', trackIndex: 1 });
    const key1 = clipKey()!;
    expect(key1).toBeTruthy();
    expect(key1).not.toBe(key0);
    expect(trackIndex()).toBe('1');
    expect(hasFfmpegAudioClipSource(key0)).toBe(true);
    expect(hasFfmpegAudioClipSource(key1)).toBe(true);

    // Unloading the file unregisters every track key created for it.
    await render(undefined, host, { mode: 'disabled' });
    expect(hasFfmpegAudioClipSource(key0)).toBe(false);
    expect(hasFfmpegAudioClipSource(key1)).toBe(false);
});

it('tracks native audio track switches while keeping prior track keys alive until the file unloads', async () => {
    const host = new TestHost();
    const multi = file('multi-native', ['mp4a', 'mp4a']);

    await render(multi, host, { mode: 'native', trackIndex: 0 });
    await waitForClipKey((key) => Boolean(key));
    const key0 = clipKey()!;
    expect(trackIndex()).toBe('0');

    await render(multi, host, { mode: 'native', trackIndex: 1 });
    await waitForClipKey((key) => Boolean(key) && key !== key0);
    const key1 = clipKey()!;
    expect(trackIndex()).toBe('1');
    expect(hasFfmpegAudioClipSource(key0)).toBe(true);
    expect(hasFfmpegAudioClipSource(key1)).toBe(true);

    // Switching back reuses the existing track 0 registration.
    await render(multi, host, { mode: 'native', trackIndex: 0 });
    await waitForClipKey((key) => key === key0);

    // Unloading the file unregisters every track key created for it.
    await render(file('next-video'), host, { mode: 'native', trackIndex: 0 });
    expect(hasFfmpegAudioClipSource(key0)).toBe(false);
    expect(hasFfmpegAudioClipSource(key1)).toBe(false);
});

it('registers nothing when disabled or when the container has no FFmpeg-demuxable audio tracks', async () => {
    const host = new TestHost();
    await render(file('desktop-mp4'), host, { mode: 'disabled' });
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(clipKey()).toBeNull();

    const standaloneMp3: FileWithId = {
        id: 'mp3',
        file: new File([new Uint8Array([0x49, 0x44, 0x33, 0x03])], 'a.mp3'),
    };
    await render(standaloneMp3, host, { mode: 'native', trackIndex: undefined });
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(clipKey()).toBeNull();
});

it('selects the browser-playable track instead of an unplayable default track in native mode', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((mime) =>
        mime === 'audio/mp4; codecs="ac-3"' ? '' : 'probably'
    );
    const host = new TestHost();
    const mixed = file('mixed-native', ['ac-3', 'mp4a']);

    await render(mixed, host, { mode: 'native', trackIndex: undefined });
    await waitForClipKey((key) => Boolean(key));
    expect(trackIndex()).toBe('1');
});
