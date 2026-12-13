import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    answerSyncedDataRequests,
    BoundedMap,
    extractExtension,
    inferTracks,
    mediaSourceIdentity,
    mediaSourceUrl,
    observeJsonResponses,
    poll,
    subtitleFileExtensionForUrl,
    trackFromDef,
    trackId,
} from '@project/extension/src/pages/util';

function track(label: string, language: string, url: string | string[]) {
    return { label, language, url, extension: 'vtt' };
}

const deferred = <T>() => {
    let resolve!: (value: T | PromiseLike<T>) => void;
    const promise = new Promise<T>((res) => {
        resolve = res;
    });
    return { promise, resolve };
};

describe('extractExtension', () => {
    it('returns the fallback when there is no extension', () => {
        expect(extractExtension('/path/to/subtitles', 'vtt')).toBe('vtt');
        expect(extractExtension('https://cdn.example/path/to/subtitles?token=abc', 'vtt')).toBe('vtt');
        expect(extractExtension('https://cdn.example/path.with.dots/subtitles', 'srt')).toBe('srt');
    });

    it('extracts a plain extension for 1 item', () => {
        expect(extractExtension('https://example.com/path/to/subtitles.srt', 'vtt')).toBe('srt');
    });

    it('extracts the extension for 2 common URL variants with multiple dots and query strings', () => {
        expect(extractExtension('https://example.com/path.to/subtitles.ass?token=abc', 'vtt')).toBe('ass');
        expect(extractExtension('https://example.com/path/file.vtt?lang=ja', 'srt')).toBe('vtt');
    });
});

describe('subtitleFileExtensionForUrl', () => {
    it('normalizes supported aliases from manifest segment URLs', () => {
        expect(subtitleFileExtensionForUrl('https://example.com/subtitle.WEBVTT', 'vtt')).toBe('vtt');
        expect(subtitleFileExtensionForUrl('https://example.com/subtitle.ssa', 'ass')).toBe('ass');
        expect(subtitleFileExtensionForUrl('https://example.com/subtitle.sup', 'vtt')).toBe('sup');
    });

    it('preserves the declared format when a segment suffix is not independently supported', () => {
        expect(subtitleFileExtensionForUrl('https://example.com/subtitle.xml', 'ttml2')).toBe('ttml2');
        expect(subtitleFileExtensionForUrl('https://example.com/subtitle', 'dfxp')).toBe('dfxp');
    });
});

describe('mediaSourceIdentity', () => {
    it('uses the selected current source when source attributes are no longer present', () => {
        const video = document.createElement('video');
        Object.defineProperty(video, 'currentSrc', {
            configurable: true,
            value: 'https://example.com/selected-video.m3u8',
        });

        expect(mediaSourceUrl(video)).toBe('https://example.com/selected-video.m3u8');
        expect(mediaSourceIdentity(video)).toBe('https://example.com/selected-video.m3u8');
    });

    it('uses a child source when the media element has no direct source', () => {
        const video = document.createElement('video');
        const source = document.createElement('source');
        source.src = 'https://example.com/episode-1.m3u8';
        video.append(source);

        expect(mediaSourceUrl(video)).toBe('https://example.com/episode-1.m3u8');
        expect(mediaSourceIdentity(video)).toBe('https://example.com/episode-1.m3u8');
    });

    it('uses the first non-empty child source', () => {
        const video = document.createElement('video');
        const emptySource = document.createElement('source');
        const populatedSource = document.createElement('source');
        populatedSource.src = 'https://example.com/episode-2.m3u8';
        video.append(emptySource, populatedSource);

        expect(mediaSourceUrl(video)).toBe('https://example.com/episode-2.m3u8');
        expect(mediaSourceIdentity(video)).toBe('https://example.com/episode-2.m3u8');
    });

    it('uses srcObject when no URL source is available', () => {
        const video = document.createElement('video');
        const stream = {} as MediaStream;
        Object.defineProperty(video, 'srcObject', { configurable: true, value: stream });

        expect(mediaSourceIdentity(video)).toBe(stream);
    });

    it('uses the active srcObject instead of a stale URL attribute', () => {
        const video = document.createElement('video');
        const stream = {} as MediaStream;
        video.src = 'https://example.com/old-video.mp4';
        Object.defineProperty(video, 'srcObject', { configurable: true, value: stream });

        expect(mediaSourceUrl(video)).toBe('https://example.com/old-video.mp4');
        expect(mediaSourceIdentity(video)).toBe(stream);
    });
});

