import type { SubscribeToFileLaunches } from '@project/common/media-sources';
import { resolveFiles } from '@project/common/file-system-access';
import { sharedFilesError, sharedFilesParam, takeSharedFiles } from '@project/client/src/pwa/shared-files';

interface LaunchQueue {
    setConsumer(consumer: (launch: { files: readonly FileSystemFileHandle[] }) => void): void;
}

let launchedShare: Promise<File[] | undefined> | undefined;
let launchedShareClaimed = false;

/**
 * Claims the share the page was opened with once per page load, leaving it for the next subscription until one
 * that is still subscribed receives it. Claiming deletes the stored files, so a subscription cancelled while the
 * claim is pending must not drop them.
 */
function pendingLaunchedShare(): Promise<File[] | undefined> | undefined {
    if (!launchedShareClaimed) {
        launchedShareClaimed = true;
        const url = new URL(location.href);
        const id = url.searchParams.get(sharedFilesParam);
        if (!id) return;
        url.searchParams.delete(sharedFilesParam);
        history.replaceState(history.state, '', url);
        launchedShare = id === sharedFilesError ? Promise.resolve(undefined) : takeSharedFiles(id);
    }
    return launchedShare;
}

export const subscribeToFileLaunches: SubscribeToFileLaunches = ({ signal, onFiles, onError }) => {
    const launchQueue = (window as Window & { launchQueue?: LaunchQueue }).launchQueue;
    const share = pendingLaunchedShare();

    async function receiveShare(claim: Promise<File[] | undefined>) {
        const result = await claim.then(
            (files) => ({ files }),
            (error: unknown) => ({ error })
        );
        if (signal.aborted || launchedShare !== claim) return;
        launchedShare = undefined;

        if ('error' in result) throw result.error;
        const { files } = result;
        if (!files) throw new Error('Could not open the shared files. Try sharing them again.');
        onFiles(
            files.map((file) => ({ file, id: crypto.randomUUID() })),
            []
        );
    }

    const reportError = (error: unknown) => {
        if (!signal.aborted) onError(error);
    };
    let pending = share ? receiveShare(share).catch(reportError) : Promise.resolve();

    launchQueue?.setConsumer(({ files: launchedHandles }) => {
        if (signal.aborted || launchedHandles.length === 0) return;
        pending = pending
            .then(async () => {
                if (signal.aborted) return;
                const handles = launchedHandles.map((handle) => ({ handle, id: crypto.randomUUID() }));
                const { files, errors } = await resolveFiles(handles);
                if (signal.aborted) return;
                if (files.length) {
                    onFiles(
                        files,
                        handles.filter((handle) => !errors.includes(handle))
                    );
                }
                if (errors.length) {
                    onError(new Error(`Could not open ${errors.map(({ handle }) => handle.name).join(', ')}`));
                }
            })
            .catch(reportError);
    });
};
