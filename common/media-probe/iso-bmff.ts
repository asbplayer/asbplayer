import type ByteReader from '@project/common/media-probe/byte-reader';

const boxSizeBytes = 4;
export const isoBmffBoxTypeOffset = boxSizeBytes;
export const isoBmffBoxTypeBytes = 4;
export const isoBmffTopLevelBoxTypes: readonly string[] = ['ftyp', 'styp', 'moov', 'free', 'skip', 'wide', 'mdat'];
const boxHeaderBytes = boxSizeBytes + isoBmffBoxTypeBytes;
const extendedSizeBytes = 8;
const extendedSizeMarker = 1;
const extendsToParentEndMarker = 0;
const fullBoxVersionAndFlagsBytes = 4;
const handlerPredefinedBytes = 4;
const sampleEntryCountBytes = 4;

const versionBytes = 1;
const trackIdBytes = 4;
const trackIdOffsetVersion0 = 12;
const trackIdOffsetVersion1 = 20;
const mediaLanguageOffsetVersion0 = 20;
const mediaLanguageOffsetVersion1 = 32;
const mediaLanguageBytes = 2;
const languageBitsPerCharacter = 5;
const languageCharacterMask = (1 << languageBitsPerCharacter) - 1;
const languageCharacterCodeOffset = 96; // Packed language letters use 1 for 'a'.
const languageAlphabetSize = 26;
const minimumPackedLanguage = 0x400;
const packedLanguageLimit = 0x8000;
const handlerReservedBytes = 12;
const handlerTypeEndOffset = fullBoxVersionAndFlagsBytes + handlerPredefinedBytes + isoBmffBoxTypeBytes;
const handlerNameOffset = handlerTypeEndOffset + handlerReservedBytes;
const subtitleHandlers = new Set(['text', 'sbtl', 'subt', 'subp', 'clcp']);

// Sample entry payload header sizes, excluding the 8-byte box header.
const audioSampleEntryHeaderBytes = 28;
const visualSampleEntryHeaderBytes = 78;
const genericSampleEntryHeaderBytes = 8;
const maxCodecConfigBytes = 64 * 1024;
// AudioSampleEntry QuickTime version fields.
const soundVersionOffset = 8;
const soundVersionBytes = 2;
const soundVersionExtensionBytes = [0, 16, 36]; // ISO version 0, then QuickTime versions 1 and 2.

// MPEG-4 descriptors have a tag followed by one to four seven-bit length bytes.
const descriptorMinimumHeaderBytes = 2;
const descriptorMaxLengthBytes = 4;
const descriptorLengthRadix = 128;
const descriptorLengthValueMask = 0x7f;
const descriptorLengthContinuationFlag = 0x80;
const esDescriptorTag = 3;
const decoderConfigDescriptorTag = 4;

const esIdBytes = 2;
const esFlagsBytes = 1;
const esHeaderBytes = esIdBytes + esFlagsBytes;
const esStreamDependenceFlag = 0x80;
const esUrlFlag = 0x40;
const esOcrStreamFlag = 0x20;
const esUrlLengthBytes = 1;
// Object type (1), stream type (1), buffer size (3), and maximum/average bitrates (4 each).
const decoderConfigHeaderBytes = 13;
const objectTypeMpeg2Audio = 0x69;
const objectTypeMpeg1Audio = 0x6b;
const objectTypeAc3 = 0xa5;
const objectTypeEac3 = 0xa6;
const objectTypeDts = 0xa9;
const objectTypeOpus = 0xad;
const objectTypeVorbis = 0xdd;
const objectTypeDvdSubtitle = 0xe0;
const audioFormatsByObjectType: Record<number, string> = {
    [objectTypeMpeg2Audio]: '.mp3',
    [objectTypeMpeg1Audio]: '.mp3',
    [objectTypeAc3]: 'ac-3',
    [objectTypeEac3]: 'ec-3',
    [objectTypeDts]: 'dtsc',
    [objectTypeOpus]: 'Opus',
    [objectTypeVorbis]: 'vorbis',
};
const genericHandlerNames = new Set([
    'SoundHandler',
    'SubtitleHandler',
    'VideoHandler',
    'GPAC ISO Audio Handler',
    'GPAC ISO Subtitle Handler',
]);