describe('poll', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('resolves immediately and stops polling after the condition passes', async () => {
        let calls = 0;

        const promise = poll(() => {
            calls++;
            return true;
        }, 5000);
        await expect(promise).resolves.toBe(true);
        await vi.advanceTimersByTimeAsync(10000);

        expect(calls).toBe(1);
    });

    it('resolves after the condition passes on the second poll', async () => {
        let calls = 0;
        const promise = poll(() => ++calls >= 2, 2500);

        await vi.advanceTimersByTimeAsync(1000);

        await expect(promise).resolves.toBe(true);
        expect(calls).toBe(2);
    });

    it('returns false when the timeout expires', async () => {
        let calls = 0;
        const promise = poll(() => {
            calls++;
            return false;
        }, 1500);

        await vi.advanceTimersByTimeAsync(2000);

        await expect(promise).resolves.toBe(false);
        expect(calls).toBe(3);
    });

    it('polls at the given interval', async () => {
        let calls = 0;
        const promise = poll(() => ++calls >= 3, 1000, 100);

        await vi.advanceTimersByTimeAsync(200);

        await expect(promise).resolves.toBe(true);
        expect(calls).toBe(3);
    });
});

describe('BoundedMap', () => {
    it('forgets the oldest entries past its size', () => {
        const map = new BoundedMap<string, number>(2);
        map.set('a', 1).set('b', 2).set('c', 3);

        expect([...map.keys()]).toEqual(['b', 'c']);
    });

    it('makes a key set again the newest entry', () => {
        const map = new BoundedMap<string, number>(2);
        map.set('a', 1).set('b', 2).set('a', 3).set('c', 4);

        expect([...map.entries()]).toEqual([
            ['a', 3],
            ['c', 4],
        ]);
    });
});

describe('observeJsonResponses', () => {
    const originalResponse = globalThis.Response;
    // A fresh class per test, since observeJsonResponses patches its prototype.
    const responseClass = () =>
        class {
            constructor(
                readonly url: string,
                readonly body: Promise<unknown>
            ) {}

            json() {
                return this.body;
            }
        };
    let TestResponse: ReturnType<typeof responseClass>;

    beforeEach(() => {
        TestResponse = responseClass();
        Object.defineProperty(globalThis, 'Response', { configurable: true, writable: true, value: TestResponse });
    });

    afterEach(() => {
        Object.defineProperty(globalThis, 'Response', { configurable: true, writable: true, value: originalResponse });
    });

    it('hands the page its own promise and passes the JSON of chosen responses to their handler', async () => {
        const observed: unknown[] = [];
        observeJsonResponses((url) =>
            url === 'https://api.example/subtitles' ? (json) => observed.push(json) : undefined
        );

        const body = Promise.resolve({ subtitles: ['da'] });
        const value = new TestResponse('https://api.example/subtitles', body).json();
        await new TestResponse('https://api.example/other', Promise.resolve({ other: true })).json();

        expect(value).toBe(body);
        await expect(value).resolves.toEqual({ subtitles: ['da'] });
        expect(observed).toEqual([{ subtitles: ['da'] }]);
    });

    it('never lets a failing observer affect the page', async () => {
        observeJsonResponses((url) => {
            if (url.endsWith('/choose')) throw new Error('choosing failed');

            return () => {
                throw new Error('handling failed');
            };
        });

        await expect(new TestResponse('https://api.example/choose', Promise.resolve(1)).json()).resolves.toBe(1);
        await expect(new TestResponse('https://api.example/handle', Promise.resolve(2)).json()).resolves.toBe(2);
    });

    it("leaves a body that doesn't parse to the page", async () => {
        const handle = vi.fn();
        observeJsonResponses(() => handle);

        await expect(
            new TestResponse('https://api.example/subtitles', Promise.reject(new Error('bad JSON'))).json()
        ).rejects.toThrow('bad JSON');
        expect(handle).not.toHaveBeenCalled();
    });
});

