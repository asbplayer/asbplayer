import { expect, it } from 'vitest';
import { NativeBridge } from '@project/ffmpeg/native';
import type { NativeModule } from '@project/ffmpeg/native';
import type { FfmpegDiagnostics } from '@project/ffmpeg/protocol';

// The WASM module is the boundary here. runtime-audio.mjs and runtime-subtitles.mjs cover real decoding.
const nativeModule = (run: (module: NativeModule) => number): NativeModule => {
    const module: NativeModule = {
        HEAPU8: new Uint8Array(64),
        UTF8ToString: () => 'Native decoder failed',
        _asb_runtime_info_json: () => 0,
        _asb_last_error: () => 0,
        _asb_audio_stream_open: () => 0,
        _asb_audio_stream_read: () => 0,
        _asb_audio_stream_seek: () => 0,
        _asb_audio_stream_close: () => {},
        _asb_clip_audio: () => run(module),
        _asb_video_remux_open: () => 0,
        _asb_video_remux_read: () => 0,
        _asb_video_remux_seek: () => 0,
        _asb_video_remux_close: () => {},
        _asb_video_remux_gop: () => 0,
        _asb_extract_subtitles: () => 0,
        _malloc: () => 0,
        _free: () => {},
        asbReadInput: undefined,
        asbWriteOutput: undefined,
        asbDiagnostic: undefined,
    };
    module.HEAPU8.set([1, 2, 3]);
    return module;
};

const input = { size: 1, readAt: () => new Uint8Array([1]) };

it('passes a uint32 track array and count using the current heap and copies outputs before native memory is reused', () => {
    const module = nativeModule(() => 1);
    const freed: number[] = [];
    module._malloc = (size) => {
        expect(size).toBe(8);
        module.HEAPU8 = new Uint8Array(64).fill(255); // Allocation can grow WASM memory and replace HEAPU8.
        return 8;
    };
    module._free = (pointer) => freed.push(pointer);
    const results = [2, 258].map((trackKey) => ({
        trackKey,
        extension: 'srt',
        mimeType: 'application/x-subrip',
    }));
    module.UTF8ToString = () => JSON.stringify(results);
    module._asb_extract_subtitles = (size, pointer, count) => {
        expect(size).toBe(input.size);
        expect(count).toBe(2);
        expect([...module.HEAPU8.slice(pointer, pointer + 8)]).toEqual([2, 0, 0, 0, 2, 1, 0, 0]);
        expect(module.asbReadInput!(0, 32, 1)).toBe(1);
        expect(module.HEAPU8[32]).toBe(1);
        module.HEAPU8.set([4, 5], 32);
        expect(module.asbWriteOutput!(2, 32, 2)).toBe(2);
        module.HEAPU8.fill(0, 32, 34);
        return 1;
    };
    const chunks: { trackKey: number; bytes: ArrayBuffer }[] = [];
    const output = NativeBridge.create(module).extractSubtitles(
        input,
        [2, 258],
        (trackKey, bytes) => chunks.push({ trackKey, bytes }),
        () => {}
    );
    expect(output).toEqual(results);
    expect(chunks.map(({ trackKey, bytes }) => ({ trackKey, bytes: [...new Uint8Array(bytes)] }))).toEqual([
        { trackKey: 2, bytes: [4, 5] },
    ]);
    expect(freed).toEqual([8]);
    expect(module.asbReadInput).toBeUndefined();
    expect(module.asbWriteOutput).toBeUndefined();
});

it('skips native allocation and extraction for an empty track selection', () => {
    const module = nativeModule(() => 1);
    module._malloc = () => {
        throw new Error('Unexpected allocation');
    };
    module._asb_extract_subtitles = () => {
        throw new Error('Unexpected extraction');
    };
    expect(
        NativeBridge.create(module).extractSubtitles(
            input,
            [],
            () => {},
            () => {}
        )
    ).toEqual([]);
});

it.each([-1, 1.5, NaN, 0x100000002])('rejects stream index %s before it can narrow to uint32', (trackKey) => {
    const module = nativeModule(() => 1);
    expect(() =>
        NativeBridge.create(module).extractSubtitles(
            input,
            [trackKey],
            () => {},
            () => {}
        )
    ).toThrow('Invalid subtitle track index');
});

