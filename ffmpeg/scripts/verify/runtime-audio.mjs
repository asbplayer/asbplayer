import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const runtimeRoot = resolve(process.argv[2] ?? '/output');
const root = await mkdtemp(join(tmpdir(), 'asb-runtime-audio-'));
const sampleRate = 48_000;
const channels = 2;
const toneHz = 997;

const ffmpeg = (...args) => {
    const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
        maxBuffer: 16 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr.toString());
    return result.stdout;
};

const mpegTsAudioPid = (file) => {
    const result = spawnSync(
        'ffprobe',
        ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=id', '-of', 'json', file],
        { maxBuffer: 4 * 1024 * 1024 }
    );
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr.toString());
    const parsed = JSON.parse(result.stdout.toString('utf8'));
    const pid = Number(parsed.streams?.[0]?.id);
    assert.ok(
        Number.isInteger(pid) && pid > 0,
        `${file}: expected valid MPEG-TS audio PID, got ${parsed.streams?.[0]?.id}`
    );
    return pid;
};

const decode = (file) => {
    const bytes = ffmpeg('-i', file, '-map', '0:a:0', '-ac', `${channels}`, '-ar', `${sampleRate}`, '-f', 'f32le', '-');
    return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / Float32Array.BYTES_PER_ELEMENT);
};

const checkSampleCount = ({ audio, duration }, expectedSamples, label) => {
    assert.equal(audio.length / channels, expectedSamples, `${label}: decoded sample count`);
    assert.equal(Math.round(duration * sampleRate), expectedSamples, `${label}: reported sample count`);
};

const checkTone = (audio, start, end, label, expectedFrequency = toneHz) => {
    let power = 0;
    let crossings = 0;
    const first = Math.round(start * sampleRate);
    const last = Math.round(end * sampleRate);
    assert.ok(audio.length >= last * channels, `${label}: audio ended early`);
    for (let index = first; index < last; ++index) {
        const value = audio[index * channels];
        power += value * value;
        if (index > first && audio[(index - 1) * channels] < 0 && value >= 0) ++crossings;
    }
    assert.ok(Math.sqrt(power / (last - first)) > 0.03, `${label}: expected audible audio`);
    const frequency = (crossings * sampleRate) / (last - first);
    assert.ok(
        Math.abs(frequency - expectedFrequency) < 5,
        `${label}: expected ${expectedFrequency} Hz, got ${frequency} Hz`
    );
};

const maximumSampleStep = (audio, start, end) => {
    let maximum = 0;
    for (let index = Math.round(start * sampleRate) + 1; index < Math.round(end * sampleRate); ++index) {
        maximum = Math.max(maximum, Math.abs(audio[index * channels] - audio[(index - 1) * channels]));
    }
    return maximum;
};

/**
 * Older system FFmpeg versions cannot mux ISO floating-point PCM into MP4.
 * Author a single-chunk fpcm track with its pcmC format/endian declaration.
 */
const pcmMp4 = (bits) => {
    const integers = (...values) => {
        const bytes = Buffer.alloc(values.length * 4);
        values.forEach((value, index) => bytes.writeUInt32BE(value, index * 4));
        return bytes;
    };
    const box = (name, ...parts) => {
        const data = Buffer.concat(parts);
        return Buffer.concat([integers(data.length + 8), Buffer.from(name), data]);
    };
    const samples = sampleRate;
    const bytesPerSample = bits / 8;
    const data = Buffer.alloc(samples * channels * bytesPerSample);
    for (let sample = 0; sample < samples; sample++) {
        const value = 0.1 * Math.sin((2 * Math.PI * toneHz * sample) / sampleRate);
        for (let channel = 0; channel < channels; channel++) {
            const offset = (sample * channels + channel) * bytesPerSample;
            if (bits === 32) data.writeFloatBE(value, offset);
            else data.writeDoubleBE(value, offset);
        }
    }
    const ftyp = box('ftyp', Buffer.from('isom'), integers(512), Buffer.from('isomiso6mp41'));
    const tkhd = Buffer.alloc(84);
    tkhd[3] = 3;
    tkhd.writeUInt32BE(1, 12);
    tkhd.writeUInt32BE(samples, 20);
    const mdhd = box('mdhd', integers(0, 0, 0, sampleRate, samples), Buffer.from([0x55, 0xc4, 0, 0]));
    const hdlr = box('hdlr', integers(0, 0), Buffer.from('soun'), Buffer.alloc(12));
    const entry = Buffer.alloc(28);
    entry.writeUInt16BE(1, 6); // data_reference_index
    entry.writeUInt16BE(channels, 16);
    entry.writeUInt16BE(bits, 18);
    entry.writeUInt32BE(sampleRate * 65536, 24);
    const stsd = box('stsd', integers(0, 1), box('fpcm', entry, box('pcmC', integers(0), Buffer.from([0, bits]))));
    const stbl = box(
        'stbl',
        stsd,
        box('stts', integers(0, 1, samples, 1)),
        box('stsc', integers(0, 1, 1, samples, 1)),
        box('stsz', integers(0, bytesPerSample * channels, samples)),
        box('stco', integers(0, 1, ftyp.length + 8))
    );
    const minf = box(
        'minf',
        box('smhd', Buffer.alloc(8)),
        box('dinf', box('dref', integers(0, 1), box('url ', integers(1)))),
        stbl
    );
    return Buffer.concat([
        ftyp,
        box('mdat', data),
        box('moov', box('trak', box('tkhd', tkhd), box('mdia', mdhd, hdlr, minf))),
    ]);
};

