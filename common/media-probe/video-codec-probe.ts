import { preferredMediaSource } from '@project/common/media-stream/media-source-window';
import ByteReader from '@project/common/media-probe/byte-reader';
import { isoBmffVideoTracks } from '@project/common/media-probe/iso-bmff';
import { matroskaVideoTracks } from '@project/common/media-probe/matroska';
import { probeMpegTs } from '@project/common/media-probe/mpeg-ts';
import { browserCanPlayType, memoizeProbeByBlob, sniffContainer } from '@project/common/media-probe/probe-helpers';
import { asbTrace, asbWarn } from '@project/common/util/log';

interface ProbedVideoTrack {
    /** Position among the video tracks, matching ffmpeg's `0:v:<index>` stream specifier. */
    readonly trackIndex: number;
    readonly codec: string;
    readonly codecId: string;
    readonly isDefault: boolean;
    /** RFC 6381 fMP4 MIME type for MSE/ManagedMediaSource, or undefined when the codec cannot be remuxed to fMP4. */
    readonly fmp4MimeType?: string;
    /** Native source MIME string for `hev1` MP4s so we only remux when the browser rejects `hev1`. */
    readonly sourceMimeType?: string;
}

type ProbedVideoContainer =
    | { readonly format: 'matroska'; readonly tracks: readonly ProbedVideoTrack[] }
    | { readonly format: 'iso-bmff'; readonly tracks: readonly ProbedVideoTrack[] }
    | { readonly format: 'mpeg-ts'; readonly tracks: readonly ProbedVideoTrack[] };

export interface RemuxVideoTarget {
    readonly trackIndex: number;
    readonly codec: string;
    readonly mimeType: string;
}

const matroskaMimeType = 'video/x-matroska';
const hevcProfileSpaces = ['', 'A', 'B', 'C'] as const;
const avccVersion = 1;
const avccMinBytes = 4;
const hvccVersion = 1;
const hvccProfileTierLevelBytes = 12;
const hvccMinProfileHeaderBytes = 1 + hvccProfileTierLevelBytes;
const hvccFullMinBytes = 23;
const hvccNumArraysOffset = 22;
const av1ConfigVersion = 0x81; // marker=1 (bit 7), version=1 (bits 0..6)
const av1ConfigMinBytes = 4;
const av1ProfessionalProfile = 2;
const vp9FeatureProfile = 1;
const vp9FeatureLevel = 2;
const vp9FeatureBitDepth = 3;
const vp9DefaultLevel = 41;
const vp9DefaultBitDepth = 8;

const hex2 = (value: number) => value.toString(16).padStart(2, '0');

const reverseBits32 = (value: number) => {
    let input = value >>> 0;
    let reversed = 0;
    for (let bit = 0; bit < 32; ++bit) {
        reversed = ((reversed << 1) | (input & 1)) >>> 0;
        input >>>= 1;
    }
    return reversed >>> 0;
};

const formatAvcFmp4MimeType = (profileBytes: Uint8Array): string | undefined => {
    if (profileBytes.length < 3) return;
    return `video/mp4; codecs="avc1.${hex2(profileBytes[0])}${hex2(profileBytes[1])}${hex2(profileBytes[2])}"`;
};

const formatHevcFmp4MimeType = (profileTierLevel: Uint8Array, tag: 'hvc1' | 'hev1' = 'hvc1'): string | undefined => {
    if (profileTierLevel.length < hvccProfileTierLevelBytes) return;
    const profileByte = profileTierLevel[0];
    const profileSpace = hevcProfileSpaces[(profileByte >> 6) & 0x3];
    const tier = (profileByte >> 5) & 0x1 ? 'H' : 'L';
    const profileIdc = profileByte & 0x1f;
    const compatRaw =
        ((profileTierLevel[1] << 24) |
            (profileTierLevel[2] << 16) |
            (profileTierLevel[3] << 8) |
            profileTierLevel[4]) >>>
        0;
    const compatHex = reverseBits32(compatRaw).toString(16).toUpperCase();
    const levelIdc = profileTierLevel[11];

    const constraints = profileTierLevel.subarray(5, 11);
    let lastNonZero = constraints.length - 1;
    while (lastNonZero >= 0 && constraints[lastNonZero] === 0) --lastNonZero;
    let constraintSuffix = '';
    for (let index = 0; index <= lastNonZero; ++index) {
        constraintSuffix += `.${constraints[index].toString(16).toUpperCase()}`;
    }
    return `video/mp4; codecs="${tag}.${profileSpace}${profileIdc}.${compatHex}.${tier}${levelIdc}${constraintSuffix}"`;
};

