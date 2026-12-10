import { expect, it, vi } from 'vitest';
import type * as SharedFiles from '@project/client/src/pwa/shared-files';

const takeSharedFiles = vi.hoisted(() => vi.fn<(id: string) => Promise<File[] | undefined>>());
vi.mock('@project/client/src/pwa/shared-files', async (importOriginal) => ({
    ...(await importOriginal<typeof SharedFiles>()),
    takeSharedFiles,
}));

it('gives a share to the next subscription when the first is cancelled while claiming it', async () => {
    const { subscribeToFileLaunches } = await import('@project/client/src/pwa/subscribe-to-file-launches');
    let resolveShare!: (files: File[]) => void;
    takeSharedFiles.mockReturnValue(new Promise((resolve) => (resolveShare = resolve)));
    history.replaceState(null, '', '/?shared-files=share-id');
    const subscribe = () => {
        const subscription = new AbortController();
        const onFiles = vi.fn();
        const onError = vi.fn();
        subscribeToFileLaunches({ signal: subscription.signal, onFiles, onError });
        return { subscription, onFiles, onError };
    };

    const cancelled = subscribe();
    cancelled.subscription.abort();
    const current = subscribe();
    const file = new File(['1'], 'video.mkv');
    resolveShare([file]);
    await vi.waitFor(() => expect(current.onFiles).toHaveBeenCalledOnce());

    expect(takeSharedFiles).toHaveBeenCalledExactlyOnceWith('share-id');
    expect(location.search).toBe('');
    expect(current.onFiles).toHaveBeenCalledWith([{ file, id: expect.any(String) }], []);
    expect(cancelled.onFiles).not.toHaveBeenCalled();
    expect([cancelled.onError, current.onError].flatMap((onError) => onError.mock.calls)).toEqual([]);

    const later = subscribe();
    await Promise.resolve();
    expect(later.onFiles).not.toHaveBeenCalled();
});
