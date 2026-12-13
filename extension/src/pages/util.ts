import { asbError } from '@project/common/util/log';
import type { VideoDataSubtitleTrack, VideoDataSubtitleTrackDef } from '@project/common';

export function extractExtension(url: string, fallback: string) {
    const path = url.split(/[?#]/)[0];
    const dotIndex = path.lastIndexOf('.');
    return dotIndex <= path.lastIndexOf('/') ? fallback : path.substring(dotIndex + 1);
}

const normalizedSubtitleExtensions: Readonly<Record<string, string>> = {
    ass: 'ass',
    dfxp: 'dfxp',
    srt: 'srt',
    ssa: 'ass',
    sup: 'sup',
    ttml: 'ttml2',
    ttml2: 'ttml2',
    vtt: 'vtt',
    webvtt: 'vtt',
};

export function normalizeSubtitleExtension(extension: string): string | undefined {
    return normalizedSubtitleExtensions[extension.trim().toLowerCase()];
}

export function subtitleFileExtensionForUrl(url: string, declaredExtension: string): string {
    return normalizeSubtitleExtension(extractExtension(url, '')) ?? declaredExtension;
}

export function mediaSourceUrl(media: HTMLMediaElement): string | undefined {
    return (
        media.currentSrc ||
        media.src ||
        Array.from(media.querySelectorAll('source')).find((source) => source.src.length > 0)?.src ||
        undefined
    );
}

export function mediaSourceIdentity(media: HTMLMediaElement): unknown {
    return media.srcObject ?? mediaSourceUrl(media) ?? undefined;
}

export async function poll(test: () => boolean, timeout: number = 10000, interval: number = 1000): Promise<boolean> {
    if (test()) {
        return true;
    }

    const t0 = Date.now();
    let passed = false;

    while (!passed && Date.now() < t0 + timeout) {
        await new Promise<void>((loopResolve) => {
            setTimeout(() => {
                passed = test();
                loopResolve();
            }, interval);
        });
    }

    return passed;
}

type SubtitlesByKey = { [key: string]: VideoDataSubtitleTrack[] };

export interface InferHooks {
    onJson?: (
        value: any,
        addTrack: (track: VideoDataSubtitleTrackDef) => void,
        setBasename: (basename: string) => void
    ) => void;
    onRequest?: (
        addTrack: (track: VideoDataSubtitleTrackDef) => void,
        setBasename: (basename: string) => void
    ) => Promise<void>;
    observeResponseJson?: boolean;
    getCacheKey?: () => string;
    waitForBasename: boolean;
}

export const trackFromDef = (def: VideoDataSubtitleTrackDef) => {
    return { id: trackId(def), ...def };
};

export const trackId = (def: VideoDataSubtitleTrackDef) => {
    return `${def.language}:${def.label}:${def.url}`;
};

export const vttDataUrl = (vtt: string) => `data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}`;

/** A map that keeps only the most recently set entries, so a long-lived page script doesn't grow without bound. */
export class BoundedMap<K, V> extends Map<K, V> {
    constructor(private readonly maxEntries: number) {
        super();
    }

    override set(key: K, value: V) {
        // Setting a key again makes it the newest entry.
        super.delete(key);
        super.set(key, value);

        for (const oldestKey of this.keys()) {
            if (this.size <= this.maxEntries) break;
            super.delete(oldestKey);
        }

        return this;
    }
}

/**
 * Observes the JSON bodies the page reads with Response.json(). `handlerForUrl` picks the responses to observe by
 * returning a handler for them. The page gets back its own promise untouched, and an observer that throws never
 * affects it.
 */
export function observeJsonResponses(handlerForUrl: (url: string) => ((json: unknown) => void) | undefined) {
    const originalJson = Response.prototype.json;

    Response.prototype.json = function (this: Response) {
        const value = originalJson.call(this);

        try {
            const handle = handlerForUrl(this.url);
            if (handle) value.then(handle).catch(() => {});
        } catch {
            // Never interfere with the page's own request.
        }

        return value;
    };
}

// How many times a request is resolved again when the page moves to another path while resolving.
const maxPathChangeRetries = 2;

/**
 * Answers each asbplayer-get-synced-data request with one complete asbplayer-synced-data event for the page's
 * path. If the page moves to another path while resolving, it resolves again for the path now showing. An error
 * thrown while resolving is reported in the event.
 */
export function answerSyncedDataRequests(
    logLabel: string,
    resolve: (pathname: string) => Promise<{ basename: string; subtitles: VideoDataSubtitleTrack[] }>
) {
    const dispatch = (detail: { error: string; basename?: string; subtitles?: VideoDataSubtitleTrack[] }) =>
        document.dispatchEvent(new CustomEvent('asbplayer-synced-data', { detail }));

    document.addEventListener(
        'asbplayer-get-synced-data',
        () => {
            void (async () => {
                let pathname = window.location.pathname;
                let result = await resolve(pathname);

                for (let retry = 0; retry < maxPathChangeRetries && pathname !== window.location.pathname; ++retry) {
                    pathname = window.location.pathname;
                    result = await resolve(pathname);
                }

                dispatch({ error: '', ...result });
            })().catch((error) => {
                asbError(logLabel, 'Failed to resolve subtitles', error);
                dispatch({ error: error instanceof Error ? error.message : String(error) });
            });
        },
        false
    );
}

export function inferTracks(
    { onJson, onRequest, observeResponseJson = false, getCacheKey, waitForBasename }: InferHooks,
    timeout?: number
) {
    setTimeout(() => {
        const subtitlesByKey: SubtitlesByKey = {};
        const basenameByKey: { [key: string]: string } = {};
        let trackDataRequestHandled = false;
        const currentCacheKey = () => getCacheKey?.() ?? window.location.pathname;

        if (onJson !== undefined) {
            const handleJson = (value: unknown) => {
                let tracksFound = false;
                let basenameFound = false;

                onJson(
                    value,
                    (track) => {
                        const key = currentCacheKey();

                        if (typeof subtitlesByKey[key] === 'undefined') {
                            subtitlesByKey[key] = [];
                        }

                        const newId = trackId(track);

                        if (subtitlesByKey[key].find((s) => s.id === newId) === undefined) {
                            subtitlesByKey[key].push({ id: newId, ...track });
                            tracksFound = true;
                        }
                    },
                    (theBasename) => {
                        basenameByKey[currentCacheKey()] = theBasename;
                        basenameFound = true;
                    }
                );

                if (trackDataRequestHandled && (tracksFound || basenameFound)) {
                    // Only notify additional tracks after the initial request for track info
                    const key = currentCacheKey();
                    document.dispatchEvent(
                        new CustomEvent('asbplayer-synced-data', {
                            detail: {
                                error: '',
                                basename: basenameByKey[key] ?? '',
                                subtitles: subtitlesByKey[key],
                            },
                        })
                    );
                }
            };

            const originalParse = JSON.parse;

            JSON.parse = function (...args: unknown[]) {
                // @ts-expect-error: forwarding original parse arguments
                const value = originalParse.apply(this, args);
                handleJson(value);

                return value;
            };

            if (observeResponseJson && typeof Response !== 'undefined') {
                const originalResponseJson = Response.prototype.json;

                Response.prototype.json = async function (this: Response) {
                    const value: unknown = await originalResponseJson.call(this);
                    handleJson(value);
                    return value;
                };
            }
        }

        function garbageCollect() {
            const currentKey = currentCacheKey();
            for (const key of Object.keys(subtitlesByKey)) {
                if (key !== currentKey) {
                    delete subtitlesByKey[key];
                }
            }
            for (const key of Object.keys(basenameByKey)) {
                if (key !== currentKey) {
                    delete basenameByKey[key];
                }
            }
        }

        document.addEventListener(
            'asbplayer-get-synced-data',
            () => {
                void (async () => {
                    // Pin the cache key at request-start time so async onRequest callbacks
                    // resolving after a soft-navigation still file their data correctly.
                    const requestKey = currentCacheKey();

                    if (onRequest !== undefined) {
                        void onRequest(
                            (track) => {
                                if (typeof subtitlesByKey[requestKey] === 'undefined') {
                                    subtitlesByKey[requestKey] = [];
                                }

                                const newId = trackId(track);

                                if (subtitlesByKey[requestKey].find((s) => s.id === newId) === undefined) {
                                    subtitlesByKey[requestKey].push({ id: newId, ...track });
                                }
                            },
                            (theBasename) => {
                                basenameByKey[requestKey] = theBasename;
                                if (!trackDataRequestHandled && requestKey === currentCacheKey()) {
                                    // Notify basename even if still waiting for subtitle track info
                                    document.dispatchEvent(
                                        new CustomEvent('asbplayer-synced-data', {
                                            detail: {
                                                error: '',
                                                basename: theBasename,
                                                subtitles: undefined,
                                            },
                                        })
                                    );
                                }
                            }
                        ).catch((error) => asbError('subtitle/source', error));
                    }

                    const ready = () => {
                        const key = currentCacheKey();
                        return (!waitForBasename || (basenameByKey[key] ?? '') !== '') && key in subtitlesByKey;
                    };

                    if (!ready()) {
                        await poll(ready, timeout);
                    }

                    const currentKey = currentCacheKey();
                    document.dispatchEvent(
                        new CustomEvent('asbplayer-synced-data', {
                            detail: {
                                error: '',
                                basename: basenameByKey[currentKey] ?? '',
                                subtitles: subtitlesByKey[currentKey] ?? [],
                            },
                        })
                    );

                    garbageCollect();
                    trackDataRequestHandled = true;
                })().catch((error) => asbError('subtitle/source', error));
            },
            false
        );
    }, 0);
}
