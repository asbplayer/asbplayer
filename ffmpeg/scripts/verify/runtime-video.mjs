import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const runtimeRoot = resolve(process.argv[2] ?? '/output');

const wasmBytes = await readFile(resolve(runtimeRoot, 'ffmpeg-core.wasm'));
const { default: createRuntime } = await import(pathToFileURL(resolve(runtimeRoot, 'ffmpeg-core.js')).href);
const module = await createRuntime({
    instantiateWasm(imports, receiveInstance) {
        const instance = new WebAssembly.Instance(new WebAssembly.Module(wasmBytes), imports);
        receiveInstance(instance);
        return {};
    },
});

const workspace = await mkdtemp(resolve(tmpdir(), 'asbplayer-ffmpeg-video-'));

const runFfmpeg = (args) => execFileAsync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
const ffprobeJson = async (filePath) => {
    const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'error',
        '-print_format',
        'json',
        '-show_streams',
        '-show_format',
        filePath,
    ]);
    return JSON.parse(stdout);
};

let activeInput = new Uint8Array(0);
let outputChunks = [];

module.asbReadInput = (offset, pointer, length) => {
    if (offset < 0 || offset >= activeInput.byteLength) return 0;
    const count = Math.min(length, activeInput.byteLength - offset);
    module.HEAPU8.set(activeInput.subarray(offset, offset + count), pointer);
    return count;
};
module.asbWriteOutput = (_key, pointer, length) => {
    outputChunks.push(module.HEAPU8.slice(pointer, pointer + length));
    return length;
};
module.asbDiagnostic = () => {};

const takeOutput = () => {
    const combined = Buffer.concat(outputChunks);
    outputChunks = [];
    return combined;
};

const videoPidOf = async (filePath) => {
    const probe = await ffprobeJson(filePath);
    const stream = probe.streams.find((candidate) => candidate.codec_type === 'video');
    const pid = Number(stream?.id);
    assert.ok(Number.isInteger(pid) && pid > 0, `${filePath}: expected valid MPEG-TS video PID, got ${stream?.id}`);
    return pid;
};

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

const buildMultiProgramPatPacket = (programs, cc) => {
    const entries = programs.map(({ programNumber, pmtPid }) =>
        Buffer.from([(programNumber >> 8) & 0xff, programNumber & 0xff, 0xe0 | ((pmtPid >> 8) & 0x1f), pmtPid & 0xff])
    );
    const body = Buffer.concat([Buffer.from([0x00, 0x01, 0xc1, 0x00, 0x00]), ...entries]);
    const sectionLength = body.length + 4;
    const withoutCrc = Buffer.concat([
        Buffer.from([0x00, 0xb0 | ((sectionLength >> 8) & 0x0f), sectionLength & 0xff]),
        body,
    ]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32Mpeg(withoutCrc), 0);
    const payload = Buffer.concat([Buffer.from([0x00]), withoutCrc, crc]);
    const packet = Buffer.alloc(188, 0xff);
    packet[0] = 0x47;
    packet[1] = 0x40;
    packet[2] = 0x00;
    packet[3] = 0x10 | (cc & 0x0f);
    payload.copy(packet, 4);
    return packet;
};

const combineTwoProgramTs = (prog1Bytes, prog2Bytes, prog1PmtPid, prog2PmtPid) => {
    const splitPackets = (bytes) => {
        const packets = [];
        for (let offset = 0; offset + 188 <= bytes.length; offset += 188) {
            const pkt = bytes.subarray(offset, offset + 188);
            const pid = ((pkt[1] & 0x1f) << 8) | pkt[2];
            if (pid === 0x0000 || pid === 0x0011) continue;
            packets.push(pkt);
        }
        return packets;
    };
    const p1 = splitPackets(prog1Bytes);
    const p2 = splitPackets(prog2Bytes);
    const firstPmt1 = p1.find((pkt) => (((pkt[1] & 0x1f) << 8) | pkt[2]) === prog1PmtPid);
    const firstPmt2 = p2.find((pkt) => (((pkt[1] & 0x1f) << 8) | pkt[2]) === prog2PmtPid);
    assert.ok(firstPmt1 && firstPmt2, 'Expected PMT packets in both single-program TS inputs');

    const programs = [
        { programNumber: 1, pmtPid: prog1PmtPid },
        { programNumber: 2, pmtPid: prog2PmtPid },
    ];
    let patCc = 0;
    // Emit Program 2's PMT before Program 1's PMT so FFmpeg registers Program 2 at stream ordinal 0
    // while PAT lists Program 1 first.
    const out = [buildMultiProgramPatPacket(programs, patCc++), firstPmt2, firstPmt1];
    const maxLen = Math.max(p1.length, p2.length);
    for (let i = 0; i < maxLen; ++i) {
        if (i > 0 && i % 200 === 0) out.push(buildMultiProgramPatPacket(programs, patCc++));
        if (i < p2.length) out.push(p2[i]);
        if (i < p1.length) out.push(p1[i]);
    }
    return Buffer.concat(out);
};