it.each([-1, 1.5, NaN, Infinity, 0x100000000, 0x100000001])(
    'rejects audio track index %s before it can narrow to uint32',
    (trackIndex) => {
        const module = nativeModule(() => {
            throw new Error('Invalid track indexes must not reach native code');
        });
        expect(() =>
            NativeBridge.create(module).clipAudio(
                input,
                trackIndex,
                0,
                1,
                () => {},
                () => {}
            )
        ).toThrow('Invalid audio track index');
    }
);

it.each(['native error', 'WASM trap', 'input failure', 'output failure'])(
    'releases subtitle argument memory and callbacks after %s',
    (failure) => {
        const module = nativeModule(() => 1);
        const original = new Error(failure);
        const freed: number[] = [];
        module._malloc = () => 8;
        module._free = (pointer) => freed.push(pointer);
        module._asb_extract_subtitles = () => {
            if (failure === 'WASM trap') throw original;
            if (failure === 'input failure') expect(module.asbReadInput!(0, 0, 1)).toBe(-1);
            if (failure === 'output failure') expect(module.asbWriteOutput!(2, 0, 1)).toBe(-1);
            return 0;
        };
        const reader = {
            size: 1,
            readAt: () => {
                throw original;
            },
        };
        expect(() =>
            NativeBridge.create(module).extractSubtitles(
                reader,
                [2],
                () => {
                    throw original;
                },
                () => {}
            )
        ).toThrow(failure === 'native error' ? 'Native decoder failed' : original);
        expect(freed).toEqual([8]);
        expect(module.asbReadInput).toBeUndefined();
        expect(module.asbWriteOutput).toBeUndefined();
        expect(module.asbDiagnostic).toBeUndefined();
    }
);

it.each(['_asb_extract_subtitles', '_malloc', '_free'] as const)(
    'rejects a runtime missing %s during bridge initialization',
    (name) => {
        const module = nativeModule(() => 1);
        Reflect.deleteProperty(module, name);
        expect(() => NativeBridge.create(module)).toThrow(`Native export ${name} is missing`);
    }
);

it('preserves subtitle results and diagnostics when the sink throws', () => {
    const reports: FfmpegDiagnostics[] = [];
    const module = nativeModule(() => 1);
    module.HEAPU8 = new Uint8Array(64);
    module.UTF8ToString = () => '[]';
    module._asb_extract_subtitles = () => {
        module.asbDiagnostic!('ffmpeg', 'warning', 'Subtitle warning');
        return 1;
    };
    module._malloc = () => 8;
    module._free = () => {};
    const bridge = NativeBridge.create(module);
    const onDiagnostics = (report: FfmpegDiagnostics) => {
        reports.push(report);
        throw new Error('Logging failed');
    };
    const result = bridge.extractSubtitles(input, [2], () => {}, onDiagnostics);
    expect(result).toEqual([]);
    expect(reports).toEqual([
        {
            messages: [{ source: 'ffmpeg', level: 'warning', message: 'Subtitle warning', occurrences: 1 }],
            omittedMessages: 0,
        },
    ]);
    expect(module.asbDiagnostic).toBeUndefined();
    expect(module.asbReadInput).toBeUndefined();
    expect(module.asbWriteOutput).toBeUndefined();
});

it('retains native subtitle failures and their diagnostics when reporting fails', () => {
    const reports: FfmpegDiagnostics[] = [];
    const module = nativeModule(() => 1);
    module._malloc = () => 8;
    module._asb_extract_subtitles = () => {
        module.asbDiagnostic!('ffmpeg', 'error', 'Invalid subtitle container');
        return 0;
    };
    const bridge = NativeBridge.create(module);
    expect(() =>
        bridge.extractSubtitles(
            input,
            [2],
            () => {},
            (report) => {
                reports.push(report);
                throw new Error('Logging failed');
            }
        )
    ).toThrow('Native decoder failed');
    expect(reports[0].messages[0].message).toBe('Invalid subtitle container');
    expect(module.asbDiagnostic).toBeUndefined();
});

