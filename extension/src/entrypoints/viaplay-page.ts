import { asbError } from '@project/common/util/log';
import type { VideoDataSubtitleTrack, VideoDataSubtitleTrackDef } from '@project/common';
import { trackFromDef } from '@/pages/util';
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
    vttDataUrl,
} from '@/pages/viaplay';
import type { ProgrammePart, ViaplayStream } from '@/pages/viaplay';

const maxCacheEntries = 20;
const streamWaitMs = 5000;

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

const remember = <T>(map: Map<string, T>, key: string, value: T) => {
    map.delete(key);
    map.set(key, value);

    while (map.size > maxCacheEntries) {
        map.delete(map.keys().next().value as string);
    }
};

/** The promise cached under key, or a new one from load. A promise that fails is forgotten. */
const cached = <T>(map: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> => {
    const hit = map.get(key);

    if (hit !== undefined) {
        return hit;
    }

    const promise = load();
    remember(map, key, promise);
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
    const streams = new Map<string, SeenStream>();
    // The parts of the programme in the latest manifest the player loaded from each address, by manifest key.
    const manifests = new Map<string, LoadedManifest>();
    // Content API results, by address.
    const programmes = new Map<string, Promise<Programme>>();
    // Subtitle files moved onto the time of a stream, by subtitle address and manifest load.
    const streamVtts = new Map<string, Promise<string>>();

    // The player reads the stream API's answer with Response.json(). Observe that call for the stream API only, and
    // hand the page back its own promise untouched.
    const originalResponseJson = Response.prototype.json;
    Response.prototype.json = function (this: Response) {
        const value = originalResponseJson.call(this);

        try {
            if (isViaplayStreamRequest(this.url)) {
                value
                    .then((json: unknown) => {
                        const stream = viaplayStream(json);

                        if (stream !== undefined) {
                            remember(streams, stream.guid, { stream, sequence: ++sequence });
                        }
                    })
                    .catch(() => {});
            }
        } catch {
            // Never interfere with the page's own request.
        }

        return value;
    };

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
                            remember(manifests, key, { parts, sequence: ++sequence });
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
        const t0 = Date.now();

        while (true) {
            const seen = streams.get(guid);

            if (seen !== undefined && !seen.stream.ssai) {
                return undefined;
            }

            const manifest = seen === undefined ? undefined : manifestLoadedFor(seen);

            if (manifest !== undefined) {
                return manifest;
            }

            if (Date.now() - t0 >= streamWaitMs) {
                throw new Error(
                    seen === undefined
                        ? 'Viaplay has not started the stream yet'
                        : 'Could not find the ad breaks in the Viaplay stream'
                );
            }

            await new Promise((resolve) => setTimeout(resolve, 100));
        }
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
                asbError('viaplay', 'Failed to resolve subtitles', error);
                dispatch({ error: error instanceof Error ? error.message : String(error) });
            });
        },
        false
    );
});
