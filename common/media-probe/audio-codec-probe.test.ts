import { TextDecoder } from 'util';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
    audioCodecDisplayName,
    audioTrackRequiringTranscode,
    probeAudioTracks,
} from '@project/common/media-probe/audio-codec-probe';
import { mkv, mkvTrack, element, utf8, box as metadataBox, mp4Track } from '@project/common/media-probe/test-media';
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
    moovAtEnd = false,
    paddingBoxes = 0,
}: {
    audioSampleFormats: string[];
    moovAtEnd?: boolean;
    paddingBoxes?: number;
}) => {
    const moov = box(
        'moov',
        concat(
            trak('vide', box('avc1', new Uint8Array(20))),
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
        });
    });

    it('reads a decoder descriptor after the optional ES fields', async () => {
        playsContainersButNoDolby();
        expect(await audioTrackRequiringTranscode(blobOf(mp4aFile(0xa9, 0xe0)), signal())).toEqual({
            trackIndex: 0,
            codec: 'dts',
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
            mkvTrack(2, 'A_EAC3', element('88', new Uint8Array([0]))),
            mkvTrack(2, 'A_DTS', element('88', new Uint8Array([1])))
        );
        expect(await audioTrackRequiringTranscode(blobOf(withDefaultSecond), signal())).toEqual({
            trackIndex: 1,
            codec: 'dts',
        });

        const allNonDefault = mkv(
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
});

describe('audioCodecDisplayName', () => {
    it('names the codecs users are likely to see', () => {
        expect(audioCodecDisplayName('eac3')).toBe('E-AC-3');
        expect(audioCodecDisplayName('ac3')).toBe('AC-3');
        expect(audioCodecDisplayName('truehd')).toBe('Dolby TrueHD');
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
});
