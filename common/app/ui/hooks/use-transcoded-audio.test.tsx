import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { FileWithId } from '@project/common/file-selector';
import { TestHost } from '@project/common/audio-transcode/test-host';
import { useTranscodedAudio } from '@project/common/app/ui/hooks/use-transcoded-audio';
import { mpegTs } from '@project/common/media-probe/test-media';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Harness = ({
    file,
    host,
    audioTrackIndex,
    requireExternalAudio = false,
    previousConversionId,
}: {
    file?: FileWithId;
    host: TestHost;
    audioTrackIndex?: number;
    requireExternalAudio?: boolean;
    previousConversionId?: number;
}) => {
    const conversion = useTranscodedAudio({ videoFile: file, host, audioTrackIndex, requireExternalAudio });
    const reportFailure = (conversionId: number | undefined) => {
        if (conversionId !== undefined) conversion.fail(conversionId, new Error('Playback failed'));
    };
    return (
        <>
            <output
                data-state={conversion.state}
                data-conversion-id={conversion.conversionId}
                data-track-index={conversion.trackIndex}
                data-required={conversion.required}
                data-replaces-media-source={conversion.replacesMediaSource ? 'true' : 'false'}
                data-probed-file-id={conversion.probedFile?.id}
            >
                {conversion.codecName}
            </output>
            <button data-fail onClick={() => reportFailure(conversion.conversionId)}>
                Fail
            </button>
            <button data-fail-stale onClick={() => reportFailure(previousConversionId)}>
                Fail previous conversion
            </button>
        </>
    );
};

let container: HTMLDivElement;
let root: Root;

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

const file = (id: string, formats = ['ac-3']): FileWithId => ({
    id,
    file: new File([mp4WithAudio(...formats)], `${id}.mp4`),
});

const output = () => container.querySelector('output')!;
const state = () => output().getAttribute('data-state');
const render = async (
    f: FileWithId | undefined,
    host: TestHost,
    audioTrackIndex?: number,
    previousConversionId?: number,
    requireExternalAudio?: boolean
) => {
    await act(async () =>
        root.render(
            <Harness
                file={f}
                host={host}
                audioTrackIndex={audioTrackIndex}
                requireExternalAudio={requireExternalAudio}
                previousConversionId={previousConversionId}
            />
        )
    );
};
const waitForState = async (expected: string) => {
    const deadline = Date.now() + 2000;
    while (state() !== expected && Date.now() < deadline) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 5));
        });
    }
    expect(state()).toBe(expected);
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
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((mime) =>
        mime === 'video/mp4' ? 'probably' : ''
    );
});

afterEach(async () => {
    await act(async () => root.unmount());
    vi.restoreAllMocks();
});

it('transitions to on-demand for unsupported source audio and returns to idle on unload', async () => {
    const host = new TestHost();
    await render(file('ac3'), host);
    await waitForState('on-demand');

    expect(output().getAttribute('data-track-index')).toBe('0');
    expect(output().textContent).toBe('AC-3');
    expect(output().getAttribute('data-required')).toBe('true');

    await render(undefined, host);
    expect(state()).toBe('idle');
});

it('transitions through pending to on-demand for an explicit audio track choice', async () => {
    const host = new TestHost();
    const multi = file('multi', ['mp4a', 'Opus']);
    await render(multi, host, 1);
    await waitForState('on-demand');
    expect(output().getAttribute('data-track-index')).toBe('1');
    expect(output().textContent).toBe('OPUS');
});

it('ignores stale playback failures and marks the current conversion failed', async () => {
    const host = new TestHost();
    const first = file('first');
    await render(first, host);
    await waitForState('on-demand');
    const firstId = Number(output().getAttribute('data-conversion-id'));

    await render(file('second'), host, undefined, firstId);
    await waitForState('on-demand');

    await act(async () => container.querySelector<HTMLButtonElement>('[data-fail-stale]')!.click());
    expect(state()).toBe('on-demand');

    await act(async () => container.querySelector<HTMLButtonElement>('[data-fail]')!.click());
    expect(state()).toBe('failed');
});

it('keeps the live stream when confirming the auto-selected track and still switches tracks cleanly', async () => {
    const host = new TestHost();
    const multi = file('multi-confirm', ['ac-3', 'ec-3']);

    await render(multi, host);
    await waitForState('on-demand');
    const initialConversionId = output().getAttribute('data-conversion-id');
    expect(output().getAttribute('data-track-index')).toBe('0');

    // Confirming the default track (undefined -> 0) reuses the active stream without tearing down or reopening.
    await render(multi, host, 0);
    expect(state()).toBe('on-demand');
    expect(output().getAttribute('data-conversion-id')).toBe(initialConversionId);

    // Switching to another track opens a new stream.
    await render(multi, host, 1);
    await waitForState('on-demand');
    expect(output().getAttribute('data-track-index')).toBe('1');
    expect(output().getAttribute('data-conversion-id')).not.toBe(initialConversionId);

    // Switching back to track 0 opens a new stream for track 0.
    const secondConversionId = output().getAttribute('data-conversion-id');
    await render(multi, host, 0);
    await waitForState('on-demand');
    expect(output().getAttribute('data-track-index')).toBe('0');
    expect(output().getAttribute('data-conversion-id')).not.toBe(secondConversionId);
});

