import ByteReader from '@project/common/media-probe/byte-reader';
import { memoizeProbeByBlob } from '@project/common/media-probe/probe-helpers';

const tsSyncByte = 0x47;
const tsPacketSize = 188;
const m2tsPacketSize = 192;
const m2tsSyncOffset = 4;
const tsHeaderBytes = 4;
const tsTransportErrorFlag = 0x80;
const tsPusiFlag = 0x40;
const tsPidHighMask = 0x1f;
const tsScramblingMask = 0xc0;
const tsAfcShift = 4;
const tsAfcMask = 0x03;
const tsAfcPayloadOnly = 1;
const tsAfcAdaptationAndPayload = 3;
const minSyncMatches = 4;
const minShortFileSyncMatches = 2;
const maxProbeBytes = 16 * 1024 * 1024;
const probeChunkBytes = 64 * 1024;
const maxPsiSectionBytes = 4096;
const minPsiSectionBytes = 8;
const psiHeaderBytes = 3;
const psiCrcBytes = 4;
const psiSyntaxIndicatorFlag = 0x80;
const psiCurrentNextFlag = 0x01;
const tsContinuityCounterMask = 0x0f;
const tsDiscontinuityFlag = 0x80;
const crc32Mpeg2Poly = 0x04c11db7;
const broadcastNonHdmvRegistrations = new Set(['GA94', 'CUEI', 'SCTE', 'DCII']);
const patProgramEntryBytes = 4;
const patHeaderBytes = 8;
const pmtHeaderBytes = 12;
const pmtMinSectionBytes = pmtHeaderBytes + psiCrcBytes;
const pmtStreamEntryHeaderBytes = 5;
const maxPesInspectBytes = 8192;
const pesHeaderMinBytes = 9;
const minSpsInspectBytes = 7;
const nalForbiddenZeroBitMask = 0x80;
const h264NalTypeMask = 0x1f;
const h264SpsNalType = 7;
const hevcNalHeaderBytes = 2;
const hevcNalTypeMask = 0x3f;
const hevcSpsNalType = 33;
const hevcSpsProfileHeaderBytes = 13; // 1 byte (vps_id + max_sub_layers + nesting) + 12-byte general profile_tier_level

const pidPat = 0x0000;
const tableIdPat = 0x00;
const tableIdPmt = 0x02;

const descriptorRegistration = 0x05;
const descriptorIso639Language = 0x0a;
const descriptorDvbSubtitling = 0x59;
const descriptorDvbAc3 = 0x6a;
const descriptorDvbEac3 = 0x7a;
const descriptorDvbDts = 0x7b;

const streamTypeMpeg1Video = 0x01;
const streamTypeMpeg2Video = 0x02;
const streamTypeMpeg1Audio = 0x03;
const streamTypeMpeg2Audio = 0x04;
const streamTypePrivatePes = 0x06;
const streamTypeAdtsAac = 0x0f;
const streamTypeLatmAac = 0x11;
const streamTypeH264 = 0x1b;
const streamTypeHevc = 0x24;
const streamTypeBlurayLpcm = 0x80;
const streamTypeAc3 = 0x81;
const streamTypeDts = 0x82;
const streamTypeTruehd = 0x83;
const streamTypeBlurayEac3 = 0x84;
const streamTypeDtsHdHra = 0x85;
const streamTypeDtsHdMa = 0x86;
const streamTypeAtscEac3 = 0x87;
const streamTypeMiscDts = 0x8a;
const streamTypePgs = 0x90;
const streamTypeBlurayEac3Secondary = 0xa1;
const streamTypeBlurayDtsExpressSecondary = 0xa2;
const streamTypeVc1 = 0xea;

interface MpegTsVideoTrack {
    readonly pid: number;
    readonly codec: string;
    readonly codecId: string;
    /** 3-byte [profile_idc, constraint_flags, level_idc] extracted from H.264 Annex B SPS. */
    readonly avcProfileBytes?: Uint8Array;
    /** 12-byte general profile_tier_level extracted from HEVC Annex B SPS (matches hvcC[1..12]). */
    readonly hevcProfileTierLevel?: Uint8Array;
}

