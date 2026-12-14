/** @vitest-environment node */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stageSharedFiles, takeSharedFiles } from '@project/client/src/pwa/shared-files';

const dayMs = 24 * 60 * 60 * 1000;

beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
    vi.useRealTimers();
});

it('gives staged files to the first take only', async () => {
    const id = await stageSharedFiles([new File(['subtitles'], 'video.srt'), new File(['video'], 'video.mkv')]);

    const files = (await takeSharedFiles(id)) ?? [];

    expect(await Promise.all(files.map(async (file) => [file.name, await file.text()]))).toEqual([
        ['video.srt', 'subtitles'],
        ['video.mkv', 'video'],
    ]);
    expect(await takeSharedFiles(id)).toBeUndefined();
});

it('does not give out a share after it expires', async () => {
    const id = await stageSharedFiles([new File(['video'], 'video.mkv')]);
    vi.advanceTimersByTime(dayMs);

    expect(await takeSharedFiles(id)).toBeUndefined();
});

it('deletes expired shares when staging another', async () => {
    const start = Date.now();
    const expired = await stageSharedFiles([new File(['old'], 'old.mkv')]);
    vi.setSystemTime(start + dayMs + 1);
    const current = await stageSharedFiles([new File(['new'], 'new.mkv')]);

    // Back before the expiry, only a deleted share is still missing.
    vi.setSystemTime(start);
    expect(await takeSharedFiles(expired)).toBeUndefined();
    expect((await takeSharedFiles(current))?.map((file) => file.name)).toEqual(['new.mkv']);
});
