import { genericSubtitleDisplayLabel } from '@project/common/util/subtitle-language';
import type { VideoDataSubtitleTrack } from '@project/common';
import { subtitleTracksFromMpdManifest } from '@/pages/mpd-util';
import {
    answerSyncedDataRequests,
    BoundedMap,
    observeJsonResponses,
    poll,
    trackFromDef,
    vttDataUrl,
} from '@/pages/util';
import { fetchSegments, isTv2PlayApiUrl, stppSegmentsToVtt, tv2PlayGuid, tv2PlayStream } from '@/pages/tv2-play';
import type { Tv2PlayStream } from '@/pages/tv2-play';

const maxCacheEntries = 20;
const streamWaitMs = 3000;
const streamPollIntervalMs = 100;

export default defineUnlistedScript(() => {
    // The streams the player opened, by episode guid.
    const streams = new BoundedMap<string, Tv2PlayStream>(maxCacheEntries);
    // Converted subtitle tracks by manifest URL, so repeated picker opens reuse the same content and track ids.
    const tracksByManifest = new BoundedMap<string, Promise<VideoDataSubtitleTrack[]>>(maxCacheEntries);
    const originalFetch = window.fetch.bind(window);

    // The player reads its play_web_Playback response with Response.json(). Observe TV 2's API only.
    observeJsonResponses((url) => {
        if (!isTv2PlayApiUrl(url)) return;

        return (json) => {
            const stream = tv2PlayStream(json);

            if (stream !== undefined) {
                streams.set(stream.guid, stream);
            }
        };
    });

    const convertTracks = async (manifestUrl: string): Promise<VideoDataSubtitleTrack[]> => {
        const manifest = await (await originalFetch(manifestUrl)).text();
        const segmentedTracks = subtitleTracksFromMpdManifest(manifestUrl, manifest, (playlist, label, metadata) =>
            String(playlist.attributes?.CODECS).startsWith('stpp')
                ? {
                      label: genericSubtitleDisplayLabel(
                          // TV 2 writes "(CC)"; asbplayer shows a detail bare, as in "Dansk · SDH".
                          label === (metadata?.language ?? label) ? undefined : label.replace(/[()]/g, ''),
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
        tracksByManifest.set(manifestUrl, promise);
        // Don't cache network failures.
        promise.catch(() => tracksByManifest.delete(manifestUrl));
        return promise;
    };

    const resolve = async (pathname: string): Promise<{ basename: string; subtitles: VideoDataSubtitleTrack[] }> => {
        const guid = tv2PlayGuid(pathname);

        if (guid === undefined) {
            return { basename: '', subtitles: [] };
        }

        // The player may not have fetched the episode's stream yet.
        await poll(() => streams.has(guid), streamWaitMs, streamPollIntervalMs);
        const stream = streams.get(guid);

        if (stream === undefined) {
            return { basename: '', subtitles: [] };
        }

        return { basename: stream.basename, subtitles: await tracksFor(stream.manifestUrl) };
    };

    answerSyncedDataRequests('tv2-play', resolve);
});