interface MpegTsAudioTrack {
    readonly pid: number;
    readonly codec: string;
    readonly language?: string;
}

interface MpegTsSubtitleTrack {
    readonly pid: number;
    readonly codec: string;
    readonly language?: string;
}

interface MpegTsContainer {
    readonly videoTracks: readonly MpegTsVideoTrack[];
    readonly audioTracks: readonly MpegTsAudioTrack[];
    readonly subtitleTracks: readonly MpegTsSubtitleTrack[];
}

interface PacketFormat {
    readonly packetSize: number;
    readonly syncOffset: number;
    readonly isM2ts: boolean;
}

const matchesSyncStride = (bytes: Uint8Array, packetSize: number, syncOffset: number): boolean => {
    const available = Math.floor(bytes.length / packetSize);
    const required = Math.min(minSyncMatches, available);
    if (required < minShortFileSyncMatches) return false;
    for (let index = 0; index < required; ++index) {
        if (bytes[syncOffset + index * packetSize] !== tsSyncByte) return false;
    }
    return true;
};

const detectMpegTsFormat = async (reader: ByteReader): Promise<PacketFormat | undefined> => {
    const sampleLength = Math.min(reader.size, m2tsPacketSize * minSyncMatches);
    if (sampleLength < tsPacketSize * minShortFileSyncMatches) return;
    const sample = await reader.bytes(0, sampleLength);
    if (!sample) return;
    if (matchesSyncStride(sample, tsPacketSize, 0)) {
        return { packetSize: tsPacketSize, syncOffset: 0, isM2ts: false };
    }
    if (matchesSyncStride(sample, m2tsPacketSize, m2tsSyncOffset)) {
        return { packetSize: m2tsPacketSize, syncOffset: m2tsSyncOffset, isM2ts: true };
    }
};

const asciiOf = (bytes: Uint8Array, start: number, length: number): string => {
    let text = '';
    for (let index = 0; index < length; ++index) text += String.fromCharCode(bytes[start + index]);
    return text;
};

const normalizeIso639Language = (bytes: Uint8Array, start: number): string | undefined => {
    const raw = asciiOf(bytes, start, 3);
    if (!/^[A-Za-z]{3}$/.test(raw)) return;
    const normalized = raw.toLowerCase();
    return normalized === 'und' ? undefined : normalized;
};

/** Standard MPEG-2 Systems CRC-32/MPEG-2 (ISO/IEC 13818-1); valid complete PSI sections evaluate to 0. */
const hasValidPsiCrc32 = (section: Uint8Array): boolean => {
    if ((section[1] & psiSyntaxIndicatorFlag) === 0 || section.length < minPsiSectionBytes) return false;
    let crc = 0xffffffff;
    for (let i = 0; i < section.length; ++i) {
        crc ^= section[i] << 24;
        for (let bit = 0; bit < 8; ++bit) {
            crc = crc & 0x80000000 ? ((crc << 1) ^ crc32Mpeg2Poly) >>> 0 : (crc << 1) >>> 0;
        }
    }
    return crc === 0;
};

class PsiSectionAssembler {
    private buffer?: Uint8Array;
    private length = 0;
    private expected = 0;
    private expectedCc?: number;