interface Box {
    type: string;
    dataOffset: number;
    end: number;
}

const readBox = async (reader: ByteReader, offset: number, limit: number): Promise<Box | undefined> => {
    const size = await reader.unsignedInt(offset, boxSizeBytes);
    const type = await reader.ascii(offset + isoBmffBoxTypeOffset, isoBmffBoxTypeBytes);
    if (size === undefined || type === undefined) return;

    let dataOffset = offset + boxHeaderBytes;
    let end: number;
    if (size === extendedSizeMarker) {
        const largeSize = await reader.unsignedInt(dataOffset, extendedSizeBytes);
        if (largeSize === undefined || largeSize < boxHeaderBytes + extendedSizeBytes) return;
        dataOffset += extendedSizeBytes;
        end = offset + largeSize;
    } else if (size === extendsToParentEndMarker) {
        end = limit; // A zero size means the box runs to the end of the enclosing box.
    } else if (size < boxHeaderBytes) {
        return;
    } else {
        end = offset + size;
    }
    if (!Number.isSafeInteger(end) || dataOffset > end || end > limit) return;

    return { type, dataOffset, end };
};

/**
 * Walks the boxes between offset and limit, handing each to the visitor. The visitor returning a
 * value stops the walk.
 */
const forEachBox = async <T>(
    reader: ByteReader,
    offset: number,
    limit: number,
    visit: (box: Box) => Promise<T | undefined>
): Promise<T | undefined> => {
    while (limit - offset >= boxHeaderBytes) {
        const box = await readBox(reader, offset, limit);
        if (!box) throw new Error('Invalid MP4 metadata');
        const result = await visit(box);
        if (result !== undefined) return result;
        offset = box.end;
    }
};

const findBox = (reader: ByteReader, type: string, offset: number, limit: number) =>
    forEachBox(reader, offset, limit, async (box) => (box.type === type ? box : undefined));

const readDescriptor = async (reader: ByteReader, offset: number, limit: number) => {
    if (offset + descriptorMinimumHeaderBytes > limit) return;
    const tag = (await reader.unsignedInt(offset++, 1))!;
    let size = 0;
    for (let index = 0; index < descriptorMaxLengthBytes && offset < limit; ++index) {
        const byte = (await reader.unsignedInt(offset++, 1))!;
        size = size * descriptorLengthRadix + (byte & descriptorLengthValueMask);
        if ((byte & descriptorLengthContinuationFlag) === 0) {
            const end = offset + size;
            return end <= limit ? { tag, dataOffset: offset, end } : undefined;
        }
    }
};

/** Read the MPEG-4 object type shared by generic audio and subtitle sample entries. */
const mpeg4ObjectType = async (reader: ByteReader, children: number, limit: number) => {
    let esds = await findBox(reader, 'esds', children, limit);
    if (!esds) {
        const wave = await findBox(reader, 'wave', children, limit);
        if (wave) esds = await findBox(reader, 'esds', wave.dataOffset, wave.end);
    }
    if (!esds) return;
    const es = await readDescriptor(reader, esds.dataOffset + fullBoxVersionAndFlagsBytes, esds.end);
    if (es?.tag !== esDescriptorTag || es.dataOffset + esHeaderBytes > es.end) return;
    const flags = (await reader.unsignedInt(es.dataOffset + esIdBytes, esFlagsBytes))!;
    let offset = es.dataOffset + esHeaderBytes;
    if (flags & esStreamDependenceFlag) offset += esIdBytes; // dependsOn_ES_ID
    if (flags & esUrlFlag) {
        if (offset >= es.end) return;
        offset += esUrlLengthBytes + (await reader.unsignedInt(offset, esUrlLengthBytes))!; // URLlength and URLstring
    }
    if (flags & esOcrStreamFlag) offset += esIdBytes; // OCR_ES_Id
    const decoder = await readDescriptor(reader, offset, es.end);
    if (decoder?.tag !== decoderConfigDescriptorTag || decoder.end - decoder.dataOffset < decoderConfigHeaderBytes) {
        return;
    }
    return reader.unsignedInt(decoder.dataOffset, 1);
};

