// Tiny metadata-only containers for discovery tests. No media payloads or FFmpeg required.
import { TextEncoder } from 'util';

export const concat = (...parts: Uint8Array[]) => Buffer.concat(parts);
export const utf8 = (text: string) => new TextEncoder().encode(text);
export const element = (id: string, ...parts: Uint8Array[]) => {
    const bytes = concat(...parts);
    if (bytes.length >= 0x1fffff) throw new Error('Test EBML element is too large');
    let size: number[];
    if (bytes.length < 0x7f) size = [0x80 | bytes.length];
    else if (bytes.length < 0x3fff) size = [0x40 | (bytes.length >> 8), bytes.length & 255];
    else size = [0x20 | (bytes.length >> 16), (bytes.length >> 8) & 255, bytes.length & 255];
    return concat(Buffer.from(id, 'hex'), Buffer.from(size), bytes);
};
export const mkvTrack = (type: number, codec: string, ...metadata: Uint8Array[]) =>
    element('ae', element('83', Buffer.from([type])), element('86', utf8(codec)), ...metadata);
export const mkv = (...tracks: Uint8Array[]) =>
    concat(element('1a45dfa3'), element('18538067', element('1654ae6b', ...tracks)));
export const box = (type: string, ...parts: Uint8Array[]) => {
    const bytes = concat(...parts);
    const header = Buffer.alloc(8);
    header.writeUInt32BE(bytes.length + 8);
    header.write(type, 4, 'latin1');
    return concat(header, bytes);
};
export const mp4Track = (handler: string, format: string, version = 0, id = 1, title = '日本語') => {
    const tkhd = Buffer.alloc(version === 1 ? 24 : 16);
    tkhd[0] = version;
    tkhd.writeUInt32BE(id, version === 1 ? 20 : 12);
    const mdhd = Buffer.alloc(version === 1 ? 36 : 24);
    mdhd[0] = version;
    mdhd.writeUInt16BE((10 << 10) | (16 << 5) | 14, version === 1 ? 32 : 20); // jpn
    return box(
        'trak',
        box('tkhd', tkhd),
        box(
            'mdia',
            box('mdhd', mdhd),
            box('hdlr', Buffer.alloc(8), utf8(handler), Buffer.alloc(12), utf8(title + '\0')),
            box('minf', box('stbl', box('stsd', Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]), box(format))))
        )
    );
};

export interface MpegTsTestStream {
    readonly streamType: number;
    readonly pid: number;
    readonly descriptors?: Uint8Array;
}

export interface MpegTsTestPes {
    readonly pid: number;
    readonly data: Uint8Array;
}

export const tsRegistrationDescriptor = (fourcc: string) => concat(Buffer.from([0x05, fourcc.length]), utf8(fourcc));

export const tsIso639Descriptor = (language: string) =>
    concat(Buffer.from([0x0a, 4]), utf8(language), Buffer.from([0x00]));

export const tsDvbSubtitlingDescriptor = (language: string) =>
    concat(Buffer.from([0x59, 8]), utf8(language), Buffer.from([0x10, 0x00, 0x01, 0x00, 0x01]));

const packetizeTs = (pid: number, payload: Uint8Array, { m2ts }: { m2ts: boolean }): Uint8Array[] => {
    const packets: Uint8Array[] = [];
    const packetSize = m2ts ? 192 : 188;
    const syncOffset = m2ts ? 4 : 0;
    for (let offset = 0, cc = 0; offset < payload.length; offset += 184, ++cc) {
        const chunk = payload.subarray(offset, Math.min(offset + 184, payload.length));
        const packet = Buffer.alloc(packetSize, 0xff);
        if (m2ts) packet.writeUInt32BE(0, 0);
        packet[syncOffset] = 0x47;
        packet[syncOffset + 1] = (offset === 0 ? 0x40 : 0x00) | ((pid >> 8) & 0x1f);
        packet[syncOffset + 2] = pid & 0xff;
        if (chunk.length < 184) {
            const stuff = 184 - chunk.length;
            packet[syncOffset + 3] = 0x30 | (cc & 0x0f);
            packet[syncOffset + 4] = stuff - 1;
            if (stuff > 1) packet[syncOffset + 5] = 0x00;
            packet.set(chunk, syncOffset + 4 + stuff);
        } else {
            packet[syncOffset + 3] = 0x10 | (cc & 0x0f);
            packet.set(chunk, syncOffset + 4);
        }
        packets.push(packet);
    }
    return packets;
};

export const crc32Mpeg2 = (bytes: Uint8Array): number => {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; ++i) {
        crc ^= bytes[i] << 24;
        for (let bit = 0; bit < 8; ++bit) {
            crc = crc & 0x80000000 ? ((crc << 1) ^ 0x04c11db7) >>> 0 : (crc << 1) >>> 0;
        }
    }
    return crc >>> 0;
};

const psiTable = (tableId: number, body: Uint8Array): Uint8Array => {
    const sectionLength = body.length + 4;
    const withoutCrc = concat(Buffer.from([tableId, 0xb0 | ((sectionLength >> 8) & 0x0f), sectionLength & 0xff]), body);
    const crc = crc32Mpeg2(withoutCrc);
    return concat(
        Buffer.from([0x00]),
        withoutCrc,
        Buffer.from([(crc >>> 24) & 0xff, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff])
    );
};

/** Builds a minimal 188-byte MPEG-TS or 192-byte BDAV M2TS container with PAT, PMT, and PES payloads. */
export const mpegTs = ({
    m2ts = false,
    pmtPid = 0x0100,
    programDescriptors = new Uint8Array(0),
    streams = [],
    pes = [],
}: {
    m2ts?: boolean;
    pmtPid?: number;
    programDescriptors?: Uint8Array;
    streams?: readonly MpegTsTestStream[];
    pes?: readonly MpegTsTestPes[];
}): Uint8Array => {
    const patBody = Buffer.from([
        0x00,
        0x01,
        0xc1,
        0x00,
        0x00,
        0x00,
        0x01,
        0xe0 | ((pmtPid >> 8) & 0x1f),
        pmtPid & 0xff,
    ]);
    const esEntries = streams.map(({ streamType, pid, descriptors = new Uint8Array(0) }) =>
        concat(
            Buffer.from([
                streamType,
                0xe0 | ((pid >> 8) & 0x1f),
                pid & 0xff,
                0xf0 | ((descriptors.length >> 8) & 0x0f),
                descriptors.length & 0xff,
            ]),
            descriptors
        )
    );
    const pmtHeader = Buffer.from([
        0x00,
        0x01,
        0xc1,
        0x00,
        0x00,
        0xe1,
        0x01,
        0xf0 | ((programDescriptors.length >> 8) & 0x0f),
        programDescriptors.length & 0xff,
    ]);
    const pmtBody = concat(pmtHeader, programDescriptors, ...esEntries);

    const packets: Uint8Array[] = [
        ...packetizeTs(0x0000, psiTable(0x00, patBody), { m2ts }),
        ...packetizeTs(pmtPid, psiTable(0x02, pmtBody), { m2ts }),
    ];
    for (const { pid, data } of pes) {
        const pesPayload = concat(Buffer.from([0x00, 0x00, 0x01, 0xe0, 0x00, 0x00, 0x80, 0x00, 0x00]), data);
        packets.push(...packetizeTs(pid, pesPayload, { m2ts }));
    }
    // Pad to at least 4 packets so stride detection verifies 4 consecutive sync bytes.
    while (packets.length < 4) {
        packets.push(...packetizeTs(0x1fff, Buffer.alloc(184, 0xff), { m2ts }));
    }
    return concat(...packets);
};