const isValidHvccWithParameterSets = (hvcC?: Uint8Array): hvcC is Uint8Array =>
    Boolean(hvcC && hvcC.length >= hvccFullMinBytes && hvcC[0] === hvccVersion && hvcC[hvccNumArraysOffset] > 0);

/** Build RFC 6381 fMP4 MIME type from a Matroska video CodecID and CodecPrivate bytes. */
const fmp4MimeTypeForMatroskaVideo = (codecId: string, codecPrivate?: Uint8Array): string | undefined => {
    const normalized = codecId.toUpperCase();

    if (normalized === 'V_MPEG4/ISO/AVC') {
        if (!codecPrivate || codecPrivate.length < avccMinBytes || codecPrivate[0] !== avccVersion) return;
        return formatAvcFmp4MimeType(codecPrivate.subarray(1, avccMinBytes));
    }

    if (normalized === 'V_MPEGH/ISO/HEVC') {
        if (!codecPrivate || codecPrivate.length < hvccMinProfileHeaderBytes || codecPrivate[0] !== hvccVersion) return;
        return formatHevcFmp4MimeType(codecPrivate.subarray(1, hvccMinProfileHeaderBytes));
    }

    if (normalized === 'V_AV1') {
        if (!codecPrivate || codecPrivate.length < av1ConfigMinBytes || codecPrivate[0] !== av1ConfigVersion) return;
        const seqProfile = (codecPrivate[1] >> 5) & 0x07;
        const seqLevelIdx0 = String(codecPrivate[1] & 0x1f).padStart(2, '0');
        const seqTier0 = (codecPrivate[2] >> 7) & 0x01 ? 'H' : 'M';
        const highBitdepth = (codecPrivate[2] >> 6) & 0x01;
        const twelveBit = (codecPrivate[2] >> 5) & 0x01;
        const bitDepth = highBitdepth ? (seqProfile === av1ProfessionalProfile && twelveBit ? '12' : '10') : '08';
        return `video/mp4; codecs="av01.${seqProfile}.${seqLevelIdx0}${seqTier0}.${bitDepth}"`;
    }

    if (normalized === 'V_VP9') {
        let profile = 0;
        let level = vp9DefaultLevel;
        let bitDepth = vp9DefaultBitDepth;
        if (codecPrivate) {
            let offset = 0;
            while (offset + 2 <= codecPrivate.length) {
                const featureId = codecPrivate[offset];
                const length = codecPrivate[offset + 1];
                if (offset + 2 + length > codecPrivate.length) break;
                if (length === 1) {
                    const value = codecPrivate[offset + 2];
                    if (featureId === vp9FeatureProfile) profile = value;
                    else if (featureId === vp9FeatureLevel) level = value;
                    else if (featureId === vp9FeatureBitDepth) bitDepth = value;
                }
                offset += 2 + length;
            }
        }
        return `video/mp4; codecs="vp09.${String(profile).padStart(2, '0')}.${String(level).padStart(2, '0')}.${String(bitDepth).padStart(2, '0')}"`;
    }
};

const codecNameFromMatroskaVideo = (codecId: string) => {
    const normalized = codecId.toUpperCase();
    if (normalized === 'V_MPEG4/ISO/AVC') return 'h264';
    if (normalized === 'V_MPEGH/ISO/HEVC') return 'hevc';
    if (normalized === 'V_AV1') return 'av1';
    if (normalized === 'V_VP9') return 'vp9';
    return codecId.toLowerCase();
};

