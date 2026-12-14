import type { VideoDataSubtitleTrack } from '@project/common';
import { answerSyncedDataRequests, BoundedMap, observeJsonResponses, poll, trackFromDef } from '@/pages/util';
import {
    drtvBasename,
    drtvProgrammeNumber,
    drtvRenderedWatchItems,
    drtvSubtitleTracks,
    drtvVideosItemId,
    drtvWatchItem,
    isDrtvPageRequest,
} from '@/pages/drtv';
import type { DrtvWatchItem } from '@/pages/drtv';

const maxCacheEntries = 20;
const videosWaitMs = 3000;
const videosPollIntervalMs = 100;

export default defineUnlistedScript(() => {
    // Programmes by number, from the watch pages the player fetched.
    const watchItemsByNumber = new BoundedMap<string, DrtvWatchItem>(maxCacheEntries);
    // Subtitle tracks by item id, from the player's videos responses. The latest response wins.
    const tracksByItemId = new BoundedMap<string, VideoDataSubtitleTrack[]>(maxCacheEntries);

    // The player reads both responses with Response.json(). Observe DR's page and videos APIs only.
    observeJsonResponses((url) => {
        const itemId = drtvVideosItemId(url);

        if (itemId !== undefined) {
            return (json) => tracksByItemId.set(itemId, drtvSubtitleTracks(json).map(trackFromDef));
        }

        if (isDrtvPageRequest(url)) {
            return (json) => {
                const item = drtvWatchItem(json);

                if (item !== undefined) {
                    watchItemsByNumber.set(item.number, item);
                }
            };
        }
    });

    // A page loaded straight into the player brings its watch page with it, rendered by the server.
    const watchItemOf = (number: string) =>
        watchItemsByNumber.get(number) ??
        drtvRenderedWatchItems((window as { __data?: unknown }).__data).find((item) => item.number === number);

    const lookUp = (number: string) => {
        const item = watchItemOf(number);
        return { item, tracks: item === undefined ? undefined : tracksByItemId.get(item.itemId) };
    };

    const resolve = async (pathname: string): Promise<{ basename: string; subtitles: VideoDataSubtitleTrack[] }> => {
        const number = drtvProgrammeNumber(pathname);

        if (number === undefined) {
            return { basename: '', subtitles: [] };
        }

        // The player may not have fetched the programme's watch page and videos yet.
        await poll(() => lookUp(number).tracks !== undefined, videosWaitMs, videosPollIntervalMs);
        const found = lookUp(number);

        // DR keeps the document title of the first programme when the player moves to another, so prefer the
        // title on the watch page.
        const title = found.item?.title ?? '';
        return { basename: title !== '' ? title : drtvBasename(document.title), subtitles: found.tracks ?? [] };
    };

    answerSyncedDataRequests('drtv', resolve);
});