describe('answerSyncedDataRequests', () => {
    const originalPath = window.location.pathname;
    let requestListener: (() => void) | undefined;
    let dispatchedDetails: unknown[];

    const requestSyncedData = () => requestListener?.();
    const syncedData = (basename: string) => ({
        basename,
        subtitles: [trackFromDef(track('Dansk', 'da', `${basename}.vtt`))],
    });

    beforeEach(() => {
        history.replaceState({}, '', '/watch/1');
        requestListener = undefined;
        dispatchedDetails = [];
        vi.spyOn(document, 'addEventListener').mockImplementation(
            (type: string, listener: EventListenerOrEventListenerObject) => {
                if (type === 'asbplayer-get-synced-data' && typeof listener === 'function') {
                    requestListener = () => listener(new Event(type));
                }
            }
        );
        vi.spyOn(document, 'dispatchEvent').mockImplementation((event: Event) => {
            dispatchedDetails.push((event as CustomEvent).detail);
            return true;
        });
    });

    afterEach(() => {
        history.replaceState({}, '', originalPath || '/');
        vi.restoreAllMocks();
    });

    it('answers with the synced data of the current path', async () => {
        answerSyncedDataRequests('test', async (pathname) => syncedData(pathname));

        requestSyncedData();

        await vi.waitFor(() => expect(dispatchedDetails).toEqual([{ error: '', ...syncedData('/watch/1') }]));
    });

    it('resolves again for the path now showing when the page moved on meanwhile', async () => {
        const firstPath = deferred<ReturnType<typeof syncedData>>();
        const resolve = vi.fn((pathname: string) =>
            pathname === '/watch/1' ? firstPath.promise : Promise.resolve(syncedData(pathname))
        );
        answerSyncedDataRequests('test', resolve);

        requestSyncedData();
        history.replaceState({}, '', '/watch/2');
        firstPath.resolve(syncedData('/watch/1'));

        await vi.waitFor(() => expect(dispatchedDetails).toEqual([{ error: '', ...syncedData('/watch/2') }]));
        expect(resolve.mock.calls.map(([pathname]) => pathname)).toEqual(['/watch/1', '/watch/2']);
    });

    it('answers after two retries when the path keeps changing', async () => {
        let page = 1;
        const resolve = vi.fn(async (pathname: string) => {
            history.replaceState({}, '', `/watch/${++page}`);
            return syncedData(pathname);
        });
        answerSyncedDataRequests('test', resolve);

        requestSyncedData();

        await vi.waitFor(() => expect(dispatchedDetails).toEqual([{ error: '', ...syncedData('/watch/3') }]));
        expect(resolve).toHaveBeenCalledTimes(3);
    });

    it('reports an error thrown while resolving', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        answerSyncedDataRequests('test', async () => {
            throw new Error('API unavailable');
        });

        requestSyncedData();

        await vi.waitFor(() => expect(dispatchedDetails).toEqual([{ error: 'API unavailable' }]));
    });
});

describe('track helpers', () => {
    it('builds deterministic ids from track definitions', () => {
        expect(trackId(track('English', 'en', 'https://example.com/en.vtt'))).toBe(
            'en:English:https://example.com/en.vtt'
        );
        expect(trackId(track('English', 'en', ['https://example.com/en-1.vtt', 'https://example.com/en-2.vtt']))).toBe(
            'en:English:https://example.com/en-1.vtt,https://example.com/en-2.vtt'
        );
    });

    it('adds the computed id when building a track from a definition', () => {
        expect(trackFromDef(track('Japanese', 'ja', 'https://example.com/ja.vtt'))).toEqual({
            id: 'ja:Japanese:https://example.com/ja.vtt',
            label: 'Japanese',
            language: 'ja',
            url: 'https://example.com/ja.vtt',
            extension: 'vtt',
        });
    });
});