    push(
        payload: Uint8Array,
        { pusi, cc, discontinuity }: { pusi: boolean; cc: number; discontinuity: boolean }
    ): Uint8Array[] {
        const completed: Uint8Array[] = [];
        const continuous = !discontinuity && this.expectedCc !== undefined && cc === this.expectedCc;
        this.expectedCc = (cc + 1) & tsContinuityCounterMask;
        if (!continuous && this.buffer) this.reset();

        let offset = 0;
        if (pusi) {
            if (!payload.length) {
                this.reset();
                return completed;
            }
            const pointer = payload[0];
            if (this.buffer && pointer > 0 && 1 + pointer <= payload.length) {
                const tailCopy = Math.min(pointer, this.expected - this.length);
                this.buffer.set(payload.subarray(1, 1 + tailCopy), this.length);
                this.length += tailCopy;
                if (this.length >= this.expected) {
                    completed.push(this.buffer);
                    this.reset();
                }
            }
            offset = 1 + pointer;
            if (offset + psiHeaderBytes > payload.length) {
                this.reset();
                return completed;
            }
            const sectionLength = ((payload[offset + 1] & 0x0f) << 8) | payload[offset + 2];
            const total = psiHeaderBytes + sectionLength;
            if (total < minPsiSectionBytes || total > maxPsiSectionBytes) {
                this.reset();
                return completed;
            }
            this.buffer = new Uint8Array(total);
            this.expected = total;
            this.length = 0;
        } else if (!this.buffer) {
            return completed;
        }

        const remaining = payload.length - offset;
        if (remaining <= 0) return completed;
        const copyCount = Math.min(remaining, this.expected - this.length);
        this.buffer.set(payload.subarray(offset, offset + copyCount), this.length);
        this.length += copyCount;
        if (this.length >= this.expected) {
            completed.push(this.buffer);
            this.reset();
        }
        return completed;
    }

    private reset(): void {
        this.buffer = undefined;
        this.length = 0;
        this.expected = 0;
    }
}

const parsePatFirstPmtPid = (section: Uint8Array): number | undefined => {
    if (section[0] !== tableIdPat) return;
    if ((section[5] & psiCurrentNextFlag) === 0) return; // Ignore non-current sections.
    if (!hasValidPsiCrc32(section)) return;
    const end = section.length - psiCrcBytes;
    for (let offset = patHeaderBytes; offset + patProgramEntryBytes <= end; offset += patProgramEntryBytes) {
        const programNumber = (section[offset] << 8) | section[offset + 1];
        if (programNumber === 0) continue; // Skip Network Information Table PID.
        return ((section[offset + 2] & tsPidHighMask) << 8) | section[offset + 3];
    }
};

interface ParsedDescriptors {
    readonly registrations: string[];
    language?: string;
    dvbSubtitlingLanguage?: string;
    hasDvbSubtitling: boolean;
    hasDvbAc3: boolean;
    hasDvbEac3: boolean;
    hasDvbDts: boolean;
}

const parseDescriptors = (section: Uint8Array, start: number, end: number): ParsedDescriptors => {
    const result: ParsedDescriptors = {
        registrations: [],
        hasDvbSubtitling: false,
        hasDvbAc3: false,
        hasDvbEac3: false,
        hasDvbDts: false,
    };
    let offset = start;
    while (offset + 2 <= end) {
        const tag = section[offset];
        const descriptorLength = section[offset + 1];
        const dataStart = offset + 2;
        const dataEnd = dataStart + descriptorLength;
        if (dataEnd > end) break;

        switch (tag) {
            case descriptorRegistration:
                if (descriptorLength >= 4) result.registrations.push(asciiOf(section, dataStart, 4));
                break;
            case descriptorIso639Language:
                if (descriptorLength >= 3 && !result.language) {
                    result.language = normalizeIso639Language(section, dataStart);
                }
                break;
            case descriptorDvbSubtitling:
                result.hasDvbSubtitling = true;
                if (descriptorLength >= 3 && !result.dvbSubtitlingLanguage) {
                    result.dvbSubtitlingLanguage = normalizeIso639Language(section, dataStart);
                }
                break;
            case descriptorDvbAc3:
                result.hasDvbAc3 = true;
                break;
            case descriptorDvbEac3:
                result.hasDvbEac3 = true;
                break;
            case descriptorDvbDts:
                result.hasDvbDts = true;
                break;
        }
        offset = dataEnd;
    }
    return result;
};

interface MutableVideoTrack {
    readonly pid: number;
    readonly codec: string;
    readonly codecId: string;
    avcProfileBytes?: Uint8Array;
    hevcProfileTierLevel?: Uint8Array;
}

interface ParsedPmt {
    readonly videoTracks: MutableVideoTrack[];
    readonly audioTracks: MpegTsAudioTrack[];
    readonly subtitleTracks: MpegTsSubtitleTrack[];
}

type ClassifiedStream =
    | { readonly kind: 'video'; readonly codec: string }
    | { readonly kind: 'audio'; readonly codec: string; readonly language?: string }
    | { readonly kind: 'subtitle'; readonly codec: string; readonly language?: string };

