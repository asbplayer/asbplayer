import { TextDecoder } from 'util';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
    audioCodecDisplayName,
    audioTrackRequiringTranscode,
    isFfmpegAudioCodecSupported,
    probeAudioTracks,
    resolveAudioTranscodeTrack,
} from '@project/common/media-probe/audio-codec-probe';
import {
    mkv,
    mkvTrack,
    element,
    utf8,
    box as metadataBox,
    mp4Track,
    mpegTs,
    crc32Mpeg2,
    tsIso639Descriptor,
    tsRegistrationDescriptor,
} from '@project/common/media-probe/test-media';
import ByteReader from '@project/common/media-probe/byte-reader';
import { matroskaAudioTracks } from '@project/common/media-probe/matroska';
import { isoBmffAudioTracks } from '@project/common/media-probe/iso-bmff';

// jsdom's Blob does not implement arrayBuffer().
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

const concat = (...parts: (Uint8Array | number[])[]) => {
    const arrays = parts.map((part) => (part instanceof Uint8Array ? part : new Uint8Array(part)));
    const result = new Uint8Array(arrays.reduce((sum, array) => sum + array.length, 0));
    let offset = 0;

    for (const array of arrays) {
        result.set(array, offset);
        offset += array.length;
    }

    return result;
};

const ascii = (text: string) => new Uint8Array([...text].map((character) => character.charCodeAt(0)));

const blobOf = (bytes: Uint8Array) => new Blob([bytes]);

// Matroska

const ebmlSize = (size: number) => {
    if (size < 0x7f) {
        return new Uint8Array([0x80 | size]);
    }

    if (size < 0x3fff) {
        return new Uint8Array([0x40 | (size >> 8), size & 0xff]);
    }

    return new Uint8Array([0x10 | ((size >> 24) & 0x0f), (size >> 16) & 0xff, (size >> 8) & 0xff, size & 0xff]);
};

const ebmlElement = (id: number[], data: Uint8Array) => concat(id, ebmlSize(data.length), data);

const trackEntry = (trackType: number, codecId: string, ...metadata: Uint8Array[]) =>
    ebmlElement(
        [0xae],
        concat(ebmlElement([0x83], new Uint8Array([trackType])), ebmlElement([0x86], ascii(codecId)), ...metadata)
    );

const matroskaFile = ({
    audioCodecIds,
    withVideoTrack = true,
    paddingElements = 1,
    subtitleTracks = [],
}: {
    audioCodecIds: string[];
    withVideoTrack?: boolean;
    paddingElements?: number;
    subtitleTracks?: Uint8Array[];
}) =>
    concat(
        ebmlElement([0x1a, 0x45, 0xdf, 0xa3], ascii('ebml')),
        ebmlElement(
            [0x18, 0x53, 0x80, 0x67],
            concat(
                // Void elements, so the walk has to skip padding to reach Tracks.
                ...Array.from({ length: paddingElements }, () => ebmlElement([0xec], new Uint8Array(32))),
                ebmlElement(
                    [0x16, 0x54, 0xae, 0x6b],
                    concat(
                        ...(withVideoTrack ? [trackEntry(1, 'V_MPEG4/ISO/AVC')] : []),
                        ...subtitleTracks,
                        ...audioCodecIds.map((codecId) => trackEntry(2, codecId))
                    )
                )
            )
        )
    );

// ISO base media file format

const box = (type: string, data: Uint8Array) => {
    const size = 8 + data.length;
    return concat([(size >>> 24) & 0xff, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff], ascii(type), data);
};

const trak = (handler: string, sampleEntry: Uint8Array, name = new Uint8Array()) =>
    box(
        'trak',
        box(
            'mdia',
            concat(
                box('hdlr', concat(new Uint8Array(8), ascii(handler), new Uint8Array(12), name)),
                box(
                    'minf',
                    box(
                        'stbl',
                        box(
                            'stsd',
                            concat(
                                new Uint8Array(4), // version and flags
                                new Uint8Array([0, 0, 0, 1]), // entry count
                                sampleEntry
                            )
                        )
                    )
                )
            )
        )
    );

const isoBmffFile = ({
    audioSampleFormats,
    withVideoTrack = true,
    moovAtEnd = false,
    paddingBoxes = 0,
}: {
    audioSampleFormats: string[];
    withVideoTrack?: boolean;
    moovAtEnd?: boolean;
    paddingBoxes?: number;
}) => {
    const moov = box(
        'moov',
        concat(
            ...(withVideoTrack ? [trak('vide', box('avc1', new Uint8Array(20)))] : []),
            ...audioSampleFormats.map((format) => trak('soun', box(format, new Uint8Array(28))))
        )
    );
    const ftyp = box('ftyp', ascii('isom'));
    const mdat = box('mdat', new Uint8Array(64));
    const padding = concat(...Array.from({ length: paddingBoxes }, () => box('free', new Uint8Array())));
    return moovAtEnd ? concat(ftyp, mdat, padding, moov) : concat(ftyp, padding, moov, mdat);
};

// FFmpeg writes padded MPEG-4 descriptor lengths, including for DTS in mp4a.
const descriptor = (tag: number, data: Uint8Array, padded = true) => {
    const length = [data.length & 0x7f];
    for (let remaining = data.length >>> 7; remaining > 0; remaining >>>= 7) {
        length.unshift(0x80 | (remaining & 0x7f));
    }
    while (padded && length.length < 4) length.unshift(0x80);
    return concat([tag, ...length], data);
};
const mp4aFile = (
    objectType: number,
    esFlags: number,
    {
        paddedDescriptors = true,
        soundVersion = 0,
        wave = false,
        url = 'url',
    }: { paddedDescriptors?: boolean; soundVersion?: number; wave?: boolean; url?: string } = {}
) => {
    const decoder = descriptor(4, concat([objectType, 0x15], new Uint8Array(11)), paddedDescriptors);
    const es = descriptor(
        3,
        concat(
            [0, 1, esFlags],
            ...(esFlags & 0x80 ? [new Uint8Array([0, 1])] : []),
            ...(esFlags & 0x40 ? [concat([url.length], ascii(url))] : []),
            ...(esFlags & 0x20 ? [new Uint8Array([0, 1])] : []),
            decoder,
            descriptor(6, new Uint8Array([2]), paddedDescriptors)
        ),
        paddedDescriptors
    );
    const header = new Uint8Array(soundVersion === 1 ? 44 : soundVersion === 2 ? 64 : 28);
    header.set([0, soundVersion], 8);
    const esds = box('esds', concat(new Uint8Array(4), es));
    const entry = box('mp4a', concat(header, wave ? box('wave', esds) : esds));
    return concat(box('ftyp', ascii('isom')), box('moov', trak('soun', entry)));
};

