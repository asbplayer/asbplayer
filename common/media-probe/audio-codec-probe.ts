import ByteReader from '@project/common/media-probe/byte-reader';
import { probeHeaderedAudioContainer, probeRawAudioStream } from '@project/common/media-probe/audio-containers';
import { isoBmffAudioTracks } from '@project/common/media-probe/iso-bmff';
import { matroskaAudioTracks } from '@project/common/media-probe/matroska';
import { probeMpegTs } from '@project/common/media-probe/mpeg-ts';
import { browserCanPlayType, memoizeProbeByBlob, sniffContainer } from '@project/common/media-probe/probe-helpers';
import { asbTrace, asbWarn } from '@project/common/util/log';

export interface ProbedAudioTrack {
    /** Position among the audio tracks, matching ffmpeg's `0:a:<index>` stream specifier. */
    readonly trackIndex: number;
    readonly codec: string;
    readonly isDefault?: boolean;
    readonly language?: string;
    readonly title?: string;
}

export interface AudioTranscodeTarget extends ProbedAudioTrack {
    /**
     * True when the browser cannot play the audio-only source container itself (e.g. `.ogg`/`.opus` on Safari),
     * so the transcoded audio stream must replace the primary `<video>` element's `src`.
     */
    readonly replacesMediaSource?: boolean;
}

/** Return the audio track marked default, or the first track when none is explicitly marked default. */
export const defaultAudioTrack = (tracks: readonly ProbedAudioTrack[]): ProbedAudioTrack | undefined =>
    tracks.find((track) => track.isDefault) ?? tracks[0];

/**
 * Codecs that not all browsers decode natively, mapped to the MIME type used to ask the browser
 * whether it can. MIME strings are capability hints, not the source file MIME type or a guarantee
 * that an individual file will play. Source container support is checked separately.
 */
const mimeTypesByCodec: { [codec: string]: string } = {
    eac3: 'audio/mp4; codecs="ec-3"',
    ac3: 'audio/mp4; codecs="ac-3"',
    dts: 'audio/mp4; codecs="dtsc"',
    truehd: 'audio/mp4; codecs="mlpa"',
    mlp: 'audio/mp4; codecs="mlpa"',
    alac: 'audio/mp4; codecs="alac"',
    vorbis: 'audio/webm; codecs="vorbis"',
};

/** Enabled FFmpeg audio codecs with no native browser playback support. */
const alwaysUnsupportedCodecs = new Set(['wavpack', 'tta', 'pcm_bluray', 'aac_latm']);

/** Normalized audio codecs decoded by the bundled FFmpeg WASM runtime. */
const ffmpegSupportedAudioCodecs = new Set([
    'ac3',
    'eac3',
    'dts',
    'truehd',
    'mlp',
    'pcm_bluray',
    'aac_latm',
    'aac',
    'opus',
    'mp3',
    'mp2',
    'mp1',
    'flac',
    'vorbis',
    'alac',
    'wavpack',
    'tta',
    'pcm',
    'adpcm',
]);

export const isFfmpegAudioCodecSupported = (codec: string): boolean => ffmpegSupportedAudioCodecs.has(codec);

const displayNamesByCodec: { [codec: string]: string } = {
    eac3: 'E-AC-3',
    ac3: 'AC-3',
    dts: 'DTS',
    truehd: 'Dolby TrueHD',
    mlp: 'MLP',
    wavpack: 'WavPack',
    pcm_bluray: 'Blu-ray LPCM',
    aac_latm: 'AAC-LATM',
};

const isoBmffCodecs: { [format: string]: string } = {
    'ec-3': 'eac3',
    'ac-3': 'ac3',
    sac3: 'ac3',
    dtsc: 'dts',
    dtse: 'dts',
    dtsh: 'dts',
    dtsl: 'dts',
    'DTS ': 'dts',
    mlpa: 'truehd',
    mp4a: 'aac',
    Opus: 'opus',
    vorbis: 'vorbis',
    fLaC: 'flac',
    '.mp3': 'mp3',
    alac: 'alac',
    wvpk: 'wavpack',
    sowt: 'pcm',
    twos: 'pcm',
    lpcm: 'pcm',
    in24: 'pcm',
    in32: 'pcm',
    fl32: 'pcm',
    fl64: 'pcm',
    'raw ': 'pcm',
    alaw: 'pcm',
    ulaw: 'pcm',
};

