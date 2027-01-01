import type ByteReader from '@project/common/media-probe/byte-reader';

export interface ProbedStandaloneAudio {
    readonly mimeType: string;
    readonly codec: string;
}

const id3HeaderBytes = 10;
const id3FooterFlag = 0x10;
const id3FooterBytes = 10;
const maxId3Depth = 4;
const maxRawSyncScanBytes = 4096;
const maxWavChunkWalkBytes = 64 * 1024;
const riffHeaderBytes = 12;
const oggHeaderBaseBytes = 27;
const mpegAudioHeaderBytes = 4;
const adtsHeaderBytes = 7;

// MPEG audio bitrates (kbps) indexed by [versionGroup][layerIndex][bitrateIndex].
// versionGroup: 0 = MPEG-1, 1 = MPEG-2 / MPEG-2.5. layerIndex: 0 = Layer I, 1 = Layer II, 2 = Layer III.
const mpegBitratesKbps: readonly (readonly (readonly number[])[])[] = [
    [
        [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 0],
        [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 0],
        [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],
    ],
    [
        [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256, 0],
        [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
        [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
    ],
];

// Sample rates (Hz) indexed by MPEG version bits: 0 = MPEG-2.5, 1 = reserved, 2 = MPEG-2, 3 = MPEG-1.
const mpegSampleRatesHz: readonly (readonly number[] | undefined)[] = [
    [11025, 12000, 8000],
    undefined,
    [22050, 24000, 16000],
    [44100, 48000, 32000],
];

const mpegLayerCodecs: readonly (string | undefined)[] = [undefined, 'mp3', 'mp2', 'mp1'];

const wavFormatTagCodecs: { [tag: number]: string } = {
    0x0001: 'pcm',
    0x0002: 'adpcm',
    0x0003: 'pcm',
    0x0006: 'pcm_alaw',
    0x0007: 'pcm_mulaw',
    0x0011: 'adpcm',
    0x0055: 'mp3',
};

const readUint16LE = (bytes: Uint8Array, offset: number) => bytes[offset] | (bytes[offset + 1] << 8);

const readUint32LE = (bytes: Uint8Array, offset: number) =>
    (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;

const matchesAscii = (bytes: Uint8Array, offset: number, text: string) => {
    if (offset + text.length > bytes.length) return false;
    for (let i = 0; i < text.length; ++i) {
        if (bytes[offset + i] !== text.charCodeAt(i)) return false;
    }
    return true;
};

const skipId3v2Tags = async (reader: ByteReader): Promise<number> => {
    let offset = 0;
    for (let depth = 0; depth < maxId3Depth; ++depth) {
        const header = await reader.bytes(offset, id3HeaderBytes);
        if (!header || !matchesAscii(header, 0, 'ID3')) break;
        if (header[3] === 0xff || header[4] === 0xff) break;
        if ((header[6] | header[7] | header[8] | header[9]) & 0x80) break;
        const bodySize =
            ((header[6] & 0x7f) << 21) | ((header[7] & 0x7f) << 14) | ((header[8] & 0x7f) << 7) | (header[9] & 0x7f);
        const footerSize = header[5] & id3FooterFlag ? id3FooterBytes : 0;
        const nextOffset = offset + id3HeaderBytes + bodySize + footerSize;
        if (nextOffset >= reader.size) break;
        offset = nextOffset;
    }
    return offset;
};

const probeWav = async (reader: ByteReader): Promise<ProbedStandaloneAudio | undefined> => {
    const header = await reader.bytes(0, riffHeaderBytes);
    if (!header) return;
    if (!matchesAscii(header, 0, 'RIFF') && !matchesAscii(header, 0, 'RF64')) return;
    if (!matchesAscii(header, 8, 'WAVE')) return;

    const limit = Math.min(reader.size, maxWavChunkWalkBytes);
    let offset = riffHeaderBytes;
    while (offset + 8 <= limit) {
        const chunkHeader = await reader.bytes(offset, 8);
        if (!chunkHeader) return;
        const chunkSize = readUint32LE(chunkHeader, 4);
        const payloadOffset = offset + 8;
        if (matchesAscii(chunkHeader, 0, 'fmt ') && chunkSize >= 16) {
            const fmt = await reader.bytes(payloadOffset, Math.min(chunkSize, 40));
            if (!fmt || fmt.length < 16) return;
            let formatTag = readUint16LE(fmt, 0);
            if (formatTag === 0xfffe && fmt.length >= 26) formatTag = readUint16LE(fmt, 24);
            const codec = wavFormatTagCodecs[formatTag] ?? `wav-0x${formatTag.toString(16)}`;
            return { mimeType: 'audio/wav', codec };
        }
        const paddedSize = chunkSize + (chunkSize & 1);
        offset = payloadOffset + paddedSize;
    }
};

const probeOgg = async (reader: ByteReader): Promise<ProbedStandaloneAudio | undefined> => {
    const pageHeader = await reader.bytes(0, oggHeaderBaseBytes);
    if (!pageHeader || !matchesAscii(pageHeader, 0, 'OggS') || pageHeader[4] !== 0) return;
    const segmentCount = pageHeader[26];
    const payloadOffset = oggHeaderBaseBytes + segmentCount;
    const magic = await reader.bytes(payloadOffset, 8);
    if (!magic) return;

    if (matchesAscii(magic, 0, 'OpusHead')) return { mimeType: 'audio/ogg; codecs="opus"', codec: 'opus' };
    if (magic[0] === 0x01 && matchesAscii(magic, 1, 'vorbis')) {
        return { mimeType: 'audio/ogg; codecs="vorbis"', codec: 'vorbis' };
    }
    if (magic[0] === 0x7f && matchesAscii(magic, 1, 'FLAC')) {
        return { mimeType: 'audio/ogg; codecs="flac"', codec: 'flac' };
    }
};

interface ParsedMpegAudioFrame {
    readonly versionBits: number;
    readonly layerBits: number;
    readonly sampleRateIndex: number;
    readonly codec: string;
    readonly frameLength: number;
}

const parseMpegAudioFrame = (bytes: Uint8Array, offset: number): ParsedMpegAudioFrame | undefined => {
    if (offset + 4 > bytes.length) return;
    const b0 = bytes[offset];
    const b1 = bytes[offset + 1];
    const b2 = bytes[offset + 2];
    if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return;

    const versionBits = (b1 >> 3) & 0x03;
    const layerBits = (b1 >> 1) & 0x03;
    const sampleRates = mpegSampleRatesHz[versionBits];
    const codec = mpegLayerCodecs[layerBits];
    if (!sampleRates || !codec) return;

    const bitrateIndex = (b2 >> 4) & 0x0f;
    const sampleRateIndex = (b2 >> 2) & 0x03;
    if (bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) return;

    const versionGroup = versionBits === 3 ? 0 : 1;
    const layerIndex = 3 - layerBits;
    const bitrate = mpegBitratesKbps[versionGroup][layerIndex][bitrateIndex] * 1000;
    const sampleRate = sampleRates[sampleRateIndex];
    const padding = (b2 >> 1) & 0x01;
    if (!bitrate || !sampleRate) return;

    let frameLength: number;
    if (layerBits === 3) {
        frameLength = (Math.floor((12 * bitrate) / sampleRate) + padding) * 4;
    } else {
        const multiplier = layerBits === 1 && versionBits !== 3 ? 72 : 144;
        frameLength = Math.floor((multiplier * bitrate) / sampleRate) + padding;
    }
    if (frameLength < 4) return;
    return { versionBits, layerBits, sampleRateIndex, codec, frameLength };
};

interface ParsedAdtsFrame {
    readonly mpegVersion: number;
    readonly profile: number;
    readonly samplingFreqIndex: number;
    readonly channelConfig: number;
    readonly frameLength: number;
}

const parseAdtsFrame = (bytes: Uint8Array, offset: number): ParsedAdtsFrame | undefined => {
    if (offset + 7 > bytes.length) return;
    const b0 = bytes[offset];
    const b1 = bytes[offset + 1];
    const b2 = bytes[offset + 2];
    const b3 = bytes[offset + 3];
    const b4 = bytes[offset + 4];
    const b5 = bytes[offset + 5];
    // 12-bit syncword 0xFFF with layer bits === 00.
    if (b0 !== 0xff || (b1 & 0xf6) !== 0xf0) return;
    const mpegVersion = (b1 >> 3) & 0x01;
    const profile = (b2 >> 6) & 0x03;
    if (profile === 3) return; // Reserved ADTS audioObjectType.
    const samplingFreqIndex = (b2 >> 2) & 0x0f;
    if (samplingFreqIndex > 12) return;
    const channelConfig = ((b2 & 0x01) << 2) | ((b3 >> 6) & 0x03);
    const frameLength = ((b3 & 0x03) << 11) | (b4 << 3) | ((b5 >> 5) & 0x07);
    if (frameLength < 7) return;
    return { mpegVersion, profile, samplingFreqIndex, channelConfig, frameLength };
};

const isKnownNonRawContainerHeader = (bytes: Uint8Array): boolean =>
    matchesAscii(bytes, 0, 'RIFF') ||
    matchesAscii(bytes, 0, 'RF64') ||
    matchesAscii(bytes, 0, 'OggS') ||
    matchesAscii(bytes, 0, 'fLaC') ||
    (matchesAscii(bytes, 0, 'FLV') && bytes[3] === 0x01) ||
    (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) ||
    (bytes[0] === 0x30 && bytes[1] === 0x26 && bytes[2] === 0xb2 && bytes[3] === 0x75) ||
    (bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0xba) ||
    matchesAscii(bytes, 4, 'ftyp');

const verifyConsecutiveFrames = async <T extends { readonly frameLength: number }>(
    reader: ByteReader,
    first: T,
    {
        firstOffset,
        allowSingleFrameEof,
        headerBytes,
        parse,
        matches,
    }: {
        firstOffset: number;
        allowSingleFrameEof: boolean;
        headerBytes: number;
        parse: (bytes: Uint8Array, offset: number) => T | undefined;
        matches: (a: T, b: T) => boolean;
    }
): Promise<boolean> => {
    const secondOffset = firstOffset + first.frameLength;
    if (secondOffset === reader.size) return allowSingleFrameEof;
    const secondBytes = await reader.bytes(secondOffset, headerBytes);
    const second = secondBytes ? parse(secondBytes, 0) : undefined;
    if (!second || !matches(first, second)) return false;

    const thirdOffset = secondOffset + second.frameLength;
    if (thirdOffset === reader.size) return true;
    const thirdBytes = await reader.bytes(thirdOffset, headerBytes);
    const third = thirdBytes ? parse(thirdBytes, 0) : undefined;
    return Boolean(third && matches(first, third));
};

const mpegFramesMatch = (a: ParsedMpegAudioFrame, b: ParsedMpegAudioFrame) =>
    a.versionBits === b.versionBits && a.layerBits === b.layerBits && a.sampleRateIndex === b.sampleRateIndex;

const adtsFramesMatch = (a: ParsedAdtsFrame, b: ParsedAdtsFrame) =>
    a.mpegVersion === b.mpegVersion &&
    a.profile === b.profile &&
    a.samplingFreqIndex === b.samplingFreqIndex &&
    a.channelConfig === b.channelConfig;

/**
 * Sniff standalone audio containers with unambiguous 4-byte file headers (FLAC, WAV, Ogg).
 * Run before raw packet/frame scanners such as MPEG-TS so headered files are identified in O(1).
 */
export const probeHeaderedAudioContainer = async (reader: ByteReader): Promise<ProbedStandaloneAudio | undefined> => {
    const magic = await reader.ascii(0, 4);
    if (!magic) return;
    if (magic === 'fLaC') return { mimeType: 'audio/flac', codec: 'flac' };
    if (magic === 'RIFF' || magic === 'RF64') return probeWav(reader);
    if (magic === 'OggS') return probeOgg(reader);
};

/**
 * Sniff frame-oriented standalone audio files (MP3/MP2/MP1, raw ADTS AAC, or ID3v2-prefixed FLAC).
 * Run after container/MPEG-TS probes, skip known non-raw container headers, and require 3 consecutive
 * consistent frames (or 2 hitting EOF, or 1 hitting EOF right at the stream start) so embedded audio
 * inside unsupported containers or random binary data does not false-match.
 */
export const probeRawAudioStream = async (reader: ByteReader): Promise<ProbedStandaloneAudio | undefined> => {
    const startOffset = await skipId3v2Tags(reader);
    if (startOffset > 0 && (await reader.ascii(startOffset, 4)) === 'fLaC') {
        return { mimeType: 'audio/flac', codec: 'flac' };
    }

    const scanLength = Math.min(reader.size - startOffset, maxRawSyncScanBytes);
    const window = await reader.bytes(startOffset, scanLength);
    if (!window || window.length < 4) return;
    if (startOffset === 0 && isKnownNonRawContainerHeader(window)) return;

    for (let i = 0; i + 4 <= window.length; ++i) {
        if (window[i] !== 0xff) continue;

        const mpeg = parseMpegAudioFrame(window, i);
        if (
            mpeg &&
            (await verifyConsecutiveFrames(reader, mpeg, {
                firstOffset: startOffset + i,
                allowSingleFrameEof: i === 0,
                headerBytes: mpegAudioHeaderBytes,
                parse: parseMpegAudioFrame,
                matches: mpegFramesMatch,
            }))
        ) {
            return { mimeType: 'audio/mpeg', codec: mpeg.codec };
        }

        const adts = parseAdtsFrame(window, i);
        if (
            adts &&
            (await verifyConsecutiveFrames(reader, adts, {
                firstOffset: startOffset + i,
                allowSingleFrameEof: i === 0,
                headerBytes: adtsHeaderBytes,
                parse: parseAdtsFrame,
                matches: adtsFramesMatch,
            }))
        ) {
            return { mimeType: 'audio/aac', codec: 'aac' };
        }
    }
};