it('buffers recent diagnostics, folds repeats, and bounds both message count and text', () => {
    const reports: FfmpegDiagnostics[] = [];
    const module = nativeModule((module) => {
        for (let index = 0; index < 40; ++index) {
            module.asbDiagnostic!('ffmpeg', 'warning', `warning ${index}`);
        }
        module.asbDiagnostic!('ffmpeg', 'warning', 'warning 39\n');
        module.asbDiagnostic!('ffmpeg', 'warning', 'warning 39');
        module.asbDiagnostic!('runtime', 'trace', 'x'.repeat(2048));
        expect(reports).toEqual([]);
        module.asbWriteOutput!(0, 0, 1);
        return 1;
    });
    expect(
        NativeBridge.create(module).clipAudio(
            input,
            0,
            0,
            1,
            () => {},
            (report) => reports.push(report)
        )
    ).toBe(1);
    expect(reports).toHaveLength(1);
    expect(reports[0].messages).toHaveLength(32);
    expect(reports[0].messages[0].message).toBe('warning 9');
    expect(reports[0].messages.at(-2)).toMatchObject({ message: 'warning 39', occurrences: 3 });
    expect(reports[0].messages.at(-1)?.message).toHaveLength(1024);
    expect(reports[0].omittedMessages).toBe(9);
    expect(module.asbDiagnostic).toBeUndefined();
});

it('keeps diagnostics separate between conversions and ignores a throwing sink on success', () => {
    const reports: FfmpegDiagnostics[] = [];
    let runs = 0;
    const module = nativeModule((module) => {
        if (runs++ === 0) module.asbDiagnostic!('runtime', 'warning', 'Tolerated 2 audio decoder errors');
        module.asbWriteOutput!(0, 0, 1);
        return 1;
    });
    const bridge = NativeBridge.create(module);
    const onDiagnostics = (report: FfmpegDiagnostics) => {
        reports.push(report);
        throw new Error('Logging failed');
    };
    expect(bridge.clipAudio(input, 0, 0, 1, () => {}, onDiagnostics)).toBe(1);
    expect(bridge.clipAudio(input, 0, 0, 1, () => {}, onDiagnostics)).toBe(1);
    expect(reports[0].messages).toHaveLength(1);
    expect(reports[1]).toEqual({ messages: [], omittedMessages: 0 });
});

it.each(['return error', 'trap'])('preserves diagnostics and the original %s when logging fails', (failure) => {
    const trap = new Error('WASM trapped');
    const module = nativeModule((module) => {
        module.asbDiagnostic!('ffmpeg', 'error', 'Invalid audio bitstream');
        if (failure === 'trap') throw trap;
        return -1;
    });
    const reports: FfmpegDiagnostics[] = [];
    const convert = () =>
        NativeBridge.create(module).clipAudio(
            input,
            0,
            0,
            1,
            () => {},
            (report) => {
                reports.push(report);
                throw new Error('Logging failed');
            }
        );
    expect(convert).toThrow(failure === 'trap' ? trap : 'Native decoder failed');
    expect(reports).toEqual([
        {
            messages: [{ source: 'ffmpeg', level: 'error', message: 'Invalid audio bitstream', occurrences: 1 }],
            omittedMessages: 0,
        },
    ]);
    expect(module.asbDiagnostic).toBeUndefined();
    expect(module.asbReadInput).toBeUndefined();
    expect(module.asbWriteOutput).toBeUndefined();
});

it('streams audio open, read, seek, and close with close-time diagnostics', () => {
    const reports: FfmpegDiagnostics[] = [];
    const chunks: number[][] = [];
    const module = nativeModule(() => 1);
    let currentJson = '';
    module.UTF8ToString = () => currentJson;
    module._asb_audio_stream_open = (size, trackIndex) => {
        expect(size).toBe(input.size);
        expect(trackIndex).toBe(1);
        module.asbWriteOutput!(7, 0, 2);
        currentJson = JSON.stringify({ handle: 7, duration: 12.5 });
        return 1;
    };
    module._asb_audio_stream_read = (handle) => {
        expect(handle).toBe(7);
        module.asbWriteOutput!(7, 0, 3);
        currentJson = JSON.stringify({ start: 0, end: 2.0, eof: false });
        return 1;
    };
    module._asb_audio_stream_seek = (handle, targetSeconds) => {
        expect(handle).toBe(7);
        expect(targetSeconds).toBe(4.5);
        return 0;
    };
    module._asb_audio_stream_close = (handle) => {
        expect(handle).toBe(7);
        module.asbDiagnostic!('runtime', 'warning', 'Tolerated 1 audio decoder errors');
    };
    const bridge = NativeBridge.create(module);
    const info = bridge.openAudioStream(
        input,
        1,
        (chunk) => chunks.push([...new Uint8Array(chunk)]),
        (report) => reports.push(report)
    );
    expect(info).toEqual({ handle: 7, duration: 12.5 });
    const chunk = bridge.readAudioStream(
        7,
        input,
        (bytes) => chunks.push([...new Uint8Array(bytes)]),
        (report) => reports.push(report)
    );
    expect(chunk).toEqual({ start: 0, end: 2.0, eof: false });
    bridge.seekAudioStream(7, input, 4.5, (report) => reports.push(report));
    bridge.closeAudioStream(7, (report) => reports.push(report));
    expect(chunks).toEqual([
        [1, 2],
        [1, 2, 3],
    ]);
    expect(reports.at(-1)).toEqual({
        messages: [
            { source: 'runtime', level: 'warning', message: 'Tolerated 1 audio decoder errors', occurrences: 1 },
        ],
        omittedMessages: 0,
    });
    expect(module.asbDiagnostic).toBeUndefined();
});