const matroskaCodecPrefixes: { prefix: string; codec: string }[] = [
    { prefix: 'A_EAC3', codec: 'eac3' },
    { prefix: 'A_AC3', codec: 'ac3' },
    { prefix: 'A_DTS', codec: 'dts' },
    { prefix: 'A_TRUEHD', codec: 'truehd' },
    { prefix: 'A_MLP', codec: 'mlp' },
    { prefix: 'A_AAC', codec: 'aac' },
    { prefix: 'A_OPUS', codec: 'opus' },
    { prefix: 'A_VORBIS', codec: 'vorbis' },
    { prefix: 'A_FLAC', codec: 'flac' },
    { prefix: 'A_ALAC', codec: 'alac' },
    { prefix: 'A_WAVPACK4', codec: 'wavpack' },
    { prefix: 'A_TTA1', codec: 'tta' },
    { prefix: 'A_MPEG/L3', codec: 'mp3' },
    { prefix: 'A_MPEG/L2', codec: 'mp2' },
    { prefix: 'A_MPEG/L1', codec: 'mp1' },
    { prefix: 'A_PCM', codec: 'pcm' },
];

const codecFromMatroskaCodecId = (codecId: string) => {
    const normalized = codecId.toUpperCase();
    return matroskaCodecPrefixes.find(({ prefix }) => normalized.startsWith(prefix))?.codec ?? codecId.toLowerCase();
};

const codecFromIsoBmffFormat = (format: string) => isoBmffCodecs[format] ?? format.trim().toLowerCase();

interface ProbedContainer {
    /** MIME type used to ask the browser whether it can play this container at all. */
    readonly mimeType: string;
    readonly audioOnly?: boolean;
    readonly audioTracks: readonly ProbedAudioTrack[];
}

/** Recognizes the container signature and normalizes its format-specific audio codec IDs. */
const probeContainer = async (blob: Blob): Promise<ProbedContainer | undefined> => {
    const reader = new ByteReader(blob);
    const format = await sniffContainer(reader);
    if (format === 'matroska') {
        const tracks = await matroskaAudioTracks(reader);
        return (
            tracks && {
                mimeType: 'video/x-matroska',
                audioTracks: tracks.map((track, trackIndex) => ({
                    trackIndex,
                    codec: codecFromMatroskaCodecId(track.codecId),
                    isDefault: track.isDefault,
                    language: track.language,
                    title: track.title,
                })),
            }
        );
    }

    if (format === 'iso-bmff') {
        const tracks = await isoBmffAudioTracks(reader);
        return (
            tracks && {
                mimeType: 'video/mp4',
                audioTracks: tracks.map((track, trackIndex) => {
                    if (!track.format) throw new Error('Missing MP4 audio sample entry');
                    return {
                        trackIndex,
                        codec: codecFromIsoBmffFormat(track.format),
                        language: track.language,
                        title: track.title,
                    };
                }),
            }
        );
    }

    const headeredAudio = await probeHeaderedAudioContainer(reader);
    if (headeredAudio) {
        return {
            mimeType: headeredAudio.mimeType,
            audioOnly: true,
            audioTracks: [{ trackIndex: 0, codec: headeredAudio.codec }],
        };
    }

    const mpegTs = await probeMpegTs(blob);
    if (mpegTs) {
        return {
            mimeType: 'video/mp2t',
            audioTracks: mpegTs.audioTracks.map((track, trackIndex) => ({
                trackIndex,
                codec: track.codec,
                language: track.language,
            })),
        };
    }

    const rawAudio = await probeRawAudioStream(reader);
    if (rawAudio) {
        return {
            mimeType: rawAudio.mimeType,
            audioOnly: true,
            audioTracks: [{ trackIndex: 0, codec: rawAudio.codec }],
        };
    }
};

// Picker discovery and playback can start at the same time. Share the pending read as well as its result.
const probeAudioContainer = memoizeProbeByBlob(probeContainer);