const verifyStreamCase = async ({ name, inputPath, trackIndex = 0, expectedCodecName, expectedTag }) => {
    const inputBytes = await readFile(inputPath);
    activeInput = inputBytes;
    outputChunks = [];

    const openPtr = module._asb_video_remux_open(inputBytes.byteLength, trackIndex);
    assert.ok(openPtr, `${name}: open failed: ${module.UTF8ToString(module._asb_last_error())}`);
    const openInfo = JSON.parse(module.UTF8ToString(openPtr));
    try {
        const initBytes = takeOutput();
        assert.ok(initBytes.byteLength > 0, `${name}: init segment must be non-empty`);
        assert.ok(
            openInfo.duration >= 7.5 && openInfo.duration <= 8.5,
            `${name}: unexpected duration ${openInfo.duration}`
        );

        // Read 2 GOPs from 0s
        const gops = [];
        const fragments = [initBytes];
        for (let i = 0; i < 2; ++i) {
            const readPtr = module._asb_video_remux_read(openInfo.handle);
            assert.ok(readPtr, `${name}: read ${i} failed: ${module.UTF8ToString(module._asb_last_error())}`);
            const chunkInfo = JSON.parse(module.UTF8ToString(readPtr));
            const fragBytes = takeOutput();
            assert.ok(fragBytes.byteLength > 0, `${name}: GOP ${i} must produce bytes`);
            gops.push(chunkInfo);
            fragments.push(fragBytes);
        }
        assert.ok(
            gops[0].start < 0.2 && gops[0].end >= 1.5,
            `${name}: unexpected GOP 0 range ${JSON.stringify(gops[0])}`
        );
        assert.ok(gops[1].end > gops[0].end, `${name}: GOP 1 must advance`);

        const sequentialPath = resolve(workspace, `${name}-seq.mp4`);
        await writeFile(sequentialPath, Buffer.concat(fragments));
        const seqProbe = await ffprobeJson(sequentialPath);
        assert.equal(
            seqProbe.streams.length,
            1,
            `${name}: remuxed fMP4 must be video-only (no audio or chapter tracks)`
        );
        assert.equal(seqProbe.streams[0].codec_name, expectedCodecName);
        assert.equal(seqProbe.streams[0].codec_tag_string, expectedTag);
        await runFfmpeg(['-v', 'error', '-i', sequentialPath, '-f', 'null', '-']);

        // Forward seek to 6.0s and verify real tfdt start_time
        assert.equal(module._asb_video_remux_seek(openInfo.handle, 6.0), 0, `${name}: forward seek failed`);
        assert.equal(takeOutput().byteLength, 0, `${name}: seek must not emit duplicate init segment`);
        const fwdReadPtr = module._asb_video_remux_read(openInfo.handle);
        assert.ok(fwdReadPtr, `${name}: read after forward seek failed`);
        const fwdInfo = JSON.parse(module.UTF8ToString(fwdReadPtr));
        const fwdBytes = takeOutput();
        assert.ok(fwdBytes.byteLength > 0, `${name}: forward seek GOP must emit bytes`);
        assert.ok(fwdInfo.start >= 5.5 && fwdInfo.start <= 6.2, `${name}: unexpected fwd start ${fwdInfo.start}`);

        const fwdPath = resolve(workspace, `${name}-fwd.mp4`);
        await writeFile(fwdPath, Buffer.concat([initBytes, fwdBytes]));
        const fwdProbe = await ffprobeJson(fwdPath);
        const fwdStart = Number(fwdProbe.streams[0].start_time);
        assert.ok(fwdStart >= 5.5 && fwdStart <= 6.3, `${name}: ffprobe fwd start_time expected ~6.0, got ${fwdStart}`);

        // Backward seek to 2.0s and verify muxer accepts backward timestamps cleanly
        assert.equal(module._asb_video_remux_seek(openInfo.handle, 2.0), 0, `${name}: backward seek failed`);
        assert.equal(takeOutput().byteLength, 0, `${name}: backward seek must not emit duplicate init segment`);
        const bwdReadPtr = module._asb_video_remux_read(openInfo.handle);
        assert.ok(bwdReadPtr, `${name}: read after backward seek failed`);
        const bwdInfo = JSON.parse(module.UTF8ToString(bwdReadPtr));
        const bwdBytes = takeOutput();
        assert.ok(bwdBytes.byteLength > 0, `${name}: backward seek GOP must emit bytes`);
        assert.ok(bwdInfo.start >= 1.5 && bwdInfo.start <= 2.3, `${name}: unexpected bwd start ${bwdInfo.start}`);

        const bwdPath = resolve(workspace, `${name}-bwd.mp4`);
        await writeFile(bwdPath, Buffer.concat([initBytes, bwdBytes]));
        const bwdProbe = await ffprobeJson(bwdPath);
        const bwdStart = Number(bwdProbe.streams[0].start_time);
        assert.ok(bwdStart >= 1.5 && bwdStart <= 2.4, `${name}: ffprobe bwd start_time expected ~2.0, got ${bwdStart}`);

        // Drain to EOF and verify idempotent post-EOF read
        let reachedEof = bwdInfo.eof;
        for (let guard = 0; guard < 16 && !reachedEof; ++guard) {
            const ptr = module._asb_video_remux_read(openInfo.handle);
            assert.ok(ptr, `${name}: drain read failed`);
            reachedEof = JSON.parse(module.UTF8ToString(ptr)).eof;
            takeOutput();
        }
        assert.equal(reachedEof, true, `${name}: stream must reach EOF`);
        const afterEofPtr = module._asb_video_remux_read(openInfo.handle);
        assert.ok(afterEofPtr, `${name}: post-EOF read must succeed cleanly`);
        assert.equal(JSON.parse(module.UTF8ToString(afterEofPtr)).eof, true);
        assert.equal(takeOutput().byteLength, 0, `${name}: post-EOF read must emit zero bytes`);
    } finally {
        module._asb_video_remux_close(openInfo.handle);
    }

    assert.equal(module._asb_video_remux_read(openInfo.handle), 0, `${name}: read on closed handle must fail`);
    assert.ok(module._asb_video_remux_seek(openInfo.handle, 0) < 0, `${name}: seek on closed handle must fail`);

    // Standalone 1-GOP screenshot remux at 4.5s (should be zero-based standalone MP4 with start ~4.0)
    outputChunks = [];
    const gopPtr = module._asb_video_remux_gop(inputBytes.byteLength, trackIndex, 4.5);
    assert.ok(gopPtr, `${name}: remux_gop failed: ${module.UTF8ToString(module._asb_last_error())}`);
    const gopInfo = JSON.parse(module.UTF8ToString(gopPtr));
    const gopBytes = takeOutput();
    assert.ok(gopBytes.byteLength > 0, `${name}: remux_gop produced empty output`);
    assert.ok(
        gopInfo.start <= 4.5 && gopInfo.end >= 4.5,
        `${name}: remux_gop range ${JSON.stringify(gopInfo)} did not cover 4.5s`
    );

    const gopPath = resolve(workspace, `${name}-gop.mp4`);
    await writeFile(gopPath, gopBytes);
    const gopProbe = await ffprobeJson(gopPath);
    assert.equal(gopProbe.streams.length, 1);
    assert.equal(gopProbe.streams[0].codec_name, expectedCodecName);
    assert.equal(gopProbe.streams[0].codec_tag_string, expectedTag);
    const gopStart = Number(gopProbe.streams[0].start_time);
    assert.ok(gopStart >= -0.2 && gopStart <= 0.3, `${name}: standalone 1-GOP MP4 must be zero-based, got ${gopStart}`);
};