it.each([0, -1, 1.5, NaN, 0x100000000])('rejects invalid audio stream handle %s', (handle) => {
    const bridge = NativeBridge.create(nativeModule(() => 1));
    expect(() =>
        bridge.readAudioStream(
            handle,
            input,
            () => {},
            () => {}
        )
    ).toThrow('Invalid audio stream handle');
    expect(() => bridge.seekAudioStream(handle, input, 0, () => {})).toThrow('Invalid audio stream handle');
});

it('validates audio seek target and clip bounds before invoking native code', () => {
    const module = nativeModule(() => {
        throw new Error('Invalid bounds must not reach native code');
    });
    const bridge = NativeBridge.create(module);
    expect(() => bridge.seekAudioStream(1, input, -1, () => {})).toThrow('Invalid audio seek target');
    expect(() => bridge.seekAudioStream(1, input, Infinity, () => {})).toThrow('Invalid audio seek target');
    expect(() =>
        bridge.clipAudio(
            input,
            0,
            5,
            5,
            () => {},
            () => {}
        )
    ).toThrow('Invalid audio clip bounds');
    expect(() =>
        bridge.clipAudio(
            input,
            0,
            -1,
            2,
            () => {},
            () => {}
        )
    ).toThrow('Invalid audio clip bounds');
});

it('rejects empty clip output even when native returns a positive duration', () => {
    const bridge = NativeBridge.create(nativeModule(() => 2.5));
    expect(() =>
        bridge.clipAudio(
            input,
            0,
            0,
            2.5,
            () => {},
            () => {}
        )
    ).toThrow('FFmpeg produced an empty audio clip');
});

it('counts clipAudio bytes before onChunk transfers/detaches the ArrayBuffer', () => {
    const module = nativeModule(() => 1);
    module._asb_clip_audio = () => {
        module.asbWriteOutput!(0, 0, 4);
        return 2.5;
    };
    const bridge = NativeBridge.create(module);
    const detach = (chunk: ArrayBuffer) => {
        structuredClone(chunk, { transfer: [chunk] });
    };
    expect(bridge.clipAudio(input, 0, 0, 2.5, detach, () => {})).toBe(2.5);
});