const classifyElementaryStream = (
    streamType: number,
    descriptors: ParsedDescriptors,
    { isHdmv, hasBroadcastRegistration }: { isHdmv: boolean; hasBroadcastRegistration: boolean }
): ClassifiedStream | undefined => {
    switch (streamType) {
        case streamTypeH264:
            return { kind: 'video', codec: 'h264' };
        case streamTypeHevc:
            return { kind: 'video', codec: 'hevc' };
        case streamTypeMpeg1Video:
            return { kind: 'video', codec: 'mpeg1video' };
        case streamTypeMpeg2Video:
            return { kind: 'video', codec: 'mpeg2video' };
        case streamTypeVc1:
            return { kind: 'video', codec: 'vc1' };
        case streamTypeMpeg1Audio:
        case streamTypeMpeg2Audio:
            return { kind: 'audio', codec: 'mp2', language: descriptors.language };
        case streamTypeAdtsAac:
            return { kind: 'audio', codec: 'aac', language: descriptors.language };
        case streamTypeLatmAac:
            return { kind: 'audio', codec: 'aac_latm', language: descriptors.language };
        case streamTypeBlurayLpcm:
            if (isHdmv) return { kind: 'audio', codec: 'pcm_bluray', language: descriptors.language };
            break;
        case streamTypeAc3:
            return { kind: 'audio', codec: 'ac3', language: descriptors.language };
        case streamTypeDts:
            // FFmpeg's plain .ts muxer emits 0x82 for DTS without an HDMV descriptor, whereas ATSC/SCTE
            // broadcasts reuse 0x82 for SCTE-27 subtitles under broadcast registration descriptors.
            if (isHdmv || !hasBroadcastRegistration) {
                return { kind: 'audio', codec: 'dts', language: descriptors.language };
            }
            break;
        case streamTypeDtsHdHra:
        case streamTypeDtsHdMa:
        case streamTypeBlurayDtsExpressSecondary:
            if (isHdmv) return { kind: 'audio', codec: 'dts', language: descriptors.language };
            break;
        case streamTypeMiscDts:
            return { kind: 'audio', codec: 'dts', language: descriptors.language };
        case streamTypeTruehd:
            // FFmpeg's plain .ts muxer emits 0x83 for TrueHD without an HDMV descriptor, whereas ATSC/SCTE
            // broadcasts reuse 0x83 for DigiCipher/private data under broadcast registration descriptors.
            if (isHdmv || !hasBroadcastRegistration) {
                return { kind: 'audio', codec: 'truehd', language: descriptors.language };
            }
            break;
        case streamTypeBlurayEac3:
        case streamTypeBlurayEac3Secondary:
            if (isHdmv) return { kind: 'audio', codec: 'eac3', language: descriptors.language };
            break;
        case streamTypeAtscEac3:
            return { kind: 'audio', codec: 'eac3', language: descriptors.language };
        case streamTypePgs:
            if (isHdmv) return { kind: 'subtitle', codec: 'hdmv_pgs_subtitle', language: descriptors.language };
            break;
        case streamTypePrivatePes:
            if (descriptors.hasDvbSubtitling) {
                return {
                    kind: 'subtitle',
                    codec: 'dvb_subtitle',
                    language: descriptors.language ?? descriptors.dvbSubtitlingLanguage,
                };
            }
            if (descriptors.hasDvbAc3) return { kind: 'audio', codec: 'ac3', language: descriptors.language };
            if (descriptors.hasDvbEac3) return { kind: 'audio', codec: 'eac3', language: descriptors.language };
            if (descriptors.hasDvbDts) return { kind: 'audio', codec: 'dts', language: descriptors.language };
            break;
    }

    const { registrations } = descriptors;
    if (registrations.includes('AC-3')) return { kind: 'audio', codec: 'ac3', language: descriptors.language };
    if (registrations.includes('EAC3')) return { kind: 'audio', codec: 'eac3', language: descriptors.language };
    if (registrations.includes('DTS1') || registrations.includes('DTS2') || registrations.includes('DTS3')) {
        return { kind: 'audio', codec: 'dts', language: descriptors.language };
    }
    if (registrations.includes('Opus')) return { kind: 'audio', codec: 'opus', language: descriptors.language };
    if (registrations.includes('HEVC')) return { kind: 'video', codec: 'hevc' };
    if (registrations.includes('VC-1')) return { kind: 'video', codec: 'vc1' };
};

