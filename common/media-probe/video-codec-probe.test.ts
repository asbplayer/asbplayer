import { TextDecoder } from 'util';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { videoRequiresRemux } from '@project/common/media-probe/video-codec-probe';
import {
    box,
    concat,
    element,
    mkv,
    mkvTrack,
    mpegTs,
    tsRegistrationDescriptor,
    utf8,
} from '@project/common/media-probe/test-media';

beforeAll(() => {
    Object.assign(globalThis, { TextDecoder });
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

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const avcCHigh8Bit = new Uint8Array([0x01, 0x64, 0x00, 0x28, 0xff, 0xe1]);
const avcCHigh10Bit = new Uint8Array([0x01, 0x6e, 0x00, 0x28, 0xff, 0xe1]);
// Full 23-byte+ hvcC record for HEVC Main 10 L5.0 with 1 parameter-set array (numOfArrays=1).
const hvcCMain10L150 = new Uint8Array([
    0x01, 0x02, 0x20, 0x00, 0x00, 0x00, 0x90, 0x00, 0x00, 0x00, 0x00, 0x00, 150, 0xf0, 0x00, 0xfc, 0xfd, 0xfa, 0xfa,
    0x00, 0x00, 0x0f, 0x01,
]);
// HEVC Main 10 High tier L5.1 (tier=1 -> 0x20 | 0x02 = 0x22, level=153) with 1 parameter-set array.
const hvcCMain10H153 = new Uint8Array([
    0x01, 0x22, 0x20, 0x00, 0x00, 0x00, 0x90, 0x00, 0x00, 0x00, 0x00, 0x00, 153, 0xf0, 0x00, 0xfc, 0xfd, 0xfa, 0xfa,
    0x00, 0x00, 0x0f, 0x01,
]);
const emptyArraysHvccMain10L150 = new Uint8Array([...hvcCMain10L150.subarray(0, 22), 0x00]);
// AV1 Main profile=0, level=8, tier=M, 10-bit
const av1C10Bit = new Uint8Array([0x81, 0x08, 0x40, 0x00]);
// AV1 Main profile=0 with twelve_bit=1 bit set (invalid outside profile 2 -> must remain 10-bit)
const av1CProfile0TwelveBitFlag = new Uint8Array([0x81, 0x08, 0x60, 0x00]);
// AV1 Professional profile=2, level=8, tier=M, 12-bit
const av1CProfile212Bit = new Uint8Array([0x81, 0x48, 0x60, 0x00]);
// VP9 TLV: profile=2, level=51, bitDepth=10
const vp9Tlv10Bit = new Uint8Array([0x01, 0x01, 0x02, 0x02, 0x01, 51, 0x03, 0x01, 10]);

const signal = () => new AbortController().signal;

const stubSafariRemux = (isTypeSupported: (mime: string) => boolean = () => true) => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
    vi.stubGlobal('MediaSource', undefined);
    vi.stubGlobal('ManagedMediaSource', { isTypeSupported });
};

describe('Matroska videoRequiresRemux', () => {
    it.each([
        ['V_MPEG4/ISO/AVC', avcCHigh8Bit, 'h264', 'video/mp4; codecs="avc1.640028"'],
        ['V_MPEG4/ISO/AVC', avcCHigh10Bit, 'h264', 'video/mp4; codecs="avc1.6e0028"'],
        ['V_MPEGH/ISO/HEVC', hvcCMain10L150, 'hevc', 'video/mp4; codecs="hvc1.2.4.L150.90"'],
        ['V_MPEGH/ISO/HEVC', hvcCMain10H153, 'hevc', 'video/mp4; codecs="hvc1.2.4.H153.90"'],
        ['V_AV1', av1C10Bit, 'av1', 'video/mp4; codecs="av01.0.08M.10"'],
        ['V_AV1', av1CProfile0TwelveBitFlag, 'av1', 'video/mp4; codecs="av01.0.08M.10"'],
        ['V_AV1', av1CProfile212Bit, 'av1', 'video/mp4; codecs="av01.2.08M.12"'],
        ['V_VP9', vp9Tlv10Bit, 'vp9', 'video/mp4; codecs="vp09.02.51.10"'],
        ['V_VP9', undefined, 'vp9', 'video/mp4; codecs="vp09.00.41.08"'],
    ])('builds RFC 6381 MIME string for %s -> %s', async (codecId, codecPrivate, expectedCodec, expectedMimeType) => {
        const isTypeSupported = vi.fn((mime: string) => mime === expectedMimeType);
        stubSafariRemux(isTypeSupported);
        const bytes = mkv(mkvTrack(1, codecId, ...(codecPrivate ? [element('63a2', codecPrivate)] : [])));
        expect(await videoRequiresRemux(new Blob([bytes]), signal())).toEqual({
            trackIndex: 0,
            codec: expectedCodec,
            mimeType: expectedMimeType,
        });
        expect(isTypeSupported).toHaveBeenCalledWith(expectedMimeType);
    });

    it.each([
        ['V_MPEG2', undefined],
        ['V_THEORA', undefined],
        ['V_MPEG4/ISO/AVC', undefined],
        ['V_MPEG4/ISO/AVC', new Uint8Array([0x02, 0x64, 0x00, 0x28])],
        ['V_MPEGH/ISO/HEVC', new Uint8Array(5)],
        ['V_MPEGH/ISO/HEVC', hvcCMain10L150.subarray(0, 13)],
        ['V_MPEGH/ISO/HEVC', emptyArraysHvccMain10L150],
        ['V_MPEGH/ISO/HEVC', new Uint8Array([0x02, ...hvcCMain10L150.subarray(1)])],
        ['V_AV1', new Uint8Array([0x82, 0x08, 0x40, 0x00])],
    ])('skips uncopyable codec or invalid CodecPrivate (%s)', async (codecId, codecPrivate) => {
        stubSafariRemux();
        const bytes = mkv(mkvTrack(1, codecId, ...(codecPrivate ? [element('63a2', codecPrivate)] : [])));
        expect(await videoRequiresRemux(new Blob([bytes]), signal())).toBeUndefined();
    });

    it('selects the default video track in video-relative index order while ignoring audio tracks and oversized video names', async () => {
        stubSafariRemux();
        const oversizedName = utf8('x'.repeat(66_000));
        const bytes = mkv(
            mkvTrack(2, 'A_AAC'),
            mkvTrack(
                1,
                'V_MPEGH/ISO/HEVC',
                element('88', new Uint8Array([0])),
                element('536e', oversizedName),
                element('63a2', hvcCMain10L150)
            ),
            mkvTrack(1, 'V_MPEG4/ISO/AVC', element('88', new Uint8Array([1])), element('63a2', avcCHigh8Bit))
        );
        expect(await videoRequiresRemux(new Blob([bytes]), signal())).toEqual({
            trackIndex: 1,
            codec: 'h264',
            mimeType: 'video/mp4; codecs="avc1.640028"',
        });
    });

    it('skips remuxing when the browser already plays MKV natively or rejects the codec (e.g. Hi10p)', async () => {
        const bytes = mkv(mkvTrack(1, 'V_MPEG4/ISO/AVC', element('63a2', avcCHigh10Bit)));
        const canPlayType = vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
        vi.stubGlobal('MediaSource', undefined);
        vi.stubGlobal('ManagedMediaSource', { isTypeSupported: () => true });

        const nativeBlob = new Blob([bytes]);
        expect(await videoRequiresRemux(nativeBlob, signal())).toBeUndefined();

        canPlayType.mockReturnValue('');
        vi.stubGlobal('ManagedMediaSource', { isTypeSupported: () => false });
        expect(await videoRequiresRemux(new Blob([bytes]), signal())).toBeUndefined();
    });
});

// H.264 Annex B SPS: High profile (0x64), constraints 0x00, Level 4.0 (0x28)
const h264AnnexBSps = new Uint8Array([0x00, 0x00, 0x00, 0x01, 0x67, 0x64, 0x00, 0x28, 0xac, 0xd9]);
// HEVC Main 10 Annex B SPS with 00 00 03 emulation prevention bytes inside general_profile_tier_level
const hevcMain10AnnexBSps = new Uint8Array([
    0x00, 0x00, 0x00, 0x01, 0x42, 0x01, 0x01, 0x02, 0x20, 0x00, 0x00, 0x03, 0x00, 0x90, 0x00, 0x00, 0x03, 0x00, 0x00,
    0x03, 0x00, 0x96,
]);

describe('MPEG-TS/M2TS videoRequiresRemux', () => {
    it('extracts H.264 Annex B SPS from 188-byte MPEG-TS and remuxes even when MKV and video/mp2t report maybe', async () => {
        vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
        const isTypeSupported = vi.fn((mime: string) => mime === 'video/mp4; codecs="avc1.640028"');
        vi.stubGlobal('MediaSource', { isTypeSupported });

        const bytes = mpegTs({
            streams: [
                { streamType: 0x1b, pid: 0x0101 },
                { streamType: 0x0f, pid: 0x0102 },
            ],
            pes: [{ pid: 0x0101, data: h264AnnexBSps }],
        });
        const blob = new Blob([bytes]);

        expect(await videoRequiresRemux(blob, signal())).toEqual({
            trackIndex: 0x0101,
            codec: 'h264',
            mimeType: 'video/mp4; codecs="avc1.640028"',
        });
        expect(isTypeSupported).toHaveBeenCalledWith('video/mp4; codecs="avc1.640028"');
    });

    it('extracts HEVC Main 10 profile_tier_level with emulation prevention bytes from 192-byte M2TS', async () => {
        vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
        vi.stubGlobal('MediaSource', undefined);
        vi.stubGlobal('ManagedMediaSource', {
            isTypeSupported: (mime: string) => mime === 'video/mp4; codecs="hvc1.2.4.L150.90"',
        });

        const bytes = mpegTs({
            m2ts: true,
            programDescriptors: tsRegistrationDescriptor('HDMV'),
            streams: [{ streamType: 0x24, pid: 0x1011 }],
            pes: [{ pid: 0x1011, data: hevcMain10AnnexBSps }],
        });
        const blob = new Blob([bytes]);

        expect(await videoRequiresRemux(blob, signal())).toEqual({
            trackIndex: 0x1011,
            codec: 'hevc',
            mimeType: 'video/mp4; codecs="hvc1.2.4.L150.90"',
        });
    });

    it('skips remuxing for uncopyable MPEG-2 video in MPEG-TS', async () => {
        vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
        vi.stubGlobal('MediaSource', { isTypeSupported: () => true });

        const bytes = mpegTs({
            streams: [
                { streamType: 0x02, pid: 0x0101 },
                { streamType: 0x81, pid: 0x0102 },
            ],
        });

        expect(await videoRequiresRemux(new Blob([bytes]), signal())).toBeUndefined();
    });

    it('reassembles multi-packet PMT sections spanning more than 184 bytes', async () => {
        vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
        vi.stubGlobal('MediaSource', { isTypeSupported: () => true });
        const paddingDescriptors = new Uint8Array(210);
        // 35 dummy descriptors of 6 bytes each (tag 0x88, len 4) = 210 bytes so PMT spans two TS packets.
        for (let offset = 0; offset < paddingDescriptors.length; offset += 6) {
            paddingDescriptors[offset] = 0x88;
            paddingDescriptors[offset + 1] = 0x04;
        }
        const bytes = mpegTs({
            programDescriptors: paddingDescriptors,
            streams: [{ streamType: 0x1b, pid: 0x0201 }],
            pes: [{ pid: 0x0201, data: h264AnnexBSps }],
        });

        expect(await videoRequiresRemux(new Blob([bytes]), signal())).toEqual({
            trackIndex: 0x0201,
            codec: 'h264',
            mimeType: 'video/mp4; codecs="avc1.640028"',
        });
    });

    it('resets a full PES inspection buffer on header-only PUSI packets and ignores TEI/scrambled packets', async () => {
        vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
        vi.stubGlobal('MediaSource', { isTypeSupported: () => true });

        // Build base PAT+PMT+filler PES that exceeds maxPesInspectBytes (8192), followed by a keyframe whose PES header
        // fills the entire PUSI TS packet and whose Annex B SPS sits in the continuation packet.
        const filler = new Uint8Array(8_500);
        const base = mpegTs({
            streams: [{ streamType: 0x1b, pid: 0x0101 }],
            pes: [{ pid: 0x0101, data: filler }],
        });

        // Header-only PUSI packet: 184-byte payload = 9-byte PES header + 175-byte optional header (stuffing).
        const headerOnlyPusi = new Uint8Array(188);
        headerOnlyPusi[0] = 0x47;
        headerOnlyPusi[1] = 0x41; // PUSI=1, PID high = 0x01
        headerOnlyPusi[2] = 0x01; // PID = 0x0101
        headerOnlyPusi[3] = 0x10; // payload only
        headerOnlyPusi.set([0x00, 0x00, 0x01, 0xe0, 0x00, 0x00, 0x80, 0x00, 175], 4);

        // Errored (TEI=1) and scrambled (TSC=10) packets with bogus SPS must be skipped.
        const teiPacket = new Uint8Array(188);
        teiPacket[0] = 0x47;
        teiPacket[1] = 0x81; // TEI=1, PID = 0x0101
        teiPacket[2] = 0x01;
        teiPacket[3] = 0x10;
        teiPacket.set([0x00, 0x00, 0x01, 0x67, 0x42, 0x00, 0x1e], 4);

        const scrambledPacket = new Uint8Array(188);
        scrambledPacket[0] = 0x47;
        scrambledPacket[1] = 0x01;
        scrambledPacket[2] = 0x01;
        scrambledPacket[3] = 0x90; // TSC=10 (scrambled), payload only
        scrambledPacket.set([0x00, 0x00, 0x01, 0x67, 0x42, 0x00, 0x1e], 4);

        // Continuation packet carrying the real H.264 High@L4.0 SPS.
        const continuationPacket = new Uint8Array(188);
        continuationPacket[0] = 0x47;
        continuationPacket[1] = 0x01; // PUSI=0, PID = 0x0101
        continuationPacket[2] = 0x01;
        continuationPacket[3] = 0x10;
        continuationPacket.set(h264AnnexBSps, 4);

        const combined = concat(base, headerOnlyPusi, teiPacket, scrambledPacket, continuationPacket);
        expect(await videoRequiresRemux(new Blob([combined]), signal())).toEqual({
            trackIndex: 0x0101,
            codec: 'h264',
            mimeType: 'video/mp4; codecs="avc1.640028"',
        });
    });

    it('probes past 4 MiB (up to 16 MiB) when the first SPS arrives late in a high-bitrate MPEG-TS stream', async () => {
        vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
        vi.stubGlobal('MediaSource', { isTypeSupported: () => true });

        const header = mpegTs({
            streams: [{ streamType: 0x1b, pid: 0x0101 }],
        });
        // Insert ~4.5 MiB of null PID 0x1FFF packets before the first video PES containing the H.264 SPS.
        const nullPacketCount = Math.ceil((4.5 * 1024 * 1024) / 188);
        const padding = new Uint8Array(nullPacketCount * 188).fill(0xff);
        for (let offset = 0; offset < padding.length; offset += 188) {
            padding[offset] = 0x47;
            padding[offset + 1] = 0x1f;
            padding[offset + 2] = 0xff;
            padding[offset + 3] = 0x10;
        }
        const spsPacket = new Uint8Array(188).fill(0xff);
        spsPacket[0] = 0x47;
        spsPacket[1] = 0x41; // PUSI=1, PID=0x0101
        spsPacket[2] = 0x01;
        spsPacket[3] = 0x10;
        spsPacket.set([0x00, 0x00, 0x01, 0xe0, 0x00, 0x00, 0x80, 0x00, 0x00, ...h264AnnexBSps], 4);

        const stream = concat(header, padding, spsPacket);
        expect(await videoRequiresRemux(new Blob([stream]), signal())).toEqual({
            trackIndex: 0x0101,
            codec: 'h264',
            mimeType: 'video/mp4; codecs="avc1.640028"',
        });
    });
});

const mp4WithVideo = (format: string, childBoxes: Uint8Array[] = []) => {
    const sampleEntry = box(format, new Uint8Array(78), ...childBoxes);
    const stsd = box('stsd', new Uint8Array([0, 0, 0, 0, 0, 0, 0, 1]), sampleEntry);
    const trak = box(
        'trak',
        box('mdia', box('hdlr', new Uint8Array(8), utf8('vide'), new Uint8Array(12)), box('minf', box('stbl', stsd)))
    );
    return concat(box('ftyp', utf8('isom')), box('moov', trak));
};

describe('hev1 MP4 videoRequiresRemux', () => {
    it('remuxes hev1 MP4 to hvc1 when the browser rejects hev1 natively but ManagedMediaSource supports hvc1', async () => {
        vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((mime: string) =>
            mime.includes('hev1') ? '' : 'maybe'
        );
        const isTypeSupported = vi.fn((mime: string) => mime === 'video/mp4; codecs="hvc1.2.4.L150.90"');
        vi.stubGlobal('MediaSource', undefined);
        vi.stubGlobal('ManagedMediaSource', { isTypeSupported });

        const blob = new Blob([mp4WithVideo('hev1', [box('hvcC', hvcCMain10L150)])]);
        expect(await videoRequiresRemux(blob, signal())).toEqual({
            trackIndex: 0,
            codec: 'hevc',
            mimeType: 'video/mp4; codecs="hvc1.2.4.L150.90"',
        });
        expect(isTypeSupported).toHaveBeenCalledWith('video/mp4; codecs="hvc1.2.4.L150.90"');
    });

    it('skips remuxing hev1 MP4 when the browser plays hev1 natively or rejects hvc1', async () => {
        const blob = new Blob([mp4WithVideo('hev1', [box('hvcC', hvcCMain10L150)])]);
        const canPlayType = vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably');
        vi.stubGlobal('MediaSource', { isTypeSupported: () => true });

        expect(await videoRequiresRemux(blob, signal())).toBeUndefined();

        canPlayType.mockReturnValue('');
        vi.stubGlobal('MediaSource', { isTypeSupported: () => false });
        expect(await videoRequiresRemux(blob, signal())).toBeUndefined();
    });

    it('skips remuxing hev1 MP4 with empty hvcC arrays and leaves hvc1/avc1 MP4s alone', async () => {
        stubSafariRemux();

        const emptyHvcc = new Blob([mp4WithVideo('hev1', [box('hvcC', emptyArraysHvccMain10L150)])]);
        const nativeHvc1 = new Blob([mp4WithVideo('hvc1', [box('hvcC', hvcCMain10L150)])]);
        const nativeAvc1 = new Blob([mp4WithVideo('avc1')]);

        expect(await videoRequiresRemux(emptyHvcc, signal())).toBeUndefined();
        expect(await videoRequiresRemux(nativeHvc1, signal())).toBeUndefined();
        expect(await videoRequiresRemux(nativeAvc1, signal())).toBeUndefined();
    });
});
