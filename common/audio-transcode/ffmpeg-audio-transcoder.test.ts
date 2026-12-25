/** @vitest-environment node */
import { expect, it, vi } from 'vitest';
import { canMineWithAudio } from '@project/common/audio-transcode/audio-transcoder';
import { clipAudioTrack, openAudioStreamTrack } from '@project/common/audio-transcode/ffmpeg-audio-transcoder';
import { TestHost, webmHeader } from '@project/common/audio-transcode/test-host';

const file = new File(['media'], 'video.mp4');

const flushMicrotasks = async (turns = 6) => {
    for (let i = 0; i < turns; ++i) await Promise.resolve();
};

it('opens an on-demand audio stream without reading the whole File, reads chunks, seeks, and closes before terminating', async () => {
    const host = new TestHost();
    const arrayBuffer = vi.spyOn(file, 'arrayBuffer');
    const owner = new AbortController();
    const stream = await openAudioStreamTrack({
        file,
        trackIndex: 0,
        acquireRuntime: host.acquireRuntime,
        signal: owner.signal,
    });
    expect(stream.durationMs).toBe(5_000);
    expect(new Uint8Array(stream.initSegment)).toEqual(webmHeader);
    expect(host.workers).toHaveLength(1);
    expect(host.workers[0].input).toBe(file);
    expect(arrayBuffer).not.toHaveBeenCalled();

    const chunk = await stream.readChunk();
    expect(chunk.endMs).toBe(2_000);
    expect(chunk.eof).toBe(true);
    expect(new Uint8Array(chunk.data)).toEqual(new Uint8Array([1, 2, 3]));

    await expect(stream.seek(1_500)).resolves.toBeUndefined();
    stream.dispose();
    await flushMicrotasks();
    expect(host.workers[0].operations).toContain('closeAudioStream');
    expect(host.workers[0].active).toBe(false);
    arrayBuffer.mockRestore();
});

it('extracts an on-demand WebM/Opus clip, clamps negative startMs, and releases its worker', async () => {
    const host = new TestHost();
    const blob = await clipAudioTrack({
        file,
        trackIndex: 0,
        startMs: -500,
        endMs: 0,
        createSession: host.createSession,
        signal: new AbortController().signal,
    });
    expect(blob.type).toBe('audio/webm; codecs="opus"');
    expect(new Uint8Array(await blob.arrayBuffer()).slice(webmHeader.length)).toEqual(new Uint8Array([1, 2, 3]));
    expect(host.workers).toHaveLength(1);
    expect(host.workers[0].active).toBe(false);
});

it('does not create a session for an already cancelled request', async () => {
    const host = new TestHost();
    const owner = new AbortController();
    owner.abort();
    await expect(
        openAudioStreamTrack({
            file,
            trackIndex: 0,
            acquireRuntime: host.acquireRuntime,
            signal: owner.signal,
        })
    ).rejects.toMatchObject({ name: 'AbortError' });
    await expect(
        clipAudioTrack({
            file,
            trackIndex: 0,
            startMs: 0,
            endMs: 1_000,
            createSession: host.createSession,
            signal: owner.signal,
        })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(host.workers).toHaveLength(0);
});

it('releases a failed stream open and allows retry with a fresh session', async () => {
    const host = new TestHost();
    host.error = 'Unable to decode media';
    await expect(
        openAudioStreamTrack({
            file,
            trackIndex: 0,
            acquireRuntime: host.acquireRuntime,
            signal: new AbortController().signal,
        })
    ).rejects.toThrow('Unable to decode media');
    expect(host.workers[0].active).toBe(false);

    host.error = undefined;
    const stream = await openAudioStreamTrack({
        file,
        trackIndex: 0,
        acquireRuntime: host.acquireRuntime,
        signal: new AbortController().signal,
    });
    expect(stream.durationMs).toBe(5_000);
    stream.dispose();
    await flushMicrotasks();
    expect(host.workers).toHaveLength(2);
    expect(host.workers[1].active).toBe(false);
});

it('canMineWithAudio blocks only while required conversion is initializing and allows text-only mining on failure or unsupported hosts', () => {
    const clip = { source: { id: 'file-1', file }, trackIndex: 0 };
    expect(canMineWithAudio({ required: false, state: 'idle' })).toBe(true);
    expect(canMineWithAudio({ required: true, state: 'idle' })).toBe(true);
    expect(canMineWithAudio({ required: true, state: 'failed', codecName: 'AC-3' })).toBe(true);
    expect(canMineWithAudio({ required: true, state: 'pending', codecName: 'AC-3' })).toBe(false);
    expect(canMineWithAudio({ required: true, state: 'on-demand', conversionId: 1, file, trackIndex: 0 })).toBe(false);
    expect(
        canMineWithAudio({ required: true, state: 'on-demand', conversionId: 1, file, trackIndex: 0, ffmpegClip: clip })
    ).toBe(true);
});
