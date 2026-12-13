import type { VideoDataSubtitleTrack, VideoDataSubtitleTrackDef } from '@project/common';
import {
    answerSyncedDataRequests,
    BoundedMap,
    observeJsonResponses,
    poll,
    trackFromDef,
    vttDataUrl,
} from '@/pages/util';
import {
    isViaplayStreamRequest,
    viaplayBasename,
    viaplayContentUrl,
    viaplayManifestKey,
    viaplayProductGuid,
    viaplayProgrammeParts,
    viaplayStream,
    viaplayStreamVtt,
    viaplaySubtitleTracks,
} from '@/pages/viaplay';
import type { ProgrammePart, ViaplayStream } from '@/pages/viaplay';

const maxCacheEntries = 20;
const streamWaitMs = 5000;
const streamPollIntervalMs = 100;

interface Programme {
    guid: string | undefined;
    basename: string;
    tracks: VideoDataSubtitleTrackDef[];
}

interface Resolved {
    basename: string;
    subtitles: VideoDataSubtitleTrack[];
}

// Streams and manifests are numbered in the order the player gets them, since a programme played again keeps its
// manifest address while the server picks new ads.
interface SeenStream {
    stream: ViaplayStream;
    sequence: number;
}

interface LoadedManifest {
    parts: ProgrammePart[];
    sequence: number;
}

/** The promise cached under key, or a new one from load. A promise that fails is forgotten. */
const cached = <T>(map: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> => {
    const hit = map.get(key);

    if (hit !== undefined) {
        return hit;
    }

    const promise = load();
    map.set(key, promise);
    promise.catch(() => map.delete(key));
    return promise;
};

const fetchOk = async (url: string, what: string) => {
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`Viaplay ${what} returned status ${response.status}`);
    }

    return response;
};

export default defineUnlistedScript(() => {
    let sequence = 0;
    // The player's latest stream of each product, by guid.
    const streams = new BoundedMap<string, SeenStream>(maxCacheEntries);
    // The parts of the programme in the latest manifest the player loaded from each address, by manifest key.
    const manifests = new BoundedMap<string, LoadedManifest>(maxCacheEntries);
    // Content API results, by address.
    const programmes = new BoundedMap<string, Promise<Programme>>(maxCacheEntries);
    // Subtitle files moved onto the time of a stream, by subtitle address and manifest load.
    const streamVtts = new BoundedMap<string, Promise<string>>(maxCacheEntries);

    // The player reads the stream API's answer with Response.json(). Observe the stream API only.
    observeJsonResponses((url) => {
        if (!isViaplayStreamRequest(url)) return;

        return (json) => {
            const stream = viaplayStream(json);

            if (stream !== undefined) {
                streams.set(stream.guid, { stream, sequence: ++sequence });
            }
        };
    });

    // The player loads its manifest with XMLHttpRequest. Read the manifest once the page's own request has loaded.
    const originalXhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: any[]) {
        try {
            const key = viaplayManifestKey(new URL(url, window.location.href).href);

            if (key !== undefined) {
                this.addEventListener('load', () => {
                    try {
                        if (this.status < 200 || this.status >= 300) {
                            return;
                        }

                        const manifest =
                            this.responseType === 'arraybuffer'
                                ? new TextDecoder().decode(this.response as ArrayBuffer)
                                : this.responseType === '' || this.responseType === 'text'
                                  ? this.responseText
                                  : undefined;
                        const parts = manifest === undefined ? undefined : viaplayProgrammeParts(manifest);

                        if (parts !== undefined) {
                            manifests.set(key, { parts, sequence: ++sequence });
                        }
                    } catch {
                        // Never interfere with the page's own request.
                    }
                });
            }
        } catch {
            // Never interfere with the page's own request.
        }

        // @ts-expect-error - forwarding original arguments verbatim
        return originalXhrOpen.call(this, method, url, ...rest);
    };

    const loadProgramme = async (contentUrl: string): Promise<Programme> => {
        const value = await (await fetchOk(contentUrl, 'content API')).json();
        return {
            guid: viaplayProductGuid(value),
            basename: viaplayBasename(value),
            tracks: viaplaySubtitleTracks(value),
        };
    };

    // The manifest the player loaded for a stream: the latest from any of its addresses, if loaded after the stream.
    const manifestLoadedFor = ({ stream, sequence: streamSequence }: SeenStream) =>
        stream.manifestUrls
            .map((url) => {
                const key = viaplayManifestKey(url);
                return key === undefined ? undefined : manifests.get(key);
            })
            .find((manifest) => manifest !== undefined && manifest.sequence > streamSequence);

    // The manifest the player loaded for its stream of the product, or undefined for a stream without ads. The player
    // asks for the stream as it opens the programme, so wait a little for it if it has not yet.
    const manifestOfStream = async (guid: string): Promise<LoadedManifest | undefined> => {
        await poll(
            () => {
                const seen = streams.get(guid);
                return seen !== undefined && (!seen.stream.ssai || manifestLoadedFor(seen) !== undefined);
            },
            streamWaitMs,
            streamPollIntervalMs
        );
        const seen = streams.get(guid);

        if (seen === undefined) {
            throw new Error('Viaplay has not started the stream yet');
        }

        if (!seen.stream.ssai) {
            return undefined;
        }

        const manifest = manifestLoadedFor(seen);

        if (manifest === undefined) {
            throw new Error('Could not find the ad breaks in the Viaplay stream');
        }

        return manifest;
    };

    const streamTrack = async (track: VideoDataSubtitleTrackDef, manifest: LoadedManifest) => {
        const url = track.url;

        if (typeof url !== 'string') {
            return track;
        }

        const vtt = await cached(streamVtts, `${manifest.sequence} ${url}`, async () =>
            viaplayStreamVtt(await (await fetchOk(url, 'subtitle file')).text(), manifest.parts)
        );
        return { ...track, url: vttDataUrl(vtt) };
    };

    const resolve = async (pathname: string): Promise<Resolved> => {
        const contentUrl = viaplayContentUrl(window.location.hostname, pathname);

        if (contentUrl === undefined) {
            return { basename: '', subtitles: [] };
        }

        const programme = await cached(programmes, contentUrl, () => loadProgramme(contentUrl));
        const manifest = programme.guid === undefined ? undefined : await manifestOfStream(programme.guid);
        const tracks =
            manifest === undefined
                ? programme.tracks
                : await Promise.all(programme.tracks.map((track) => streamTrack(track, manifest)));
        return { basename: programme.basename, subtitles: tracks.map(trackFromDef) };
    };

    answerSyncedDataRequests('viaplay', resolve);
});