/** mp4a is a generic MPEG-4 audio entry. Its descriptor can identify DTS or Dolby audio. */
const mp4aFormat = async (reader: ByteReader, entry: Box, stsdVersion: number) => {
    if (entry.dataOffset + audioSampleEntryHeaderBytes > entry.end) return;
    const version = (await reader.unsignedInt(entry.dataOffset + soundVersionOffset, soundVersionBytes))!;
    // ISO BMFF AudioSampleEntryV1 (stsd version 1, entry_version 1) omits QuickTime's 16-byte extension.
    const extensionBytes = stsdVersion === 1 && version === 1 ? 0 : soundVersionExtensionBytes[version];
    if (extensionBytes === undefined) return;
    const objectType = await mpeg4ObjectType(
        reader,
        entry.dataOffset + audioSampleEntryHeaderBytes + extensionBytes,
        entry.end
    );
    return objectType === undefined ? undefined : audioFormatsByObjectType[objectType];
};

const readFirstSampleEntry = async (
    reader: ByteReader,
    mdia: Box
): Promise<{ stsdVersion: number; entry: Box } | undefined> => {
    const minf = await findBox(reader, 'minf', mdia.dataOffset, mdia.end);
    const stbl = minf && (await findBox(reader, 'stbl', minf.dataOffset, minf.end));
    const stsd = stbl && (await findBox(reader, 'stsd', stbl.dataOffset, stbl.end));
    if (!stsd) return;
    // FullBox version/flags, then entry_count, then the first sample entry.
    const firstEntryOffset = stsd.dataOffset + fullBoxVersionAndFlagsBytes + sampleEntryCountBytes;
    if (firstEntryOffset >= stsd.end) return;

    const stsdVersion = await reader.unsignedInt(stsd.dataOffset, versionBytes);
    const entry = await readBox(reader, firstEntryOffset, stsd.end);
    if (stsdVersion === undefined || !entry) return;
    return { stsdVersion, entry };
};

const sampleEntryFormat = async (reader: ByteReader, mdia: Box) => {
    const sample = await readFirstSampleEntry(reader, mdia);
    if (!sample) return;
    const { stsdVersion, entry } = sample;
    if (entry.type === 'mp4s' && entry.dataOffset + genericSampleEntryHeaderBytes <= entry.end) {
        const objectType = await mpeg4ObjectType(reader, entry.dataOffset + genericSampleEntryHeaderBytes, entry.end);
        if (objectType === objectTypeDvdSubtitle) return 'dvd_subtitle';
    }
    return entry.type === 'mp4a' ? ((await mp4aFormat(reader, entry, stsdVersion)) ?? entry.type) : entry.type;
};

interface IsoBmffTrackMetadata {
    format?: string;
    language?: string;
    title?: string;
}

type IsoBmffSubtitleTrack = IsoBmffTrackMetadata & { id?: number };

const readUserDataTitle = async (reader: ByteReader, track: Box): Promise<string | undefined> => {
    const udta = await findBox(reader, 'udta', track.dataOffset, track.end);
    const name = udta && (await findBox(reader, 'name', udta.dataOffset, udta.end));
    if (!name || name.end <= name.dataOffset) return;
    const decoded = await reader.utf8(name.dataOffset, name.end - name.dataOffset);
    const nul = decoded.indexOf('\0');
    return (nul === -1 ? decoded : decoded.slice(0, nul)) || undefined;
};

