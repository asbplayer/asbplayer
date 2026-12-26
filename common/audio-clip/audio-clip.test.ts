import AudioClip, { audioModelFromCard } from '@project/common/audio-clip/audio-clip';
import { AudioErrorCode } from '@project/common/model';
import type { AudioModel, CardModel, FileModel } from '@project/common';
import { addBlobUrl } from '@project/common/util/blob-url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

// Mock the download utility so tests don't touch the DOM
vi.mock('@project/common/util', () => ({
    download: vi.fn(),
}));

import { download } from '@project/common/util';

beforeAll(() => {
    // jsdom has no MediaRecorder, which AudioClip consults to pick a recording format.
    (globalThis as any).MediaRecorder = { isTypeSupported: () => true };
});

const base64Mp3 =
    'SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4LjI5LjEwMAAAAAAAAAAAAAAA//tQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWGluZwAAAA8AAAACAAACcQCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA//8AAAA';

function makeAudioClip(error?: AudioErrorCode) {
    return AudioClip.fromBase64('subtitle_file.srt', 1000, 3000, 1, base64Mp3, 'mp3', error);
}

it('download calls the download utility with the blob and clip name', async () => {
    const clip = makeAudioClip();
    await clip.download();

    expect(download).toHaveBeenCalledTimes(1);
    const [blob, name] = (download as Mock).mock.calls[0];
    expect(blob).toBeInstanceOf(Blob);
    expect(name).toBe(clip.name);
});

it('download uses the audio clip name which includes the extension', () => {
    const clip = makeAudioClip();
    expect(clip.name).toMatch(/\.mp3$/);
});

it('download resolves even when the audio clip has an error flag', async () => {
    const clip = makeAudioClip(AudioErrorCode.fileLinkLost);
    // Should not throw – the blob is still available from base64
    await expect(clip.download()).resolves.toBeUndefined();
});

it('download calls download once per invocation', async () => {
    const clip = makeAudioClip();
    const mockDownload = download as Mock;
    mockDownload.mockClear();

    await clip.download();
    await clip.download();

    expect(mockDownload).toHaveBeenCalledTimes(2);
});

it('does not encode audio that is already in the requested format', () => {
    const clip = makeAudioClip();
    expect(clip.toEncoded(vi.fn(), 'mp3')).toBe(clip);
});

describe('audio clips from a file', () => {
    const clipFor = (file: FileModel) => AudioClip.fromFile(file, 0, 1000, 1, false, undefined);

    it('reports no error while the file blob is alive', () => {
        const blobUrl = 'blob:live-video';
        addBlobUrl(blobUrl);
        expect(clipFor({ name: 'a.mkv', blobUrl }).error).toBeUndefined();
    });

    it('reports a lost link once the file blob is gone', () => {
        expect(clipFor({ name: 'a.mkv', blobUrl: 'blob:never-registered' }).error).toBe(AudioErrorCode.fileLinkLost);
    });

    // Audio is recorded from the transcoded track when there is one, so that is the blob whose
    // lifetime matters - the file's own audio track can't be decoded by this browser at all.
    it('depends on the transcoded audio blob when one is present', () => {
        const blobUrl = 'blob:live-video-2';
        addBlobUrl(blobUrl);
        expect(
            clipFor({ name: 'a.mkv', blobUrl, transcodedAudio: { blobUrl: 'blob:gone-transcoded', complete: true } })
                .error
        ).toBe(AudioErrorCode.fileLinkLost);
    });

    it('does not depend on the file blob when transcoded audio is present', () => {
        const transcodedAudioBlobUrl = 'blob:live-transcoded';
        addBlobUrl(transcodedAudioBlobUrl);
        expect(
            clipFor({
                name: 'a.mkv',
                blobUrl: 'blob:gone-video',
                transcodedAudio: { blobUrl: transcodedAudioBlobUrl, complete: true },
            }).error
        ).toBeUndefined();
    });
});

