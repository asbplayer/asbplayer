import { asbError } from '@project/common/util/log';
import type { VideoDataSubtitleTrack } from '@project/common';
import { trackFromDef } from '@/pages/util';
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

const remember = <T>(map: Map<string, T>, key: string, value: T) => {
    map.delete(key);
    map.set(key, value);

    while (map.size > maxCacheEntries) {
        map.delete(map.keys().next().value as string);
    }
};

export default defineUnlistedScript(() => {
    // Programmes by number, from the watch pages the player fetched.
    const watchItemsByNumber = new Map<string, DrtvWatchItem>();
    // Subtitle tracks by item id, from the player's videos responses. The latest response wins.
    const tracksByItemId = new Map<string, VideoDataSubtitleTrack[]>();

    // The player reads both responses with Response.json(). Observe that call for DR's page and videos APIs only,
    // and hand the page back its own promise untouched.
    const originalResponseJson = Response.prototype.json;
    Response.prototype.json = function (this: Response) {
        const value = originalResponseJson.call(this);

        try {
            const itemId = drtvVideosItemId(this.url);

            if (itemId !== undefined) {
                value
                    .then((json: unknown) =>
                        remember(tracksByItemId, itemId, drtvSubtitleTracks(json).map(trackFromDef))
                    )
                    .catch(() => {});
            } else if (isDrtvPageRequest(this.url)) {
                value
                    .then((json: unknown) => {
                        const item = drtvWatchItem(json);

                        if (item !== undefined) {
                            remember(watchItemsByNumber, item.number, item);
                        }
                    })
                    .catch(() => {});
            }
        } catch {
            // Never interfere with the page's own request.
        }

        return value;
    };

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
        const t0 = Date.now();
        let found = lookUp(number);

        while (found.tracks === undefined && Date.now() - t0 < videosWaitMs) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            found = lookUp(number);
        }

        // DR keeps the document title of the first programme when the player moves to another, so prefer the
        // title on the watch page.
        const title = found.item?.title ?? '';
        return { basename: title !== '' ? title : drtvBasename(document.title), subtitles: found.tracks ?? [] };
    };

    const dispatch = (detail: { error: string; basename?: string; subtitles?: VideoDataSubtitleTrack[] }) =>
        document.dispatchEvent(new CustomEvent('asbplayer-synced-data', { detail }));

    document.addEventListener(
        'asbplayer-get-synced-data',
        () => {
            void (async () => {
                // Answer with one complete track list. If the player moved on to another programme while resolving,
                // resolve again for the programme now showing.
                let pathname = window.location.pathname;
                let result = await resolve(pathname);

                for (let attempt = 0; attempt < 2 && pathname !== window.location.pathname; ++attempt) {
                    pathname = window.location.pathname;
                    result = await resolve(pathname);
                }

                dispatch({ error: '', ...result });
            })().catch((error) => {
                asbError('drtv', 'Failed to resolve subtitles', error);
                dispatch({ error: error instanceof Error ? error.message : String(error) });
            });
        },
        false
    );
});