const readTrackMetadata = async (
    reader: ByteReader,
    track: Box,
    mdia: Box,
    hdlr: Box
): Promise<IsoBmffTrackMetadata> => {
    const mdhd = await findBox(reader, 'mdhd', mdia.dataOffset, mdia.end);
    let language: string | undefined;
    if (mdhd) {
        const version = await reader.unsignedInt(mdhd.dataOffset, versionBytes);
        if (version !== 0 && version !== 1) throw new Error('Unsupported MP4 media header');
        const languageOffset =
            mdhd.dataOffset + (version === 1 ? mediaLanguageOffsetVersion1 : mediaLanguageOffsetVersion0);
        if (languageOffset + mediaLanguageBytes > mdhd.end) throw new Error('Truncated MP4 language');
        const packed = await reader.unsignedInt(languageOffset, mediaLanguageBytes);
        if (packed && packed >= minimumPackedLanguage && packed < packedLanguageLimit) {
            const characters = [
                (packed >> (languageBitsPerCharacter * 2)) & languageCharacterMask,
                (packed >> languageBitsPerCharacter) & languageCharacterMask,
                packed & languageCharacterMask,
            ];
            if (characters.every((code) => code >= 1 && code <= languageAlphabetSize)) {
                const decoded = String.fromCharCode(...characters.map((code) => code + languageCharacterCodeOffset));
                if (decoded !== 'und') language = decoded;
            }
        }
    }
    let title = await readUserDataTitle(reader, track);
    if (!title) {
        const handlerName = await readHandlerName(reader, hdlr);
        if (handlerName && !genericHandlerNames.has(handlerName)) title = handlerName;
    }
    return { format: await sampleEntryFormat(reader, mdia), language, title };
};

/**
 * Walk track headers by box size, including a moov after a large media payload.
 * @returns whether a moov box was found.
 */
const forEachTrack = async (reader: ByteReader, visit: (track: Box) => Promise<void>): Promise<boolean> => {
    const moov = await findBox(reader, 'moov', 0, reader.size);
    if (!moov) return false;
    await forEachBox(reader, moov.dataOffset, moov.end, async (track) => {
        if (track.type === 'trak') await visit(track);
    });
    return true;
};

const readTrackMedia = async (reader: ByteReader, track: Box) => {
    const mdia = await findBox(reader, 'mdia', track.dataOffset, track.end);
    const hdlr = mdia && (await findBox(reader, 'hdlr', mdia.dataOffset, mdia.end));
    if (!mdia || !hdlr || hdlr.dataOffset + handlerTypeEndOffset > hdlr.end) return;
    const handler = await reader.ascii(
        hdlr.dataOffset + fullBoxVersionAndFlagsBytes + handlerPredefinedBytes,
        isoBmffBoxTypeBytes
    );
    if (handler) return { mdia, hdlr, handler };
};

/** Decode an ISO BMFF C-string or QuickTime length-prefixed Pascal string handler name. */
const readHandlerName = async (reader: ByteReader, hdlr: Box): Promise<string | undefined> => {
    const nameOffset = hdlr.dataOffset + handlerNameOffset;
    const length = hdlr.end - nameOffset;
    if (length <= 0) return;
    const firstByte = await reader.unsignedInt(nameOffset, 1);
    const lastByte = await reader.unsignedInt(hdlr.end - 1, 1);
    if (firstByte === length - 1 && lastByte !== 0) return (await reader.utf8(nameOffset + 1, firstByte)) || undefined;
    const decoded = await reader.utf8(nameOffset, length);
    const nul = decoded.indexOf('\0');
    return (nul === -1 ? decoded : decoded.slice(0, nul)) || undefined;
};