it('stays failed if playback fails after confirming the auto-selected track', async () => {
    const host = new TestHost();
    const multi = file('multi-fail', ['ac-3', 'ec-3']);

    await render(multi, host);
    await waitForState('on-demand');
    await render(multi, host, 0);
    expect(state()).toBe('on-demand');

    await act(async () => container.querySelector<HTMLButtonElement>('[data-fail]')!.click());
    expect(state()).toBe('failed');
});

it('keeps the live stream when confirming the default track under requireExternalAudio', async () => {
    const host = new TestHost();
    const multi = file('multi-remux', ['mp4a', 'Opus']);

    await render(multi, host, undefined, undefined, true);
    await waitForState('on-demand');
    const initialConversionId = output().getAttribute('data-conversion-id');
    expect(output().getAttribute('data-track-index')).toBe('0');

    await render(multi, host, 0, undefined, true);
    expect(state()).toBe('on-demand');
    expect(output().getAttribute('data-conversion-id')).toBe(initialConversionId);
});

it('fails loudly when requireExternalAudio finds an audio track but audio MSE playback is unsupported', async () => {
    const host = new TestHost();
    host.supportsAudioPlayback = () => false;

    await render(file('remux-no-audio-mse', ['mp4a']), host, undefined, undefined, true);
    await waitForState('failed');
    expect(output().getAttribute('data-required')).toBe('true');
    expect(output().textContent).toBe('AAC');

    // Truly silent video-only files stay idle without error.
    await render(file('remux-silent', []), host, undefined, undefined, true);
    await waitForState('idle');
    expect(output().getAttribute('data-required')).toBe('false');

    // Non-remuxed playback stays idle when audio MSE playback is unsupported.
    await render(file('native-no-audio-mse', ['ac-3']), host, undefined, undefined, false);
    await waitForState('idle');
});

it('replaces the primary media source for unplayable Ogg audio and preserves that flag on failure', async () => {
    const host = new TestHost();
    const oggHeader = new Uint8Array(36);
    oggHeader.set([0x4f, 0x67, 0x67, 0x53], 0); // OggS
    oggHeader[5] = 0x02;
    oggHeader[26] = 1;
    oggHeader[27] = 8;
    oggHeader.set([0x01, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73, 0x00], 28); // \x01vorbis
    const oggFile: FileWithId = { id: 'podcast', file: new File([oggHeader], 'podcast.ogg') };

    await render(oggFile, host);
    await waitForState('on-demand');
    expect(output().getAttribute('data-required')).toBe('true');
    expect(output().getAttribute('data-replaces-media-source')).toBe('true');
    expect(output().getAttribute('data-probed-file-id')).toBe('podcast');
    expect(output().textContent).toBe('VORBIS');

    await act(async () => container.querySelector<HTMLButtonElement>('[data-fail]')!.click());
    expect(state()).toBe('failed');
    expect(output().getAttribute('data-replaces-media-source')).toBe('true');
    expect(output().getAttribute('data-probed-file-id')).toBe('podcast');
});

it('keeps replacesMediaSource enabled across explicit track switches and session restore on multi-track audio-only files', async () => {
    const host = new TestHost();
    const radioBytes = mpegTs({
        streams: [
            { streamType: 0x04, pid: 0x0102 },
            { streamType: 0x0f, pid: 0x0103 },
        ],
    });
    const radioFile: FileWithId = { id: 'radio-ts', file: new File([radioBytes], 'radio.ts') };

    await render(radioFile, host);
    await waitForState('on-demand');
    expect(output().getAttribute('data-track-index')).toBe(String(0x0102));
    expect(output().getAttribute('data-replaces-media-source')).toBe('true');

    // Switching tracks keeps replacesMediaSource true both while pending and once settled.
    await render(radioFile, host, 0x0103);
    expect(output().getAttribute('data-replaces-media-source')).toBe('true');
    await waitForState('on-demand');
    expect(output().getAttribute('data-track-index')).toBe(String(0x0103));
    expect(output().getAttribute('data-replaces-media-source')).toBe('true');

    // Restoring directly with an explicit track choice also sets replacesMediaSource.
    const restoredFile: FileWithId = { id: 'radio-ts-restored', file: new File([radioBytes], 'radio.ts') };
    await render(restoredFile, host, 0x0103);
    await waitForState('on-demand');
    expect(output().getAttribute('data-track-index')).toBe(String(0x0103));
    expect(output().getAttribute('data-replaces-media-source')).toBe('true');
});