describe('audio container parsing', () => {
    it('reads Matroska audio tracks in order, ignoring the video track', async () => {
        for (const audioCodecIds of [[], ['A_EAC3'], ['A_AAC', 'A_EAC3', 'A_DTS']]) {
            const reader = new ByteReader(blobOf(matroskaFile({ audioCodecIds })));
            expect((await matroskaAudioTracks(reader))?.map((track) => track.codecId)).toEqual(audioCodecIds);
        }
    });

    it('reads MP4 audio sample formats with either a leading or trailing moov', async () => {
        for (const audioSampleFormats of [[], ['ec-3'], ['mp4a', 'ac-3', 'dtsc']]) {
            for (const moovAtEnd of [false, true]) {
                const reader = new ByteReader(blobOf(isoBmffFile({ audioSampleFormats, moovAtEnd })));
                expect((await isoBmffAudioTracks(reader))?.map((track) => track.format)).toEqual(audioSampleFormats);
            }
        }
    });

    it.each([
        { lengthBytes: 1, esFlags: 0, url: 'url' },
        { lengthBytes: 2, esFlags: 0xe0, url: 'u'.repeat(128) },
    ])('reads mp4a descriptors with compact $lengthBytes-byte lengths', async ({ esFlags, url }) => {
        const reader = new ByteReader(blobOf(mp4aFile(0xa9, esFlags, { paddedDescriptors: false, url })));
        expect((await isoBmffAudioTracks(reader))?.map((track) => track.format)).toEqual(['dtsc']);
    });

    it.each([
        { soundVersion: 0, wave: true },
        { soundVersion: 1, wave: false },
        { soundVersion: 1, wave: true },
        { soundVersion: 2, wave: false },
        { soundVersion: 2, wave: true },
    ])('reads QuickTime sound version $soundVersion with wave=$wave', async ({ soundVersion, wave }) => {
        const reader = new ByteReader(blobOf(mp4aFile(0xa9, 0, { soundVersion, wave })));
        expect((await isoBmffAudioTracks(reader))?.map((track) => track.format)).toEqual(['dtsc']);
    });

    it('leaves an unsupported QuickTime sound version unresolved', async () => {
        const reader = new ByteReader(blobOf(mp4aFile(0xa9, 0, { soundVersion: 3 })));
        expect((await isoBmffAudioTracks(reader))?.map((track) => track.format)).toEqual(['mp4a']);
    });

    it('reads ISO BMFF AudioSampleEntryV1 without skipping QuickTime extension bytes', async () => {
        const decoder = descriptor(4, concat([0xa9, 0x15], new Uint8Array(11)));
        const es = descriptor(3, concat([0, 1, 0], decoder, descriptor(6, new Uint8Array([2]))));
        const header = new Uint8Array(28);
        header.set([0, 1], 8); // entry_version = 1, 0 extension bytes when stsd version = 1
        const entry = box('mp4a', concat(header, box('esds', concat(new Uint8Array(4), es))));
        const stsd = box('stsd', concat([1, 0, 0, 0], [0, 0, 0, 1], entry));
        const media = concat(
            box('ftyp', ascii('isom')),
            box(
                'moov',
                box(
                    'trak',
                    box(
                        'mdia',
                        concat(
                            box('hdlr', concat(new Uint8Array(8), ascii('soun'), new Uint8Array(12))),
                            box('minf', box('stbl', stsd))
                        )
                    )
                )
            )
        );
        const reader = new ByteReader(blobOf(media));
        expect((await isoBmffAudioTracks(reader))?.map((track) => track.format)).toEqual(['dtsc']);
    });
});

const signal = () => new AbortController().signal;