describe('audio clips from card', () => {
    it('falls back to serialized audio if file pointer is dead', async () => {
        const card = AudioClip.fromCard(
            {
                subtitle: { text: 'test', start: 0, end: 1, originalStart: 0, originalEnd: 1, track: 0 },
                surroundingSubtitles: [],
                subtitleFileName: 'asdf.jkl',
                mediaTimestamp: 0,
                audio: {
                    base64: '1234',
                    extension: 'webm',
                    paddingStart: 0,
                    paddingEnd: 0,
                },
                file: {
                    name: 'a.mkv',
                    blobUrl: 'dead url',
                },
            },
            0,
            0,
            false
        );
        expect(card).toBeDefined();
        expect(card?.extension).toBe('webm');
    });

    it('prefers file pointer if pointer is alive', async () => {
        const blobUrl = 'active url for live file pointer audio clip test';
        addBlobUrl(blobUrl);
        const card = AudioClip.fromCard(
            {
                subtitle: { text: 'test', start: 0, end: 1, originalStart: 0, originalEnd: 1, track: 0 },
                surroundingSubtitles: [],
                subtitleFileName: 'asdf.jkl',
                mediaTimestamp: 0,
                audio: {
                    base64: '1234',
                    extension: 'ogg',
                    paddingStart: 0,
                    paddingEnd: 0,
                },
                file: {
                    name: 'a.mkv',
                    blobUrl,
                },
            },
            0,
            0,
            false
        );
        expect(card).toBeDefined();
        // Should be the extension of format returned from MediaRecorder
        expect(card?.extension).toBe('ogg');
    });
});

describe('audio model from card', () => {
    const cardFor = (file?: FileModel, audio?: AudioModel): CardModel => ({
        subtitle: { text: 'ねこ', start: 1000, end: 2000, originalStart: 1000, originalEnd: 2000, track: 0 },
        surroundingSubtitles: [],
        subtitleFileName: 'a.srt',
        mediaTimestamp: 0,
        file,
        audio,
    });

    it('reuses the serialized audio already on the card', async () => {
        const model = await audioModelFromCard(
            cardFor(undefined, { base64: base64Mp3, extension: 'mp3', paddingStart: 0, paddingEnd: 500 }),
            { paddingStart: 0, paddingEnd: 500, recordAudibly: false }
        );

        expect(model?.base64).toBe(base64Mp3);
        expect(model?.extension).toBe('mp3');
        expect(model?.error).toBeUndefined();
    });

    it('reports a lost file link instead of throwing', async () => {
        const model = await audioModelFromCard(cardFor({ name: 'a.mkv', blobUrl: 'blob:gone' }), {
            paddingStart: 0,
            paddingEnd: 500,
            recordAudibly: false,
        });

        expect(model?.base64).toBe('');
        expect(model?.error).toBe(AudioErrorCode.fileLinkLost);
    });

    it('reports the error carried by already-serialized audio', async () => {
        const model = await audioModelFromCard(
            cardFor(undefined, {
                base64: '',
                extension: 'webm',
                paddingStart: 0,
                paddingEnd: 0,
                error: AudioErrorCode.drmProtected,
            }),
            { paddingStart: 0, paddingEnd: 0, recordAudibly: false }
        );

        expect(model?.error).toBe(AudioErrorCode.drmProtected);
    });

    it('returns undefined when no conversion has emitted audio yet', async () => {
        const model = await audioModelFromCard(
            cardFor({
                name: 'a.mkv',
                blobUrl: 'blob:live-video',
                transcodedAudio: { blobUrl: undefined, complete: false },
            }),
            { paddingStart: 0, paddingEnd: 500, recordAudibly: false }
        );

        expect(model).toBeUndefined();
    });

    it('returns undefined for a card with no audio source', async () => {
        expect(
            await audioModelFromCard(cardFor(), { paddingStart: 0, paddingEnd: 500, recordAudibly: false })
        ).toBeUndefined();
    });
});