export const isoBmffSubtitleTracks = async (reader: ByteReader): Promise<IsoBmffSubtitleTrack[] | undefined> => {
    const candidates: { id: number | undefined; track: Box; mdia: Box; hdlr: Box }[] = [];
    const chapterIds = new Set<number>();
    const found = await forEachTrack(reader, async (track) => {
        const tref = await findBox(reader, 'tref', track.dataOffset, track.end);
        const chap = tref && (await findBox(reader, 'chap', tref.dataOffset, tref.end));
        if (chap) {
            if ((chap.end - chap.dataOffset) % trackIdBytes) throw new Error('Invalid MP4 chapter references');
            for (let offset = chap.dataOffset; offset < chap.end; offset += trackIdBytes) {
                const chapterId = await reader.unsignedInt(offset, trackIdBytes);
                if (chapterId === undefined) throw new Error('Truncated MP4 chapter reference');
                chapterIds.add(chapterId);
            }
        }
        const media = await readTrackMedia(reader, track);
        if (!media) throw new Error('Incomplete MP4 track metadata');
        if (!subtitleHandlers.has(media.handler)) return;
        const tkhd = await findBox(reader, 'tkhd', track.dataOffset, track.end);
        let id: number | undefined;
        if (tkhd) {
            const version = await reader.unsignedInt(tkhd.dataOffset, versionBytes);
            const idOffset = tkhd.dataOffset + (version === 1 ? trackIdOffsetVersion1 : trackIdOffsetVersion0);
            if ((version !== 0 && version !== 1) || idOffset + trackIdBytes > tkhd.end) {
                throw new Error('Invalid MP4 track header');
            }
            id = await reader.unsignedInt(idOffset, trackIdBytes);
        }
        candidates.push({ id, track, mdia: media.mdia, hdlr: media.hdlr });
    });
    if (!found) return;

    const tracks: IsoBmffSubtitleTrack[] = [];
    for (const { id, track, mdia, hdlr } of candidates) {
        if (id !== undefined && chapterIds.has(id)) continue; // Another track can identify a text track as chapters even if it comes later in the file
        tracks.push({ id, ...(await readTrackMetadata(reader, track, mdia, hdlr)) });
    }
    return tracks;
};

export const isoBmffAudioTracks = async (reader: ByteReader): Promise<IsoBmffTrackMetadata[] | undefined> => {
    const tracks: IsoBmffTrackMetadata[] = [];
    const found = await forEachTrack(reader, async (track) => {
        const media = await readTrackMedia(reader, track);
        if (media?.handler === 'soun') tracks.push(await readTrackMetadata(reader, track, media.mdia, media.hdlr));
    });
    if (found) return tracks;
};

interface IsoBmffVideoTrack {
    readonly format?: string;
    readonly hvcC?: Uint8Array;
}

const readVideoSampleEntry = async (reader: ByteReader, mdia: Box): Promise<IsoBmffVideoTrack> => {
    const sample = await readFirstSampleEntry(reader, mdia);
    if (!sample) return {};
    const { entry } = sample;

    let hvcC: Uint8Array | undefined;
    if (entry.type === 'hev1' && entry.dataOffset + visualSampleEntryHeaderBytes < entry.end) {
        const hvccBox = await findBox(reader, 'hvcC', entry.dataOffset + visualSampleEntryHeaderBytes, entry.end);
        const hvccLength = hvccBox ? hvccBox.end - hvccBox.dataOffset : 0;
        if (hvccBox && hvccLength > 0 && hvccLength <= maxCodecConfigBytes) {
            hvcC = await reader.bytes(hvccBox.dataOffset, hvccLength);
        }
    }

    return { format: entry.type, hvcC };
};

export const isoBmffVideoTracks = async (reader: ByteReader): Promise<IsoBmffVideoTrack[] | undefined> => {
    const tracks: IsoBmffVideoTrack[] = [];
    const found = await forEachTrack(reader, async (track) => {
        const media = await readTrackMedia(reader, track);
        if (media?.handler === 'vide') tracks.push(await readVideoSampleEntry(reader, media.mdia));
    });
    if (found) return tracks;
};