describe('inferTracks', () => {
    const originalParse = JSON.parse;
    const originalPath = window.location.pathname;
    let requestHandler: ((event: Event) => Promise<void>) | undefined;
    let dispatchedDetails: any[];

    beforeEach(() => {
        vi.useFakeTimers();
        history.replaceState({}, '', '/first');
        requestHandler = undefined;
        dispatchedDetails = [];
        vi.spyOn(document, 'addEventListener').mockImplementation(
            (type: string, listener: EventListenerOrEventListenerObject) => {
                if (type === 'asbplayer-get-synced-data') {
                    requestHandler =
                        typeof listener === 'function'
                            ? async (event: Event) => {
                                  listener(event);
                              }
                            : async (event: Event) => listener.handleEvent(event);
                }
            }
        );
        vi.spyOn(document, 'dispatchEvent').mockImplementation((event: Event) => {
            dispatchedDetails.push((event as CustomEvent).detail);
            return true;
        });
    });

    afterEach(() => {
        JSON.parse = originalParse;
        history.replaceState({}, '', originalPath || '/');
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('dedupes requested tracks and emits basename before the final synced payload when not waiting for basename', async () => {
        inferTracks(
            {
                onRequest: async (addTrack, setBasename) => {
                    setBasename('Episode 1');
                    addTrack(track('English', 'en', 'https://example.com/en.vtt'));
                    addTrack(track('English', 'en', 'https://example.com/en.vtt'));
                    addTrack(track('Japanese', 'ja', 'https://example.com/ja.vtt'));
                },
                waitForBasename: false,
            },
            1000
        );

        await vi.runOnlyPendingTimersAsync();
        await requestHandler?.(new Event('asbplayer-get-synced-data'));

        expect(dispatchedDetails).toEqual([
            { error: '', basename: 'Episode 1', subtitles: undefined },
            {
                error: '',
                basename: 'Episode 1',
                subtitles: [
                    {
                        id: 'en:English:https://example.com/en.vtt',
                        label: 'English',
                        language: 'en',
                        url: 'https://example.com/en.vtt',
                        extension: 'vtt',
                    },
                    {
                        id: 'ja:Japanese:https://example.com/ja.vtt',
                        label: 'Japanese',
                        language: 'ja',
                        url: 'https://example.com/ja.vtt',
                        extension: 'vtt',
                    },
                ],
            },
        ]);
    });

    it('waits for the basename to arrive through JSON.parse when configured to do so', async () => {
        inferTracks(
            {
                onJson: (value, _addTrack, setBasename) => {
                    if (value.basename) {
                        setBasename(value.basename);
                    }
                },
                onRequest: async (addTrack) => {
                    addTrack(track('English', 'en', 'https://example.com/en.vtt'));
                },
                waitForBasename: true,
            },
            2000
        );

        await vi.runOnlyPendingTimersAsync();
        const requestPromise = requestHandler?.(new Event('asbplayer-get-synced-data'));
        JSON.parse('{"basename":"Episode 2"}');
        await vi.advanceTimersByTimeAsync(1000);
        await requestPromise;

        expect(dispatchedDetails).toEqual([
            {
                error: '',
                basename: 'Episode 2',
                subtitles: [
                    {
                        id: 'en:English:https://example.com/en.vtt',
                        label: 'English',
                        language: 'en',
                        url: 'https://example.com/en.vtt',
                        extension: 'vtt',
                    },
                ],
            },
        ]);
    });

    it('emits additional synced data when JSON.parse discovers a new track after the initial request', async () => {
        inferTracks(
            {
                onJson: (value, addTrack, setBasename) => {
                    if (value.basename) {
                        setBasename(value.basename);
                    }
                    if (value.track) {
                        addTrack(value.track);
                    }
                },
                onRequest: async (addTrack, setBasename) => {
                    setBasename('Episode 3');
                    addTrack(track('English', 'en', 'https://example.com/en.vtt'));
                },
                waitForBasename: false,
            },
            1000
        );

        await vi.runOnlyPendingTimersAsync();
        await requestHandler?.(new Event('asbplayer-get-synced-data'));
        JSON.parse(
            '{"track":{"label":"Japanese","language":"ja","url":"https://example.com/ja.vtt","extension":"vtt"}}'
        );
        const dispatchCountAfterNewTrack = dispatchedDetails.length;
        JSON.parse(
            '{"track":{"label":"Japanese","language":"ja","url":"https://example.com/ja.vtt","extension":"vtt"}}'
        );

        expect(dispatchedDetails[dispatchCountAfterNewTrack - 1]).toEqual({
            error: '',
            basename: 'Episode 3',
            subtitles: [
                {
                    id: 'en:English:https://example.com/en.vtt',
                    label: 'English',
                    language: 'en',
                    url: 'https://example.com/en.vtt',
                    extension: 'vtt',
                },
                {
                    id: 'ja:Japanese:https://example.com/ja.vtt',
                    label: 'Japanese',
                    language: 'ja',
                    url: 'https://example.com/ja.vtt',
                    extension: 'vtt',
                },
            ],
        });
        expect(dispatchedDetails).toHaveLength(dispatchCountAfterNewTrack);
    });

    it('times out to an empty subtitle list when no tracks are discovered', async () => {
        inferTracks({ waitForBasename: false }, 1000);

        await vi.runOnlyPendingTimersAsync();
        const requestPromise = requestHandler?.(new Event('asbplayer-get-synced-data'));
        await vi.advanceTimersByTimeAsync(1000);
        await requestPromise;

        expect(dispatchedDetails).toEqual([{ error: '', basename: '', subtitles: [] }]);
    });

    it('garbage collects inferred tracks for paths that are no longer current', async () => {
        let requestCount = 0;
        inferTracks(
            {
                onRequest: async (addTrack) => {
                    requestCount++;
                    if (requestCount === 1) {
                        addTrack(track('English', 'en', 'https://example.com/en.vtt'));
                    } else if (requestCount === 2) {
                        addTrack(track('Japanese', 'ja', 'https://example.com/ja.vtt'));
                    }
                },
                waitForBasename: false,
            },
            1000
        );

        await vi.runOnlyPendingTimersAsync();
        await requestHandler?.(new Event('asbplayer-get-synced-data'));
        expect(
            dispatchedDetails[dispatchedDetails.length - 1].subtitles.map((subtitle: any) => subtitle.language)
        ).toEqual(['en']);

        history.replaceState({}, '', '/second');
        await requestHandler?.(new Event('asbplayer-get-synced-data'));
        expect(
            dispatchedDetails[dispatchedDetails.length - 1].subtitles.map((subtitle: any) => subtitle.language)
        ).toEqual(['ja']);

        history.replaceState({}, '', '/first');
        const requestPromise = requestHandler?.(new Event('asbplayer-get-synced-data'));
        await vi.advanceTimersByTimeAsync(1000);
        await requestPromise;

        expect(dispatchedDetails[dispatchedDetails.length - 1]).toEqual({ error: '', basename: '', subtitles: [] });
    });

    it('files tracks from a late async request under the request path after navigation', async () => {
        const request = deferred<void>();
        inferTracks(
            {
                onRequest: async (addTrack) => {
                    await request.promise;
                    addTrack(track('English', 'en', 'https://example.com/en.vtt'));
                },
                waitForBasename: false,
            },
            1000
        );

        await vi.runOnlyPendingTimersAsync();
        void requestHandler?.(new Event('asbplayer-get-synced-data'));
        history.replaceState({}, '', '/second');

        request.resolve();
        await Promise.resolve();
        history.replaceState({}, '', '/first');
        await vi.advanceTimersByTimeAsync(1000);

        expect(dispatchedDetails[dispatchedDetails.length - 1]).toEqual({
            error: '',
            basename: '',
            subtitles: [
                {
                    id: 'en:English:https://example.com/en.vtt',
                    label: 'English',
                    language: 'en',
                    url: 'https://example.com/en.vtt',
                    extension: 'vtt',
                },
            ],
        });
    });

    it('observes Response.json, dedupes tracks across JSON hooks, and separates custom cache keys', async () => {
        const originalResponse = globalThis.Response;

        class TestResponse {
            constructor(private readonly value: unknown) {}

            async json() {
                return this.value;
            }
        }

        Object.defineProperty(globalThis, 'Response', {
            configurable: true,
            writable: true,
            value: TestResponse,
        });

        try {
            history.replaceState({}, '', '/video/BV1test?p=1');
            inferTracks({
                onJson: (value, addTrack) => {
                    const inferredTrack = (value as { track?: ReturnType<typeof track> }).track;

                    if (inferredTrack !== undefined) {
                        addTrack(inferredTrack);
                    }
                },
                onRequest: async (_addTrack, setBasename) => setBasename(document.title),
                observeResponseJson: true,
                getCacheKey: () =>
                    `${window.location.pathname}?p=${new URLSearchParams(window.location.search).get('p') ?? '1'}`,
                waitForBasename: false,
            });
            await vi.runOnlyPendingTimersAsync();

            const firstTrack = track('First part', 'ja', 'https://example.com/first.json');
            JSON.parse(JSON.stringify({ track: firstTrack }));

            const ResponseConstructor = globalThis.Response as unknown as new (value: unknown) => TestResponse;
            await new ResponseConstructor({ track: firstTrack }).json();
            await requestHandler?.(new Event('asbplayer-get-synced-data'));
            await Promise.resolve();

            expect(dispatchedDetails[dispatchedDetails.length - 1].subtitles).toEqual([
                expect.objectContaining(firstTrack),
            ]);

            history.replaceState({}, '', '/video/BV1test?p=2');
            const secondTrack = track('Second part', 'zh-CN', 'https://example.com/second.json');
            await new ResponseConstructor({ track: secondTrack }).json();

            expect(dispatchedDetails[dispatchedDetails.length - 1].subtitles).toEqual([
                expect.objectContaining(secondTrack),
            ]);
        } finally {
            Object.defineProperty(globalThis, 'Response', {
                configurable: true,
                writable: true,
                value: originalResponse,
            });
        }
    });
});