const parsePmt = (section: Uint8Array, isM2ts: boolean): ParsedPmt | undefined => {
    if (section[0] !== tableIdPmt || section.length < pmtMinSectionBytes) return;
    if ((section[5] & psiCurrentNextFlag) === 0) return;
    if (!hasValidPsiCrc32(section)) return;
    const end = section.length - psiCrcBytes;
    const programInfoLength = ((section[10] & 0x0f) << 8) | section[11];
    const programInfoEnd = pmtHeaderBytes + programInfoLength;
    if (programInfoEnd > end) return;

    const programDescriptors = parseDescriptors(section, pmtHeaderBytes, programInfoEnd);
    const isHdmv =
        isM2ts ||
        programDescriptors.registrations.includes('HDMV') ||
        programDescriptors.registrations.includes('HDPR');
    const programHasBroadcastRegistration = programDescriptors.registrations.some((reg) =>
        broadcastNonHdmvRegistrations.has(reg)
    );

    const videoTracks: MutableVideoTrack[] = [];
    const audioTracks: MpegTsAudioTrack[] = [];
    const subtitleTracks: MpegTsSubtitleTrack[] = [];

    let offset = programInfoEnd;
    while (offset + pmtStreamEntryHeaderBytes <= end) {
        const streamType = section[offset];
        const esPid = ((section[offset + 1] & tsPidHighMask) << 8) | section[offset + 2];
        const esInfoLength = ((section[offset + 3] & 0x0f) << 8) | section[offset + 4];
        const esEnd = offset + pmtStreamEntryHeaderBytes + esInfoLength;
        if (esEnd > end) break;
        const descriptors = parseDescriptors(section, offset + pmtStreamEntryHeaderBytes, esEnd);
        offset = esEnd;

        const hasBroadcastRegistration =
            programHasBroadcastRegistration ||
            descriptors.registrations.some((reg) => broadcastNonHdmvRegistrations.has(reg));
        const classified = classifyElementaryStream(streamType, descriptors, { isHdmv, hasBroadcastRegistration });
        if (!classified) continue;

        if (classified.kind === 'video') {
            const codecId = `mpegts:0x${streamType.toString(16).padStart(2, '0')}`;
            videoTracks.push({ pid: esPid, codec: classified.codec, codecId });
        } else if (classified.kind === 'audio') {
            audioTracks.push({ pid: esPid, codec: classified.codec, language: classified.language });
        } else {
            subtitleTracks.push({ pid: esPid, codec: classified.codec, language: classified.language });
        }
    }

    return { videoTracks, audioTracks, subtitleTracks };
};

/** Removes Annex B emulation prevention bytes (00 00 03 -> 00 00) up to maxOutputBytes. */
const stripEmulationPrevention = (nal: Uint8Array, startOffset: number, maxOutputBytes: number): Uint8Array => {
    const out = new Uint8Array(Math.min(maxOutputBytes, Math.max(0, nal.length - startOffset)));
    let written = 0;
    let zeros = 0;
    for (let index = startOffset; index < nal.length && written < out.length; ++index) {
        const byte = nal[index];
        if (zeros >= 2 && byte === 0x03) {
            zeros = 0;
            continue;
        }
        out[written++] = byte;
        zeros = byte === 0 ? zeros + 1 : 0;
    }
    return out.subarray(0, written);
};