it('remuxes video open, read, seek, close with diagnostics, and standalone GOPs', () => {
    const reports: FfmpegDiagnostics[] = [];
    const chunks: number[][] = [];
    const module = nativeModule(() => 1);
    let currentJson = '';
    module.UTF8ToString = () => currentJson;
    module._asb_video_remux_open = (size, trackIndex) => {
        expect(size).toBe(input.size);
        expect(trackIndex).toBe(0);
        module.asbWriteOutput!(4, 0, 2);
        currentJson = JSON.stringify({ handle: 4, duration: 20 });
        return 1;
    };
    module._asb_video_remux_read = (handle) => {
        expect(handle).toBe(4);
        module.asbWriteOutput!(4, 0, 3);
        currentJson = JSON.stringify({ start: 0, end: 2.0, eof: false });
        return 1;
    };
    module._asb_video_remux_seek = (handle, targetSeconds) => {
        expect(handle).toBe(4);
        expect(targetSeconds).toBe(6.0);
        return 0;
    };
    module._asb_video_remux_close = (handle) => {
        expect(handle).toBe(4);
        module.asbDiagnostic!('runtime', 'trace', 'Closed video remux session');
    };
    module._asb_video_remux_gop = (size, trackIndex, targetSeconds) => {
        expect(size).toBe(input.size);
        expect(trackIndex).toBe(0);
        expect(targetSeconds).toBe(4.5);
        module.asbWriteOutput!(0, 0, 2);
        currentJson = JSON.stringify({ start: 4.0, end: 6.0 });
        return 1;
    };
    const bridge = NativeBridge.create(module);
    expect(
        bridge.openVideoRemux(
            input,
            0,
            (chunk) => chunks.push([...new Uint8Array(chunk)]),
            (report) => reports.push(report)
        )
    ).toEqual({ handle: 4, duration: 20 });
    expect(
        bridge.readVideoRemux(
            4,
            input,
            (chunk) => chunks.push([...new Uint8Array(chunk)]),
            (report) => reports.push(report)
        )
    ).toEqual({ start: 0, end: 2.0, eof: false });
    bridge.seekVideoRemux(4, input, 6.0, (report) => reports.push(report));
    bridge.closeVideoRemux(4, (report) => reports.push(report));
    expect(
        bridge.remuxVideoGop(
            input,
            0,
            4.5,
            (chunk) => chunks.push([...new Uint8Array(chunk)]),
            (report) => reports.push(report)
        )
    ).toEqual({ start: 4.0, end: 6.0 });
    expect(chunks).toEqual([
        [1, 2],
        [1, 2, 3],
        [1, 2],
    ]);
    expect(reports[3]).toEqual({
        messages: [{ source: 'runtime', level: 'trace', message: 'Closed video remux session', occurrences: 1 }],
        omittedMessages: 0,
    });
    expect(module.asbDiagnostic).toBeUndefined();
});

it('validates video remux handles, timestamps, and empty GOP output', () => {
    const module = nativeModule(() => 1);
    let currentJson = JSON.stringify({ start: 0, end: 2 });
    module.UTF8ToString = () => currentJson;
    module._asb_video_remux_gop = () => 1;
    const bridge = NativeBridge.create(module);
    expect(() =>
        bridge.readVideoRemux(
            0,
            input,
            () => {},
            () => {}
        )
    ).toThrow('Invalid video remux handle');
    expect(() => bridge.seekVideoRemux(1, input, -1, () => {})).toThrow('Invalid video seek target');
    expect(() =>
        bridge.remuxVideoGop(
            input,
            0,
            NaN,
            () => {},
            () => {}
        )
    ).toThrow('Invalid video GOP timestamp');
    expect(() =>
        bridge.remuxVideoGop(
            input,
            0,
            1,
            () => {},
            () => {}
        )
    ).toThrow('FFmpeg produced an empty video GOP fragment');
    currentJson = JSON.stringify({ start: -1, end: 2 });
    module._asb_video_remux_gop = () => {
        module.asbWriteOutput!(0, 0, 1);
        return 1;
    };
    expect(() =>
        bridge.remuxVideoGop(
            input,
            0,
            1,
            () => {},
            () => {}
        )
    ).toThrow('Invalid FFmpeg video GOP result');
});

it('counts remuxVideoGop bytes before onChunk transfers/detaches the ArrayBuffer', () => {
    const module = nativeModule(() => 1);
    let currentJson = '';
    module.UTF8ToString = () => currentJson;
    module._asb_video_remux_gop = () => {
        module.asbWriteOutput!(0, 0, 4);
        currentJson = JSON.stringify({ start: 4.0, end: 6.0 });
        return 1;
    };
    const bridge = NativeBridge.create(module);
    const detach = (chunk: ArrayBuffer) => {
        structuredClone(chunk, { transfer: [chunk] });
    };
    expect(bridge.remuxVideoGop(input, 0, 4.5, detach, () => {})).toEqual({ start: 4.0, end: 6.0 });
});

it.each([
    '_asb_audio_stream_open',
    '_asb_audio_stream_read',
    '_asb_audio_stream_seek',
    '_asb_audio_stream_close',
    '_asb_clip_audio',
    '_asb_video_remux_open',
    '_asb_video_remux_read',
    '_asb_video_remux_seek',
    '_asb_video_remux_close',
    '_asb_video_remux_gop',
] as const)('rejects a runtime missing %s during bridge initialization', (name) => {
    const module = nativeModule(() => 1);
    Reflect.deleteProperty(module, name);
    expect(() => NativeBridge.create(module)).toThrow(`Native export ${name} is missing`);
});
