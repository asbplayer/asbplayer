import { readEbmlElement } from '@project/common/media-probe/ebml';
import type { EbmlElement } from '@project/common/media-probe/ebml';
import type ByteReader from '@project/common/media-probe/byte-reader';

const idSegment = 0x18538067;
const idSeekHead = 0x114d9b74;
const idSeek = 0x4dbb;
const idSeekId = 0x53ab;
const idSeekPosition = 0x53ac;
const idTracks = 0x1654ae6b;
const idTrackEntry = 0xae;
const idTrackType = 0x83;
const idFlagDefault = 0x88;
const idCodecId = 0x86;
const idCodecPrivate = 0x63a2;
const idLanguage = 0x22b59c;
const idLanguageIetf = 0x22b59d;
const idName = 0x536e;

const trackTypeVideo = 1;
const trackTypeAudio = 2;
const trackTypeSubtitle = 17;
const trackTypeMetadata = 33;
const videoCodecPrefix = 'V';
const audioCodecPrefix = 'A';
const maxCodecPrivateBytes = 64 * 1024;
const webVttCodecs = ['D_WEBVTT/SUBTITLES', 'D_WEBVTT/CAPTIONS', 'D_WEBVTT/DESCRIPTIONS', 'D_WEBVTT/METADATA'];

/** Match the codec ID prefixes used by the FFmpeg Matroska demuxer. */
export const isMatroskaWebVttCodec = (codecId: string) => webVttCodecs.some((codec) => codecId.startsWith(codec));

interface MatroskaTrack {
    codecId: string;
    codecPrivate?: Uint8Array;
    isDefault: boolean;
    language?: string;
    title?: string;
}

const children = async (reader: ByteReader, parent: EbmlElement, { allowTruncated = false } = {}) => {
    const elements: EbmlElement[] = [];
    let offset = parent.dataOffset;
    while (offset < parent.end) {
        const element = await readEbmlElement(reader, offset, parent.end);
        if (!element) {
            if (allowTruncated) break;
            throw new Error('Invalid Matroska track metadata');
        }
        elements.push(element);
        offset = element.end;
    }
    return elements;
};

const readTrack = async (
    reader: ByteReader,
    entry: EbmlElement,
    kind: 'video' | 'audio' | 'subtitle'
): Promise<MatroskaTrack | undefined> => {
    const fields = await children(reader, entry);
    const typeField = fields.find(({ id }) => id === idTrackType);
    const type = typeField && (await reader.unsignedInt(typeField.dataOffset, typeField.dataSize));
    if (kind === 'video') {
        if (type !== trackTypeVideo) return;
    } else if (kind === 'audio') {
        if (type !== trackTypeAudio) return;
    } else {
        if (type === undefined) throw new Error('Incomplete Matroska track metadata');
        if (type !== trackTypeSubtitle && type !== trackTypeMetadata) return;
    }
    const codecField = fields.find(({ id }) => id === idCodecId);
    const codecId = codecField && (await reader.utf8(codecField.dataOffset, codecField.dataSize));
    if (kind === 'video') {
        if (!codecId?.startsWith(videoCodecPrefix)) return;
    } else if (kind === 'audio') {
        if (!codecId?.startsWith(audioCodecPrefix)) return;
    } else {
        if (!codecId) throw new Error('Incomplete Matroska track metadata');
        // FFmpeg skips subtitle entries whose codec ID does not start with S or D (e.g. B_VOBBTN),
        // and treats recognized WebVTT metadata tracks as subtitle streams.
        if (type === trackTypeSubtitle && !codecId.startsWith('S') && !codecId.startsWith('D')) return;
        if (type === trackTypeMetadata && !isMatroskaWebVttCodec(codecId)) return;
    }

    let isDefault = true; // Matroska's default when FlagDefault is absent.
    let language: string | undefined = kind === 'video' ? undefined : 'eng'; // Matroska's default when Language is absent.
    let languageIetf: string | undefined;
    let title: string | undefined;
    let codecPrivate: Uint8Array | undefined;
    for (const child of fields) {
        switch (child.id) {
            case idFlagDefault:
                isDefault = (await reader.unsignedInt(child.dataOffset, child.dataSize)) !== 0;
                break;
            case idLanguage:
                if (kind !== 'video') language = await reader.utf8(child.dataOffset, child.dataSize);
                break;
            case idLanguageIetf:
                if (kind !== 'video') languageIetf = await reader.utf8(child.dataOffset, child.dataSize);
                break;
            case idName:
                if (kind !== 'video') title = await reader.utf8(child.dataOffset, child.dataSize);
                break;
            case idCodecPrivate:
                if (kind === 'video' && child.dataSize > 0 && child.dataSize <= maxCodecPrivateBytes) {
                    codecPrivate = await reader.bytes(child.dataOffset, child.dataSize);
                }
                break;
        }
    }
    const tag = languageIetf || language;
    return {
        codecId,
        codecPrivate,
        isDefault,
        language: tag && tag !== 'und' ? tag : undefined,
        title: title || undefined,
    };
};