/** Discover audio choices without loading FFmpeg or guessing the browser's selected track. */
export const probeAudioTracks = async (blob: Blob, signal: AbortSignal): Promise<readonly ProbedAudioTrack[]> =>
    (await probeAudioContainer(blob, signal))?.audioTracks ?? [];

/**
 * @returns whether the browser is able to decode the given codec. Universally supported codecs
 * absent from the capability maps are left alone.
 */
const browserCanDecodeAudioCodec = (codec: string) => {
    if (alwaysUnsupportedCodecs.has(codec)) return false;
    const mimeType = mimeTypesByCodec[codec];
    return !mimeType || browserCanPlayType(mimeType);
};

/**
 * Return the default audio track the browser can decode natively, falling back to the container default
 * when none match. Matches browser track fallback on mixed playable/unplayable files.
 */
export const defaultPlayableAudioTrack = (tracks: readonly ProbedAudioTrack[]): ProbedAudioTrack | undefined => {
    const playable = tracks.filter((track) => browserCanDecodeAudioCodec(track.codec));
    return defaultAudioTrack(playable) ?? defaultAudioTrack(tracks);
};

/** Human-readable names for conversion notices, with an uppercase fallback for other codecs. */
export const audioCodecDisplayName = (codec: string) => displayNamesByCodec[codec] ?? codec.toUpperCase();

/**
 * Decides whether a file needs its audio transcoded to be heard at all.
 *
 * A file is only a problem when the browser can decode none of its audio tracks: given a mix of
 * playable and unplayable tracks a browser falls back to one it can decode, so transcoding would
 * be pointless.
 *
 * @returns the track to transcode, or undefined when the file plays fine, has no audio, or is in a
 * container that could not be parsed.
 */
export const audioTrackRequiringTranscode = async (
    blob: Blob,
    signal: AbortSignal
): Promise<AudioTranscodeTarget | undefined> => {
    const startedAt = performance.now();
    asbTrace('media/probe', 'Probing source audio', { inputBytes: blob.size, inputType: blob.type });
    let container: ProbedContainer | undefined;

    try {
        container = await probeAudioContainer(blob, signal);
    } catch (e) {
        if (signal.aborted) throw e;
        asbWarn('media/probe', 'Failed to probe audio codecs:', e);
        return;
    }

    if (!container || !container.audioTracks.length) {
        asbTrace('media/probe', 'Skipping audio conversion', {
            reason: !container ? 'unrecognized-container' : 'no-audio-tracks',
            inputBytes: blob.size,
        });
        return;
    }

    asbTrace('media/probe', 'Detected audio codecs', {
        container: container.mimeType,
        codecs: container.audioTracks.map((track) => track.codec),
        inputBytes: blob.size,
        elapsedMs: performance.now() - startedAt,
    });

    // Safari reports canPlayType('video/mp2t') for HLS playlists, not raw TS/M2TS blobs. MPEG-TS audio is always
    // driven externally alongside fMP4 video remuxing rather than standalone audio-only conversion.
    if (container.mimeType === 'video/mp2t') {
        asbTrace('media/probe', 'Skipping audio conversion: container is not played natively', {
            container: container.mimeType,
        });
        return;
    }

    if (!browserCanPlayType(container.mimeType)) {
        if (!container.audioOnly) {
            asbTrace('media/probe', 'Skipping audio conversion: container is not played natively', {
                container: container.mimeType,
            });
            return;
        }
        const selected = defaultAudioTrack(container.audioTracks);
        if (!selected || !isFfmpegAudioCodecSupported(selected.codec)) return;
        asbTrace('media/probe', 'Audio conversion required for unsupported audio-only container', {
            container: container.mimeType,
            trackIndex: selected.trackIndex,
            codec: selected.codec,
        });
        return { trackIndex: selected.trackIndex, codec: selected.codec, replacesMediaSource: true };
    }

    if (container.audioTracks.some((track) => browserCanDecodeAudioCodec(track.codec))) {
        asbTrace('media/probe', 'Skipping audio conversion: browser can decode an existing audio track');
        return;
    }

    const selected = defaultAudioTrack(container.audioTracks);
    if (!selected) return;
    asbTrace('media/probe', 'Audio conversion required', { trackIndex: selected.trackIndex, codec: selected.codec });
    return { trackIndex: selected.trackIndex, codec: selected.codec };
};