describe('audioTrackRequiringTranscode', () => {
    // Like Chrome: opens the containers, decodes nothing patent-encumbered.
    const playsContainersButNoDolby = (playableContainers = ['video/x-matroska', 'video/mp4']) =>
        vi
            .spyOn(HTMLMediaElement.prototype, 'canPlayType')
            .mockImplementation((type) => (playableContainers.includes(type) ? 'maybe' : ''));

    it.each([false, true])('shares one metadata read with picker discovery (picker cancelled: %s)', async (cancel) => {
        playsContainersButNoDolby();
        const media = blobOf(matroskaFile({ audioCodecIds: ['A_EAC3'] }));
        const read = vi.spyOn(media, 'slice');
        const controller = new AbortController();
        const discovery = probeAudioTracks(media, controller.signal);
        const playback = audioTrackRequiringTranscode(media, signal());

        if (cancel) {
            const reason = new Error('Picker closed');
            controller.abort(reason);
            await expect(discovery).rejects.toBe(reason);
        } else {
            await expect(discovery).resolves.toMatchObject([{ trackIndex: 0, codec: 'eac3' }]);
        }
        expect(await playback).toEqual({ trackIndex: 0, codec: 'eac3' });
        expect(await probeAudioTracks(media, signal())).toMatchObject([{ trackIndex: 0, codec: 'eac3' }]);
        expect(read).toHaveBeenCalledTimes(1);
    });

    it.each(['MP4', 'Matroska'] as const)(
        'detects Dolby audio despite an oversized subtitle title in %s',
        async (kind) => {
            playsContainersButNoDolby();
            const title = ascii('x'.repeat(66_000) + '\0');
            const file =
                kind === 'MP4'
                    ? concat(
                          box('ftyp', ascii('isom')),
                          box(
                              'moov',
                              concat(
                                  trak('vide', box('avc1', new Uint8Array(20))),
                                  trak('sbtl', box('tx3g', new Uint8Array()), title),
                                  trak('soun', box('ec-3', new Uint8Array(28)))
                              )
                          )
                      )
                    : matroskaFile({
                          audioCodecIds: ['A_EAC3'],
                          subtitleTracks: [trackEntry(17, 'S_TEXT/UTF8', ebmlElement([0x53, 0x6e], title))],
                      });
            expect(await audioTrackRequiringTranscode(blobOf(file), signal())).toEqual({
                trackIndex: 0,
                codec: 'eac3',
            });
        }
    );

    it.each(['A_AAC', 'A_OPUS'])(
        'leaves %s audio alone without requiring advertised codec support',
        async (codecId) => {
            playsContainersButNoDolby();
            expect(
                await audioTrackRequiringTranscode(blobOf(matroskaFile({ audioCodecIds: [codecId] })), signal())
            ).toBeUndefined();
        }
    );

    it.each(['maybe', 'probably'] as const)(
        'leaves Dolby audio alone when the browser reports %s support',
        async (support) => {
            vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((type) =>
                type === 'video/mp4' ? 'maybe' : type === 'audio/mp4; codecs="ec-3"' ? support : ''
            );
            expect(
                await audioTrackRequiringTranscode(blobOf(isoBmffFile({ audioSampleFormats: ['ec-3'] })), signal())
            ).toBeUndefined();
        }
    );

    it('detects Matroska audio after more than 4096 padding elements', async () => {
        playsContainersButNoDolby();
        const file = matroskaFile({ audioCodecIds: ['A_EAC3'], paddingElements: 4097 });
        expect(await audioTrackRequiringTranscode(blobOf(file), signal())).toEqual({ trackIndex: 0, codec: 'eac3' });
    });

    it('detects MP4 audio after more than 4096 padding boxes', async () => {
        playsContainersButNoDolby();
        const file = isoBmffFile({ audioSampleFormats: ['ec-3'], moovAtEnd: true, paddingBoxes: 4097 });
        expect(await audioTrackRequiringTranscode(blobOf(file), signal())).toEqual({ trackIndex: 0, codec: 'eac3' });
    });

    it.each([
        ['A_AC3/BSID9', 'ac3'],
        ['A_DTS/EXPRESS', 'dts'],
        ['A_TRUEHD', 'truehd'],
    ])('normalizes Matroska %s for eligibility', async (codecId, codec) => {
        playsContainersButNoDolby();
        expect(
            await audioTrackRequiringTranscode(blobOf(matroskaFile({ audioCodecIds: [codecId] })), signal())
        ).toEqual({
            trackIndex: 0,
            codec,
        });
    });

    it.each([
        ['ec-3', 'eac3'],
        ['ac-3', 'ac3'],
        ['dtsc', 'dts'],
    ])('normalizes MP4 %s for eligibility', async (format, codec) => {
        playsContainersButNoDolby();
        expect(
            await audioTrackRequiringTranscode(blobOf(isoBmffFile({ audioSampleFormats: [format] })), signal())
        ).toEqual({
            trackIndex: 0,
            codec,
        });
    });

    it.each([
        [0xa5, 'ac3'],
        [0xa6, 'eac3'],
        [0xa9, 'dts'],
    ])('identifies object type %i inside an MP4 mp4a entry', async (objectType, codec) => {
        playsContainersButNoDolby();
        expect(await audioTrackRequiringTranscode(blobOf(mp4aFile(objectType, 0)), signal())).toEqual({
            trackIndex: 0,
            codec,
            replacesMediaSource: true,
        });
    });

    it('reads a decoder descriptor after the optional ES fields', async () => {
        playsContainersButNoDolby();
        expect(await audioTrackRequiringTranscode(blobOf(mp4aFile(0xa9, 0xe0)), signal())).toEqual({
            trackIndex: 0,
            codec: 'dts',
            replacesMediaSource: true,
        });
    });

    it('leaves ordinary AAC mp4a entries alone', async () => {
        playsContainersButNoDolby();
        expect(await audioTrackRequiringTranscode(blobOf(mp4aFile(0x40, 0)), signal())).toBeUndefined();
    });

    it('does not identify a codec from a decoder descriptor outside its declared bounds', async () => {
        playsContainersButNoDolby();
        for (const length of [1, 0x7f, 0x80]) {
            const file = mp4aFile(0xa9, 0);
            const decoder = file.findIndex(
                (byte, index) => byte === 4 && file[index + 1] === 0x80 && file[index + 5] === 0xa9
            );
            expect(decoder).toBeGreaterThan(0);
            file[decoder + 4] = length;
            expect(await audioTrackRequiringTranscode(blobOf(file), signal())).toBeUndefined();
        }
    });

    it('picks the first track when the browser can decode none of them', async () => {
        playsContainersButNoDolby();
        const track = await audioTrackRequiringTranscode(
            blobOf(matroskaFile({ audioCodecIds: ['A_EAC3', 'A_DTS'] })),
            signal()
        );
        expect(track).toEqual({ trackIndex: 0, codec: 'eac3' });
    });

    it('prefers the Matroska default audio track when none are browser-decodable', async () => {
        playsContainersButNoDolby();
        const withDefaultSecond = mkv(
            mkvTrack(1, 'V_MPEG4/ISO/AVC'),
            mkvTrack(2, 'A_EAC3', element('88', new Uint8Array([0]))),
            mkvTrack(2, 'A_DTS', element('88', new Uint8Array([1])))
        );
        expect(await audioTrackRequiringTranscode(blobOf(withDefaultSecond), signal())).toEqual({
            trackIndex: 1,
            codec: 'dts',
        });

        const allNonDefault = mkv(
            mkvTrack(1, 'V_MPEG4/ISO/AVC'),
            mkvTrack(2, 'A_EAC3', element('88', new Uint8Array([0]))),
            mkvTrack(2, 'A_DTS', element('88', new Uint8Array([0])))
        );
        expect(await audioTrackRequiringTranscode(blobOf(allNonDefault), signal())).toEqual({
            trackIndex: 0,
            codec: 'eac3',
        });
    });

    // Browsers fall back to a track they can decode, so these files already play.
    it('leaves files alone when any track is playable', async () => {
        playsContainersButNoDolby();
        const track = await audioTrackRequiringTranscode(
            blobOf(matroskaFile({ audioCodecIds: ['A_EAC3', 'A_AAC'] })),
            signal()
        );
        expect(track).toBeUndefined();
    });

    // Converting would leave the user with sound and no picture - Firefox with mkv.
    it('leaves files alone when the browser cannot open the container', async () => {
        playsContainersButNoDolby(['video/mp4']);
        const track = await audioTrackRequiringTranscode(blobOf(matroskaFile({ audioCodecIds: ['A_EAC3'] })), signal());
        expect(track).toBeUndefined();
    });

    it('leaves files without audio alone', async () => {
        playsContainersButNoDolby();
        expect(
            await audioTrackRequiringTranscode(blobOf(matroskaFile({ audioCodecIds: [] })), signal())
        ).toBeUndefined();
    });

    it('leaves containers it cannot parse alone', async () => {
        playsContainersButNoDolby();
        expect(await audioTrackRequiringTranscode(blobOf(ascii('not a media file')), signal())).toBeUndefined();
    });

    it('skips standalone audio transcode for MPEG-TS even when canPlayType reports maybe for video/mp2t', async () => {
        playsContainersButNoDolby(['video/x-matroska', 'video/mp4', 'video/mp2t']);
        const tsWithAc3 = mpegTs({
            streams: [
                { streamType: 0x02, pid: 0x0101 },
                { streamType: 0x81, pid: 0x0102 },
            ],
        });
        expect(await audioTrackRequiringTranscode(blobOf(tsWithAc3), signal())).toBeUndefined();
    });

    it('transcodes ALAC and Vorbis only when the browser does not advertise native codec support', async () => {
        playsContainersButNoDolby();
        expect(
            await audioTrackRequiringTranscode(blobOf(matroskaFile({ audioCodecIds: ['A_ALAC'] })), signal())
        ).toEqual({
            trackIndex: 0,
            codec: 'alac',
        });
        expect(
            await audioTrackRequiringTranscode(blobOf(isoBmffFile({ audioSampleFormats: ['alac'] })), signal())
        ).toEqual({
            trackIndex: 0,
            codec: 'alac',
        });
        expect(
            await audioTrackRequiringTranscode(blobOf(matroskaFile({ audioCodecIds: ['A_VORBIS'] })), signal())
        ).toEqual({
            trackIndex: 0,
            codec: 'vorbis',
        });

        vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((type) =>
            type === 'video/x-matroska' ||
            type === 'video/mp4' ||
            type === 'audio/mp4; codecs="alac"' ||
            type === 'audio/webm; codecs="vorbis"'
                ? 'probably'
                : ''
        );
        expect(
            await audioTrackRequiringTranscode(blobOf(isoBmffFile({ audioSampleFormats: ['alac'] })), signal())
        ).toBeUndefined();
        expect(
            await audioTrackRequiringTranscode(blobOf(matroskaFile({ audioCodecIds: ['A_VORBIS'] })), signal())
        ).toBeUndefined();
    });

    it('transcodes always-unsupported codecs (WavPack and TTA) in MKV and MP4', async () => {
        playsContainersButNoDolby();
        expect(
            await audioTrackRequiringTranscode(blobOf(matroskaFile({ audioCodecIds: ['A_WAVPACK4'] })), signal())
        ).toEqual({
            trackIndex: 0,
            codec: 'wavpack',
        });
        expect(
            await audioTrackRequiringTranscode(blobOf(isoBmffFile({ audioSampleFormats: ['wvpk'] })), signal())
        ).toEqual({
            trackIndex: 0,
            codec: 'wavpack',
        });
        expect(
            await audioTrackRequiringTranscode(blobOf(matroskaFile({ audioCodecIds: ['A_TTA1'] })), signal())
        ).toEqual({
            trackIndex: 0,
            codec: 'tta',
        });
    });

    it('requests primary-source replacement for unplayable audio-only MP4, MKV, and MPEG-TS files', async () => {
        playsContainersButNoDolby();
        const alacM4a = blobOf(isoBmffFile({ audioSampleFormats: ['alac'], withVideoTrack: false }));
        expect(await audioTrackRequiringTranscode(alacM4a, signal())).toEqual({
            trackIndex: 0,
            codec: 'alac',
            replacesMediaSource: true,
        });

        const wavpackMka = blobOf(matroskaFile({ audioCodecIds: ['A_WAVPACK4', 'A_TTA1'], withVideoTrack: false }));
        expect(await audioTrackRequiringTranscode(wavpackMka, signal())).toEqual({
            trackIndex: 0,
            codec: 'wavpack',
            replacesMediaSource: true,
        });
        expect(await resolveAudioTranscodeTrack(wavpackMka, 1, signal())).toMatchObject({
            trackIndex: 1,
            codec: 'tta',
            replacesMediaSource: true,
        });

        // Audio-only MKV on Safari (cannot play video/x-matroska) replaces primary source even for AAC.
        playsContainersButNoDolby(['video/mp4']);
        const safariMka = blobOf(matroskaFile({ audioCodecIds: ['A_AAC', 'A_OPUS'], withVideoTrack: false }));
        expect(await audioTrackRequiringTranscode(safariMka, signal())).toEqual({
            trackIndex: 0,
            codec: 'aac',
            replacesMediaSource: true,
        });
        expect(await resolveAudioTranscodeTrack(safariMka, 1, signal())).toMatchObject({
            trackIndex: 1,
            codec: 'opus',
            replacesMediaSource: true,
        });

        // Audio-only MPEG-TS (DVB radio) replaces primary source on all browsers even when video/mp2t reports maybe.
        playsContainersButNoDolby(['video/x-matroska', 'video/mp4', 'video/mp2t']);
        const radioTs = blobOf(
            mpegTs({
                streams: [
                    { streamType: 0x04, pid: 0x0102, descriptors: tsIso639Descriptor('jpn') },
                    { streamType: 0x0f, pid: 0x0103, descriptors: tsIso639Descriptor('eng') },
                ],
            })
        );
        expect(await audioTrackRequiringTranscode(radioTs, signal())).toEqual({
            trackIndex: 0x0102,
            codec: 'mp2',
            replacesMediaSource: true,
        });
        expect(await resolveAudioTranscodeTrack(radioTs, 0x0103, signal())).toEqual({
            trackIndex: 0x0103,
            codec: 'aac',
            language: 'eng',
            replacesMediaSource: true,
        });

        // Video+audio files keep replacesMediaSource unset on explicit track selection.
        const videoMkv = blobOf(matroskaFile({ audioCodecIds: ['A_AAC', 'A_EAC3'], withVideoTrack: true }));
        expect(await resolveAudioTranscodeTrack(videoMkv, 1, signal())).toEqual({
            trackIndex: 1,
            codec: 'eac3',
            isDefault: true,
            language: 'eng',
        });
    });

    it('skips transcoding when the audio codec is unsupported by FFmpeg', async () => {
        playsContainersButNoDolby(['video/mp4']);
        const unsupportedMka = blobOf(matroskaFile({ audioCodecIds: ['A_REAL/COOK'], withVideoTrack: false }));
        expect(await audioTrackRequiringTranscode(unsupportedMka, signal())).toBeUndefined();
    });
});

