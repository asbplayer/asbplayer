import ByteReader from '@project/common/media-probe/byte-reader';
import {
    isoBmffAudioTracks,
    isoBmffBoxTypeOffset,
    isoBmffBoxTypeBytes,
    isoBmffTopLevelBoxTypes,
} from '@project/common/media-probe/iso-bmff';
import { matroskaAudioTracks } from '@project/common/media-probe/matroska';
import { ebmlHeaderId, ebmlHeaderIdBytes } from '@project/common/media-probe/ebml';
import { asbTrace, asbWarn } from '@project/common/util/log';

export interface ProbedAudioTrack {
    /** Position among the audio tracks, matching ffmpeg's `0:a:<index>` stream specifier. */
    readonly trackIndex: number;
    readonly codec: string;
    readonly isDefault?: boolean;
    readonly language?: string;
    readonly title?: string;
}

/** Return the audio track marked default, or the first track when none is explicitly marked default. */
export const defaultAudioTrack = (tracks: readonly ProbedAudioTrack[]): ProbedAudioTrack | undefined =>
    tracks.find((track) => track.isDefault) ?? tracks[0];

const containerProbeBytes = 12;

/**
 * Codecs that no browser is guaranteed to decode, mapped to the MIME type used to ask the browser
 * whether it can. MP4 sample-entry MIME strings are capability hints, not the source file MIME
 * type or a guarantee that an individual file will play. Source container support is checked
 * separately. Anything absent from this map is left alone.
 */
const mimeTypesByCodec: { [codec: string]: string } = {
    eac3: 'audio/mp4; codecs="ec-3"',
    ac3: 'audio/mp4; codecs="ac-3"',
    dts: 'audio/mp4; codecs="dtsc"',
    truehd: 'audio/mp4; codecs="mlpa"',
    mlp: 'audio/mp4; codecs="mlpa"',
};

const displayNamesByCodec: { [codec: string]: string } = {
    eac3: 'E-AC-3',
    ac3: 'AC-3',
    dts: 'DTS',
    truehd: 'Dolby TrueHD',
    mlp: 'MLP',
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
    sowt: 'pcm',
    twos: 'pcm',
    lpcm: 'pcm',
    in24: 'pcm',
    in32: 'pcm',
    fl32: 'pcm',
    fl64: 'pcm',
    'raw ': 'pcm',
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
    { prefix: 'A_MPEG/L3', codec: 'mp3' },
    { prefix: 'A_MPEG/L2', codec: 'mp2' },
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
    readonly audioTracks: readonly ProbedAudioTrack[];
}

/** Recognizes the container signature and normalizes its format-specific audio codec IDs. */
const probeContainer = async (reader: ByteReader): Promise<ProbedContainer | undefined> => {
    const leadingBytes = await reader.bytes(0, containerProbeBytes);

    if (leadingBytes === undefined) {
        return;
    }

    if ((await reader.unsignedInt(0, ebmlHeaderIdBytes)) === ebmlHeaderId) {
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

    if (isoBmffTopLevelBoxTypes.includes((await reader.ascii(isoBmffBoxTypeOffset, isoBmffBoxTypeBytes)) ?? '')) {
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

    return;
};

// Picker discovery and playback can start at the same time. Share the pending read as well as its result.
const audioMetadataByBlob = new WeakMap<Blob, Promise<ProbedContainer | undefined>>();

const probeAudioContainer = async (blob: Blob, signal?: AbortSignal): Promise<ProbedContainer | undefined> => {
    if (signal?.aborted) throw signal.reason;
    let metadata = audioMetadataByBlob.get(blob);
    if (!metadata) {
        metadata = probeContainer(new ByteReader(blob)).catch((error) => {
            audioMetadataByBlob.delete(blob);
            throw error;
        });
        audioMetadataByBlob.set(blob, metadata);
    }
    if (!signal) return metadata;

    // Cancelling one caller's wait must leave the shared read available to other callers.
    return new Promise((resolve, reject) => {
        const onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
        void metadata.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
};

/** Discover audio choices without loading FFmpeg or guessing the browser's selected track. */
export const probeAudioTracks = async (blob: Blob, signal: AbortSignal): Promise<readonly ProbedAudioTrack[]> =>
    (await probeAudioContainer(blob, signal))?.audioTracks ?? [];

// A video element, since this is asked about video containers as well as audio codecs.
let probeElement: HTMLVideoElement | undefined;

const canPlayType = (mimeType: string) => {
    if (typeof document === 'undefined') return false;
    probeElement = probeElement ?? document.createElement('video');
    const result = probeElement.canPlayType(mimeType);
    asbTrace('media/probe', 'Browser media capability check', { mimeType, result });
    return result !== '';
};

/**
 * @returns whether the browser is able to decode the given codec. Codecs outside the set of
 * patent-encumbered formats that browsers commonly omit are always reported as decodable.
 */
const browserCanDecodeAudioCodec = (codec: string) => {
    const mimeType = mimeTypesByCodec[codec];
    return !mimeType || canPlayType(mimeType);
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
): Promise<ProbedAudioTrack | undefined> => {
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

    if (!canPlayType(container.mimeType)) {
        asbTrace('media/probe', 'Skipping audio conversion: browser cannot play the video container', {
            container: container.mimeType,
        });
        return;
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
