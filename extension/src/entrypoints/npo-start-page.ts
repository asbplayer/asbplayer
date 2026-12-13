import type { VideoDataSubtitleTrack } from '@project/common';
import { answerSyncedDataRequests, BoundedMap, observeJsonResponses, poll, trackFromDef } from '@/pages/util';
import {
    isNpoStreamLinkUrl,
    npoBasename,
    npoEpisodeSlug,
    npoProgramDetailUrl,
    npoStreamLinkSubtitles,
    npoTracks,
    npoVttDataUrl,
} from '@/pages/npo';
import type { NpoTrack } from '@/pages/npo';

const maxCacheEntries = 20;
const streamLinkWaitMs = 2000;
const streamLinkPollIntervalMs = 100;

export default defineUnlistedScript(() => {
    // Subtitle lists from the player's stream-link responses, by productId. The latest response wins, including
    // an empty list.
    const streamSubtitles = new BoundedMap<string, NpoTrack[]>(maxCacheEntries);
    // Cleaned subtitle data URLs by source URL, so repeated picker opens reuse the same content and track ids.
    const cleanedSubtitles = new BoundedMap<string, Promise<string | undefined>>(maxCacheEntries);

    // The player keeps its own reference to fetch from before this script runs, then reads the stream-link
    // response with Response.json(). Observe that call for stream-link responses only.
    const originalFetch = window.fetch.bind(window);
    observeJsonResponses((url) => {
        if (!isNpoStreamLinkUrl(url)) return;

        return (json) => {
            const found = npoStreamLinkSubtitles(json);

            if (found !== undefined) {
                streamSubtitles.set(found.productId, found.tracks);
            }
        };
    });

    const loadSubtitle = (url: string): Promise<string | undefined> => {
        const cached = cleanedSubtitles.get(url);

        if (cached !== undefined) {
            return cached;
        }

        const promise = (async () => {
            const response = await originalFetch(url);
            return response.ok ? npoVttDataUrl(await response.text()) : undefined;
        })();
        cleanedSubtitles.set(url, promise);
        // Don't cache network failures.
        promise.catch(() => cleanedSubtitles.delete(url));
        return promise;
    };

    const resolve = async (pathname: string): Promise<{ basename: string; subtitles: VideoDataSubtitleTrack[] }> => {
        const slug = npoEpisodeSlug(pathname);

        if (slug === undefined) {
            return { basename: '', subtitles: [] };
        }

        const detail = await (await originalFetch(npoProgramDetailUrl(slug))).json();
        const basename = npoBasename(detail) ?? slug;
        const productId = detail?.productId;

        if (typeof productId !== 'string') {
            return { basename, subtitles: [] };
        }

        await poll(() => streamSubtitles.has(productId), streamLinkWaitMs, streamLinkPollIntervalMs);
        const tracks = await npoTracks(productId, streamSubtitles.get(productId), loadSubtitle);
        return {
            basename,
            subtitles: tracks.map((track) => trackFromDef({ ...track, extension: 'vtt' })),
        };
    };

    answerSyncedDataRequests('npo-start', resolve);
});