describe('audioCodecDisplayName', () => {
    it('names the codecs users are likely to see', () => {
        expect(audioCodecDisplayName('eac3')).toBe('E-AC-3');
        expect(audioCodecDisplayName('ac3')).toBe('AC-3');
        expect(audioCodecDisplayName('truehd')).toBe('Dolby TrueHD');
        expect(audioCodecDisplayName('wavpack')).toBe('WavPack');
        expect(audioCodecDisplayName('pcm_bluray')).toBe('Blu-ray LPCM');
        expect(audioCodecDisplayName('pcm_alaw')).toBe('PCM A-law');
        expect(audioCodecDisplayName('pcm_mulaw')).toBe('PCM μ-law');
        expect(audioCodecDisplayName('aac_latm')).toBe('AAC-LATM');
    });

    it('falls back to the codec name', () => {
        expect(audioCodecDisplayName('vorbis')).toBe('VORBIS');
    });
});

describe('audio track discovery', () => {
    it('retries a failed metadata read for the same file', async () => {
        const media = blobOf(matroskaFile({ audioCodecIds: ['A_AAC'] }));
        const read = vi.spyOn(media, 'slice').mockImplementationOnce(() => {
            throw new Error('File temporarily unavailable');
        });
        await expect(probeAudioTracks(media, signal())).rejects.toThrow('File temporarily unavailable');
        await expect(probeAudioTracks(media, signal())).resolves.toMatchObject([{ trackIndex: 0, codec: 'aac' }]);
        expect(read).toHaveBeenCalledTimes(2);
    });

    it.each([0, 1, 2])('discovers %i audio tracks with metadata and audio-relative indexes', async (count) => {
        const bytes = mkv(
            mkvTrack(1, 'V_VP8'),
            mkvTrack(17, 'S_TEXT/UTF8'),
            ...Array.from({ length: count }, (_, index) =>
                mkvTrack(
                    2,
                    index === 0 ? 'A_AAC' : 'A_UNLISTED',
                    element('22b59c', utf8('jpn')),
                    element('536e', utf8('Commentary'))
                )
            )
        );
        expect(await probeAudioTracks(blobOf(bytes), signal())).toEqual(
            Array.from({ length: count }, (_, trackIndex) => ({
                trackIndex,
                codec: trackIndex === 0 ? 'aac' : 'a_unlisted',
                isDefault: true,
                language: 'jpn',
                title: 'Commentary',
            }))
        );
    });

    it('reads MP4 audio names and language independently of subtitle and video tracks', async () => {
        const bytes = metadataBox(
            'moov',
            mp4Track('vide', 'avc1'),
            mp4Track('sbtl', 'tx3g'),
            mp4Track('soun', 'Opus'),
            mp4Track('soun', 'mp4a')
        );
        expect(await probeAudioTracks(blobOf(bytes), signal())).toEqual([
            { trackIndex: 0, codec: 'opus', language: 'jpn', title: '日本語' },
            { trackIndex: 1, codec: 'aac', language: 'jpn', title: '日本語' },
        ]);
    });

    it('prefers MP4 udta name over generic SoundHandler and tolerates trailing 4-byte zero padding', async () => {
        const titledTrak = box(
            'trak',
            concat(
                trak('soun', box('mp4a', new Uint8Array(28)), ascii('SoundHandler\0')).subarray(8),
                box('udta', box('name', ascii('Director Commentary'))),
                new Uint8Array(4) // 4-byte zero terminator / trailing padding
            )
        );
        const untitledTrak = trak('soun', box('sowt', new Uint8Array(28)), ascii('SoundHandler\0'));
        const bytes = concat(
            box('ftyp', ascii('isom')),
            box('moov', concat(titledTrak, untitledTrak, new Uint8Array(4)))
        );
        expect(await probeAudioTracks(blobOf(bytes), signal())).toEqual([
            { trackIndex: 0, codec: 'aac', title: 'Director Commentary' },
            { trackIndex: 1, codec: 'pcm' },
        ]);
    });

    it('identifies MP3/Opus in mp4a descriptors, sac3/DTS MP4 FourCCs, and A_ALAC in Matroska', async () => {
        expect(await probeAudioTracks(blobOf(mp4aFile(0x6b, 0)), signal())).toEqual([{ trackIndex: 0, codec: 'mp3' }]);
        expect(await probeAudioTracks(blobOf(mp4aFile(0x69, 0)), signal())).toEqual([{ trackIndex: 0, codec: 'mp3' }]);
        expect(await probeAudioTracks(blobOf(mp4aFile(0xad, 0)), signal())).toEqual([{ trackIndex: 0, codec: 'opus' }]);
        expect(await probeAudioTracks(blobOf(isoBmffFile({ audioSampleFormats: ['sac3', 'DTS '] })), signal())).toEqual(
            [
                { trackIndex: 0, codec: 'ac3' },
                { trackIndex: 1, codec: 'dts' },
            ]
        );
        expect(await probeAudioTracks(blobOf(matroskaFile({ audioCodecIds: ['A_ALAC'] })), signal())).toEqual([
            { trackIndex: 0, codec: 'alac', isDefault: true, language: 'eng' },
        ]);
    });

    it('discovers audio tracks and languages in MPEG-TS and Blu-ray M2TS while gating HDMV stream types', async () => {
        const m2tsBytes = mpegTs({
            m2ts: true,
            programDescriptors: tsRegistrationDescriptor('HDMV'),
            streams: [
                { streamType: 0x1b, pid: 0x1011 },
                { streamType: 0x80, pid: 0x1100, descriptors: tsIso639Descriptor('jpn') },
                { streamType: 0x81, pid: 0x1101, descriptors: tsIso639Descriptor('eng') },
                { streamType: 0x82, pid: 0x1102 },
                { streamType: 0x83, pid: 0x1103 },
                { streamType: 0x84, pid: 0x1104 },
                { streamType: 0x86, pid: 0x1105 },
                { streamType: 0x90, pid: 0x1200 },
            ],
        });
        expect(await probeAudioTracks(blobOf(m2tsBytes), signal())).toEqual([
            { trackIndex: 0x1100, codec: 'pcm_bluray', language: 'jpn' },
            { trackIndex: 0x1101, codec: 'ac3', language: 'eng' },
            { trackIndex: 0x1102, codec: 'dts' },
            { trackIndex: 0x1103, codec: 'truehd' },
            { trackIndex: 0x1104, codec: 'eac3' },
            { trackIndex: 0x1105, codec: 'dts' },
        ]);

        const broadcastTs = mpegTs({
            streams: [
                { streamType: 0x1b, pid: 0x0101 },
                { streamType: 0x0f, pid: 0x0102, descriptors: tsIso639Descriptor('JPN') },
                { streamType: 0x11, pid: 0x0103, descriptors: tsIso639Descriptor('und') },
                { streamType: 0x80, pid: 0x0104 }, // Non-HDMV 0x80 (DigiCipher II video), must not be classified as pcm_bluray.
                { streamType: 0x82, pid: 0x010e, descriptors: tsIso639Descriptor('ger') }, // Plain .ts DTS (FFmpeg muxer output without HDMV).
                { streamType: 0x83, pid: 0x010f, descriptors: tsIso639Descriptor('eng') }, // Plain .ts TrueHD (FFmpeg muxer output without HDMV).
                { streamType: 0x86, pid: 0x0105 }, // Non-HDMV 0x86 (SCTE-35 data), must not be classified as DTS.
                { streamType: 0x87, pid: 0x0106, descriptors: tsIso639Descriptor('   ') },
                { streamType: 0x8a, pid: 0x0107 },
                { streamType: 0x06, pid: 0x0108, descriptors: new Uint8Array([0x6a, 0x00]) },
                { streamType: 0x06, pid: 0x0109, descriptors: new Uint8Array([0x7a, 0x00]) },
                { streamType: 0x06, pid: 0x010a, descriptors: new Uint8Array([0x7b, 0x00]) },
                // Private PES with DVB extension 0x7f/0x80 (without 'Opus' registration) or 0x7c must NOT be classified as audio.
                { streamType: 0x06, pid: 0x010c, descriptors: new Uint8Array([0x7f, 0x02, 0x80, 0x02]) },
                { streamType: 0x06, pid: 0x010d, descriptors: new Uint8Array([0x7c, 0x02, 0x00, 0x00]) },
                {
                    streamType: 0x06,
                    pid: 0x010b,
                    descriptors: concat(tsRegistrationDescriptor('Opus'), [0x7f, 0x02, 0x80, 0x02]),
                },
            ],
        });
        expect(await probeAudioTracks(blobOf(broadcastTs), signal())).toEqual([
            { trackIndex: 0x0102, codec: 'aac', language: 'jpn' },
            { trackIndex: 0x0103, codec: 'aac_latm' },
            { trackIndex: 0x010e, codec: 'dts', language: 'ger' },
            { trackIndex: 0x010f, codec: 'truehd', language: 'eng' },
            { trackIndex: 0x0106, codec: 'eac3' },
            { trackIndex: 0x0107, codec: 'dts' },
            { trackIndex: 0x0108, codec: 'ac3' },
            { trackIndex: 0x0109, codec: 'eac3' },
            { trackIndex: 0x010a, codec: 'dts' },
            { trackIndex: 0x010b, codec: 'opus' },
        ]);

        // ATSC/SCTE broadcast streams reuse 0x82/0x83 for SCTE-27/private data under broadcast registration descriptors.
        const atscBroadcastTs = mpegTs({
            programDescriptors: tsRegistrationDescriptor('GA94'),
            streams: [
                { streamType: 0x1b, pid: 0x0101 },
                { streamType: 0x81, pid: 0x0102 },
                { streamType: 0x82, pid: 0x0103 },
                { streamType: 0x83, pid: 0x0104 },
            ],
        });
        expect(await probeAudioTracks(blobOf(atscBroadcastTs), signal())).toEqual([
            { trackIndex: 0x0102, codec: 'ac3' },
        ]);
    });

    it('emits both PSI sections when a PUSI packet finishes a prior section via pointer > 0 and starts the next', async () => {
        const buildSection = (tableId: number, body: Uint8Array) => {
            const len = body.length + 4;
            const withoutCrc = concat([tableId, 0xb0 | ((len >> 8) & 0x0f), len & 0xff], body);
            const crc = crc32Mpeg2(withoutCrc);
            return concat(withoutCrc, [(crc >>> 24) & 0xff, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff]);
        };
        const tsPacket = (pid: number, payload: Uint8Array, pusi: boolean, cc = 0) => {
            const packet = new Uint8Array(188).fill(0xff);
            packet[0] = 0x47;
            packet[1] = (pusi ? 0x40 : 0x00) | ((pid >> 8) & 0x1f);
            packet[2] = pid & 0xff;
            packet[3] = 0x10 | (cc & 0x0f);
            packet.set(payload.subarray(0, 184), 4);
            return packet;
        };

        const pat = buildSection(0x00, new Uint8Array([0x00, 0x01, 0xc1, 0x00, 0x00, 0x00, 0x01, 0xe1, 0x00]));
        // First packet on PMT PID carries an incomplete non-current (0xc0) section of 190 bytes (183 bytes in pkt 1, 7 bytes tail in pkt 2).
        const nonCurrentPmt = buildSection(
            0x02,
            concat([0x00, 0x01, 0xc0, 0x00, 0x00, 0xe1, 0x01, 0xf0, 0x00], new Uint8Array(174))
        );
        const currentPmt = buildSection(
            0x02,
            new Uint8Array([0x00, 0x01, 0xc1, 0x00, 0x00, 0xe1, 0x01, 0xf0, 0x00, 0x0f, 0xe1, 0x02, 0xf0, 0x00])
        );
        const tailLen = nonCurrentPmt.length - 183;
        const pmtPkt1 = tsPacket(0x0100, concat([0x00], nonCurrentPmt.subarray(0, 183)), true, 0);
        const pmtPkt2 = tsPacket(0x0100, concat([tailLen], nonCurrentPmt.subarray(183), currentPmt), true, 1);
        const patPkt = tsPacket(0x0000, concat([0x00], pat), true, 0);
        const padPkt = tsPacket(0x1fff, new Uint8Array(0), false, 0);

        const stream = concat(patPkt, pmtPkt1, pmtPkt2, padPkt);
        expect(await probeAudioTracks(blobOf(stream), signal())).toEqual([{ trackIndex: 0x0102, codec: 'aac' }]);
    });

    it('rejects PSI sections with bad CRC-32 or continuity discontinuities and recovers on the next clean repeat', async () => {
        const buildSection = (tableId: number, body: Uint8Array) => {
            const len = body.length + 4;
            const withoutCrc = concat([tableId, 0xb0 | ((len >> 8) & 0x0f), len & 0xff], body);
            const crc = crc32Mpeg2(withoutCrc);
            return concat(withoutCrc, [(crc >>> 24) & 0xff, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff]);
        };
        const tsPacket = (pid: number, payload: Uint8Array, pusi: boolean, cc: number) => {
            const packet = new Uint8Array(188).fill(0xff);
            packet[0] = 0x47;
            packet[1] = (pusi ? 0x40 : 0x00) | ((pid >> 8) & 0x1f);
            packet[2] = pid & 0xff;
            packet[3] = 0x10 | (cc & 0x0f);
            packet.set(payload.subarray(0, 184), 4);
            return packet;
        };

        const validPat = buildSection(0x00, new Uint8Array([0x00, 0x01, 0xc1, 0x00, 0x00, 0x00, 0x01, 0xe1, 0x00]));
        const badCrcPat = new Uint8Array(validPat);
        badCrcPat[badCrcPat.length - 1] ^= 0xff;

        const bogusPmt = buildSection(
            0x02,
            new Uint8Array([0x00, 0x01, 0xc1, 0x00, 0x00, 0xe1, 0x01, 0xf0, 0x00, 0x81, 0xe1, 0x09, 0xf0, 0x00])
        );
        const badCrcPmt = new Uint8Array(bogusPmt);
        badCrcPmt[badCrcPmt.length - 1] ^= 0x01;

        // Multi-packet PMT broken by a CC jump (0 -> 2), followed by a clean repeat (CC 3 -> 4).
        const padDesc = new Uint8Array(190);
        for (let offset = 0; offset < 186; offset += 6) {
            padDesc[offset] = 0x88;
            padDesc[offset + 1] = 0x04;
        }
        const longPmt = buildSection(
            0x02,
            concat(
                [0x00, 0x01, 0xc1, 0x00, 0x00, 0xe1, 0x01, 0xf0 | ((186 >> 8) & 0x0f), 186 & 0xff],
                padDesc.subarray(0, 186),
                [0x0f, 0xe1, 0x02, 0xf0, 0x00]
            )
        );
        const stream = concat(
            tsPacket(0x0000, concat([0x00], badCrcPat), true, 0),
            tsPacket(0x0000, concat([0x00], validPat), true, 1),
            tsPacket(0x0100, concat([0x00], badCrcPmt), true, 0),
            tsPacket(0x0100, concat([0x00], longPmt.subarray(0, 183)), true, 1),
            tsPacket(0x0100, longPmt.subarray(183), false, 3), // CC jump 1 -> 3 must drop section!
            tsPacket(0x0100, concat([0x00], longPmt.subarray(0, 183)), true, 4),
            tsPacket(0x0100, longPmt.subarray(183), false, 5)
        );
        expect(await probeAudioTracks(blobOf(stream), signal())).toEqual([{ trackIndex: 0x0102, codec: 'aac' }]);
    });

    it('maps ISO-BMFF alaw and ulaw sample entries to pcm', async () => {
        const bytes = metadataBox('moov', mp4Track('soun', 'alaw'), mp4Track('soun', 'ulaw'));
        expect(await probeAudioTracks(blobOf(bytes), signal())).toMatchObject([
            { trackIndex: 0, codec: 'pcm' },
            { trackIndex: 1, codec: 'pcm' },
        ]);
    });

    it('reports supported vs unsupported FFmpeg audio codecs', () => {
        expect(isFfmpegAudioCodecSupported('aac')).toBe(true);
        expect(isFfmpegAudioCodecSupported('opus')).toBe(true);
        expect(isFfmpegAudioCodecSupported('flac')).toBe(true);
        expect(isFfmpegAudioCodecSupported('pcm')).toBe(true);
        expect(isFfmpegAudioCodecSupported('pcm_alaw')).toBe(true);
        expect(isFfmpegAudioCodecSupported('pcm_mulaw')).toBe(true);
        expect(isFfmpegAudioCodecSupported('adpcm')).toBe(true);
        expect(isFfmpegAudioCodecSupported('pcm_bluray')).toBe(true);
        expect(isFfmpegAudioCodecSupported('aac_latm')).toBe(true);
        expect(isFfmpegAudioCodecSupported('samr')).toBe(false);
        expect(isFfmpegAudioCodecSupported('wma')).toBe(false);
    });
});

