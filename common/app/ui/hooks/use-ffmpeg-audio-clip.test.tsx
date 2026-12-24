import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { FfmpegSourcePayload } from '@project/common/protocol/message';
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

const sourceFor = (id: string, formats = ['mp4a']): FfmpegSourcePayload => ({
    id,
    file: new File([mp4WithAudio(...formats)], `${id}.mp4`),
});

const Harness = ({ source, target }: { source: FfmpegSourcePayload | undefined; target: FfmpegAudioClipTarget }) => {
    const clip = useFfmpegAudioClip(source, target);
    return <output data-source-id={clip?.source.id} data-track-index={clip?.trackIndex} />;
};

let container: HTMLDivElement;
let root: Root;

const output = () => container.querySelector('output')!;
const sourceId = () => output().getAttribute('data-source-id');
const trackIndex = () => output().getAttribute('data-track-index');

const render = async (source: FfmpegSourcePayload | undefined, target: FfmpegAudioClipTarget) => {
    await act(async () => root.render(<Harness source={source} target={target} />));
};

const waitForSourceId = async () => {
    const deadline = Date.now() + 2000;
    while (!sourceId() && Date.now() < deadline) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
        });
    }
    expect(sourceId()).toBeTruthy();
    return sourceId()!;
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

it('resolves native and explicit audio tracks using the source file ID', async () => {
    const multi = sourceFor('multi', ['mp4a', 'mp4a']);

    await render(multi, { mode: 'native', trackIndex: 0 });
    expect(await waitForSourceId()).toBe('multi');
    expect(trackIndex()).toBe('0');

    await render(multi, { mode: 'native', trackIndex: 1 });
    expect(sourceId()).toBe('multi');
    expect(trackIndex()).toBe('1');

    await render(multi, { mode: 'track', trackIndex: 0 });
    expect(sourceId()).toBe('multi');
    expect(trackIndex()).toBe('0');

    await render(multi, { mode: 'track', trackIndex: 1 });
    expect(sourceId()).toBe('multi');
    expect(trackIndex()).toBe('1');

    await render(multi, { mode: 'disabled' });
    expect(sourceId()).toBeNull();
});

it('re-probes when the source ID changes', async () => {
    const first = sourceFor('episode-1', ['mp4a']);
    const second = sourceFor('episode-2', ['mp4a', 'mp4a']);

    await render(first, { mode: 'native', trackIndex: undefined });
    expect(await waitForSourceId()).toBe('episode-1');
    expect(trackIndex()).toBe('0');

    await render(second, { mode: 'native', trackIndex: 1 });
    const deadline = Date.now() + 2000;
    while (sourceId() !== 'episode-2' && Date.now() < deadline) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
        });
    }
    expect(sourceId()).toBe('episode-2');
    expect(trackIndex()).toBe('1');
});

it('returns no clip when disabled or when the container has no FFmpeg-demuxable audio tracks', async () => {
    await render(sourceFor('desktop-mp4'), { mode: 'disabled' });
    expect(sourceId()).toBeNull();

    const standaloneMp3 = { id: 'mp3', file: new File([new Uint8Array([0x49, 0x44, 0x33, 0x03])], 'a.mp3') };
    await render(standaloneMp3, { mode: 'native', trackIndex: undefined });
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(sourceId()).toBeNull();
});

it('falls back to native capture for an unsupported codec and resumes FFmpeg capture on a supported track', async () => {
    const mixed = sourceFor('mixed-codecs', ['mp4a', 'samr']);
    await render(mixed, { mode: 'native', trackIndex: 0 });
    expect(await waitForSourceId()).toBe('mixed-codecs');
    expect(trackIndex()).toBe('0');

    await render(mixed, { mode: 'native', trackIndex: 1 });
    expect(sourceId()).toBeNull();

    await render(mixed, { mode: 'native', trackIndex: 0 });
    expect(sourceId()).toBe('mixed-codecs');
    expect(trackIndex()).toBe('0');
});

it('selects the browser-playable track instead of an unplayable default track in native mode', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((mime) =>
        mime === 'audio/mp4; codecs="ac-3"' ? '' : 'probably'
    );
    const mixed = sourceFor('mixed-native', ['ac-3', 'mp4a']);

    await render(mixed, { mode: 'native', trackIndex: undefined });
    expect(await waitForSourceId()).toBe('mixed-native');
    expect(trackIndex()).toBe('1');
});