try {
    const wasmBytes = await readFile(join(runtimeRoot, 'ffmpeg-core.wasm'));
    const { default: createRuntime } = await import(pathToFileURL(join(runtimeRoot, 'ffmpeg-core.js')).href);
    const module = await createRuntime({
        instantiateWasm(imports, receiveInstance) {
            receiveInstance(new WebAssembly.Instance(new WebAssembly.Module(wasmBytes), imports));
            return {};
        },
    });
    const transcode = async (file, { trackIndex = 0, onDiagnostic } = {}) => {
        const input = await readFile(file);
        const chunks = [];
        const diagnostics = [];
        module.asbDiagnostic = (source, level, message) => {
            diagnostics.push({ source, level, message });
            onDiagnostic?.(source, level, message);
        };
        module.asbReadInput = (offset, pointer, length) => {
            const bytes = input.subarray(offset, offset + length);
            module.HEAPU8.set(bytes, pointer);
            return bytes.length;
        };
        module.asbWriteOutput = (_handle, pointer, length) => {
            chunks.push(Buffer.from(module.HEAPU8.slice(pointer, pointer + length)));
            return length;
        };
        const openPtr = module._asb_audio_stream_open(input.length, trackIndex);
        assert.ok(openPtr, module.UTF8ToString(module._asb_last_error()));
        const opened = JSON.parse(module.UTF8ToString(openPtr));
        let duration = 0;
        try {
            let eof = false;
            while (!eof) {
                const readPtr = module._asb_audio_stream_read(opened.handle);
                assert.ok(readPtr, module.UTF8ToString(module._asb_last_error()));
                const chunk = JSON.parse(module.UTF8ToString(readPtr));
                duration = chunk.end;
                eof = chunk.eof;
            }
        } finally {
            module._asb_audio_stream_close(opened.handle);
        }
        assert.ok(duration > 0, 'stream must report positive duration');
        const output = `${file}.webm`;
        await writeFile(output, Buffer.concat(chunks));
        const audio = decode(output);
        assert.ok(Math.abs(duration - audio.length / channels / sampleRate) < 0.001, 'reported sample duration');
        return { audio, duration, diagnostics };
    };

    // Explicit selection must decode browser-playable formats too, not just Dolby/DTS.
    const audioFormats = [
        ['aac', 'mp4'],
        ['libopus', 'mkv'],
        ['libmp3lame', 'mkv'],
        ['flac', 'mkv'],
        ['libvorbis', 'mkv'],
        ['mp2', 'mkv'],
        ['alac', 'mp4'],
        ['wavpack', 'mkv'],
        ['tta', 'mkv'],
        ['pcm_s16le', 'mkv'],
        ['pcm_s16be', 'mkv'],
        ['pcm_s24le', 'mkv'],
        ['pcm_s24be', 'mkv'],
        ['pcm_s32le', 'mkv'],
        ['pcm_s32be', 'mkv'],
        ['pcm_f32le', 'mkv'],
        ['pcm_f64le', 'mkv'],
        ['pcm_u8', 'mkv'],
        ['pcm_alaw', 'mkv'],
        ['pcm_mulaw', 'mkv'],
        ['adpcm_ms', 'mkv'],
        ['adpcm_ima_wav', 'mkv'],
    ];
    for (const [codec, extension] of audioFormats) {
        const input = join(root, `${codec}.${extension}`);
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            `sine=frequency=${toneHz}:sample_rate=${sampleRate}:duration=1.1`,
            '-ac',
            `${channels}`,
            '-c:a',
            codec,
            input
        );
        const converted = await transcode(input);
        checkTone(converted.audio, 0.2, 0.9, codec);
    }
    for (const bits of [32, 64]) {
        const input = join(root, `pcm_f${bits}be.mp4`);
        await writeFile(input, pcmMp4(bits));
        const converted = await transcode(input);
        checkTone(converted.audio, 0.2, 0.9, `MP4 float${bits} big-endian PCM`);
    }

    // System FFmpeg has no MP1 encoder. Zero bit allocations author silent
    // MPEG-1 Layer I frames: 128 kbit/s, 48 kHz, stereo, 384 samples each.
    const mp1FrameCount = 126;
    const mp1SamplesPerFrame = 384;
    const mp1Frame = Buffer.alloc(128);
    mp1Frame.writeUInt32BE(0xffff4400);
    const mp1Raw = join(root, 'silence.mp1');
    const mp1 = join(root, 'mp1.mkv');
    await writeFile(mp1Raw, Buffer.concat(Array(mp1FrameCount).fill(mp1Frame)));
    ffmpeg('-i', mp1Raw, '-c:a', 'copy', mp1);
    const mp1Audio = await transcode(mp1);
    checkSampleCount(mp1Audio, mp1FrameCount * mp1SamplesPerFrame, 'MPEG-1 Layer I');
    assert.ok(
        mp1Audio.audio.every((sample) => Math.abs(sample) < 0.001),
        'MP1 silent frames stay silent'
    );

    // Distinct tones prove that the audio-relative selection picks the requested stream.
    const secondToneHz = 1703;
    for (const extension of ['mp4', 'mkv']) {
        const input = join(root, `multi-aac.${extension}`);
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            'color=c=black:s=32x32:r=25:d=1.1',
            '-f',
            'lavfi',
            '-i',
            `sine=frequency=${toneHz}:sample_rate=${sampleRate}:duration=1.1`,
            '-f',
            'lavfi',
            '-i',
            `sine=frequency=${secondToneHz}:sample_rate=${sampleRate}:duration=1.1`,
            '-map',
            '0:v',
            '-map',
            '1:a',
            '-map',
            '2:a',
            '-c:v',
            'mpeg4',
            '-c:a',
            'aac',
            input
        );
        for (const trackIndex of [0, 1]) {
            const converted = await transcode(input, { trackIndex });
            checkTone(
                converted.audio,
                0.2,
                0.9,
                `${extension} AAC track ${trackIndex}`,
                trackIndex === 0 ? toneHz : secondToneHz
            );
        }
    }

    const source = join(root, 'source.mp4');
    ffmpeg(
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=32x32:r=25:d=8',
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=${toneHz}:sample_rate=${sampleRate}:duration=8`,
        '-c:v',
        'mpeg4',
        '-g',
        '100',
        '-c:a',
        'ac3',
        source
    );
    const multiTrack = join(root, 'multi-track.mp4');
    ffmpeg('-i', source, '-map', '0:v', '-map', '0:a', '-map', '0:a', '-c', 'copy', multiTrack);
    checkTone((await transcode(multiTrack, { trackIndex: 1 })).audio, 0.2, 0.7, 'second audio track');

    const cut = join(root, 'cut.mp4');
    ffmpeg('-ss', '1', '-i', source, '-c', 'copy', cut);
    const trimmed = await transcode(cut);
    checkTone(trimmed.audio, 0.1, 0.6, 'MP4 edit-list preroll');
    const expectedDuration = decode(cut).length / channels / sampleRate;
    assert.ok(Math.abs(trimmed.duration - expectedDuration) < 0.001, 'MP4 edit-list duration');

    // Browsers retain a positive presentation start. Keep the audio on that same timeline.
    const offset = join(root, 'offset.mp4');
    ffmpeg('-i', source, '-c', 'copy', '-output_ts_offset', '10', offset);
    const offsetAudio = await transcode(offset);
    assert.ok(
        offsetAudio.audio.subarray(0, 9.9 * sampleRate * channels).every((sample) => Math.abs(sample) < 0.001),
        'positive MP4 start: leading silence'
    );
    checkTone(offsetAudio.audio, 10.2, 10.7, 'positive MP4 start');
    assert.ok(
        offsetAudio.diagnostics.some(
            ({ source, level, message }) =>
                source === 'runtime' && level === 'trace' && /inserted [1-9]\d* silence samples/.test(message)
        ),
        'expected leading silence is recorded as diagnostic context'
    );
    const offsetReference = ffmpeg(
        '-copyts',
        '-i',
        offset,
        '-map',
        '0:a:0',
        '-af',
        'aresample=async=1:first_pts=0',
        '-ac',
        `${channels}`,
        '-ar',
        `${sampleRate}`,
        '-f',
        'f32le',
        '-'
    );
    const offsetDuration = offsetReference.length / Float32Array.BYTES_PER_ELEMENT / channels / sampleRate;
    assert.ok(Math.abs(offsetAudio.duration - offsetDuration) < 0.001, 'positive MP4 start: timeline duration');

    // H.264 probing can infer a negative video start from audio. Neither that nor
    // actual negative video preroll may rebase the browser's clock: the beep is at 0.5 s.
    for (const [name, videoFilter] of [
        ['negative-audio', 'null'],
        ['negative-audio-and-video', 'setpts=PTS-0.5/TB'],
    ]) {
        const negativeAudio = join(root, `${name}.mkv`);
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            'color=c=black:s=32x32:r=25:d=4',
            '-f',
            'lavfi',
            '-i',
            `aevalsrc='if(between(t,1,1.5),0.1*sin(2*PI*${toneHz}*t),0)':s=${sampleRate}:d=4`,
            '-af',
            'asetpts=PTS-0.5/TB',
            '-vf',
            videoFilter,
            '-c:v',
            'libx264',
            '-c:a',
            'ac3',
            '-avoid_negative_ts',
            'disabled',
            negativeAudio
        );
        const negativeResult = await transcode(negativeAudio);
        assert.ok(
            negativeResult.audio.subarray(0, 0.4 * sampleRate * channels).every((sample) => Math.abs(sample) < 0.001)
        );
        checkTone(negativeResult.audio, 0.6, 0.85, `${name}: beep on video clock`);
        const negativeReference = ffmpeg(
            '-copyts',
            '-i',
            negativeAudio,
            '-map',
            '0:a:0',
            '-af',
            'aresample=async=1:first_pts=0',
            '-ac',
            `${channels}`,
            '-ar',
            `${sampleRate}`,
            '-f',
            'f32le',
            '-'
        );
        const negativeDuration = negativeReference.length / Float32Array.BYTES_PER_ELEMENT / channels / sampleRate;
        assert.ok(
            Math.abs(negativeResult.duration - negativeDuration) < 0.001,
            `${name}: trimmed duration within the millisecond timestamp precision`
        );
    }

    // A lossless remux preserves Matroska's rounded timestamps even when MP4 uses
    // a finer time base. A steady tone must not acquire repeated silence/trim splices.
    const rounded = join(root, 'rounded-eac3.mkv');
    ffmpeg(
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=32x32:r=25:d=6',
        '-itsoffset',
        '0.7',
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=${toneHz}:sample_rate=44100:duration=6`,
        '-c:v',
        'mpeg4',
        '-c:a',
        'eac3',
        rounded
    );
    const remuxed = join(root, 'rounded-eac3.mp4');
    ffmpeg('-i', rounded, '-c', 'copy', remuxed);
    assert.deepEqual(
        ffmpeg('-i', rounded, '-map', '0:a:0', '-c:a', 'copy', '-f', 'eac3', '-'),
        ffmpeg('-i', remuxed, '-map', '0:a:0', '-c:a', 'copy', '-f', 'eac3', '-'),
        'remux fixture preserves encoded audio packets'
    );
    const roundedResult = await transcode(rounded);
    const remuxedResult = await transcode(remuxed);
    checkTone(remuxedResult.audio, 1, 5, 'remuxed timestamp rounding');
    assert.ok(
        maximumSampleStep(remuxedResult.audio, 1, 5) < 2 * maximumSampleStep(roundedResult.audio, 1, 5),
        'remuxed timestamps must not introduce discontinuities into a steady tone'
    );
    assert.ok(
        remuxedResult.audio.subarray(0, 0.6 * sampleRate * channels).every((sample) => Math.abs(sample) < 0.001),
        'remuxed timestamp rounding retains the real leading offset'
    );

    // Delayed Matroska audio still needs its leading silence on the video clock.
    const delayed = join(root, 'delayed.mkv');
    ffmpeg(
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=32x32:r=25:d=5',
        '-itsoffset',
        '1',
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=${toneHz}:sample_rate=44100:duration=3`,
        '-c:v',
        'mpeg4',
        '-c:a',
        'ac3',
        delayed
    );
    const delayedAudio = (await transcode(delayed)).audio;
    assert.ok(delayedAudio.subarray(0, 0.9 * sampleRate * channels).every((sample) => Math.abs(sample) < 0.001));
    checkTone(delayedAudio, 1.2, 1.7, 'delayed Matroska audio');

    const formats = { stereo: [2, 48000], mono: [1, 48000], surround: [6, 48000], resampled: [2, 44100] };
    for (const [name, [count, rate]] of Object.entries(formats)) {
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            `sine=frequency=${toneHz}:sample_rate=${rate}:duration=6`,
            '-ac',
            `${count}`,
            '-c:a',
            'ac3',
            '-f',
            'ac3',
            join(root, `${name}.ac3`)
        );
    }
    for (const [first, second] of [
        ['stereo', 'stereo'],
        ['resampled', 'resampled'],
        ['stereo', 'mono'],
        ['surround', 'stereo'],
        ['stereo', 'surround'],
        ['stereo', 'resampled'],
        ['resampled', 'stereo'],
    ]) {
        const name = `${first}-${second}`;
        const raw = join(root, `${name}.ac3`);
        await writeFile(
            raw,
            Buffer.concat(await Promise.all([first, second].map((part) => readFile(join(root, `${part}.ac3`)))))
        );
        const input = join(root, `${name}.mkv`);
        ffmpeg('-i', raw, '-c:a', 'copy', input);
        const { audio, duration, diagnostics } = await transcode(input);
        checkTone(audio, 1, 2, `${name} before transition`);
        checkTone(audio, 8, 9, `${name} after transition`);
        assert.ok(Math.abs(duration - decode(input).length / channels / sampleRate) < 0.01, `${name}: duration`);
        if (first === 'stereo' && second === 'resampled') {
            const rates = diagnostics
                .filter(({ source, message }) => source === 'runtime' && message.startsWith('Decoded audio format:'))
                .map(({ message }) => Number(message.match(/sample_rate=(\d+)/)[1]));
            assert.deepEqual(rates, [48000, 44100], 'diagnostics describe actual decoded format transitions');
        }
    }

    // Matroska rounds timestamps to milliseconds: neither DTS's 512-sample frames
    // nor TrueHD's 40-sample frames at 48 kHz fit that clock. Preserve every sample.
    for (const [codec, format] of [
        ['dca', 'dts'],
        ['truehd', 'truehd'],
    ]) {
        const raw = join(root, `timestamp-rounding.${format}`);
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            `sine=frequency=${toneHz}:sample_rate=${sampleRate}:duration=6`,
            '-ac',
            `${channels}`,
            '-c:a',
            codec,
            '-strict',
            'experimental',
            '-f',
            format,
            raw
        );
        const input = join(root, `timestamp-rounding-${format}.mkv`);
        // Remux elementary audio so encoder priming does not introduce a start offset.
        ffmpeg('-i', raw, '-c:a', 'copy', input);
        const result = await transcode(input);
        checkSampleCount(result, decode(input).length / channels, `${format} timestamp rounding`);
        checkTone(result.audio, 4, 5, `${format} after repeated timestamp rounding`);
    }

    // Real-world mkvmerge MKVs pack 8 AAC frames per laced Matroska block, causing matroskadec's
    // integer-ms lace interpolation to drift by ~1.3-2 ms per lace (e.g. 0, 21, ..., 148, 171 ms).
    // Mid-stream jitter must not trigger sample trims or zero-silence splices (audible pops).
    {
        const cleanAac = join(root, 'laced-source.mkv');
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            `sine=frequency=${toneHz}:sample_rate=${sampleRate}:duration=4`,
            '-ac',
            `${channels}`,
            '-c:a',
            'aac',
            cleanAac
        );
        const bytes = await readFile(cleanAac);
        const readVint = (buf, offset) => {
            const first = buf[offset];
            let length = 1;
            while (length <= 8 && !(first & (0x80 >> (length - 1)))) ++length;
            let value = first & ((1 << (8 - length)) - 1);
            for (let index = 1; index < length; ++index) value = value * 256 + buf[offset + index];
            return { value, length };
        };
        const encodeVintSize = (size) => {
            if (size < 0x7f) return Buffer.from([0x80 | size]);
            if (size < 0x3fff) return Buffer.from([0x40 | (size >> 8), size & 0xff]);
            if (size < 0x1fffff) return Buffer.from([0x20 | (size >> 16), (size >> 8) & 0xff, size & 0xff]);
            return Buffer.from([0x10 | (size >> 24), (size >> 16) & 0xff, (size >> 8) & 0xff, size & 0xff]);
        };
        const clusterIndex = bytes.indexOf(Buffer.from([0x1f, 0x43, 0xb6, 0x75]));
        assert.ok(clusterIndex >= 0, 'laced fixture source has a Cluster');
        const clusterSize = readVint(bytes, clusterIndex + 4);
        let cursor = clusterIndex + 4 + clusterSize.length;
        const clusterEnd = cursor + clusterSize.value;
        const frames = [];
        while (cursor < clusterEnd) {
            const id = bytes[cursor];
            const size = readVint(bytes, cursor + 1);
            const bodyStart = cursor + 1 + size.length;
            const bodyEnd = bodyStart + size.value;
            if (id === 0xa3) {
                const track = readVint(bytes, bodyStart);
                frames.push({
                    trackBytes: bytes.subarray(bodyStart, bodyStart + track.length),
                    payload: bytes.subarray(bodyStart + track.length + 3, bodyEnd),
                });
            }
            cursor = bodyEnd;
        }
        assert.ok(frames.length >= 160, `laced fixture expected >=160 AAC frames, got ${frames.length}`);

        const lacedElements = [Buffer.from([0xe7, 0x81, 0x00])];
        for (let group = 0; group * 8 < frames.length; ++group) {
            const slice = frames.slice(group * 8, group * 8 + 8);
            const blockTimecode = Math.round((group * 8 * 1024 * 1000) / sampleRate);
            const blockDuration = Math.floor((slice.length * 1024 * 1000) / sampleRate);
            const xiphSizes = [slice.length - 1];
            for (let index = 0; index < slice.length - 1; ++index) {
                let remaining = slice[index].payload.length;
                while (remaining >= 255) {
                    xiphSizes.push(255);
                    remaining -= 255;
                }
                xiphSizes.push(remaining);
            }
            const header = Buffer.alloc(slice[0].trackBytes.length + 3);
            slice[0].trackBytes.copy(header, 0);
            header.writeInt16BE(blockTimecode, slice[0].trackBytes.length);
            header[slice[0].trackBytes.length + 2] = slice.length > 1 ? 0x02 : 0x00;
            const blockData = Buffer.concat([
                header,
                ...(slice.length > 1 ? [Buffer.from(xiphSizes)] : []),
                ...slice.map((frame) => frame.payload),
            ]);
            const blockElement = Buffer.concat([Buffer.from([0xa1]), encodeVintSize(blockData.length), blockData]);
            const durationElement = Buffer.from([0x9b, 0x81, blockDuration]);
            const groupBody = Buffer.concat([blockElement, durationElement]);
            lacedElements.push(Buffer.concat([Buffer.from([0xa0]), encodeVintSize(groupBody.length), groupBody]));
        }
        const lacedClusterBody = Buffer.concat(lacedElements);
        const lacedCluster = Buffer.concat([
            Buffer.from([0x1f, 0x43, 0xb6, 0x75]),
            encodeVintSize(lacedClusterBody.length),
            lacedClusterBody,
        ]);
        const lacedMkv = Buffer.concat([bytes.subarray(0, clusterIndex), lacedCluster]);
        const segmentIndex = lacedMkv.indexOf(Buffer.from([0x18, 0x53, 0x80, 0x67]));
        const segmentSize = readVint(lacedMkv, segmentIndex + 4);
        if (segmentSize.length === 8) {
            lacedMkv.set([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], segmentIndex + 4);
        }
        const lacedAac = join(root, 'laced-aac.mkv');
        await writeFile(lacedAac, lacedMkv);

        const cleanResult = await transcode(cleanAac);
        const lacedResult = await transcode(lacedAac);
        checkTone(lacedResult.audio, 0.3, 3.5, 'laced Matroska AAC tone');
        checkSampleCount(lacedResult, cleanResult.audio.length / channels, 'laced Matroska AAC sample count');
        assert.ok(
            maximumSampleStep(lacedResult.audio, 0.3, 3.5) < 2 * maximumSampleStep(cleanResult.audio, 0.3, 3.5),
            'laced Matroska AAC must not introduce discontinuity clicks into a steady tone'
        );
        assert.ok(
            !lacedResult.diagnostics.some(
                ({ source, message }) =>
                    source === 'runtime' && /inserted [1-9]\d* silence|trimmed [1-9]\d*/.test(message)
            ),
            `laced Matroska AAC must not splice mid-stream: ${JSON.stringify(lacedResult.diagnostics)}`
        );
    }

    // Small leading A/V offsets (<50 ms) must still be preserved by initial alignment.
    {
        const smallOffset = join(root, 'small-offset.mkv');
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            'color=c=black:s=32x32:r=25:d=2',
            '-itsoffset',
            '0.025',
            '-f',
            'lavfi',
            '-i',
            `sine=frequency=${toneHz}:sample_rate=${sampleRate}:duration=1.5`,
            '-c:v',
            'mpeg4',
            '-c:a',
            'eac3',
            smallOffset
        );
        const smallOffsetResult = await transcode(smallOffset);
        assert.ok(
            smallOffsetResult.audio
                .subarray(0, 0.02 * sampleRate * channels)
                .every((sample) => Math.abs(sample) < 0.001),
            '25 ms leading offset retains leading silence'
        );
        checkTone(smallOffsetResult.audio, 0.2, 1.0, '25 ms leading offset');
        assert.ok(
            smallOffsetResult.diagnostics.some(
                ({ source, level, message }) =>
                    source === 'runtime' && level === 'trace' && /inserted [1-9]\d* silence samples/.test(message)
            ),
            '25 ms leading offset records initial silence padding'
        );
    }

    // Like the ffmpeg CLI, damaged frames must not discard the track. Their timestamp gap keeps sync.
    const intact = join(root, 'intact.mkv');
    ffmpeg(
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=${toneHz}:sample_rate=${sampleRate}:duration=6`,
        '-ac',
        `${channels}`,
        '-c:a',
        'eac3',
        intact
    );
    const corruptBytes = await readFile(intact);
    // Alternate missing sync words (rejected without a native log) with invalid
    // bitstream IDs (logged by the decoder). Both recovery paths need diagnostics.
    let damagedFrames = 0;
    for (let index = Math.floor(corruptBytes.length * 0.45); index < corruptBytes.length * 0.55; ++index) {
        if (corruptBytes[index] === 0x0b && corruptBytes[index + 1] === 0x77) {
            if (damagedFrames++ % 2 === 0) corruptBytes[index] = 0;
            else corruptBytes[index + 5] |= 0xf8;
        }
    }
    const corrupt = join(root, 'corrupt.mkv');
    await writeFile(corrupt, corruptBytes);
    const damaged = await transcode(corrupt);
    assert.equal(
        damaged.diagnostics.filter(
            ({ source, level, message }) =>
                source === 'runtime' && level === 'warning' && /Tolerated [1-9]\d* audio decoder errors/.test(message)
        ).length,
        1,
        'corrupt frames produce one recovery summary'
    );
    assert.ok(
        damaged.diagnostics.some(({ source, level }) => source === 'ffmpeg' && level === 'error'),
        'native decoder diagnostics reach the host'
    );
    const undamaged = await transcode(intact);
    assert.ok(Math.abs(damaged.duration - undamaged.duration) < 0.01, 'corrupt frames: duration');
    assert.ok(
        !undamaged.diagnostics.some(({ source, level }) => source === 'runtime' && level === 'warning'),
        'recovery counts do not leak into the next conversion'
    );
    checkTone(damaged.audio, 0.5, 2, 'before corrupt frames');
    checkTone(damaged.audio, 4.5, 5.5, 'after corrupt frames');

    // A corrupt cluster clock used to overflow the sample timestamp and loop
    // inserting silence. Keep the EBML sizes unchanged so demuxing reaches it.
    const invalidClock = await readFile(intact);
    const scale = invalidClock.indexOf(Buffer.from([0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]));
    assert.ok(scale >= 0, 'fixture has the default millisecond TimestampScale');
    invalidClock.set([0x3d, 0x09, 0x00], scale + 4); // Four milliseconds per tick.
    const cluster = invalidClock.indexOf(Buffer.from([0x1f, 0x43, 0xb6, 0x75]));
    assert.ok(cluster >= 0, 'fixture has a Cluster');
    let sizeBytes = 1;
    while (sizeBytes <= 8 && !(invalidClock[cluster + 4] & (0x80 >> (sizeBytes - 1)))) ++sizeBytes;
    assert.ok(sizeBytes <= 8, 'fixture has a valid Cluster size');
    const clock = cluster + 4 + sizeBytes;
    assert.deepEqual([...invalidClock.subarray(clock, clock + 2)], [0xbf, 0x84], 'fixture Cluster starts with CRC-32');
    assert.deepEqual([...invalidClock.subarray(clock + 6, clock + 9)], [0xe7, 0x81, 0], 'fixture starts at zero');
    invalidClock.set([0xe7, 0x87, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], clock);
    module.asbReadInput = (offset, pointer, length) => {
        const bytes = invalidClock.subarray(offset, offset + length);
        module.HEAPU8.set(bytes, pointer);
        return bytes.length;
    };
    module.asbWriteOutput = (_trackIndex, _pointer, length) => length;
    const drainExpectError = (size) => {
        const ptr = module._asb_audio_stream_open(size, 0);
        if (!ptr) return true;
        const { handle } = JSON.parse(module.UTF8ToString(ptr));
        try {
            while (true) {
                const readPtr = module._asb_audio_stream_read(handle);
                if (!readPtr) return true;
                if (JSON.parse(module.UTF8ToString(readPtr)).eof) return false;
            }
        } finally {
            module._asb_audio_stream_close(handle);
        }
    };
    assert.equal(drainExpectError(invalidClock.length), true, 'unrepresentable sample clock is rejected');
    assert.match(module.UTF8ToString(module._asb_last_error()), /Invalid data/, 'invalid clock reports a native error');
    checkSampleCount(await transcode(intact), undamaged.audio.length / channels, 'recovery after invalid timestamps');

    const largeGap = join(root, 'large-gap.mkv');
    ffmpeg('-i', intact, '-map', '0:a', '-c', 'copy', '-output_ts_offset', '600', largeGap);
    const largeGapBytes = await readFile(largeGap);
    module.asbReadInput = (offset, pointer, length) => {
        const bytes = largeGapBytes.subarray(offset, offset + length);
        module.HEAPU8.set(bytes, pointer);
        return bytes.length;
    };
    let outputBytes = 0;
    module.asbWriteOutput = (_trackIndex, _pointer, length) => {
        outputBytes += length;
        return length;
    };
    assert.equal(drainExpectError(largeGapBytes.length), true, 'reject a ten-minute audio gap');
    assert.ok(outputBytes < 4_096, 'reject the gap before encoding silence');
    assert.match(module.UTF8ToString(module._asb_last_error()), /Invalid data/);

    // This short 44.1 kHz stream requires both resampler draining and a partial
    // final Opus frame. Millisecond tolerances would hide the lost resampler tail.
    const tailRaw = join(root, 'resampler-tail.ac3');
    ffmpeg(
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=${toneHz}:sample_rate=44100:duration=0.137`,
        '-ac',
        `${channels}`,
        '-c:a',
        'ac3',
        '-f',
        'ac3',
        tailRaw
    );
    const tail = join(root, 'resampler-tail.mkv');
    ffmpeg('-i', tailRaw, '-c:a', 'copy', tail);
    const tailSamples = decode(tail).length / channels;
    assert.notEqual(tailSamples % 960, 0, 'fixture must end in a partial 20 ms Opus frame');
    checkSampleCount(await transcode(tail), tailSamples, 'resampler tail and partial final Opus frame');
    checkSampleCount(
        await transcode(tail, {
            onDiagnostic: () => {
                throw new Error('Diagnostic sink failed');
            },
        }),
        tailSamples,
        'throwing diagnostic sink preserves native conversion and cleanup'
    );

    // Stateful pull-based WebM/Opus audio streaming and on-demand clipping.
    const multiTone = join(root, 'stream-multitone.mkv');
    ffmpeg(
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000:duration=5',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=997:sample_rate=48000:duration=5',
        '-filter_complex',
        '[0:a][1:a]concat=n=2:v=0:a=1[a]',
        '-map',
        '[a]',
        '-ac',
        `${channels}`,
        '-c:a',
        'ac3',
        multiTone
    );
    const multiToneBytes = await readFile(multiTone);
    const ffprobeStartTime = (file) => {
        const result = spawnSync(
            'ffprobe',
            ['-v', 'error', '-show_entries', 'stream=start_time', '-of', 'default=nw=1:nk=1', file],
            { encoding: 'utf8' }
        );
        if (result.error) throw result.error;
        assert.equal(result.status, 0, result.stderr);
        return Number.parseFloat(result.stdout.trim());
    };

    {
        const chunks = [];
        module.asbReadInput = (offset, pointer, length) => {
            const bytes = multiToneBytes.subarray(offset, offset + length);
            module.HEAPU8.set(bytes, pointer);
            return bytes.length;
        };
        module.asbWriteOutput = (_handle, pointer, length) => {
            chunks.push(Buffer.from(module.HEAPU8.subarray(pointer, pointer + length)));
            return length;
        };

        const openPtr = module._asb_audio_stream_open(multiToneBytes.length, 0);
        assert.ok(openPtr, `audio_stream_open(webm) failed: ${module.UTF8ToString(module._asb_last_error())}`);
        const opened = JSON.parse(module.UTF8ToString(openPtr));
        try {
            assert.ok(opened.duration > 9.5 && opened.duration < 10.5, `webm duration=${opened.duration}`);
            const initSegment = Buffer.concat(chunks.splice(0));
            assert.ok(initSegment.length > 0, 'webm init segment must be non-empty');

            // Read two sequential ~2s chunks (440 Hz) and verify strictly monotonic packet DTS & 20ms Opus grid.
            const read0Ptr = module._asb_audio_stream_read(opened.handle);
            assert.ok(read0Ptr, `audio_stream_read(webm) failed: ${module.UTF8ToString(module._asb_last_error())}`);
            const read0 = JSON.parse(module.UTF8ToString(read0Ptr));
            assert.ok(read0.end >= 1.9 && !read0.eof, `webm initial chunk bounds: ${JSON.stringify(read0)}`);
            const frag0 = Buffer.concat(chunks.splice(0));
            const read1SeqPtr = module._asb_audio_stream_read(opened.handle);
            assert.ok(read1SeqPtr, 'audio_stream_read(webm) chunk 1 failed');
            const read1Seq = JSON.parse(module.UTF8ToString(read1SeqPtr));
            assert.ok(read1Seq.end >= 3.9 && !read1Seq.eof, `webm chunk 1 bounds: ${JSON.stringify(read1Seq)}`);
            const frag1 = Buffer.concat(chunks.splice(0));
            const file0 = join(root, 'stream-0.webm');
            await writeFile(file0, Buffer.concat([initSegment, frag0, frag1]));
            checkTone(decode(file0), 0.3, 3.5, 'webm sequential stream chunks', 440);
            const pktProbe = spawnSync(
                'ffprobe',
                ['-v', 'error', '-show_entries', 'packet=dts,duration', '-of', 'json', file0],
                { encoding: 'utf8' }
            );
            if (pktProbe.error) throw pktProbe.error;
            assert.equal(pktProbe.status, 0, pktProbe.stderr);
            const packets = JSON.parse(pktProbe.stdout).packets;
            assert.ok(packets.length > 50, `webm: expected >50 audio packets, got ${packets.length}`);
            assert.equal(Number(packets[0].dts), -7, `webm unexpected packet 0 dts=${packets[0].dts}`);
            for (let i = 1; i < packets.length; ++i) {
                const dts = Number(packets[i].dts);
                const prevDts = Number(packets[i - 1].dts);
                assert.ok(dts > prevDts, `webm non-monotonic dts at packet ${i}`);
                assert.equal(dts - prevDts, 20, `webm unexpected dts step at packet ${i}`);
            }

            // Seek forward to 6.0s (997 Hz) and check non-zero media timeline timestamp.
            assert.equal(module._asb_audio_stream_seek(opened.handle, 6.0), 0, 'webm forward seek failed');
            const read6Ptr = module._asb_audio_stream_read(opened.handle);
            assert.ok(read6Ptr, 'audio_stream_read after forward seek failed');
            const read6 = JSON.parse(module.UTF8ToString(read6Ptr));
            assert.ok(read6.start >= 5.9 && read6.end >= 7.9, `webm forward seek bounds: ${JSON.stringify(read6)}`);
            const file6 = join(root, 'stream-6.webm');
            await writeFile(file6, Buffer.concat([initSegment, ...chunks.splice(0)]));
            const start6 = ffprobeStartTime(file6);
            assert.ok(Math.abs(start6 - 6.0) < 0.15, `webm forward seek start_time expected ~6.0, got ${start6}`);
            checkTone(decode(file6), 0.3, 1.5, 'webm forward seek chunk', 997);

            // Seek backward to 1.0s (440 Hz) to verify non-monotonic backward seeks succeed.
            assert.equal(module._asb_audio_stream_seek(opened.handle, 1.0), 0, 'webm backward seek failed');
            const read1Ptr = module._asb_audio_stream_read(opened.handle);
            assert.ok(read1Ptr, 'audio_stream_read after backward seek failed');
            const read1 = JSON.parse(module.UTF8ToString(read1Ptr));
            assert.ok(read1.start >= 0.9 && read1.end >= 2.9, `webm backward seek bounds: ${JSON.stringify(read1)}`);
            const file1 = join(root, 'stream-1.webm');
            await writeFile(file1, Buffer.concat([initSegment, ...chunks.splice(0)]));
            const start1 = ffprobeStartTime(file1);
            assert.ok(Math.abs(start1 - 1.0) < 0.15, `webm backward seek start_time expected ~1.0, got ${start1}`);
            checkTone(decode(file1), 0.3, 1.5, 'webm backward seek chunk', 440);
        } finally {
            module._asb_audio_stream_close(opened.handle);
        }
    }

    // On-demand [6.0, 8.5] WebM/Opus audio clip extraction.
    {
        const clipChunks = [];
        module.asbReadInput = (offset, pointer, length) => {
            const bytes = multiToneBytes.subarray(offset, offset + length);
            module.HEAPU8.set(bytes, pointer);
            return bytes.length;
        };
        module.asbWriteOutput = (_trackIndex, pointer, length) => {
            clipChunks.push(Buffer.from(module.HEAPU8.subarray(pointer, pointer + length)));
            return length;
        };
        const clipDuration = module._asb_clip_audio(multiToneBytes.length, 0, 6.0, 8.5);
        assert.ok(
            Math.abs(clipDuration - 2.5) < 0.05,
            `clip_audio expected ~2.5s, got ${clipDuration}: ${module.UTF8ToString(module._asb_last_error())}`
        );
        const clipFile = join(root, 'clip-6-8.5.webm');
        await writeFile(clipFile, Buffer.concat(clipChunks));
        const clippedAudio = decode(clipFile);
        checkTone(clippedAudio, 0.2, 2.2, 'on-demand audio clip [6.0, 8.5]', 997);
    }

    // Forward seek in a video+audio MKV must use Matroska video Cues instead of scanning clusters linearly from 0s.
    {
        const avMkv = join(root, 'video-audio-seek.mkv');
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            'testsrc=size=160x90:rate=10:duration=40',
            '-f',
            'lavfi',
            '-i',
            'sine=f=440:sample_rate=48000:duration=20',
            '-f',
            'lavfi',
            '-i',
            'sine=f=997:sample_rate=48000:duration=20',
            '-filter_complex',
            '[1:a][2:a]concat=n=2:v=0:a=1[a]',
            '-map',
            '0:v',
            '-map',
            '[a]',
            '-c:v',
            'mpeg4',
            '-q:v',
            '3',
            '-g',
            '20',
            '-c:a',
            'ac3',
            '-b:a',
            '192k',
            avMkv
        );
        const avBytes = await readFile(avMkv);
        let bytesRead = 0;
        const chunks = [];
        module.asbReadInput = (offset, pointer, length) => {
            const bytes = avBytes.subarray(offset, offset + length);
            bytesRead += bytes.length;
            module.HEAPU8.set(bytes, pointer);
            return bytes.length;
        };
        module.asbWriteOutput = (_handle, pointer, length) => {
            chunks.push(Buffer.from(module.HEAPU8.subarray(pointer, pointer + length)));
            return length;
        };

        const openPtr = module._asb_audio_stream_open(avBytes.length, 0);
        assert.ok(openPtr, `av mkv audio_stream_open failed: ${module.UTF8ToString(module._asb_last_error())}`);
        const opened = JSON.parse(module.UTF8ToString(openPtr));
        try {
            const initSegment = Buffer.concat(chunks.splice(0));

            bytesRead = 0;
            assert.equal(module._asb_audio_stream_seek(opened.handle, 32.0), 0, 'av mkv forward seek failed');
            const readPtr = module._asb_audio_stream_read(opened.handle);
            assert.ok(readPtr, 'av mkv audio_stream_read after seek failed');
            const read = JSON.parse(module.UTF8ToString(readPtr));
            assert.ok(read.start >= 31.9 && read.end >= 33.9, `av mkv seek bounds: ${JSON.stringify(read)}`);
            assert.ok(
                bytesRead < avBytes.length * 0.4,
                `Expected O(1) MKV Cue seek (<40% of ${avBytes.length} bytes), read ${bytesRead} bytes`
            );

            const seekFile = join(root, 'av-seek-32.webm');
            await writeFile(seekFile, Buffer.concat([initSegment, ...chunks.splice(0)]));
            checkTone(decode(seekFile), 0.3, 1.5, 'video+audio MKV forward seek via video Cues', 997);
        } finally {
            module._asb_audio_stream_close(opened.handle);
        }
    }

    // MPEG-TS/M2TS with 600s Blu-ray PTS offset: verify 0-based audio streaming, seeking, and clipping.
    {
        const m2tsFile = join(root, 'bluray-offset.m2ts');
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            'testsrc=size=160x90:rate=25:duration=10',
            '-f',
            'lavfi',
            '-i',
            'sine=f=440:sample_rate=48000:duration=5',
            '-f',
            'lavfi',
            '-i',
            'sine=f=997:sample_rate=48000:duration=5',
            '-filter_complex',
            '[1:a][2:a]concat=n=2:v=0:a=1[a]',
            '-map',
            '0:v',
            '-map',
            '[a]',
            '-c:v',
            'libx264',
            '-g',
            '25',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'ac3',
            '-b:a',
            '192k',
            '-f',
            'mpegts',
            '-mpegts_m2ts_mode',
            '1',
            '-output_ts_offset',
            '600',
            m2tsFile
        );
        const m2tsBytes = await readFile(m2tsFile);
        const m2tsAudioPid = mpegTsAudioPid(m2tsFile);
        const chunks = [];
        module.asbReadInput = (offset, pointer, length) => {
            const bytes = m2tsBytes.subarray(offset, offset + length);
            module.HEAPU8.set(bytes, pointer);
            return bytes.length;
        };
        module.asbWriteOutput = (_handle, pointer, length) => {
            chunks.push(Buffer.from(module.HEAPU8.subarray(pointer, pointer + length)));
            return length;
        };
        const openPtr = module._asb_audio_stream_open(m2tsBytes.length, m2tsAudioPid);
        assert.ok(openPtr, `m2ts audio_stream_open failed: ${module.UTF8ToString(module._asb_last_error())}`);
        const opened = JSON.parse(module.UTF8ToString(openPtr));
        assert.ok(opened.duration >= 9.0 && opened.duration <= 11.0, `m2ts duration: ${opened.duration}`);
        const initSegment = Buffer.concat(chunks.splice(0));

        const read0Ptr = module._asb_audio_stream_read(opened.handle);
        assert.ok(read0Ptr, `m2ts initial read failed: ${module.UTF8ToString(module._asb_last_error())}`);
        const read0 = JSON.parse(module.UTF8ToString(read0Ptr));
        assert.ok(read0.start < 0.2 && read0.end >= 1.8, `m2ts initial bounds: ${JSON.stringify(read0)}`);
        const chunk0File = join(root, 'm2ts-chunk-0.webm');
        await writeFile(chunk0File, Buffer.concat([initSegment, ...chunks.splice(0)]));
        checkTone(decode(chunk0File), 0.3, 1.5, 'm2ts 600s-offset initial chunk', 440);

        assert.equal(module._asb_audio_stream_seek(opened.handle, 6.0), 0, 'm2ts forward seek failed');
        const read6Ptr = module._asb_audio_stream_read(opened.handle);
        assert.ok(read6Ptr, `m2ts forward seek read failed: ${module.UTF8ToString(module._asb_last_error())}`);
        const read6 = JSON.parse(module.UTF8ToString(read6Ptr));
        assert.ok(read6.start >= 5.8 && read6.end >= 7.8, `m2ts seek bounds: ${JSON.stringify(read6)}`);
        const chunk6File = join(root, 'm2ts-chunk-6.webm');
        await writeFile(chunk6File, Buffer.concat([initSegment, ...chunks.splice(0)]));
        checkTone(decode(chunk6File), 0.3, 1.5, 'm2ts 600s-offset seek chunk', 997);
        module._asb_audio_stream_close(opened.handle);

        const clipDuration = module._asb_clip_audio(m2tsBytes.length, m2tsAudioPid, 6.0, 8.5);
        assert.ok(
            Math.abs(clipDuration - 2.5) < 0.1,
            `m2ts clip_audio expected ~2.5s, got ${clipDuration}: ${module.UTF8ToString(module._asb_last_error())}`
        );
        const m2tsClipFile = join(root, 'm2ts-clip.webm');
        await writeFile(m2tsClipFile, Buffer.concat(chunks.splice(0)));
        checkTone(decode(m2tsClipFile), 0.2, 2.0, 'm2ts 600s-offset audio clip [6.0, 8.5]', 997);
    }

    // AAC-LATM (stream_type 0x11) inside MPEG-TS.
    {
        const latmTs = join(root, 'aac-latm.ts');
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            `sine=f=${toneHz}:sample_rate=${sampleRate}:duration=2`,
            '-ac',
            '2',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-f',
            'mpegts',
            '-mpegts_flags',
            '+latm',
            latmTs
        );
        const result = await transcode(latmTs, { trackIndex: mpegTsAudioPid(latmTs) });
        checkTone(result.audio, 0.2, 1.8, 'MPEG-TS AAC-LATM');
    }

    // Plain 188-byte .ts (no HDMV descriptor) with DTS (0x82), TrueHD (0x83), and Opus (requires opus parser).
    for (const [codec, label] of [
        ['dca', 'Plain MPEG-TS DTS (0x82)'],
        ['truehd', 'Plain MPEG-TS TrueHD (0x83)'],
        ['libopus', 'Plain MPEG-TS Opus'],
    ]) {
        const tsFile = join(root, `plain-${codec}.ts`);
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            'testsrc=size=160x90:rate=25:duration=3',
            '-f',
            'lavfi',
            '-i',
            `sine=f=${toneHz}:sample_rate=${sampleRate}:duration=3`,
            '-ac',
            '2',
            '-c:v',
            'libx264',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            codec,
            '-strict',
            'experimental',
            '-f',
            'mpegts',
            tsFile
        );
        const result = await transcode(tsFile, { trackIndex: mpegTsAudioPid(tsFile) });
        checkTone(result.audio, 0.3, 2.5, label);
    }

    // Blu-ray LPCM (pcm_bluray, stream_type 0x80) inside a 192-byte BDAV M2TS fixture.
    {
        const crc32Mpeg = (bytes) => {
            let crc = 0xffffffff;
            for (const byte of bytes) {
                crc ^= byte << 24;
                for (let bit = 0; bit < 8; ++bit) {
                    crc = crc & 0x80000000 ? ((crc << 1) ^ 0x04c11db7) >>> 0 : (crc << 1) >>> 0;
                }
            }
            return crc >>> 0;
        };
        const m2tsPacket = (pid, payload, { pusi = false, cc = 0 } = {}) => {
            const packet = Buffer.alloc(192, 0xff);
            packet.writeUInt32BE(0, 0);
            packet[4] = 0x47;
            packet[5] = (pusi ? 0x40 : 0x00) | ((pid >> 8) & 0x1f);
            packet[6] = pid & 0xff;
            const space = 184;
            if (payload.length < space) {
                const stuff = space - payload.length;
                packet[7] = 0x30 | (cc & 0x0f);
                packet[8] = stuff - 1;
                if (stuff > 1) packet[9] = 0x00;
                payload.copy(packet, 8 + stuff);
            } else {
                packet[7] = 0x10 | (cc & 0x0f);
                payload.copy(packet, 8, 0, space);
            }
            return packet;
        };
        const psiSection = (tableId, body) => {
            const len = body.length + 4;
            const header = Buffer.from([tableId, 0xb0 | ((len >> 8) & 0x0f), len & 0xff]);
            const withoutCrc = Buffer.concat([header, body]);
            const crc = Buffer.alloc(4);
            crc.writeUInt32BE(crc32Mpeg(withoutCrc), 0);
            return Buffer.concat([Buffer.from([0x00]), withoutCrc, crc]);
        };
        const encodePts = (pts90k) => {
            const v = BigInt(pts90k);
            return Buffer.from([
                Number(0x21n | (((v >> 30n) & 0x07n) << 1n)),
                Number((v >> 22n) & 0xffn),
                Number(0x01n | (((v >> 15n) & 0x7fn) << 1n)),
                Number((v >> 7n) & 0xffn),
                Number(0x01n | ((v & 0x7fn) << 1n)),
            ]);
        };
        const pat = psiSection(0x00, Buffer.from([0x00, 0x01, 0xc1, 0x00, 0x00, 0x00, 0x01, 0xe1, 0x00]));
        const pmtBody = Buffer.from([
            0x00,
            0x01,
            0xc1,
            0x00,
            0x00,
            0xe1,
            0x01,
            0xf0,
            0x06,
            0x05,
            0x04,
            0x48,
            0x44,
            0x4d,
            0x56, // registration descriptor "HDMV"
            0x80,
            0xf1,
            0x00,
            0xf0,
            0x00, // stream_type 0x80 (Blu-ray LPCM) on PID 0x1100
        ]);
        const pmt = psiSection(0x02, pmtBody);

        const outPackets = [];
        let ccPat = 0;
        let ccPmt = 0;
        let ccAudio = 0;
        const frames = 200; // 200 * 5ms = 1.0s at 48 kHz
        const samplesPerFrame = 240;
        for (let frame = 0; frame < frames; ++frame) {
            if (frame % 40 === 0) {
                outPackets.push(m2tsPacket(0x0000, pat, { pusi: true, cc: ccPat++ }));
                outPackets.push(m2tsPacket(0x0100, pmt, { pusi: true, cc: ccPmt++ }));
            }
            const pcmBytes = samplesPerFrame * channels * 2;
            const lpcm = Buffer.alloc(4 + pcmBytes);
            lpcm.writeUInt16BE(pcmBytes, 0);
            lpcm[2] = 0x31; // stereo (3), 48 kHz (1)
            lpcm[3] = 0x40; // 16-bit (1)
            for (let s = 0; s < samplesPerFrame; ++s) {
                const sampleIndex = frame * samplesPerFrame + s;
                const sample = Math.round(0.25 * 32767 * Math.sin((2 * Math.PI * toneHz * sampleIndex) / sampleRate));
                lpcm.writeInt16BE(sample, 4 + s * 4);
                lpcm.writeInt16BE(sample, 4 + s * 4 + 2);
            }
            const pts90k = 54000000 + frame * 450; // 600s offset + 5ms/frame at 90 kHz
            const pesHeader = Buffer.concat([
                Buffer.from([0x00, 0x00, 0x01, 0xbd]),
                Buffer.from([((8 + lpcm.length) >> 8) & 0xff, (8 + lpcm.length) & 0xff]),
                Buffer.from([0x80, 0x80, 0x05]),
                encodePts(pts90k),
            ]);
            const pes = Buffer.concat([pesHeader, lpcm]);
            for (let offset = 0; offset < pes.length; offset += 184) {
                outPackets.push(
                    m2tsPacket(0x1100, pes.subarray(offset, Math.min(offset + 184, pes.length)), {
                        pusi: offset === 0,
                        cc: ccAudio++,
                    })
                );
            }
        }
        const lpcmM2ts = join(root, 'bluray-lpcm.m2ts');
        await writeFile(lpcmM2ts, Buffer.concat(outPackets));
        const result = await transcode(lpcmM2ts, { trackIndex: 0x1100 });
        checkTone(result.audio, 0.15, 0.85, 'Blu-ray M2TS LPCM (pcm_bluray)');

        // Multi-program MPEG-TS where Program 2's PMT precedes Program 1's PMT: verify PID selection picks the
        // exact program's audio stream rather than FFmpeg's ordinal stream 0.
        const prog1Ts = join(root, 'audio-prog1.ts');
        const prog2Ts = join(root, 'audio-prog2.ts');
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            `sine=f=${toneHz}:sample_rate=${sampleRate}:duration=2`,
            '-ac',
            '2',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-mpegts_service_id',
            '1',
            '-mpegts_pmt_start_pid',
            '0x0100',
            '-mpegts_start_pid',
            '0x0101',
            '-f',
            'mpegts',
            prog1Ts
        );
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            'sine=f=440:sample_rate=48000:duration=2',
            '-ac',
            '2',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-mpegts_service_id',
            '2',
            '-mpegts_pmt_start_pid',
            '0x0200',
            '-mpegts_start_pid',
            '0x0201',
            '-f',
            'mpegts',
            prog2Ts
        );
        const stripPat = (bytes) => {
            const pkts = [];
            for (let offset = 0; offset + 188 <= bytes.length; offset += 188) {
                const pkt = bytes.subarray(offset, offset + 188);
                const pid = ((pkt[1] & 0x1f) << 8) | pkt[2];
                if (pid !== 0x0000 && pid !== 0x0011) pkts.push(pkt);
            }
            return pkts;
        };
        const p1 = stripPat(await readFile(prog1Ts));
        const p2 = stripPat(await readFile(prog2Ts));
        const pmt1 = p1.find((pkt) => (((pkt[1] & 0x1f) << 8) | pkt[2]) === 0x0100);
        const pmt2 = p2.find((pkt) => (((pkt[1] & 0x1f) << 8) | pkt[2]) === 0x0200);
        assert.ok(pmt1 && pmt2, 'Expected PMTs in multi-program audio TS inputs');
        const patPayload = psiSection(
            0x00,
            Buffer.from([0x00, 0x01, 0xc1, 0x00, 0x00, 0x00, 0x01, 0xe1, 0x00, 0x00, 0x02, 0xe2, 0x00])
        );
        const patPkt = Buffer.alloc(188, 0xff);
        patPkt[0] = 0x47;
        patPkt[1] = 0x40;
        patPkt[2] = 0x00;
        patPkt[3] = 0x10;
        patPayload.copy(patPkt, 4);
        const combined = [patPkt, pmt2, pmt1];
        for (let i = 0; i < Math.max(p1.length, p2.length); ++i) {
            if (i < p2.length) combined.push(p2[i]);
            if (i < p1.length) combined.push(p1[i]);
        }
        const multiProgAudioTs = join(root, 'multi-program-audio.ts');
        await writeFile(multiProgAudioTs, Buffer.concat(combined));
        assert.equal(mpegTsAudioPid(multiProgAudioTs), 0x0201, 'Program 2 audio should appear first in FFmpeg order');
        checkTone(
            (await transcode(multiProgAudioTs, { trackIndex: 0x0101 })).audio,
            0.2,
            1.6,
            'Multi-program MPEG-TS Program 1 audio by PID',
            toneHz
        );
        checkTone(
            (await transcode(multiProgAudioTs, { trackIndex: 0x0201 })).audio,
            0.2,
            1.6,
            'Multi-program MPEG-TS Program 2 audio by PID',
            440
        );
    }

    // Multi-track TrueHD + AC-3 track indexing alignment (ensures trackIndex 0 selects TrueHD and trackIndex 1 selects AC-3).
    {
        const truehdMulti = join(root, 'truehd-ac3-multi.mkv');
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            'color=c=black:s=32x32:r=25:d=2',
            '-f',
            'lavfi',
            '-i',
            `sine=frequency=${toneHz}:sample_rate=${sampleRate}:duration=2`,
            '-f',
            'lavfi',
            '-i',
            `sine=frequency=${secondToneHz}:sample_rate=${sampleRate}:duration=2`,
            '-map',
            '0:v',
            '-map',
            '1:a',
            '-map',
            '2:a',
            '-c:v',
            'mpeg4',
            '-c:a:0',
            'truehd',
            '-strict',
            'experimental',
            '-c:a:1',
            'ac3',
            truehdMulti
        );
        checkTone((await transcode(truehdMulti, { trackIndex: 0 })).audio, 0.2, 1.5, 'TrueHD track 0', toneHz);
        checkTone(
            (await transcode(truehdMulti, { trackIndex: 1 })).audio,
            0.2,
            1.5,
            'AC-3 track 1 after TrueHD',
            secondToneHz
        );
    }

    // Standalone audio containers: MP3 (with ID3v2 + cover art), WAV (PCM + IMA ADPCM), FLAC, Ogg (Vorbis + Opus), and raw ADTS AAC.
    {
        const coverPng = join(root, 'cover.png');
        ffmpeg('-f', 'lavfi', '-i', 'color=c=blue:s=32x32:d=0.1', '-frames:v', '1', coverPng);

        const buildTwoTone = (outputPath, ...extraArgs) => {
            ffmpeg(
                '-f',
                'lavfi',
                '-i',
                'sine=f=440:sample_rate=48000:duration=5',
                '-f',
                'lavfi',
                '-i',
                `sine=f=${toneHz}:sample_rate=48000:duration=5`,
                '-filter_complex',
                '[0:a][1:a]concat=n=2:v=0:a=1[a]',
                '-map',
                '[a]',
                ...extraArgs,
                outputPath
            );
        };

        const mp3File = join(root, 'standalone.mp3');
        ffmpeg(
            '-f',
            'lavfi',
            '-i',
            'sine=f=440:sample_rate=48000:duration=5',
            '-f',
            'lavfi',
            '-i',
            `sine=f=${toneHz}:sample_rate=48000:duration=5`,
            '-i',
            coverPng,
            '-filter_complex',
            '[0:a][1:a]concat=n=2:v=0:a=1[a]',
            '-map',
            '[a]',
            '-map',
            '2:v',
            '-c:a',
            'libmp3lame',
            '-b:a',
            '128k',
            '-c:v',
            'copy',
            '-disposition:v:0',
            'attached_pic',
            '-metadata',
            'title=Test MP3',
            mp3File
        );

        const wavPcmFile = join(root, 'standalone-pcm.wav');
        buildTwoTone(wavPcmFile, '-c:a', 'pcm_s16le');

        const wavAdpcmFile = join(root, 'standalone-adpcm.wav');
        buildTwoTone(wavAdpcmFile, '-c:a', 'adpcm_ima_wav');

        const flacFile = join(root, 'standalone.flac');
        buildTwoTone(flacFile, '-c:a', 'flac');

        const oggVorbisFile = join(root, 'standalone-vorbis.ogg');
        buildTwoTone(oggVorbisFile, '-c:a', 'libvorbis', '-q:a', '4');

        const oggOpusFile = join(root, 'standalone.opus');
        buildTwoTone(oggOpusFile, '-c:a', 'libopus', '-b:a', '96k');

        const adtsAacFile = join(root, 'standalone.aac');
        buildTwoTone(adtsAacFile, '-c:a', 'aac', '-b:a', '128k', '-f', 'adts');

        const clipStandalone = async (file, label) => {
            const bytes = await readFile(file);
            const chunks = [];
            module.asbReadInput = (offset, pointer, length) => {
                const slice = bytes.subarray(offset, offset + length);
                module.HEAPU8.set(slice, pointer);
                return slice.length;
            };
            module.asbWriteOutput = (_handle, pointer, length) => {
                chunks.push(Buffer.from(module.HEAPU8.subarray(pointer, pointer + length)));
                return length;
            };
            const clipDuration = module._asb_clip_audio(bytes.length, 0, 6.0, 8.5);
            assert.ok(
                Math.abs(clipDuration - 2.5) < 0.1,
                `${label} clip_audio expected ~2.5s, got ${clipDuration}: ${module.UTF8ToString(module._asb_last_error())}`
            );
            const outFile = join(root, `${label.replace(/[^a-z0-9]+/gi, '-')}-clip.webm`);
            await writeFile(outFile, Buffer.concat(chunks));
            checkTone(decode(outFile), 0.2, 2.0, `${label} clip [6.0, 8.5]`, toneHz);
        };

        await clipStandalone(mp3File, 'MP3 with ID3v2 and cover art');
        await clipStandalone(wavPcmFile, 'WAV PCM');
        await clipStandalone(wavAdpcmFile, 'WAV IMA ADPCM');
        await clipStandalone(flacFile, 'FLAC');
        await clipStandalone(oggVorbisFile, 'Ogg Vorbis');
        await clipStandalone(oggOpusFile, 'Ogg Opus');
        await clipStandalone(adtsAacFile, 'ADTS AAC');

        // Verify stateful on-demand streaming + seeking for Ogg Vorbis & Ogg Opus (Safari Ogg playback path).
        for (const [file, label] of [
            [oggVorbisFile, 'Ogg Vorbis'],
            [oggOpusFile, 'Ogg Opus'],
        ]) {
            const bytes = await readFile(file);
            const chunks = [];
            module.asbReadInput = (offset, pointer, length) => {
                const slice = bytes.subarray(offset, offset + length);
                module.HEAPU8.set(slice, pointer);
                return slice.length;
            };
            module.asbWriteOutput = (_handle, pointer, length) => {
                chunks.push(Buffer.from(module.HEAPU8.subarray(pointer, pointer + length)));
                return length;
            };
            const openPtr = module._asb_audio_stream_open(bytes.length, 0);
            assert.ok(openPtr, `${label} audio_stream_open failed: ${module.UTF8ToString(module._asb_last_error())}`);
            const opened = JSON.parse(module.UTF8ToString(openPtr));
            assert.ok(opened.duration >= 9.5 && opened.duration <= 10.5, `${label} duration: ${opened.duration}`);
            try {
                const initSegment = Buffer.concat(chunks.splice(0));
                const read0Ptr = module._asb_audio_stream_read(opened.handle);
                assert.ok(read0Ptr, `${label} initial read failed: ${module.UTF8ToString(module._asb_last_error())}`);
                const read0 = JSON.parse(module.UTF8ToString(read0Ptr));
                assert.ok(read0.start < 0.2 && read0.end >= 1.8, `${label} initial bounds: ${JSON.stringify(read0)}`);
                const chunk0File = join(root, `${label.replace(/[^a-z0-9]+/gi, '-')}-0.webm`);
                await writeFile(chunk0File, Buffer.concat([initSegment, ...chunks.splice(0)]));
                checkTone(decode(chunk0File), 0.3, 1.5, `${label} initial chunk`, 440);

                assert.equal(module._asb_audio_stream_seek(opened.handle, 6.0), 0, `${label} forward seek failed`);
                const read6Ptr = module._asb_audio_stream_read(opened.handle);
                assert.ok(read6Ptr, `${label} seek read failed: ${module.UTF8ToString(module._asb_last_error())}`);
                const read6 = JSON.parse(module.UTF8ToString(read6Ptr));
                assert.ok(read6.start >= 5.8 && read6.end >= 7.8, `${label} seek bounds: ${JSON.stringify(read6)}`);
                const chunk6File = join(root, `${label.replace(/[^a-z0-9]+/gi, '-')}-6.webm`);
                await writeFile(chunk6File, Buffer.concat([initSegment, ...chunks.splice(0)]));
                checkTone(decode(chunk6File), 0.3, 1.5, `${label} seek chunk`, toneHz);
            } finally {
                module._asb_audio_stream_close(opened.handle);
            }
        }
    }

    process.stdout.write(
        'WASM audio regressions passed: common audio formats, MP4/MKV AAC track selection, MP4 preroll/positive start, negative audio preroll, remuxed timestamp rounding, Matroska offset, AC3 layout/rate changes, DTS/TrueHD timestamp rounding, corrupt frames/timestamps, resampler/Opus finalization, stateful WebM/Opus/MPEG-TS/M2TS/Ogg audio streaming & seeking, on-demand audio clipping (including MP3/WAV/FLAC/Ogg/ADTS), AAC-LATM, and Blu-ray LPCM\n'
    );
} finally {
    await rm(root, { recursive: true, force: true });
}