describe('standalone audio containers', () => {
    const signal = () => new AbortController().signal;

    const wavFile = (formatTag: number, subformatTag?: number) => {
        const fmtSize = subformatTag !== undefined ? 40 : 16;
        const fmt = new Uint8Array(fmtSize);
        fmt[0] = formatTag & 0xff;
        fmt[1] = (formatTag >> 8) & 0xff;
        if (subformatTag !== undefined) {
            fmt[24] = subformatTag & 0xff;
            fmt[25] = (subformatTag >> 8) & 0xff;
        }
        const totalSize = 4 + 8 + fmtSize;
        return concat(
            ascii('RIFF'),
            [totalSize & 0xff, (totalSize >> 8) & 0xff, (totalSize >> 16) & 0xff, (totalSize >> 24) & 0xff],
            ascii('WAVE'),
            ascii('fmt '),
            [fmtSize & 0xff, (fmtSize >> 8) & 0xff, (fmtSize >> 16) & 0xff, (fmtSize >> 24) & 0xff],
            fmt
        );
    };

    const oggFile = (payloadMagic: Uint8Array) => {
        const header = new Uint8Array(28);
        header.set(ascii('OggS'), 0);
        header[4] = 0; // stream_structure_version
        header[5] = 0x02; // BOS
        header[26] = 1; // 1 segment
        header[27] = payloadMagic.length;
        return concat(header, payloadMagic);
    };

    const id3v2Tag = (bodyBytes: number) => {
        const tag = new Uint8Array(10 + bodyBytes);
        tag.set(ascii('ID3'), 0);
        tag[3] = 3; // v2.3
        tag[6] = (bodyBytes >> 21) & 0x7f;
        tag[7] = (bodyBytes >> 14) & 0x7f;
        tag[8] = (bodyBytes >> 7) & 0x7f;
        tag[9] = bodyBytes & 0x7f;
        return tag;
    };

    // MPEG-1 Layer III, 128 kbps, 44.1 kHz, no padding -> 417 bytes per frame.
    const mp3Frame = () => {
        const frame = new Uint8Array(417);
        frame[0] = 0xff;
        frame[1] = 0xfb;
        frame[2] = 0x90;
        frame[3] = 0x00;
        return frame;
    };

    // ADTS MPEG-4 AAC-LC, 48 kHz (freq index 3), stereo, 32 bytes total frame length.
    const adtsFrame = (length = 32) => {
        const frame = new Uint8Array(length);
        frame[0] = 0xff;
        frame[1] = 0xf1;
        frame[2] = 0x4c; // profile=1 (AAC-LC), sampling_freq_index=3 (48kHz)
        frame[3] = 0x80 | ((length >> 11) & 0x03);
        frame[4] = (length >> 3) & 0xff;
        frame[5] = ((length & 0x07) << 5) | 0x1f;
        frame[6] = 0xfc;
        return frame;
    };

    it('probes FLAC, ID3v2-prefixed FLAC, WAV, Ogg, MP3, and ADTS AAC tracks', async () => {
        expect(await probeAudioTracks(blobOf(concat(ascii('fLaC'), new Uint8Array(16))), signal())).toEqual([
            { trackIndex: 0, codec: 'flac' },
        ]);
        expect(
            await probeAudioTracks(blobOf(concat(id3v2Tag(24), ascii('fLaC'), new Uint8Array(16))), signal())
        ).toEqual([{ trackIndex: 0, codec: 'flac' }]);
        expect(await probeAudioTracks(blobOf(wavFile(0x0001)), signal())).toEqual([{ trackIndex: 0, codec: 'pcm' }]);
        expect(await probeAudioTracks(blobOf(wavFile(0x0011)), signal())).toEqual([{ trackIndex: 0, codec: 'adpcm' }]);
        expect(await probeAudioTracks(blobOf(wavFile(0xfffe, 0x0003)), signal())).toEqual([
            { trackIndex: 0, codec: 'pcm' },
        ]);
        expect(await probeAudioTracks(blobOf(wavFile(0x1234)), signal())).toEqual([
            { trackIndex: 0, codec: 'wav-0x1234' },
        ]);
        expect(await probeAudioTracks(blobOf(oggFile(concat([0x01], ascii('vorbis'), [0]))), signal())).toEqual([
            { trackIndex: 0, codec: 'vorbis' },
        ]);
        expect(await probeAudioTracks(blobOf(oggFile(ascii('OpusHead'))), signal())).toEqual([
            { trackIndex: 0, codec: 'opus' },
        ]);
        expect(await probeAudioTracks(blobOf(wavFile(0x0006)), signal())).toEqual([
            { trackIndex: 0, codec: 'pcm_alaw' },
        ]);
        expect(await probeAudioTracks(blobOf(wavFile(0x0007)), signal())).toEqual([
            { trackIndex: 0, codec: 'pcm_mulaw' },
        ]);
        expect(await probeAudioTracks(blobOf(oggFile(concat([0x7f], ascii('FLAC'), [0, 0, 0]))), signal())).toEqual([
            { trackIndex: 0, codec: 'flac' },
        ]);
        // Ogg Theora video is ignored rather than treated as audio-only.
        expect(await probeAudioTracks(blobOf(oggFile(concat([0x80], ascii('theora'), [0]))), signal())).toEqual([]);
        expect(await probeAudioTracks(blobOf(concat(mp3Frame(), mp3Frame())), signal())).toEqual([
            { trackIndex: 0, codec: 'mp3' },
        ]);
        expect(
            await probeAudioTracks(blobOf(concat(id3v2Tag(64), new Uint8Array(12), mp3Frame(), mp3Frame())), signal())
        ).toEqual([{ trackIndex: 0, codec: 'mp3' }]);
        expect(await probeAudioTracks(blobOf(concat(adtsFrame(), adtsFrame())), signal())).toEqual([
            { trackIndex: 0, codec: 'aac' },
        ]);
        // Random data with a single stray 0xFF sync byte does not false-match MP3 or ADTS.
        const straySync = new Uint8Array(500);
        straySync[0] = 0xff;
        straySync[1] = 0xfb;
        straySync[2] = 0x90;
        expect(await probeAudioTracks(blobOf(straySync), signal())).toEqual([]);
    });

    it('requests primary-source replacement for Ogg Vorbis and Opus when the browser cannot play Ogg (Safari)', async () => {
        vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((mime) => {
            if (mime.startsWith('audio/ogg')) return '';
            if (mime === 'audio/mpeg' || mime === 'audio/wav' || mime === 'audio/flac' || mime === 'audio/aac') {
                return 'probably';
            }
            return '';
        });

        expect(
            await audioTrackRequiringTranscode(blobOf(oggFile(concat([0x01], ascii('vorbis'), [0]))), signal())
        ).toEqual({
            trackIndex: 0,
            codec: 'vorbis',
            replacesMediaSource: true,
        });
        expect(await audioTrackRequiringTranscode(blobOf(oggFile(ascii('OpusHead'))), signal())).toEqual({
            trackIndex: 0,
            codec: 'opus',
            replacesMediaSource: true,
        });
        // Natively playable standalone audio formats stay native for playback (FFmpeg only clips on demand).
        expect(await audioTrackRequiringTranscode(blobOf(concat(mp3Frame(), mp3Frame())), signal())).toBeUndefined();
        expect(await audioTrackRequiringTranscode(blobOf(wavFile(0x0001)), signal())).toBeUndefined();
        expect(
            await audioTrackRequiringTranscode(blobOf(concat(ascii('fLaC'), new Uint8Array(16))), signal())
        ).toBeUndefined();
        expect(await audioTrackRequiringTranscode(blobOf(concat(adtsFrame(), adtsFrame())), signal())).toBeUndefined();
    });

    it('keeps Ogg Vorbis and Opus native when the browser plays Ogg natively (Chrome/Firefox)', async () => {
        vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((mime) => {
            if (mime.startsWith('audio/ogg') || mime === 'audio/webm; codecs="vorbis"') return 'probably';
            return '';
        });

        expect(
            await audioTrackRequiringTranscode(blobOf(oggFile(concat([0x01], ascii('vorbis'), [0]))), signal())
        ).toBeUndefined();
        expect(await audioTrackRequiringTranscode(blobOf(oggFile(ascii('OpusHead'))), signal())).toBeUndefined();
    });

    it('requests primary-source replacement for non-PCM WAV variants and raw MP1/MP2 audio', async () => {
        vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((mime) =>
            mime === 'audio/wav' || mime === 'audio/mpeg' ? 'probably' : ''
        );

        for (const [tag, codec] of [
            [0x0002, 'adpcm'],
            [0x0011, 'adpcm'],
            [0x0006, 'pcm_alaw'],
            [0x0007, 'pcm_mulaw'],
            [0x0055, 'mp3'],
        ] as const) {
            expect(await audioTrackRequiringTranscode(blobOf(wavFile(tag)), signal())).toEqual({
                trackIndex: 0,
                codec,
                replacesMediaSource: true,
            });
        }
        // Standard PCM WAV stays native.
        expect(await audioTrackRequiringTranscode(blobOf(wavFile(0x0001)), signal())).toBeUndefined();

        // MPEG-1 Layer II (mp2), 128 kbps (bitrateIndex=8), 44.1 kHz -> 417 bytes/frame.
        const mp2Frame = () => {
            const frame = new Uint8Array(417);
            frame[0] = 0xff;
            frame[1] = 0xfd;
            frame[2] = 0x80;
            return frame;
        };
        expect(await audioTrackRequiringTranscode(blobOf(concat(mp2Frame(), mp2Frame())), signal())).toEqual({
            trackIndex: 0,
            codec: 'mp2',
            replacesMediaSource: true,
        });
    });

    it('rejects non-raw containers (AVI/FLV) and inconsistent or unchained syncwords in raw audio sniffing', async () => {
        // AVI header with 3 consecutive MP3 frames embedded within the first 4 KiB must never match raw MP3.
        const aviWithMp3 = concat(
            ascii('RIFF'),
            [0x00, 0x10, 0x00, 0x00],
            ascii('AVI '),
            new Uint8Array(64),
            mp3Frame(),
            mp3Frame(),
            mp3Frame()
        );
        expect(await probeAudioTracks(blobOf(aviWithMp3), signal())).toEqual([]);

        // FLV container with embedded ADTS frames must never match raw ADTS.
        const flvWithAdts = concat(ascii('FLV'), [0x01, 0x05, 0, 0, 0, 9], adtsFrame(), adtsFrame(), adtsFrame());
        expect(await probeAudioTracks(blobOf(flvWithAdts), signal())).toEqual([]);

        // Only 2 consecutive frames followed by trailing non-matching data must not match (needs 3 or EOF).
        const twoFramesWithTrailingNoise = concat(mp3Frame(), mp3Frame(), new Uint8Array(64));
        expect(await probeAudioTracks(blobOf(twoFramesWithTrailingNoise), signal())).toEqual([]);

        // Single-frame MP3 preceded by non-ID3 garbage must not match even if it hits EOF.
        expect(await probeAudioTracks(blobOf(concat(new Uint8Array(12), mp3Frame())), signal())).toEqual([]);

        // Reserved ADTS profile === 3 (0xC0 in byte 2) must be rejected.
        const reservedAdts = adtsFrame();
        reservedAdts[2] = 0xcc; // profile=3 (reserved), freq=3
        expect(await probeAudioTracks(blobOf(concat(reservedAdts, reservedAdts, reservedAdts)), signal())).toEqual([]);

        // Mismatched ADTS sampling frequency across frames must be rejected.
        const adts44k = adtsFrame();
        adts44k[2] = 0x50; // profile=1, sampling_freq_index=4 (44.1 kHz)
        expect(await probeAudioTracks(blobOf(concat(adtsFrame(), adts44k, adtsFrame())), signal())).toEqual([]);

        // Three consecutive consistent frames with trailing data succeed.
        expect(
            await probeAudioTracks(blobOf(concat(mp3Frame(), mp3Frame(), mp3Frame(), new Uint8Array(16))), signal())
        ).toEqual([{ trackIndex: 0, codec: 'mp3' }]);
    });
});