const indexedTracks = async (reader: ByteReader, seekHead: EbmlElement, segment: EbmlElement) => {
    for (const seek of await children(reader, seekHead, { allowTruncated: true })) {
        if (seek.id !== idSeek) continue;
        const fields = await children(reader, seek, { allowTruncated: true });
        const id = fields.find(({ id }) => id === idSeekId);
        const position = fields.find(({ id }) => id === idSeekPosition);
        if (!id || !position || (await reader.unsignedInt(id.dataOffset, id.dataSize)) !== idTracks) continue;
        const relativeOffset = await reader.unsignedInt(position.dataOffset, position.dataSize);
        if (
            relativeOffset === undefined ||
            !Number.isSafeInteger(relativeOffset) ||
            relativeOffset >= segment.dataSize
        ) {
            continue;
        }
        const target = await readEbmlElement(reader, segment.dataOffset + relativeOffset, segment.end);
        if (target?.id === idTracks) return target;
    }
};

const trackEntries = async (reader: ByteReader): Promise<EbmlElement[] | undefined> => {
    let offset = 0;
    let segment: EbmlElement | undefined;
    while (offset < (segment?.end ?? reader.size)) {
        const element = segment
            ? await readEbmlElement(reader, offset, segment.end)
            : await readEbmlElement(reader, offset, reader.size, { truncateElementId: idSegment });
        if (!element) return;
        if (element.id === idTracks) return (await children(reader, element)).filter(({ id }) => id === idTrackEntry);
        if (element.id === idSegment && !segment) {
            segment = element;
            offset = element.dataOffset;
            continue;
        }
        if (element.id === idSeekHead && segment) {
            const tracks = await indexedTracks(reader, element, segment);
            if (tracks) return (await children(reader, tracks)).filter(({ id }) => id === idTrackEntry);
        }
        offset = element.end;
    }
};

const readTracks = async (
    reader: ByteReader,
    kind: 'video' | 'audio' | 'subtitle'
): Promise<MatroskaTrack[] | undefined> => {
    const entries = await trackEntries(reader);
    if (!entries) return;
    const tracks: MatroskaTrack[] = [];
    for (const entry of entries) {
        const track = await readTrack(reader, entry, kind);
        if (track) tracks.push(track);
    }
    return tracks;
};

/** Video track entries in demuxer order. */
export const matroskaVideoTracks = (reader: ByteReader) => readTracks(reader, 'video');

/** Subtitle track entries in demuxer order. */
export const matroskaSubtitleTracks = (reader: ByteReader) => readTracks(reader, 'subtitle');

/** Audio track entries in demuxer order. */
export const matroskaAudioTracks = (reader: ByteReader) => readTracks(reader, 'audio');