/** Scans an Annex B byte buffer for an H.264 SPS (NAL type 7) or HEVC SPS (NAL type 33). */
const extractSpsMetadata = (
    buffer: Uint8Array,
    codec: string
): { avcProfileBytes?: Uint8Array; hevcProfileTierLevel?: Uint8Array } | undefined => {
    const limit = buffer.length - 3;
    for (let offset = 0; offset < limit; ++offset) {
        if (buffer[offset] !== 0 || buffer[offset + 1] !== 0 || buffer[offset + 2] !== 1) continue;
        const nalStart = offset + 3;
        if ((buffer[nalStart] & nalForbiddenZeroBitMask) !== 0) continue;

        if (codec === 'h264') {
            if ((buffer[nalStart] & h264NalTypeMask) !== h264SpsNalType) continue;
            if (nalStart + 4 > buffer.length) return; // Need more bytes for SPS profile/level.
            const rbsp = stripEmulationPrevention(buffer, nalStart + 1, 3);
            if (rbsp.length < 3) return;
            return { avcProfileBytes: rbsp };
        }

        if (codec === 'hevc') {
            if (((buffer[nalStart] >> 1) & hevcNalTypeMask) !== hevcSpsNalType) continue;
            if (nalStart + hevcNalHeaderBytes + hevcSpsProfileHeaderBytes > buffer.length) return;
            const rbsp = stripEmulationPrevention(buffer, nalStart + hevcNalHeaderBytes, hevcSpsProfileHeaderBytes);
            if (rbsp.length < hevcSpsProfileHeaderBytes) return;
            return { hevcProfileTierLevel: rbsp.slice(1, hevcSpsProfileHeaderBytes) };
        }
    }
};

const toContainer = ({ videoTracks, audioTracks, subtitleTracks }: ParsedPmt): MpegTsContainer => ({
    videoTracks: videoTracks.map(({ pid, codec, codecId, avcProfileBytes, hevcProfileTierLevel }) => ({
        pid,
        codec,
        codecId,
        avcProfileBytes,
        hevcProfileTierLevel,
    })),
    audioTracks,
    subtitleTracks,
});

/**
 * Single-pass scan over the first 16 MiB in three stages:
 * 1. Detect 188-byte TS vs 192-byte M2TS sync stride.
 * 2. Reassemble CRC-validated PAT -> PMT sections (with HDMV registration gating for Blu-ray private stream types).
 * 3. Inspect primary H.264/HEVC video PES payloads until an Annex B SPS yields profile/tier/level bytes.
 */