try {
    // 1. H.264 with B-frames + audio track (verifies video-only output)
    const h264Mkv = resolve(workspace, 'h264-bframes.mkv');
    await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x180:rate=25:duration=8',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=8',
        '-c:v',
        'libx264',
        '-g',
        '50',
        '-keyint_min',
        '50',
        '-sc_threshold',
        '0',
        '-bf',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        h264Mkv,
    ]);
    await verifyStreamCase({
        name: 'h264',
        inputPath: h264Mkv,
        expectedCodecName: 'h264',
        expectedTag: 'avc1',
    });

    // 2. HEVC Main 10 (verifies hvc1 tag for Safari/ManagedMediaSource)
    const hevcMkv = resolve(workspace, 'hevc-main10.mkv');
    await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x180:rate=25:duration=8',
        '-c:v',
        'libx265',
        '-x265-params',
        'keyint=50:min-keyint=50:scenecut=0:bframes=2:log-level=error',
        '-pix_fmt',
        'yuv420p10le',
        hevcMkv,
    ]);
    await verifyStreamCase({
        name: 'hevc',
        inputPath: hevcMkv,
        expectedCodecName: 'hevc',
        expectedTag: 'hvc1',
    });

    // 3. H.264 MPEG-TS (.ts) with B-frames + audio (tests Annex B -> AVCC and default 1.4s TS start_time)
    const h264Ts = resolve(workspace, 'h264-bframes.ts');
    await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x180:rate=25:duration=8',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=8',
        '-c:v',
        'libx264',
        '-g',
        '50',
        '-keyint_min',
        '50',
        '-sc_threshold',
        '0',
        '-bf',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-f',
        'mpegts',
        h264Ts,
    ]);
    await verifyStreamCase({
        name: 'h264-ts',
        inputPath: h264Ts,
        trackIndex: await videoPidOf(h264Ts),
        expectedCodecName: 'h264',
        expectedTag: 'avc1',
    });

    // 4. H.264 Blu-ray M2TS (.m2ts, 192-byte BDAV packets + 600s PTS offset)
    const h264M2ts = resolve(workspace, 'h264-bluray.m2ts');
    await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x180:rate=25:duration=8',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=8',
        '-c:v',
        'libx264',
        '-g',
        '50',
        '-keyint_min',
        '50',
        '-sc_threshold',
        '0',
        '-bf',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'ac3',
        '-f',
        'mpegts',
        '-mpegts_m2ts_mode',
        '1',
        '-output_ts_offset',
        '600',
        h264M2ts,
    ]);
    await verifyStreamCase({
        name: 'h264-m2ts',
        inputPath: h264M2ts,
        trackIndex: await videoPidOf(h264M2ts),
        expectedCodecName: 'h264',
        expectedTag: 'avc1',
    });

    // 5. HEVC Main 10 MPEG-TS (.ts, Annex B -> hvc1 extradata + seeking + 1-GOP)
    const hevcTs = resolve(workspace, 'hevc-main10.ts');
    await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x180:rate=25:duration=8',
        '-c:v',
        'libx265',
        '-x265-params',
        'keyint=50:min-keyint=50:scenecut=0:bframes=2:log-level=error',
        '-pix_fmt',
        'yuv420p10le',
        '-f',
        'mpegts',
        hevcTs,
    ]);
    await verifyStreamCase({
        name: 'hevc-ts',
        inputPath: hevcTs,
        trackIndex: await videoPidOf(hevcTs),
        expectedCodecName: 'hevc',
        expectedTag: 'hvc1',
    });

    // 6. HEVC Main 10 hev1 MP4 with repeated in-band headers + B-frames + audio -> strict hvc1 fMP4
    const hevcHev1Mp4 = resolve(workspace, 'hevc-hev1-repeat.mp4');
    await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x180:rate=25:duration=8',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=8',
        '-c:v',
        'libx265',
        '-x265-params',
        'keyint=50:min-keyint=50:scenecut=0:bframes=2:repeat-headers=1:log-level=error',
        '-pix_fmt',
        'yuv420p10le',
        '-c:a',
        'aac',
        hevcHev1Mp4,
    ]);
    const inputHev1Probe = await ffprobeJson(hevcHev1Mp4);
    assert.equal(inputHev1Probe.streams[0].codec_tag_string, 'hev1', 'fixture must start as hev1 MP4');
    const hasInBandHevcParameterSets = async (mp4Path) => {
        const { stdout } = await execFileAsync('ffprobe', [
            '-v',
            'error',
            '-show_packets',
            '-show_data',
            '-select_streams',
            'v:0',
            '-read_intervals',
            '%+#1',
            mp4Path,
        ]);
        const hex = stdout
            .split('\n')
            .filter((line) => /^[0-9a-f]{8}:/i.test(line))
            .map((line) => line.slice(10, 50).replace(/\s+/g, ''))
            .join('');
        const packet = Buffer.from(hex, 'hex');
        assert.ok(packet.length > 16, `expected non-empty first video packet in ${mp4Path}`);
        for (let offset = 0; offset + 6 <= packet.length; ) {
            const nalLen = packet.readUInt32BE(offset);
            if (nalLen < 2 || offset + 4 + nalLen > packet.length) break;
            const nalType = (packet[offset + 4] >> 1) & 0x3f;
            if (nalType === 32 || nalType === 33 || nalType === 34) return true;
            offset += 4 + nalLen;
        }
        return false;
    };
    assert.equal(
        await hasInBandHevcParameterSets(hevcHev1Mp4),
        true,
        'repeat-headers hev1 fixture must include in-band VPS/SPS/PPS'
    );
    await verifyStreamCase({
        name: 'hevc-hev1-mp4',
        inputPath: hevcHev1Mp4,
        expectedCodecName: 'hevc',
        expectedTag: 'hvc1',
    });
    assert.equal(
        await hasInBandHevcParameterSets(resolve(workspace, 'hevc-hev1-mp4-seq.mp4')),
        false,
        'remuxed hvc1 output must strip in-band VPS/SPS/PPS'
    );

    // 7. Long-GOP B-frame M2TS: verifies backward seek into GOP 0 never skips frame 0 (DTS < container start_time)
    // and mid-GOP seeks land on the latest keyframe <= target rather than overshooting by multiple GOPs.
    const longGopM2ts = resolve(workspace, 'h264-long-gop-bframes.m2ts');
    await runFfmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x180:rate=25:duration=20',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=20',
        '-c:v',
        'libx264',
        '-g',
        '125',
        '-keyint_min',
        '125',
        '-sc_threshold',
        '0',
        '-bf',
        '2',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'ac3',
        '-f',
        'mpegts',
        '-mpegts_m2ts_mode',
        '1',
        '-output_ts_offset',
        '600',
        longGopM2ts,
    ]);
    {
        const inputBytes = await readFile(longGopM2ts);
        const videoPid = await videoPidOf(longGopM2ts);
        activeInput = inputBytes;
        outputChunks = [];
        const openPtr = module._asb_video_remux_open(inputBytes.byteLength, videoPid);
        assert.ok(openPtr, `long-gop-m2ts: open failed: ${module.UTF8ToString(module._asb_last_error())}`);
        const openInfo = JSON.parse(module.UTF8ToString(openPtr));
        try {
            takeOutput();
            // Seek to 12.5s (inside GOP 2: [10s..15s]); must land on GOP 2, not GOP 0 or GOP 1.
            assert.equal(module._asb_video_remux_seek(openInfo.handle, 12.5), 0);
            const midPtr = module._asb_video_remux_read(openInfo.handle);
            assert.ok(midPtr, 'long-gop-m2ts: mid read failed');
            const midInfo = JSON.parse(module.UTF8ToString(midPtr));
            takeOutput();
            assert.ok(
                midInfo.start >= 9.5 && midInfo.start <= 10.5 && midInfo.end >= 14.5,
                `long-gop-m2ts: seek(12.5s) should cover GOP [10..15], got ${JSON.stringify(midInfo)}`
            );

            // Seek backward near the start (0.5s and 0.0s, inside GOP 0: [0s..5s]); must return GOP 0, never GOP 1 [5..10].
            for (const nearStart of [0.5, 0.0]) {
                assert.equal(module._asb_video_remux_seek(openInfo.handle, nearStart), 0);
                const ptr = module._asb_video_remux_read(openInfo.handle);
                assert.ok(ptr, `long-gop-m2ts: near-start read (${nearStart}s) failed`);
                const info = JSON.parse(module.UTF8ToString(ptr));
                takeOutput();
                assert.ok(
                    info.start < 0.25 && info.end >= 4.5,
                    `long-gop-m2ts: seek(${nearStart}s) should return GOP 0 [0..5], got ${JSON.stringify(info)}`
                );
            }
        } finally {
            module._asb_video_remux_close(openInfo.handle);
        }
    }

    // 8. Multi-program MPEG-TS where Program 2's PMT precedes Program 1's PMT: verify PID selection picks
    // Program 1's video stream (320x180 on PID 0x0101) rather than FFmpeg's ordinal stream 0 (160x90 on PID 0x0201).
    {
        const prog1Ts = resolve(workspace, 'multi-prog1.ts');
        const prog2Ts = resolve(workspace, 'multi-prog2.ts');
        await runFfmpeg([
            '-f',
            'lavfi',
            '-i',
            'testsrc2=size=320x180:rate=25:duration=4',
            '-c:v',
            'libx264',
            '-g',
            '25',
            '-pix_fmt',
            'yuv420p',
            '-mpegts_service_id',
            '1',
            '-mpegts_pmt_start_pid',
            '0x0100',
            '-mpegts_start_pid',
            '0x0101',
            '-f',
            'mpegts',
            prog1Ts,
        ]);
        await runFfmpeg([
            '-f',
            'lavfi',
            '-i',
            'testsrc2=size=160x90:rate=25:duration=4',
            '-c:v',
            'libx264',
            '-g',
            '25',
            '-pix_fmt',
            'yuv420p',
            '-mpegts_service_id',
            '2',
            '-mpegts_pmt_start_pid',
            '0x0200',
            '-mpegts_start_pid',
            '0x0201',
            '-f',
            'mpegts',
            prog2Ts,
        ]);
        const multiBytes = combineTwoProgramTs(await readFile(prog1Ts), await readFile(prog2Ts), 0x0100, 0x0200);
        const multiPath = resolve(workspace, 'multi-program.ts');
        await writeFile(multiPath, multiBytes);
        const multiProbe = await ffprobeJson(multiPath);
        const videoStreams = multiProbe.streams.filter((stream) => stream.codec_type === 'video');
        assert.equal(videoStreams.length, 2, 'multi-program fixture must expose 2 video streams');
        assert.equal(Number(videoStreams[0].id), 0x0201, 'Program 2 video should appear first in FFmpeg stream order');

        activeInput = multiBytes;
        outputChunks = [];
        assert.equal(
            module._asb_video_remux_open(multiBytes.byteLength, 0),
            0,
            'multi-program TS must reject ordinal 0 instead of PID'
        );
        const openPtr = module._asb_video_remux_open(multiBytes.byteLength, 0x0101);
        assert.ok(openPtr, `multi-program open failed: ${module.UTF8ToString(module._asb_last_error())}`);
        const openInfo = JSON.parse(module.UTF8ToString(openPtr));
        try {
            const initBytes = takeOutput();
            const readPtr = module._asb_video_remux_read(openInfo.handle);
            assert.ok(readPtr, 'multi-program read failed');
            const fragBytes = takeOutput();
            const outPath = resolve(workspace, 'multi-program-out.mp4');
            await writeFile(outPath, Buffer.concat([initBytes, fragBytes]));
            const outProbe = await ffprobeJson(outPath);
            assert.equal(outProbe.streams[0].width, 320, 'PID 0x0101 must select Program 1 (320x180)');
            assert.equal(outProbe.streams[0].height, 180);
        } finally {
            module._asb_video_remux_close(openInfo.handle);
        }
    }

    process.stdout.write(
        'WASM video remux runtime tests passed (MKV + MPEG-TS + M2TS + multi-program TS PID + hev1 MP4 -> H.264/HEVC hvc1 + seeks + 1-GOP)\n'
    );
} finally {
    await rm(workspace, { recursive: true, force: true });
}
