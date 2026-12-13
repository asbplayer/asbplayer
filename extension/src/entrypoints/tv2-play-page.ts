import { asbError } from '@project/common/util/log';
import { genericSubtitleDisplayLabel } from '@project/common/util/subtitle-language';
import type { VideoDataSubtitleTrack } from '@project/common';
import { subtitleTracksFromMpdManifest } from '@/pages/mpd-util';
import { trackFromDef } from '@/pages/util';
import {
    fetchSegments,
    isTv2PlayApiUrl,
    stppSegmentsToVtt,
    tv2PlayGuid,
    tv2PlayStream,
    vttDataUrl,
} from '@/pages/tv2-play';
import type { Tv2PlayStream } from '@/pages/tv2-play';

const maxCacheEntries = 20;
const streamWaitMs = 3000;

const remember = <K, V>(map: Map<K, V>, key: K, value: V) => {
    map.delete(key);
    map.set(key, value);

    while (map.size > maxCacheEntries) {
        map.delete(map.keys().next().value as K);
    }
};

export default defineUnlistedScript(() => {
    // The streams the player opened, by episode guid.
    const streams = new Map<string, Tv2PlayStream>();
    // Converted subtitle tracks by manifest URL, so repeated picker opens reuse the same content and track ids.
    const tracksByManifest = new Map<string, Promise<VideoDataSubtitleTrack[]>>();

    // The player reads its play_web_Playback response with Response.json(). Observe that call for TV 2's API only,
    // and hand the page back its own promise untouched.
    const originalFetch = window.fetch.bind(window);
    const originalResponseJson = Response.prototype.json;
    Response.prototype.json = function (this: Response) {
        const value = originalResponseJson.call(this);

        try {
            if (isTv2PlayApiUrl(this.url)) {
                value
                    .then((json: unknown) => {
                        const stream = tv2PlayStream(json);

                        if (stream !== undefined) {
                            remember(streams, stream.guid, stream);
                        }
                    })
                    .catch(() => {});
            }
        } catch {
            // Never interfere with the page's own request.
        }

        return value;
    };

    const convertTracks = async (manifestUrl: string): Promise<VideoDataSubtitleTrack[]> => {
        const manifest = await (await originalFetch(manifestUrl)).text();
        const segmentedTracks = subtitleTracksFromMpdManifest(manifestUrl, manifest, (playlist, label, metadata) =>
            playlist.attributes?.CODECS === 'stpp'
                ? {
                      label: genericSubtitleDisplayLabel(
                          label === (metadata?.language ?? label) ? undefined : label,
                          metadata?.language ?? label,
                          ''
                      ),
                      language: metadata?.language ?? label,
                      url: playlist.segments.map((segment) => segment.resolvedUri),
                      extension: 'vtt',
                  }
                : undefined
        );
        const tracks: VideoDataSubtitleTrack[] = [];

        for (const track of segmentedTracks) {
            const segments = await fetchSegments(track.url as string[], (url) => originalFetch(url));
            const vtt = stppSegmentsToVtt(segments);

            if (vtt !== undefined) {
                tracks.push(
                    trackFromDef({
                        label: track.label,
                        language: track.language,
                        url: vttDataUrl(vtt),
                        extension: 'vtt',
                    })
                );
            }
        }

        return tracks;
    };

    const tracksFor = (manifestUrl: string) => {
        const cached = tracksByManifest.get(manifestUrl);

        if (cached !== undefined) {
            return cached;
        }

        const promise = convertTracks(manifestUrl);
        remember(tracksByManifest, manifestUrl, promise);
        // Don't cache network failures.
        promise.catch(() => tracksByManifest.delete(manifestUrl));
        return promise;
    };

    const waitForStream = async (guid: string) => {
        const t0 = Date.now();

        while (!streams.has(guid) && Date.now() - t0 < streamWaitMs) {
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
    };

    const resolve = async (pathname: string): Promise<{ basename: string; subtitles: VideoDataSubtitleTrack[] }> => {
        const guid = tv2PlayGuid(pathname);

        if (guid === undefined) {
            return { basename: '', subtitles: [] };
        }

        await waitForStream(guid);
        const stream = streams.get(guid);

        if (stream === undefined) {
            return { basename: '', subtitles: [] };
        }

        return { basename: stream.basename, subtitles: await tracksFor(stream.manifestUrl) };
    };

    const dispatch = (detail: { error: string; basename?: string; subtitles?: VideoDataSubtitleTrack[] }) =>
        document.dispatchEvent(new CustomEvent('asbplayer-synced-data', { detail }));

    document.addEventListener(
        'asbplayer-get-synced-data',
        () => {
            void (async () => {
                // Answer with one complete track list. If the player moved on to another episode while resolving,
                // resolve again for the episode now showing.
                let pathname = window.location.pathname;
                let result = await resolve(pathname);

                for (let attempt = 0; attempt < 2 && pathname !== window.location.pathname; ++attempt) {
                    pathname = window.location.pathname;
                    result = await resolve(pathname);
                }

                dispatch({ error: '', ...result });
            })().catch((error) => {
                asbError('tv2-play', 'Failed to resolve subtitles', error);
                dispatch({ error: error instanceof Error ? error.message : String(error) });
            });
        },
        false
    );
});