const probeMpegTsInternal = async (reader: ByteReader): Promise<MpegTsContainer | undefined> => {
    const format = await detectMpegTsFormat(reader);
    if (!format) return;

    const { packetSize, syncOffset, isM2ts } = format;
    const packetsPerChunk = Math.max(1, Math.floor(probeChunkBytes / packetSize));
    const chunkBytes = packetsPerChunk * packetSize;
    const scanLimit = Math.min(reader.size, maxProbeBytes);

    const patAssembler = new PsiSectionAssembler();
    const pmtAssembler = new PsiSectionAssembler();
    let pmtPid: number | undefined;
    let parsedPmt: ParsedPmt | undefined;
    let primaryVideoTrack: MutableVideoTrack | undefined;
    let pesBuffer: { bytes: Uint8Array; length: number; skipBytes: number } | undefined;

    for (let fileOffset = 0; fileOffset + packetSize <= scanLimit; fileOffset += chunkBytes) {
        const toRead = Math.min(chunkBytes, scanLimit - fileOffset);
        const chunk = await reader.bytes(fileOffset, toRead);
        if (!chunk) break;

        for (let packetStart = 0; packetStart + packetSize <= chunk.length; packetStart += packetSize) {
            const tsStart = packetStart + syncOffset;
            if (chunk[tsStart] !== tsSyncByte) continue;
            // Skip errored or scrambled transport packets before parsing PSI or Annex B headers.
            if ((chunk[tsStart + 1] & tsTransportErrorFlag) !== 0) continue;
            if ((chunk[tsStart + 3] & tsScramblingMask) !== 0) continue;

            const pusi = (chunk[tsStart + 1] & tsPusiFlag) !== 0;
            const pid = ((chunk[tsStart + 1] & tsPidHighMask) << 8) | chunk[tsStart + 2];
            const afc = (chunk[tsStart + 3] >> tsAfcShift) & tsAfcMask;
            const cc = chunk[tsStart + 3] & tsContinuityCounterMask;
            if (afc !== tsAfcPayloadOnly && afc !== tsAfcAdaptationAndPayload) continue;

            let payloadOffset = tsStart + tsHeaderBytes;
            let discontinuity = false;
            if (afc === tsAfcAdaptationAndPayload) {
                const adaptationLength = chunk[payloadOffset];
                if (adaptationLength > 0 && payloadOffset + 1 < tsStart + tsPacketSize) {
                    discontinuity = (chunk[payloadOffset + 1] & tsDiscontinuityFlag) !== 0;
                }
                payloadOffset += 1 + adaptationLength;
            }
            const packetEnd = tsStart + tsPacketSize;
            if (payloadOffset >= packetEnd) continue;
            const payload = chunk.subarray(payloadOffset, packetEnd);

            if (pmtPid === undefined && pid === pidPat) {
                for (const section of patAssembler.push(payload, { pusi, cc, discontinuity })) {
                    pmtPid = parsePatFirstPmtPid(section);
                    if (pmtPid !== undefined) break;
                }
                continue;
            }

            if (!parsedPmt && pmtPid !== undefined && pid === pmtPid) {
                for (const section of pmtAssembler.push(payload, { pusi, cc, discontinuity })) {
                    parsedPmt = parsePmt(section, isM2ts);
                    if (!parsedPmt) continue;
                    // Only probe SPS for the primary video track so Blu-ray PiP secondary tracks don't force a full scan.
                    const firstVideo = parsedPmt.videoTracks[0];
                    if (firstVideo && (firstVideo.codec === 'h264' || firstVideo.codec === 'hevc')) {
                        primaryVideoTrack = firstVideo;
                    }
                    if (!primaryVideoTrack) return toContainer(parsedPmt);
                    break;
                }
                continue;
            }

            if (!parsedPmt || !primaryVideoTrack || pid !== primaryVideoTrack.pid) continue;

            pesBuffer ??= { bytes: new Uint8Array(maxPesInspectBytes), length: 0, skipBytes: 0 };
            let pesData = payload;
            if (pusi) {
                // Always reset on PUSI before checking payload length so a header-only PUSI packet clears the prior frame.
                pesBuffer.length = 0;
                pesBuffer.skipBytes = 0;
                if (payload.length >= pesHeaderMinBytes && payload[0] === 0 && payload[1] === 0 && payload[2] === 1) {
                    const headerLength = pesHeaderMinBytes + payload[8];
                    if (headerLength >= payload.length) {
                        pesBuffer.skipBytes = headerLength - payload.length;
                        continue;
                    }
                    pesData = payload.subarray(headerLength);
                }
            } else if (pesBuffer.skipBytes > 0) {
                if (pesBuffer.skipBytes >= payload.length) {
                    pesBuffer.skipBytes -= payload.length;
                    continue;
                }
                pesData = payload.subarray(pesBuffer.skipBytes);
                pesBuffer.skipBytes = 0;
            }
            if (!pesData.length || pesBuffer.length >= maxPesInspectBytes) continue;

            const copyCount = Math.min(pesData.length, maxPesInspectBytes - pesBuffer.length);
            pesBuffer.bytes.set(pesData.subarray(0, copyCount), pesBuffer.length);
            pesBuffer.length += copyCount;

            if (pesBuffer.length < minSpsInspectBytes) continue;
            const sps = extractSpsMetadata(pesBuffer.bytes.subarray(0, pesBuffer.length), primaryVideoTrack.codec);
            if (!sps) continue;
            primaryVideoTrack.avcProfileBytes = sps.avcProfileBytes;
            primaryVideoTrack.hevcProfileTierLevel = sps.hevcProfileTierLevel;
            return toContainer(parsedPmt);
        }
    }

    return parsedPmt ? toContainer(parsedPmt) : undefined;
};

/**
 * Probes an MPEG-TS (188-byte) or Blu-ray M2TS (192-byte) blob for video, audio, and subtitle
 * tracks without loading FFmpeg. Shares one scan across concurrent audio/video/subtitle callers.
 */
export const probeMpegTs = memoizeProbeByBlob((blob: Blob) => probeMpegTsInternal(new ByteReader(blob)));