const probeVideoContainer = memoizeProbeByBlob(async (blob: Blob): Promise<ProbedVideoContainer | undefined> => {
    const reader = new ByteReader(blob);
    const format = await sniffContainer(reader);
    if (format === 'matroska') {
        // Avoid walking Matroska track metadata when the browser already plays MKV natively.
        if (browserCanPlayType(matroskaMimeType)) return { format: 'matroska', tracks: [] };
        const tracks = await matroskaVideoTracks(reader);
        if (!tracks) return;
        return {
            format: 'matroska',
            tracks: tracks.map((track, trackIndex) => ({
                trackIndex,
                codec: codecNameFromMatroskaVideo(track.codecId),
                codecId: track.codecId,
                isDefault: track.isDefault,
                fmp4MimeType: fmp4MimeTypeForMatroskaVideo(track.codecId, track.codecPrivate),
            })),
        };
    }

    if (format === 'iso-bmff') {
        const tracks = await isoBmffVideoTracks(reader);
        if (!tracks) return;
        return {
            format: 'iso-bmff',
            tracks: tracks.map((track, trackIndex) => {
                const sampleFormat = track.format ?? '';
                const profileTierLevel =
                    sampleFormat === 'hev1' && isValidHvccWithParameterSets(track.hvcC)
                        ? track.hvcC.subarray(1, hvccMinProfileHeaderBytes)
                        : undefined;
                return {
                    trackIndex,
                    codec: sampleFormat === 'hev1' || sampleFormat === 'hvc1' ? 'hevc' : sampleFormat.toLowerCase(),
                    codecId: sampleFormat,
                    isDefault: trackIndex === 0,
                    sourceMimeType: profileTierLevel ? formatHevcFmp4MimeType(profileTierLevel, 'hev1') : undefined,
                    fmp4MimeType: profileTierLevel ? formatHevcFmp4MimeType(profileTierLevel, 'hvc1') : undefined,
                };
            }),
        };
    }

    const mpegTs = await probeMpegTs(blob);
    if (mpegTs) {
        return {
            format: 'mpeg-ts',
            tracks: mpegTs.videoTracks.map((track, trackIndex) => ({
                trackIndex,
                codec: track.codec,
                codecId: track.codecId,
                isDefault: trackIndex === 0,
                fmp4MimeType: track.avcProfileBytes
                    ? formatAvcFmp4MimeType(track.avcProfileBytes)
                    : track.hevcProfileTierLevel
                      ? formatHevcFmp4MimeType(track.hevcProfileTierLevel)
                      : undefined,
            })),
        };
    }
});

const selectSupportedRemuxTarget = (
    containerLabel: string,
    tracks: readonly ProbedVideoTrack[]
): RemuxVideoTarget | undefined => {
    if (!tracks.length) return;
    const selected = tracks.find((track) => track.isDefault) ?? tracks[0];
    if (!selected.fmp4MimeType) {
        asbTrace('media/probe', `Skipping ${containerLabel} video remux: codec cannot be copy-remuxed to fMP4`, {
            codecId: selected.codecId,
        });
        return;
    }

    const mediaSource = preferredMediaSource(selected.fmp4MimeType);
    const supported = Boolean(mediaSource?.ctor.isTypeSupported(selected.fmp4MimeType));
    asbTrace('media/probe', `${containerLabel} video remux capability check`, {
        codec: selected.codec,
        mimeType: selected.fmp4MimeType,
        isManaged: mediaSource?.isManaged ?? false,
        supported,
    });
    if (!supported) return;

    return {
        trackIndex: selected.trackIndex,
        codec: selected.codec,
        mimeType: selected.fmp4MimeType,
    };
};

/**
 * Decides whether a video file should be remuxed on demand to video-only fMP4.
 *
 * - Matroska is remuxed when the browser cannot play Matroska natively (e.g. Safari/iOS).
 * - `hev1`-tagged HEVC MP4s are remuxed to `hvc1` when the browser rejects `hev1` natively
 *   but supports `hvc1` in MSE/ManagedMediaSource (Safari/iOS).
 * - MPEG-TS and Blu-ray M2TS are remuxed on all browsers because raw TS/M2TS blobs are not
 *   natively playable in HTMLVideoElement (even when Safari advertises video/mp2t for HLS).
 */
export const videoRequiresRemux = async (blob: Blob, signal: AbortSignal): Promise<RemuxVideoTarget | undefined> => {
    if (!preferredMediaSource()) return;

    let container: ProbedVideoContainer | undefined;
    try {
        container = await probeVideoContainer(blob, signal);
    } catch (error) {
        if (signal.aborted) throw error;
        asbWarn('media/probe', 'Failed to probe video tracks:', error);
        return;
    }
    if (!container) return;

    if (container.format === 'matroska') {
        if (browserCanPlayType(matroskaMimeType)) return;
        return selectSupportedRemuxTarget('MKV', container.tracks);
    }

    if (container.format === 'mpeg-ts') return selectSupportedRemuxTarget('MPEG-TS', container.tracks);

    const selected = container.tracks[0];
    if (selected?.codecId !== 'hev1') return;
    if (!selected.sourceMimeType || !selected.fmp4MimeType) {
        asbTrace('media/probe', 'Skipping MP4 hev1 remux: missing or invalid hvcC parameter sets');
        return;
    }
    if (browserCanPlayType(selected.sourceMimeType)) return;
    return selectSupportedRemuxTarget('MP4 hev1', [selected]);
};
