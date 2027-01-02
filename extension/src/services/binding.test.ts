import { File as NodeFile, Blob as NodeBlob } from 'node:buffer';
import { ReadableStream } from 'node:stream/web';
import { TextDecoder, TextEncoder } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { AutoPausePreference, PlayMode, PostMineAction, SubtitleHtml, VideoDataUiOpenReason } from '@project/common';
import type {
    AnkiDialogSettings,
    ExtensionSyncMessage,
    ConfirmedVideoDataSubtitleTrack,
    Message,
    VideoDataUiBridgeConfirmMessage,
    VideoDataUiModel,
    IndexedSubtitleModel,
    LoadableSubtitleTrack,
    SubtitleSourceMessage,
    SubtitleSourceToVideoMessage,
    OffsetToVideoMessage,
    DictionaryRequestStatisticsMineSentencesMessage,
    RequestPlaybackStateResponse,
} from '@project/common';
import { defaultSettings, SubtitleListPreference, TokenStatus } from '@project/common/settings';
import type { DictionaryTrack } from '@project/common/settings';
import Binding from '@project/extension/src/services/binding';
import type { BindingOptions } from '@project/extension/src/services/binding';
import {
    CrunchyrollBindingBehavior,
    DisneyPlusBindingBehavior,
    HboMaxBindingBehavior,
    NetflixBindingBehavior,
    YouTubeBindingBehavior,
} from '@project/extension/src/services/binding-behaviors';
import type { PageBindingBehavior } from '@project/extension/src/services/binding-behaviors';
import type ActualVideoDataSyncController from '@project/extension/src/controllers/video-data-sync-controller';
import { MockStorageArea } from '@project/extension/src/services/mock-storage-area';
import { OverlayLayoutCoordinator } from '@project/extension/src/services/overlay-layout-coordinator';
import { uiFrameForHtml } from '@project/extension/src/services/ui-frame';
import { subtitleReference } from '@project/common/subtitle-reader/subtitle-stream';
import type { InternalToken } from '@project/common/annotations/render-annotations';
import { MediaSources } from '@project/common/media-sources';
import SubtitleReader from '@project/common/subtitle-reader/subtitle-reader';

// `vi.mock` factories run before the module body, so shared state must use `vi.hoisted`.
// Load the real controller lazily: its import needs the `browser` global set in `beforeEach`.
const syncControllerMock = vi.hoisted(() => ({
    useRealController: false,
    actualController: undefined as typeof ActualVideoDataSyncController | undefined,
}));

import type { NotificationInput } from '@project/extension/src/services/notification-stack-controller';

const bindingOptions = (
    hasPageScript: boolean,
    videoSrcChangesIndicateNewVideo: boolean,
    pageBehavior?: PageBindingBehavior
): BindingOptions => ({
    hasPageScript,
    videoSrcChangesIndicateNewVideo,
    pageBehavior,
});

vi.mock('@project/extension/src/services/localization-fetcher', () => ({
    fetchLocalization: vi.fn(async () => ({})),
}));
vi.mock('@project/extension/src/services/i18n', () => ({
    i18nInit: vi.fn(async () => undefined),
}));
vi.mock('i18next', () => {
    const translate = (key: string) => key;
    // Sources use both the default and named `t` exports.
    return { __esModule: true, default: { t: translate }, t: translate };
});
vi.mock('@project/extension/src/services/build-flags', () => ({
    isFirefoxBuild: false,
}));
vi.mock('@project/extension/src/controllers/anki-ui-controller', () => ({
    __esModule: true,
    default: class AnkiUiController {
        settings?: AnkiDialogSettings;

        updateSettings(settings: AnkiDialogSettings) {
            this.settings = settings;
        }
    },
}));
vi.mock('@project/extension/src/controllers/controls-controller', () => ({
    __esModule: true,
    default: class ControlsController {
        hide() {
            return Promise.resolve();
        }
        show() {}
    },
}));
vi.mock('@project/extension/src/controllers/drag-controller', () => ({
    __esModule: true,
    default: class DragController {
        bind() {}
        unbind() {}
    },
}));
vi.mock('@project/extension/src/controllers/mobile-gesture-controller', () => ({
    MobileGestureController: class MobileGestureController {
        bind() {}
        unbind() {}
    },
}));
vi.mock('@project/extension/src/controllers/mobile-video-overlay-controller', () => ({
    MobileVideoOverlayController: class MobileVideoOverlayController {
        bind() {}
        unbind() {}
        disposeOverlay() {}
        setPlaybackModes() {}
        show() {}
        async updateModel() {}
    },
}));
vi.mock('@project/extension/src/controllers/notification-dialog-controller', () => ({
    __esModule: true,
    default: class NotificationDialogController {
        showing = false;
        onClose?: () => void;
        hide() {}
        async show() {}
        unbind() {}
    },
}));
vi.mock('@project/extension/src/controllers/bulk-export-controller', () => ({
    __esModule: true,
    default: class BulkExportController {
        bind() {}
        unbind() {}
    },
}));
vi.mock('@project/extension/src/controllers/video-data-sync-controller', () => {
    return {
        __esModule: true,
        default: class VideoDataSyncController {
            constructor(...args: ConstructorParameters<typeof ActualVideoDataSyncController>) {
                if (syncControllerMock.useRealController) {
                    const Controller = syncControllerMock.actualController;
                    if (Controller === undefined) {
                        throw new Error('The real video data sync controller was not loaded');
                    }
                    return new Controller(...args);
                }
            }
            pickerVisible = false;
            openedLocation: string | undefined = undefined;
            requestSubtitles: ActualVideoDataSyncController['requestSubtitles'] = async () => {};
            cancelSubtitleLoad: ActualVideoDataSyncController['cancelSubtitleLoad'] = () => {};
            updateSettings: ActualVideoDataSyncController['updateSettings'] = () => {};
            unbind() {}
        },
    };
});
vi.mock('@project/extension/src/services/ui-frame', () => ({ uiFrameForHtml: vi.fn() }));
vi.mock('@project/extension/src/services/pages', () => ({
    currentPageDelegate: async () => ({ config: {}, isVideoPage: () => true, canAutoSync: () => false }),
}));

vi.mock('@project/extension/src/services/key-bindings', () => ({
    __esModule: true,
    default: class KeyBindings {
        bind() {}
        setKeyBindSet() {}
        unbind() {}
    },
}));

const makeSubtitle = (overrides: Partial<IndexedSubtitleModel> = {}): IndexedSubtitleModel => {
    const start = overrides.start ?? 0;
    const end = overrides.end ?? 1000;
    return {
        text: 'subtitle',
        start,
        end,
        originalStart: start,
        originalEnd: end,
        track: 0,
        index: 0,
        ...overrides,
    };
};

describe('Binding playback mode integration', () => {
    const runtimeListeners = new Set<(request: any, sender: any, sendResponse: (response?: any) => void) => void>();
    let storage: MockStorageArea;
    let sendRuntimeMessage: Mock<() => Promise<void>>;
    let pickerMessage: (message: Message) => void;
    let pickerStates: Partial<VideoDataUiModel>[];
    const originalFetch = globalThis.fetch;
    const originalDecoder = globalThis.TextDecoder;
    const originalFile = globalThis.File;
    const originalBlob = globalThis.Blob;

    type FrameTestVideo = HTMLVideoElement & { presentFrame(timestampMs: number): void };

    const createVideo = ({ width = 1920, height = 1080 }: { width?: number; height?: number } = {}): FrameTestVideo => {
        const video = document.createElement('video') as FrameTestVideo;
        let nextFrameHandle = 1;
        const frameCallbacks = new Map<number, VideoFrameRequestCallback>();
        video.src = 'https://example.com/video.mp4';
        Object.defineProperties(video, {
            readyState: { configurable: true, value: HTMLMediaElement.HAVE_ENOUGH_DATA },
            duration: { configurable: true, value: 120 },
            videoWidth: { configurable: true, value: width },
            videoHeight: { configurable: true, value: height },
            paused: { configurable: true, value: false, writable: true },
            requestVideoFrameCallback: {
                configurable: true,
                value: (callback: VideoFrameRequestCallback) => {
                    const handle = nextFrameHandle++;
                    frameCallbacks.set(handle, callback);
                    return handle;
                },
            },
            cancelVideoFrameCallback: {
                configurable: true,
                value: (handle: number) => frameCallbacks.delete(handle),
            },
            presentFrame: {
                configurable: true,
                value: (timestampMs: number) => {
                    video.currentTime = timestampMs / 1000;
                    const callbacks = [...frameCallbacks.values()];
                    frameCallbacks.clear();
                    for (const callback of callbacks) {
                        callback(0, {
                            presentationTime: 0,
                            expectedDisplayTime: 0,
                            width: 0,
                            height: 0,
                            mediaTime: video.currentTime,
                            presentedFrames: 1,
                            processingDuration: 0,
                        });
                    }
                },
            },
        });
        return video;
    };

    const flushPlaybackTiming = async () => {
        await vi.advanceTimersByTimeAsync(0);
    };

    // Prefer this over `vi.advanceTimersByTimeAsync` for large spans: the
    // async variant yields the real event loop once per fired timer, and while
    // a video plays the timing driver polls every 50ms, so advancing 10s
    // virtual costs ~0.5s of real time per test. The flush drains the async
    // continuations the ticks kick off.
    const advancePlaybackTimers = async (ms: number) => {
        vi.advanceTimersByTime(ms);
        await flushPlaybackTiming();
    };

    const spyOnBindingNotification = (binding: Binding) => {
        const notify = vi.spyOn(binding, 'notification').mockImplementation((input) => input.key);
        const lastResume = (): NotificationInput => {
            const call = notify.mock.calls.findLast(([input]) => input.key === 'resume-playback-position');
            if (!call) throw new Error('Expected a resume notification');
            return call[0];
        };
        return { notify, lastResume };
    };

    const sendSubtitles = (binding: Binding, subtitles: IndexedSubtitleModel[], names = ['subtitles.srt']) => {
        const request = {
            sender: 'asbplayer-extension-to-video',
            src: binding.registeredVideoSrc,
            message: {
                command: 'subtitles',
                value: subtitles,
                name: 'subtitles.srt',
                names,
            },
        };
        for (const listener of runtimeListeners) listener(request, {}, () => undefined);
    };

    const sendPlaybackRate = (binding: Binding, value: number) => {
        const request = {
            sender: 'asbplayer-extension-to-video',
            src: binding.registeredVideoSrc,
            message: { command: 'playbackRate', value },
        };
        for (const listener of runtimeListeners) listener(request, {}, () => undefined);
    };

    const requestSourceSnapshot = (binding: Binding) => {
        const callCount = sendRuntimeMessage.mock.calls.length;
        for (const listener of runtimeListeners) {
            listener(
                {
                    sender: 'asbplayer-extension-to-video',
                    src: binding.registeredVideoSrc,
                    message: { command: 'requestSubtitleSource' },
                },
                {},
                () => undefined
            );
        }
        const calls = sendRuntimeMessage.mock.calls as unknown as [{ message?: SubtitleSourceMessage }][];
        const message = calls
            .slice(callCount)
            .map(([command]) => command.message)
            .find((message) => message?.command === 'subtitleSource' && message.update.type === 'snapshot');
        if (message?.update.type !== 'snapshot') throw new Error('Expected subtitle source snapshot');
        return message.update;
    };

    const sendPlayMode = (binding: Binding, playMode: PlayMode) => {
        const request = {
            sender: 'asbplayer-extension-to-video',
            src: binding.registeredVideoSrc,
            message: { command: 'playMode', playMode },
        };
        for (const listener of runtimeListeners) listener(request, {}, () => undefined);
    };

    const requestPlaybackState = (binding: Binding) => {
        let response: RequestPlaybackStateResponse | undefined;
        const request = {
            sender: 'asbplayer-extension-to-video',
            src: binding.registeredVideoSrc,
            message: { command: 'request-playback-state' },
        };
        for (const listener of runtimeListeners) {
            listener(request, {}, (r) => (response = r));
        }
        if (response === undefined) throw new Error('Expected a playback state');
        return response;
    };

    const displayedSubtitleTexts = () =>
        Array.from(document.querySelectorAll('.asbplayer-subtitles span[data-track]')).map(
            (element) => element.textContent?.trim() ?? ''
        );

    const renderedSubtitleTexts = () =>
        Array.from(
            document.querySelectorAll(
                '.asb-subtitles-container-bottom span[data-track], .asb-subtitles-container-top span[data-track]'
            )
        )
            .filter((element) => !element.closest('[style*="display: none"], [aria-hidden="true"]'))
            .map((element) => element.textContent?.trim() ?? '');

    const sendSettingsUpdated = (binding: Binding) => {
        const request = {
            sender: 'asbplayer-extension-to-video',
            src: binding.registeredVideoSrc,
            message: { command: 'settings-updated' },
        };
        for (const listener of runtimeListeners) listener(request, {}, () => undefined);
    };

    const vttFile = (
        text: string,
        name = 'subtitles.vtt',
        readText: (content: string) => Promise<string> = async (content) => content
    ): File => {
        const content = `WEBVTT\n\n00:00:00.000 --> 00:00:10.000\n${text}\n\n`;
        const file = new File([content], name);
        // jsdom's File lacks the browser's Blob reading methods.
        Object.defineProperties(file, {
            text: { value: () => readText(content) },
            arrayBuffer: { value: async () => new Uint8Array(Buffer.from(content)).buffer },
        });
        return file;
    };

    beforeEach(() => {
        syncControllerMock.useRealController = false;
        pickerStates = [];
        const client = {
            onMessage: (listener: (message: Message) => void) => {
                pickerMessage = listener;
            },
            updateState: (state: Partial<VideoDataUiModel>) => {
                pickerStates.push(state);
            },
        };
        const frame = {
            hidden: true,
            bind: async () => true,
            client: async () => client,
            show() {
                frame.hidden = false;
            },
            hide() {
                frame.hidden = true;
            },
            unbind() {},
        };
        vi.mocked(uiFrameForHtml).mockReturnValue(frame as unknown as ReturnType<typeof uiFrameForHtml>);
        if (!AbortSignal.prototype.throwIfAborted) {
            AbortSignal.prototype.throwIfAborted = function () {
                if (this.aborted) throw this.reason;
            };
        }
        vi.useFakeTimers();
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        runtimeListeners.clear();
        storage = new MockStorageArea();
        sendRuntimeMessage = vi.fn(async () => undefined);
        (globalThis as any).browser = {
            storage: { local: storage },
            runtime: {
                getURL: (path: string) => `moz-extension://test${path}`,
                getManifest: () => ({ version: '1.2.3' }),
                sendMessage: sendRuntimeMessage,
                onMessage: {
                    addListener: (listener: (request: any, sender: any, sendResponse: () => void) => void) =>
                        runtimeListeners.add(listener),
                    removeListener: (listener: (request: any, sender: any, sendResponse: () => void) => void) =>
                        runtimeListeners.delete(listener),
                },
            },
        };
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
        globalThis.TextDecoder = originalDecoder;
        globalThis.File = originalFile;
        globalThis.Blob = originalBlob;
        vi.restoreAllMocks();
        vi.useRealTimers();
        delete (globalThis as any).browser;
        document.body.replaceChildren();
    });

    const progressiveChoice: ConfirmedVideoDataSubtitleTrack = {
        id: 'internal',
        name: 'Internal',
        label: 'Internal',
        extension: 'ass',
        url: 'https://example.test/progressive',
        progressive: true,
    };
    const assHeader =
        '[Script Info]\nScriptType: v4.00+\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n';
    const assDialogue = (text: string, second: number) => {
        const time = (value: number) =>
            `0:${Math.floor(value / 60)
                .toString()
                .padStart(2, '0')}:${(value % 60).toString().padStart(2, '0')}.00`;
        return `Dialogue: 0,${time(second)},${time(second + 1)},Default,,0,0,0,,${text}\n`;
    };

    async function openProgressivePicker() {
        syncControllerMock.actualController ??= (
            await vi.importActual<{ default: typeof ActualVideoDataSyncController }>(
                '@project/extension/src/controllers/video-data-sync-controller'
            )
        ).default;
        syncControllerMock.useRealController = true;
        Object.assign(globalThis, { TextDecoder, File: NodeFile, Blob: NodeBlob });
        const video = createVideo();
        Object.defineProperty(video, 'paused', { configurable: true, value: true });
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        await binding.videoDataSyncController.show({ reason: VideoDataUiOpenReason.userRequested });
        const responses: { controller: ReadableStreamDefaultController<Uint8Array>; cancelled: () => boolean }[] = [];
        const openResponse = () => {
            let responseController!: ReadableStreamDefaultController<Uint8Array>;
            let cancelled = false;
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    responseController = controller;
                },
                cancel() {
                    cancelled = true;
                },
            });
            responses.push({ controller: responseController, cancelled: () => cancelled });
            return { ok: true, body, headers: { get: () => 'text/x-ssa' } } as unknown as Response;
        };
        const fetcher = vi.fn<typeof fetch>(async () => openResponse());
        globalThis.fetch = fetcher;
        const confirm = async (data: ConfirmedVideoDataSubtitleTrack[]) => {
            if (!binding.videoDataSyncController.pickerVisible) {
                await binding.videoDataSyncController.show({ reason: VideoDataUiOpenReason.userRequested });
            }
            const message: VideoDataUiBridgeConfirmMessage = {
                command: 'confirm',
                data,
                shouldRememberTrackChoices: false,
            };
            pickerMessage(message);
            await flushPlaybackTiming();
        };
        const append = async (text: string) => {
            responses.at(-1)!.controller.enqueue(new TextEncoder().encode(text));
            await vi.advanceTimersByTimeAsync(100);
        };
        return {
            binding,
            confirm,
            append,
            fetcher,
            openResponse,
            get response() {
                return responses.at(-1)!.controller;
            },
            cancelled: () => responses[0].cancelled(),
        };
    }

    it.each(['download', 'network', 'parse'] as const)(
        'discards the previous progressive source even if replacement %s fails',
        async (failure) => {
            const stream = await openProgressivePicker();
            const { binding } = stream;
            try {
                await stream.confirm([progressiveChoice]);
                await stream.append(assHeader + assDialogue('First', 1));
                const loadId = binding.subtitleController.subtitles[0].source!.loadId;
                if (failure === 'download') {
                    stream.fetcher.mockResolvedValueOnce({ ok: false, status: 500 } as Response);
                } else if (failure === 'network') {
                    stream.fetcher.mockRejectedValueOnce(new Error('Network unavailable'));
                } else {
                    stream.fetcher.mockResolvedValueOnce({
                        ok: true,
                        arrayBuffer: async () => new TextEncoder().encode('invalid').buffer,
                    } as Response);
                }
                await stream.confirm([
                    {
                        id: 'external',
                        name: 'External',
                        label: 'External',
                        extension: failure === 'parse' ? 'invalid' : 'vtt',
                        url: 'https://example.test/file',
                    },
                ]);
                expect(pickerStates.at(-1)?.error).toBeTruthy();
                expect(stream.cancelled()).toBe(true);
                expect(binding.subtitleController.subtitles).toEqual([]);
                binding.updateSubtitleSource({
                    type: 'cues',
                    track: 0,
                    loadId,
                    cues: [{ cueId: 1, start: 3000, end: 4000, text: 'Late' }],
                });
                expect(binding.subtitleController.subtitles).toEqual([]);
            } finally {
                binding.unbind();
            }
        }
    );

    it('replaces a progressive source without waiting for the first cue', async () => {
        const stream = await openProgressivePicker();
        const { binding } = stream;
        try {
            await stream.confirm([progressiveChoice]);
            await stream.append(assHeader + assDialogue('Original', 1));
            await stream.confirm([{ ...progressiveChoice, url: 'https://example.test/replacement' }]);
            expect(stream.cancelled()).toBe(true);
            expect(binding.subtitleController.subtitles).toEqual([]);
            expect(binding.videoDataSyncController.pickerVisible).toBe(false);
            await stream.append(assHeader + assDialogue('Replacement', 1));
            expect(binding.subtitleController.subtitles.map((cue) => cue.text)).toEqual(['Replacement']);
        } finally {
            binding.unbind();
        }
    });

    it('restarts the selected progressive and companion URLs when parsing settings change, including after EOF', async () => {
        const stream = await openProgressivePicker();
        const { binding } = stream;
        try {
            await storage.set({ subtitleRegexFilter: 'speaker: ' });
            sendSettingsUpdated(binding);
            await flushPlaybackTiming();
            const external = {
                id: 'external',
                name: 'External',
                label: 'External',
                extension: 'vtt',
                url: 'https://example.test/file',
            };
            stream.fetcher.mockImplementation(async (url) =>
                url === external.url
                    ? ({
                          ok: true,
                          arrayBuffer: async () =>
                              new TextEncoder().encode('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nspeaker: Companion\n')
                                  .buffer,
                      } as Response)
                    : stream.openResponse()
            );
            await stream.confirm([progressiveChoice, external]);
            await stream.append(assHeader + assDialogue('speaker: First', 1));
            expect(binding.subtitleController.subtitles.map((cue) => cue.text)).toEqual(['First', 'Companion']);
            const loadId = binding.subtitleController.subtitles[0].source!.loadId;
            await storage.set({ subtitleRegexFilter: '' });
            sendSettingsUpdated(binding);
            await flushPlaybackTiming();
            expect(stream.cancelled()).toBe(true);
            expect(stream.fetcher).toHaveBeenCalledTimes(4);
            await stream.append(assHeader + assDialogue('speaker: First', 1));
            expect(binding.subtitleController.subtitles.map((cue) => cue.text)).toEqual([
                'speaker: First',
                'speaker: Companion',
            ]);
            expect(binding.subtitleController.subtitles[0].source!.loadId).not.toBe(loadId);
            await stream.append(assDialogue('speaker: Second', 3));
            stream.response.close();
            await flushPlaybackTiming();
            await storage.set({ subtitleRegexFilter: 'speaker: ' });
            sendSettingsUpdated(binding);
            await flushPlaybackTiming();
            expect(stream.fetcher).toHaveBeenCalledTimes(6);
            await stream.append(assHeader + assDialogue('speaker: First', 1) + assDialogue('speaker: Second', 3));
            expect(binding.subtitleController.subtitles.map((cue) => cue.text)).toEqual([
                'First',
                'Companion',
                'Second',
            ]);
            await storage.set({ subtitlePositionOffset: 80 });
            sendSettingsUpdated(binding);
            await flushPlaybackTiming();
            expect(stream.fetcher).toHaveBeenCalledTimes(6);
        } finally {
            binding.unbind();
        }
    });

    it.each(['http', 'network', 'parse'] as const)(
        'marks interrupted tracks failed and cancels a queued resume when a settings refresh has a companion %s failure',
        async (failure) => {
            await storage.set({ lastPlaybackPositions: [{ fileName: 'Internal.ass', position: 63_000 }] });
            const stream = await openProgressivePicker();
            const { binding } = stream;
            const { lastResume } = spyOnBindingNotification(binding);
            const companion: ConfirmedVideoDataSubtitleTrack = {
                id: 'companion',
                name: 'Companion',
                label: 'Companion',
                extension: 'vtt',
                url: 'https://example.test/companion',
            };
            let refreshing = false;
            stream.fetcher.mockImplementation(async (url) => {
                if (url !== companion.url) return stream.openResponse();
                if (refreshing && failure === 'http') {
                    return { ok: false, status: 503, statusText: 'Unavailable' } as Response;
                }
                if (refreshing && failure === 'network') throw new TypeError('Failed to fetch');
                return {
                    ok: true,
                    arrayBuffer: async () =>
                        new TextEncoder().encode('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nCompanion\n').buffer,
                } as Response;
            });
            try {
                await stream.confirm([progressiveChoice, companion]);
                await stream.append(assHeader + assDialogue('First', 1));
                const previous = requestSourceSnapshot(binding);
                expect(lastResume().action).toBeDefined();
                lastResume().action!.onAction();
                refreshing = true;
                if (failure === 'parse') {
                    vi.spyOn(SubtitleReader.prototype, 'subtitles').mockRejectedValueOnce(new Error('Parsing failed'));
                }
                await storage.set({ subtitleRegexFilter: 'speaker: ' });
                sendSettingsUpdated(binding);
                await flushPlaybackTiming();

                expect(stream.cancelled()).toBe(true);
                const snapshot = requestSourceSnapshot(binding);
                expect(snapshot.tracks).toMatchObject([
                    {
                        track: 0,
                        loadId: previous.tracks[0].loadId,
                        status: 'failed',
                        error: expect.any(String),
                        cues: [{ text: 'First' }],
                    },
                    { track: 1, status: 'complete', cues: [{ text: 'Companion' }] },
                ]);
                binding.updateSubtitleSource({
                    type: 'cues',
                    track: 0,
                    loadId: previous.tracks[0].loadId,
                    cues: [{ cueId: 1, start: 65_000, end: 66_000, text: 'Late' }],
                });
                expect(binding.video.currentTime).toBe(0);
                expect(binding.subtitleController.subtitles.map((cue) => cue.text)).toEqual(['First', 'Companion']);
            } finally {
                binding.unbind();
            }
        }
    );

    it('clears retained cues on replacement and ignores an obsolete settings refresh failure', async () => {
        const stream = await openProgressivePicker();
        const { binding } = stream;
        const companion: ConfirmedVideoDataSubtitleTrack = {
            id: 'companion',
            name: 'Companion',
            label: 'Companion',
            extension: 'vtt',
            url: 'https://example.test/companion',
        };
        const companionResponse = {
            ok: true,
            arrayBuffer: async () =>
                new TextEncoder().encode('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nCompanion\n').buffer,
        } as Response;
        let rejectRefresh: ((error: Error) => void) | undefined;
        let refreshing = false;
        stream.fetcher.mockImplementation(async (url) => {
            if (url !== companion.url) return stream.openResponse();
            if (refreshing) {
                return new Promise<Response>((_, reject) => {
                    rejectRefresh = reject;
                });
            }
            return companionResponse;
        });
        try {
            await stream.confirm([progressiveChoice, companion]);
            await stream.append(assHeader + assDialogue('First', 1));
            refreshing = true;
            await storage.set({ subtitleRegexFilter: 'speaker: ' });
            sendSettingsUpdated(binding);
            await flushPlaybackTiming();
            expect(rejectRefresh).toBeDefined();
            let finishReplacement!: () => void;
            stream.fetcher.mockImplementationOnce(
                () =>
                    new Promise<Response>((resolve) => {
                        finishReplacement = () => resolve(companionResponse);
                    })
            );
            await stream.confirm([{ ...progressiveChoice, url: 'https://example.test/replacement' }, companion]);
            expect(requestSourceSnapshot(binding).tracks).toEqual([]);
            finishReplacement();
            await flushPlaybackTiming();
            await stream.append(assHeader + assDialogue('Replacement', 1));
            rejectRefresh!(new Error('Obsolete refresh failed'));
            await flushPlaybackTiming();
            expect(requestSourceSnapshot(binding).tracks).toMatchObject([
                { status: 'loading', cues: [{ text: 'Replacement' }] },
                { status: 'complete', cues: [{ text: 'Companion' }] },
            ]);
            expect(pickerStates.at(-1)?.error).toBeFalsy();
        } finally {
            binding.unbind();
        }
    });

    it.each([0, 1, 2])('keeps unused picker slots out of a single-track SRT download in slot %s', async (slot) => {
        const stream = await openProgressivePicker();
        const { binding } = stream;
        const empty: ConfirmedVideoDataSubtitleTrack = {
            id: '-',
            name: 'Unused',
            label: 'Unused',
            url: '-',
            extension: 'srt',
        };
        try {
            await stream.confirm(Array.from({ length: 3 }, (_, index) => (index === slot ? progressiveChoice : empty)));
            await stream.append(assHeader + assDialogue('First', 1));
            stream.response.close();
            await flushPlaybackTiming();
            const snapshot = requestSourceSnapshot(binding);
            const sources = MediaSources.fromSync({
                command: 'syncv2',
                subtitles: [],
                subtitleSource: { tracks: snapshot.tracks },
            });
            const reader = new SubtitleReader({
                regexFilter: '',
                regexFilterTextReplacement: '',
                subtitleHtml: SubtitleHtml.remove,
                convertNetflixRuby: false,
                pgsParserWorkerFactory: () => Promise.reject(new Error('Not an image source')),
            });
            const tracks = await sources.subtitleTracksForExport(reader, binding.subtitleController.subtitles);
            expect(reader.createSrtDownload(tracks, 'subtitles')?.name).toBe(`[Track${slot + 1}]Internal.srt`);
            expect(tracks).toMatchObject([{ track: slot, name: 'Internal.ass', subtitles: [{ text: 'First' }] }]);
        } finally {
            binding.unbind();
        }
    });

    it('downloads one SRT after attaching to a video with one ordinary track and unused picker slots', async () => {
        await storage.set({ streamingSubtitleListPreference: SubtitleListPreference.noSubtitleList });
        const stream = await openProgressivePicker();
        const { binding } = stream;
        stream.fetcher.mockResolvedValue({
            ok: true,
            arrayBuffer: async () =>
                new TextEncoder().encode('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nOrdinary\n').buffer,
        } as Response);
        const empty: ConfirmedVideoDataSubtitleTrack = {
            id: '-',
            name: 'Unused',
            label: 'Unused',
            url: '-',
            extension: 'srt',
        };
        try {
            await stream.confirm([
                empty,
                {
                    id: 'ordinary',
                    name: 'Ordinary',
                    label: 'Ordinary',
                    extension: 'vtt',
                    url: 'https://example.test/ordinary',
                },
                empty,
            ]);
            const snapshot = requestSourceSnapshot(binding);
            const sources = MediaSources.fromSync({
                command: 'syncv2',
                subtitles: [],
                subtitleSource: { tracks: snapshot.tracks },
            });
            const reader = new SubtitleReader({
                regexFilter: '',
                regexFilterTextReplacement: '',
                subtitleHtml: SubtitleHtml.remove,
                convertNetflixRuby: false,
                pgsParserWorkerFactory: () => Promise.reject(new Error('Not an image source')),
            });
            const tracks = await sources.subtitleTracksForExport(reader, binding.subtitleController.subtitles);
            expect(reader.createSrtDownload(tracks, sources.subtitleFileNames[0])?.name).toBe('[Track2]Ordinary.srt');
            expect(tracks).toMatchObject([{ track: 1, name: 'Ordinary.vtt', subtitles: [{ text: 'Ordinary' }] }]);
        } finally {
            binding.unbind();
        }
    });

    it('rereads a local companion file after its object URL is revoked when parsing settings change', async () => {
        const stream = await openProgressivePicker();
        const { binding } = stream;
        const revoked = new Set<string>();
        let objectUrls = 0;
        Object.assign(URL, {
            createObjectURL: () => `blob:recreated-${++objectUrls}`,
            revokeObjectURL: (url: string) => revoked.add(url),
        });
        try {
            const local: ConfirmedVideoDataSubtitleTrack = {
                id: 'local',
                name: 'Local',
                label: 'Local',
                extension: 'vtt',
                file: new File(['WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nspeaker: Companion\n'], 'local.vtt'),
            };
            stream.fetcher.mockImplementation(async (input) => {
                const url = String(input);
                if (url !== progressiveChoice.url) {
                    if (revoked.has(url)) throw new TypeError('Failed to fetch');
                    return { ok: true, arrayBuffer: () => local.file!.arrayBuffer() } as Response;
                }
                return stream.openResponse();
            });
            await stream.confirm([progressiveChoice, local]);
            await stream.append(assHeader + assDialogue('First', 1));
            expect(binding.subtitleController.subtitles.map((cue) => cue.text)).toEqual([
                'First',
                'speaker: Companion',
            ]);
            expect(stream.fetcher).toHaveBeenCalledWith('blob:recreated-1', expect.anything());
            expect(revoked).toContain('blob:recreated-1');

            await storage.set({ subtitleRegexFilter: 'speaker: ' });
            sendSettingsUpdated(binding);
            await flushPlaybackTiming();
            await stream.append(assHeader + assDialogue('First', 1));
            expect(binding.subtitleController.subtitles.map((cue) => cue.text)).toEqual(['First', 'Companion']);
            expect(stream.fetcher).toHaveBeenCalledWith('blob:recreated-2', expect.anything());
            expect(revoked).toContain('blob:recreated-2');
        } finally {
            binding.unbind();
            delete (URL as Partial<typeof URL>).createObjectURL;
            delete (URL as Partial<typeof URL>).revokeObjectURL;
        }
    });

    it('offers resume when switching from ordinary subtitles to a progressive selection on the same video', async () => {
        await storage.set({ lastPlaybackPositions: [{ fileName: 'Internal.ass', position: 63_000 }] });
        const stream = await openProgressivePicker();
        const { binding } = stream;
        const { lastResume } = spyOnBindingNotification(binding);
        try {
            sendSubtitles(binding, [makeSubtitle({ text: 'Previous' })], ['previous.vtt']);
            await flushPlaybackTiming();
            await stream.confirm([progressiveChoice]);
            await stream.append(assHeader + assDialogue('First', 1));
            expect(lastResume()).toMatchObject({
                locKey: 'info.resumePlaybackPrompt',
                replacements: { time: '01:03' },
            });
            lastResume().action!.onAction();
            await stream.append(assDialogue('Later', 65));
            expect(binding.video.currentTime).toBe(63);
        } finally {
            binding.unbind();
        }
    });

    it.each(['replay', 'settings refresh'] as const)(
        'preserves a resume accepted before coverage is ready across a progressive %s',
        async (change) => {
            await storage.set({ lastPlaybackPositions: [{ fileName: 'Internal.ass', position: 63_000 }] });
            const stream = await openProgressivePicker();
            const { binding } = stream;
            const { lastResume } = spyOnBindingNotification(binding);
            try {
                await stream.confirm([progressiveChoice]);
                await stream.append(assHeader + assDialogue('First', 1));
                expect(lastResume().action).toBeDefined();
                lastResume().action!.onAction();
                if (change === 'replay') {
                    const calls = sendRuntimeMessage.mock.calls as unknown as [{ message?: SubtitleSourceMessage }][];
                    const snapshot = calls
                        .map(([command]) => command.message)
                        .findLast(
                            (message) => message?.command === 'subtitleSource' && message.update.type === 'snapshot'
                        )!;
                    if (snapshot.update.type !== 'snapshot') throw new Error('Expected snapshot');
                    binding.updateSubtitleSource({
                        ...snapshot.update,
                        tracks: snapshot.update.tracks.map((track) => ({
                            ...track,
                            cues: [{ cueId: 0, start: 1000, end: 2000, text: 'First' }],
                        })),
                    });
                } else {
                    await storage.set({ subtitleRegexFilter: 'speaker: ' });
                    sendSettingsUpdated(binding);
                    await flushPlaybackTiming();
                }
                await stream.append((change === 'settings refresh' ? assHeader : '') + assDialogue('Later', 65));
                expect(binding.video.currentTime).toBe(63);
            } finally {
                binding.unbind();
            }
        }
    );

    it('cancels an accepted streaming resume when the final track completes without cues', async () => {
        await storage.set({ lastPlaybackPositions: [{ fileName: 'empty.srt', position: 63_000 }] });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        const { lastResume } = spyOnBindingNotification(binding);
        binding.bind();
        try {
            await flushPlaybackTiming();
            const track = { track: 0, loadId: 'empty', name: 'empty.srt' };
            binding.updateSubtitleSource({ type: 'start', ...track });
            expect(lastResume().action).toBeDefined();
            lastResume().action!.onAction();
            expect(video.currentTime).toBe(0);

            binding.updateSubtitleSource({ type: 'complete', ...track });
            await flushPlaybackTiming();

            expect(video.currentTime).toBe(0);
        } finally {
            binding.unbind();
        }
    });

    it.each(['timeout', 'dismiss'] as const)('handles a progressive resume offer after %s', async (action) => {
        await storage.set({
            lastPlaybackPositions: [{ fileName: 'progressive.srt', position: 63_000 }],
        });
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        const { notify, lastResume } = spyOnBindingNotification(binding);
        binding.bind();
        await flushPlaybackTiming();
        try {
            binding.updateSubtitleSource({ type: 'start', track: 0, loadId: 'stream', name: 'progressive.srt' });
            binding.updateSubtitleSource({
                type: 'cues',
                track: 0,
                loadId: 'stream',
                cues: [{ cueId: 0, start: 1000, end: 2000, text: 'First' }],
            });
            expect(notify).toHaveBeenCalledTimes(1);
            if (action === 'timeout') lastResume().onTimeout?.();
            else lastResume().onDismiss?.();
            binding.updateSubtitleSource({
                type: 'cues',
                track: 0,
                loadId: 'stream',
                cues: [{ cueId: 1, start: 65_000, end: 66_000, text: 'Later' }],
            });
            expect(notify).toHaveBeenCalledTimes(action === 'timeout' ? 2 : 1);
            if (action === 'timeout') lastResume().onTimeout?.();
        } finally {
            binding.unbind();
        }
    });

    it('mines the identified cue after reindexing and ignores replaced identities', async () => {
        await storage.set({ streamingRecordMedia: false, streamingTakeScreenshot: false });
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        try {
            binding.updateSubtitleSource({
                type: 'snapshot',
                tracks: [
                    {
                        track: 0,
                        loadId: 'loading',
                        name: 'primary.ass',
                        status: 'loading',
                        cues: [{ cueId: 0, start: 1000, end: 2000, text: 'First' }],
                    },
                    {
                        track: 1,
                        loadId: 'complete',
                        name: 'companion.srt',
                        status: 'complete',
                        cues: [{ cueId: 0, start: 4000, end: 5000, text: 'Intended' }],
                    },
                ],
            });
            const reference = subtitleReference(binding.subtitleController.subtitles[1]);
            await binding.dictionary.requestStatisticsMineSentences(binding.registeredVideoSrc, [reference]);
            const mineRequest = (
                sendRuntimeMessage.mock.calls as unknown as [
                    { message?: DictionaryRequestStatisticsMineSentencesMessage },
                ][]
            )
                .map(([command]) => command.message)
                .findLast((message) => message?.command === 'dictionary-request-statistics-mine-sentences');
            expect(mineRequest).toMatchObject({
                indexes: [1],
                subtitles: [{ track: 1, source: { loadId: 'complete', cueId: 0 } }],
            });
            binding.updateSubtitleSource({
                type: 'cues',
                track: 0,
                loadId: 'loading',
                cues: [{ cueId: 1, start: 3000, end: 3500, text: 'Inserted' }],
            });
            const mine = (subtitles: (typeof reference)[]) => {
                for (const listener of runtimeListeners) {
                    listener(
                        {
                            sender: 'asbplayer-extension-to-video',
                            src: binding.registeredVideoSrc,
                            message: {
                                command: 'dictionary-request-statistics-mine-sentences',
                                mediaId: binding.registeredVideoSrc,
                                indexes: [1],
                                subtitles,
                            },
                        },
                        {},
                        () => undefined
                    );
                }
            };
            const minedTexts = () =>
                (
                    sendRuntimeMessage.mock.calls as unknown as [
                        { message?: { command: string; subtitle?: IndexedSubtitleModel } },
                    ][]
                )
                    .filter(([command]) => command.message?.command === 'record-media-and-forward-subtitle')
                    .map(([command]) => command.message?.subtitle?.text);
            mine([reference]);
            await flushPlaybackTiming();
            expect(minedTexts()).toEqual(['Intended']);

            binding.updateSubtitleSource({ type: 'start', track: 1, loadId: 'replacement', name: 'new.srt' });
            mine([reference]);
            await flushPlaybackTiming();
            expect(minedTexts()).toEqual(['Intended']);
        } finally {
            binding.unbind();
        }
    });

    it.each([0, 500, -500])(
        'uses the video offset %s for app-owned snapshots and later cue batches',
        async (offset) => {
            await storage.set({ rememberSubtitleOffset: false });
            const binding = new Binding(createVideo(), bindingOptions(false, false));
            binding.bind();
            await flushPlaybackTiming();
            const send = (message: SubtitleSourceToVideoMessage | OffsetToVideoMessage) => {
                for (const listener of runtimeListeners) {
                    listener(
                        { sender: 'asbplayer-extension-to-video', src: binding.registeredVideoSrc, message },
                        {},
                        () => undefined
                    );
                }
            };
            const snapshot: SubtitleSourceToVideoMessage = {
                command: 'subtitleSource',
                update: {
                    type: 'snapshot',
                    tracks: [
                        {
                            track: 0,
                            loadId: 'app-owned',
                            name: 'embedded.ass',
                            status: 'loading',
                            cues: [{ cueId: 0, start: 1000, end: 2000, text: 'First' }],
                        },
                    ],
                },
            };
            try {
                send(snapshot);
                await flushPlaybackTiming();
                binding.subtitleOffsetChanged(offset, { notifyPlayer: false });
                send(snapshot);
                expect(binding.subtitleController.subtitles).toMatchObject([
                    { start: 1000 + offset, end: 2000 + offset, originalStart: 1000, text: 'First' },
                ]);
                send({ command: 'offset', value: 750 });
                send({
                    command: 'subtitleSource',
                    update: {
                        type: 'cues',
                        track: 0,
                        loadId: 'app-owned',
                        cues: [{ cueId: 1, start: 3000, end: 4000, text: 'Second' }],
                    },
                } satisfies SubtitleSourceToVideoMessage);
                expect(binding.subtitleController.subtitles).toMatchObject([
                    { start: 1750, end: 2750, originalStart: 1000, text: 'First' },
                    { start: 3750, end: 4750, originalStart: 3000, text: 'Second' },
                ]);
                send(snapshot);
                expect(binding.subtitleController.subtitles).toMatchObject([{ start: 1750, end: 2750, text: 'First' }]);
            } finally {
                binding.unbind();
            }
        }
    );

    it.each([true, false])(
        'preserves progressive cue offsets and replay with remembering %s',
        async (rememberSubtitleOffset) => {
            await storage.set({ rememberSubtitleOffset });
            const binding = new Binding(createVideo(), bindingOptions(false, false));
            binding.bind();
            await flushPlaybackTiming();
            try {
                binding.updateSubtitleSource({ type: 'start', track: 0, loadId: 'stream', name: 'progressive.srt' });
                binding.updateSubtitleSource({
                    type: 'cues',
                    track: 0,
                    loadId: 'stream',
                    cues: [{ cueId: 0, start: 1000, end: 2000, text: 'First' }],
                });
                expect(binding.subtitleController.subtitles).toMatchObject([
                    { text: 'First', source: { loadId: 'stream', cueId: 0 } },
                ]);
                binding.subtitleOffsetChanged(500, { notifyPlayer: false });
                const requestSource = () => {
                    for (const listener of runtimeListeners) {
                        listener(
                            {
                                sender: 'asbplayer-extension-to-video',
                                src: binding.registeredVideoSrc,
                                message: { command: 'requestSubtitleSource' },
                            },
                            {},
                            () => undefined
                        );
                    }
                };
                requestSource();
                const calls = sendRuntimeMessage.mock.calls as unknown as [{ message?: SubtitleSourceMessage }][];
                const replay = calls
                    .map(([command]) => command.message)
                    .findLast((message) => message?.command === 'subtitleSource');
                expect(replay?.update).toMatchObject({
                    type: 'snapshot',
                    offset: 500,
                    tracks: [
                        {
                            name: 'progressive.srt',
                            status: 'loading',
                            loadId: 'stream',
                            cues: [{ cueId: 0, text: 'First', start: 1000, end: 2000 }],
                        },
                    ],
                });
                binding.updateSubtitleSource({
                    type: 'cues',
                    track: 0,
                    loadId: 'stream',
                    cues: [{ cueId: 1, start: 3000, end: 4000, text: 'Second' }],
                });
                expect(binding.subtitleController.subtitles.map((cue) => cue.start)).toEqual([1500, 3500]);
                sendSubtitles(binding, [
                    { text: 'File', start: 0, end: 1000, originalStart: 0, originalEnd: 1000, track: 0, index: 0 },
                ]);
                binding.updateSubtitleSource({
                    type: 'cues',
                    track: 0,
                    loadId: 'stream',
                    cues: [{ cueId: 1, start: 3000, end: 4000, text: 'Stale' }],
                });
                expect(binding.subtitleController.subtitles.map((cue) => cue.text)).toEqual(['File']);
                requestSource();
                expect(
                    calls
                        .map(([command]) => command.message)
                        .findLast((message) => message?.command === 'subtitleSource')
                ).toMatchObject({
                    update: { type: 'snapshot', tracks: [{ cues: [{ text: 'File' }] }] },
                });
            } finally {
                binding.unbind();
            }
        }
    );

    it.each(['ordinary', 'progressive'] as const)(
        'replays existing annotations after the source snapshot on late attachment to %s subtitles',
        async (kind) => {
            const binding = new Binding(createVideo(), bindingOptions(false, false));
            binding.bind();
            await flushPlaybackTiming();
            try {
                const cues = [
                    makeSubtitle({ text: 'First' }),
                    makeSubtitle({ text: 'Second', index: 1, start: 3000, end: 4000 }),
                ];
                if (kind === 'ordinary') {
                    sendSubtitles(binding, cues);
                } else {
                    binding.updateSubtitleSource({ type: 'start', track: 0, loadId: 'stream', name: 'embedded.ass' });
                    binding.updateSubtitleSource({
                        type: 'cues',
                        track: 0,
                        loadId: 'stream',
                        cues: cues.map(({ start, end, text }, cueId) => ({ cueId, start, end, text })),
                    });
                }
                const annotated = binding.subtitleController.subtitles[0];
                const token: InternalToken = {
                    pos: [0, 5],
                    readings: [],
                    states: [],
                    status: TokenStatus.MATURE,
                    __internal: true,
                };
                annotated.tokenization = { tokens: [token] };
                annotated.originalText = 'First';
                annotated.text = '<b>First</b>';
                sendRuntimeMessage.mockClear();

                for (const listener of runtimeListeners) {
                    listener(
                        {
                            sender: 'asbplayer-extension-to-video',
                            src: binding.registeredVideoSrc,
                            message: { command: 'requestSubtitleSource' },
                        },
                        {},
                        () => undefined
                    );
                }
                await flushPlaybackTiming();
                const messages = (sendRuntimeMessage.mock.calls as unknown as [{ message: Message }][])
                    .map(([command]) => command.message)
                    .filter(
                        (message) => message.command === 'subtitleSource' || message.command === 'subtitlesUpdated'
                    );
                expect(messages).toEqual([
                    expect.objectContaining({
                        command: 'subtitleSource',
                        update: expect.objectContaining({
                            type: 'snapshot',
                            tracks: [
                                expect.objectContaining({
                                    cues: [expect.objectContaining({ text: 'First' }), expect.anything()],
                                }),
                            ],
                        }),
                    }),
                    {
                        command: 'subtitlesUpdated',
                        updatedSubtitles: [
                            expect.objectContaining({
                                source: annotated.source,
                                originalText: 'First',
                                text: '<b>First</b>',
                                tokenization: { tokens: [expect.objectContaining({ status: TokenStatus.MATURE })] },
                            }),
                        ],
                    },
                ]);
            } finally {
                binding.unbind();
            }
        }
    );

    it('attaches a progressive source and keeps complete companion tracks without placeholder files', async () => {
        await storage.set({ streamingSubtitleListPreference: SubtitleListPreference.app });
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        try {
            await binding.loadProgressiveSubtitles(
                [{ fileParts: [] }, { fileParts: [vttFile('External', 'external.vtt')] }],
                [{ track: 0, loadId: 'progressive', name: 'embedded.ass' }],
                new AbortController().signal,
                { isNewSource: true, syncWithAsbplayerId: 'selected-app' }
            );
            const calls = sendRuntimeMessage.mock.calls as unknown as [{ message?: ExtensionSyncMessage }][];
            const sync = calls.map(([command]) => command.message).findLast((message) => message?.command === 'sync');
            expect(sync).toMatchObject({
                subtitles: [],
                withSyncedAsbplayerOnly: false,
                withAsbplayerId: 'selected-app',
                subtitleSource: {
                    tracks: [
                        { track: 0, status: 'loading', loadId: 'progressive', name: 'embedded.ass' },
                        { track: 1, status: 'complete', name: 'external.vtt' },
                    ],
                },
            });
            expect(sync?.subtitleSource).not.toHaveProperty('subtitles');
            for (const track of sync?.subtitleSource?.tracks ?? []) expect(track).not.toHaveProperty('cues');
            expect(binding.subtitleController.subtitles.map((cue) => cue.text)).toEqual(['External']);
        } finally {
            binding.unbind();
        }
    });

    it('addresses init replies to their channel while broadcasting binding readiness', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        try {
            for (const listener of runtimeListeners) {
                listener(
                    {
                        sender: 'asbplayer-extension-to-video',
                        src: binding.registeredVideoSrc,
                        message: { command: 'init', channelId: 'side-panel-channel' },
                    },
                    {},
                    () => undefined
                );
            }
            const readyMessages = () =>
                (sendRuntimeMessage.mock.calls as unknown as [{ message?: { command: string; channelId?: string } }][])
                    .map(([command]) => command.message)
                    .filter((message) => message?.command === 'ready');
            expect(readyMessages()[0]?.channelId).toBeUndefined();
            expect(readyMessages().at(-1)?.channelId).toBe('side-panel-channel');
        } finally {
            binding.unbind();
        }
    });

    it('does not replace the current subtitles when progressive setup has been cancelled', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        try {
            sendSubtitles(binding, [makeSubtitle({ text: 'Current' })], ['current.srt']);
            const abort = new AbortController();
            abort.abort();
            await expect(
                binding.loadProgressiveSubtitles(
                    [{ fileParts: [] }],
                    [{ track: 0, loadId: 'cancelled', name: 'cancelled.ass' }],
                    abort.signal,
                    { isNewSource: true }
                )
            ).rejects.toMatchObject({ name: 'AbortError' });
            expect(binding.subtitleController.subtitleFileNames).toEqual(['current.srt']);
            expect(binding.subtitleController.subtitles.map((cue) => cue.text)).toEqual(['Current']);
        } finally {
            binding.unbind();
        }
    });

    it('updates visible subtitles when a filter or replacement changes and restores the original text', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        await binding.loadSubtitles([{ fileParts: [vttFile('（汐莉）随分 昔の話です')] }]);
        video.presentFrame(2000);
        await vi.advanceTimersByTimeAsync(1000);
        expect(renderedSubtitleTexts()).toEqual(['（汐莉）随分 昔の話です']);

        await storage.set({
            subtitleRegexFilter: String.raw`([\(（]([^\(\)（）]|(([\(（][^\(\)（）]+[\)）])))+[\)）])`,
        });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(renderedSubtitleTexts()).toEqual(['随分 昔の話です']);
        expect(video.currentTime).toBe(2);

        await storage.set({ subtitleRegexFilterTextReplacement: '話者：' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(renderedSubtitleTexts()).toEqual(['話者：随分 昔の話です']);

        await storage.set({ subtitleRegexFilter: '' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(renderedSubtitleTexts()).toEqual(['（汐莉）随分 昔の話です']);
        binding.unbind();
    });

    it.each([0, 500, -500])('refreshes subtitles with their current offset %s and flattened tracks', async (offset) => {
        await storage.set({ rememberSubtitleOffset: false });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        await binding.loadSubtitles([
            { fileParts: [vttFile('speaker: first'), vttFile('speaker: second', 'second.vtt')] },
        ]);
        video.presentFrame(2000);
        binding.subtitleOffsetChanged(offset, { notifyPlayer: false });
        await flushPlaybackTiming();

        await storage.set({ subtitleRegexFilter: '^speaker: ' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles).toEqual([
            expect.objectContaining({
                text: 'first',
                start: offset,
                end: 10000 + offset,
                originalStart: 0,
                track: 0,
                index: 0,
            }),
            expect.objectContaining({
                text: 'second',
                start: offset,
                end: 10000 + offset,
                originalStart: 0,
                track: 0,
                index: 1,
            }),
        ]);
        expect(binding.subtitleController.subtitleFileNames).toEqual(['subtitles.vtt']);
        expect(video.currentTime).toBe(2);
        binding.unbind();
    });

    it('refreshes original subtitle markup when HTML or ruby conversion changes in either direction', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        await binding.loadSubtitles([{ fileParts: [vttFile('<b>漢字(かんじ)</b>')] }]);
        expect(binding.subtitleController.subtitles[0]?.text).toBe('漢字(かんじ)');

        await storage.set({ subtitleHtml: SubtitleHtml.render });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles[0]?.text).toBe('<b>漢字(かんじ)</b>');

        await storage.set({ convertNetflixRuby: true });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles[0]?.text).toBe('<b>漢字</b>');
        expect(binding.subtitleController.subtitles[0]?.tokenization?.tokens[0].readings).toEqual([
            { pos: [0, 2], reading: 'かんじ' },
        ]);

        await storage.set({ convertNetflixRuby: false });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles[0]?.text).toBe('<b>漢字(かんじ)</b>');

        await storage.set({ subtitleHtml: SubtitleHtml.remove });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles[0]?.text).toBe('漢字(かんじ)');
        binding.unbind();
    });

    it('uses a newly active profile to filter already loaded subtitles', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        await binding.loadSubtitles([{ fileParts: [vttFile('（汐莉）随分 昔の話です')] }]);
        await binding.settings.addProfile('Filtered');
        await binding.settings.setActiveProfile('Filtered');
        await binding.settings.set({ subtitleRegexFilter: String.raw`[\(（][^\)）]+[\)）]` });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles[0]?.text).toBe('随分 昔の話です');
        binding.unbind();
    });

    it('leaves web app subtitles authoritative after a locally parsed source', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        await binding.loadSubtitles([{ fileParts: [vttFile('local subtitles')] }]);
        sendSubtitles(binding, [makeSubtitle({ text: 'web app subtitles' })]);
        await storage.set({ subtitleRegexFilter: '.+' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles[0]?.text).toBe('web app subtitles');
        binding.unbind();
    });

    it.each([
        { partCounts: [1, 1], flatten: false, trackIndexes: [0, 1] },
        { partCounts: [2], flatten: true, trackIndexes: [0, 0] },
        { partCounts: [2, 2], flatten: true, trackIndexes: [0, 0, 1, 1] },
    ])(
        'syncs track metadata and legacy flatten=$flatten for $partCounts parts',
        async ({ partCounts, flatten, trackIndexes }) => {
            await storage.set({ streamingSubtitleListPreference: SubtitleListPreference.app });
            const binding = new Binding(createVideo(), bindingOptions(false, false));
            binding.bind();
            await flushPlaybackTiming();
            const tracks: LoadableSubtitleTrack[] = partCounts.map((partCount, track) => ({
                fileParts: Array.from({ length: partCount }, (_, part) =>
                    vttFile(`Track ${track} part ${part}`, `track${track}-part${part}.vtt`)
                ),
            }));

            await binding.loadSubtitles(tracks);

            const syncMessage = (
                sendRuntimeMessage.mock.calls as unknown as [{ message?: ExtensionSyncMessage }][]
            ).find(([{ message }]) => message?.command === 'sync')?.[0].message;
            const serializedSourceFiles = syncMessage?.subtitles ?? [];
            const subtitleSourceFiles = tracks.flatMap(({ fileParts }) => fileParts);
            expect(syncMessage?.flatten).toBe(flatten);
            expect(serializedSourceFiles.map(({ track }) => track)).toEqual(trackIndexes);
            expect(serializedSourceFiles.map(({ name }) => name)).toEqual(
                subtitleSourceFiles.map((subtitleSourceFile) => subtitleSourceFile.name)
            );
            expect(serializedSourceFiles.map(({ base64 }) => Buffer.from(base64, 'base64').toString())).toEqual(
                await Promise.all(subtitleSourceFiles.map((subtitleSourceFile) => subtitleSourceFile.text()))
            );
            binding.unbind();
        }
    );

    it('does not parse subtitle files locally when the web app owns the subtitle list', async () => {
        await storage.set({ streamingSubtitleListPreference: SubtitleListPreference.app });
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        await binding.loadSubtitles([{ fileParts: [vttFile('local subtitles')] }]);
        await storage.set({ subtitleRegexFilter: '.+' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles).toEqual([]);
        binding.unbind();
    });

    it('does not revert subtitles when an older settings refresh completes last', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        await binding.loadSubtitles([{ fileParts: [vttFile('speaker: dialogue')] }]);

        await storage.set({ subtitleRegexFilter: '^speaker: ' });
        const olderSettings = await binding.settings.getAll();
        let finishRefresh: () => void = () => {};
        vi.spyOn(binding.settings, 'getAll').mockImplementationOnce(
            () => new Promise((resolve) => (finishRefresh = () => resolve(olderSettings)))
        );
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();

        await storage.set({ subtitleRegexFilterTextReplacement: 'name: ' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles.map((subtitle) => subtitle.text)).toEqual(['name: dialogue']);

        finishRefresh();
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles.map((subtitle) => subtitle.text)).toEqual(['name: dialogue']);
        binding.unbind();
    });

    it('saves playback positions only for the tracks present after a settings refresh', async () => {
        await storage.set({ subtitleRegexFilter: '^hidden$' });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        const longCue = async (content: string) => content.replace('00:00:10.000', '00:10:00.000');
        await binding.loadSubtitles([
            { fileParts: [vttFile('visible', 'first.vtt', longCue)] },
            { fileParts: [vttFile('hidden', 'second.vtt', longCue)] },
        ]);
        video.currentTime = 62;
        await advancePlaybackTimers(10_000);
        expect((await storage.get('lastPlaybackPositions')).lastPlaybackPositions).toEqual([
            { fileName: 'first.vtt', position: 62_000 },
        ]);

        await storage.set({ subtitleRegexFilter: '^visible$' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        video.currentTime = 63;
        await advancePlaybackTimers(10_000);
        expect((await storage.get('lastPlaybackPositions')).lastPlaybackPositions).toEqual([
            { fileName: 'second.vtt', position: 63_000 },
            { fileName: 'first.vtt', position: 62_000 },
        ]);
        binding.unbind();
    });

    it('keeps the latest replacement when an earlier settings parse finishes later', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        let delayNextRead = false;
        let finishRead: () => void = () => {};
        const file = vttFile('（汐莉）随分 昔の話です', 'subtitles.vtt', async (content) => {
            if (!delayNextRead) return content;
            delayNextRead = false;
            return new Promise<string>((resolve) => (finishRead = () => resolve(content)));
        });
        await binding.loadSubtitles([{ fileParts: [file] }]);

        delayNextRead = true;
        await storage.set({ subtitleRegexFilter: String.raw`[\(（][^\)）]+[\)）]` });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        await storage.set({ subtitleRegexFilterTextReplacement: '話者：' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles[0]?.text).toBe('話者：随分 昔の話です');

        finishRead();
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles[0]?.text).toBe('話者：随分 昔の話です');
        binding.unbind();
    });

    it.each(['new files', 'web app', 'unbind'] as const)(
        'discards a pending settings parse after %s takes over',
        async (nextSource) => {
            const binding = new Binding(createVideo(), bindingOptions(false, false));
            binding.bind();
            await flushPlaybackTiming();
            let delayNextRead = false;
            let finishRead: () => void = () => {};
            const file = vttFile('old subtitles', 'subtitles.vtt', async (content) => {
                if (!delayNextRead) return content;
                return new Promise<string>((resolve) => (finishRead = () => resolve(content)));
            });
            await binding.loadSubtitles([{ fileParts: [file] }]);

            delayNextRead = true;
            await storage.set({ subtitleRegexFilter: '.+' });
            sendSettingsUpdated(binding);
            await flushPlaybackTiming();
            if (nextSource === 'new files') {
                await storage.set({ subtitleRegexFilter: '' });
                await binding.loadSubtitles([{ fileParts: [vttFile('new subtitles', 'new.vtt')] }]);
            } else if (nextSource === 'web app') {
                sendSubtitles(binding, [makeSubtitle({ text: 'new subtitles' })]);
            } else {
                binding.unbind();
            }

            finishRead();
            await flushPlaybackTiming();
            if (nextSource === 'unbind') {
                expect(binding.subtitleController.subtitles).toEqual([]);
            } else {
                expect(binding.subtitleController.subtitles[0]?.text).toBe('new subtitles');
                binding.unbind();
            }
        }
    );

    it.each(['initial load', 'settings refresh'] as const)(
        'uses the parsed subtitle end for playback positions after %s',
        async (path) => {
            const filter = '^hide$';
            await storage.set({
                subtitleRegexFilter: path === 'initial load' ? filter : '',
                lastPlaybackPositions: [{ fileName: 'episode.vtt', position: 63_000 }],
            });
            const video = createVideo();
            Object.defineProperty(video, 'duration', { value: 65 });
            const binding = new Binding(video, bindingOptions(false, false));
            binding.bind();
            await flushPlaybackTiming();
            const file = vttFile(
                'keep',
                'episode.vtt',
                async (content) =>
                    content.replace('00:00:10.000', '00:00:40.000') + '00:01:00.000 --> 00:02:00.000\nhide\n\n'
            );
            await binding.loadSubtitles([{ fileParts: [file] }]);
            if (path === 'settings refresh') {
                await storage.set({ subtitleRegexFilter: filter });
                sendSettingsUpdated(binding);
                await flushPlaybackTiming();
            }
            video.currentTime = 63;
            await advancePlaybackTimers(10_000);
            expect(binding.subtitleController.subtitles.map((subtitle) => subtitle.text)).toEqual(['keep']);
            expect((await storage.get('lastPlaybackPositions')).lastPlaybackPositions).toEqual([]);
            binding.unbind();
        }
    );

    it('resets playback when a settings refresh removes every subtitle', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        await binding.loadSubtitles([{ fileParts: [vttFile('dialogue')] }]);
        binding.togglePlayMode(PlayMode.fastForward);
        const getModes = () =>
            ((browser.runtime.sendMessage as any).mock.calls as any[][])
                .filter(([command]) => command.message?.command === 'playModes')
                .at(-1)?.[0].message.playModes;
        expect(getModes()).toContain(PlayMode.fastForward);

        await storage.set({ subtitleRegexFilter: '.+' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles).toEqual([]);
        expect(getModes()).toEqual([PlayMode.normal]);

        await storage.set({ subtitleRegexFilter: '' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        expect(binding.subtitleController.subtitles[0]?.text).toBe('dialogue');
        expect(getModes()).toEqual([PlayMode.normal]);
        binding.unbind();
    });

    it('keeps the latest language after a superseded parse finishes', async () => {
        const { i18nInit } = await import('@project/extension/src/services/i18n');
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        let delayNextRead = false;
        let finishRead: () => void = () => {};
        const file = vttFile('speaker: dialogue', 'episode.vtt', async (content) => {
            if (!delayNextRead) return content;
            delayNextRead = false;
            return new Promise<string>((resolve) => (finishRead = () => resolve(content)));
        });
        await binding.loadSubtitles([{ fileParts: [file] }]);
        (i18nInit as any).mockClear();
        delayNextRead = true;
        await storage.set({ subtitleRegexFilter: '^speaker: ', language: 'ja' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        await storage.set({ subtitleRegexFilterTextReplacement: 'name: ', language: 'es' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();
        finishRead();
        await flushPlaybackTiming();
        const languages = (i18nInit as any).mock.calls.map(([language]: [string]) => language);
        binding.unbind();
        expect(languages.at(-1)).toBe('es');
    });

    const shortcutRecipes = [
        { name: 'Reading', playbackModes: [PlayMode.normal], settings: { playbackRate: 0.8 } },
        { name: 'Listening', playbackModes: [PlayMode.normal], settings: { playbackRate: 1.2 } },
    ];

    it.each([
        { broadcast: 'fails', reply: () => Promise.reject(new Error('unavailable')) },
        // An extension page that never handles the message holds runtime.sendMessage open (#1574)
        { broadcast: 'never settles', reply: () => new Promise<void>(() => {}) },
    ])('applies recipe shortcuts locally when their broadcast $broadcast', async ({ reply }) => {
        await storage.set({ recipes: shortcutRecipes, activeRecipeId: null });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        sendSubtitles(binding, [makeSubtitle()]);
        await flushPlaybackTiming();
        sendRuntimeMessage.mockImplementation(reply);

        try {
            await binding.selectRecipe('cycleForward');
            expect(await binding.settings.getSingle('activeRecipeId')).toBe(0);
            expect(video.playbackRate).toBe(shortcutRecipes[0].settings.playbackRate);

            await binding.selectRecipe('cycleForward');
            expect(await binding.settings.getSingle('activeRecipeId')).toBe(1);
            expect(video.playbackRate).toBe(shortcutRecipes[1].settings.playbackRate);
        } finally {
            binding.unbind();
        }
    });

    it.each([
        { recipeCount: 0, action: 'cycleForward' as const, activeRecipeId: null },
        { recipeCount: 1, action: 'cycleForward' as const, activeRecipeId: null },
        { recipeCount: 2, action: 'cycleForward' as const, activeRecipeId: 1 },
        { recipeCount: 0, action: 0, activeRecipeId: null },
        { recipeCount: 1, action: 0, activeRecipeId: null },
        { recipeCount: 2, action: 0, activeRecipeId: null },
    ])(
        'applies overlapping $action shortcuts with $recipeCount recipes',
        async ({ recipeCount, action, activeRecipeId }) => {
            const recipes = shortcutRecipes.slice(0, recipeCount);
            await storage.set({ recipes, activeRecipeId: null });
            const video = createVideo();
            const binding = new Binding(video, bindingOptions(false, false));
            binding.bind();
            await flushPlaybackTiming();
            sendSubtitles(binding, [makeSubtitle()]);
            await flushPlaybackTiming();

            try {
                await Promise.all([binding.selectRecipe(action), binding.selectRecipe(action)]);

                expect(await binding.settings.getSingle('activeRecipeId')).toBe(activeRecipeId);
                expect(video.playbackRate).toBe(
                    activeRecipeId === null
                        ? defaultSettings.playbackRate
                        : recipes[activeRecipeId].settings.playbackRate
                );
            } finally {
                binding.unbind();
            }
        }
    );

    it('cycles from a preceding overlapping recipe selection', async () => {
        await storage.set({ recipes: shortcutRecipes, activeRecipeId: null });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        sendSubtitles(binding, [makeSubtitle()]);
        await flushPlaybackTiming();

        try {
            await Promise.all([binding.selectRecipe(0), binding.selectRecipe('cycleForward')]);

            expect(await binding.settings.getSingle('activeRecipeId')).toBe(1);
            expect(video.playbackRate).toBe(shortcutRecipes[1].settings.playbackRate);
        } finally {
            binding.unbind();
        }
    });

    it('continues queued recipe selections after a failed save', async () => {
        await storage.set({ recipes: shortcutRecipes, activeRecipeId: null });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        sendSubtitles(binding, [makeSubtitle()]);
        await flushPlaybackTiming();
        const error = new Error('unavailable');
        vi.spyOn(storage, 'set').mockRejectedValueOnce(error);

        try {
            const failedSelection = binding.selectRecipe('cycleForward');
            const nextSelection = binding.selectRecipe('cycleForward');
            await expect(failedSelection).rejects.toThrow(error);
            await nextSelection;

            expect(await binding.settings.getSingle('activeRecipeId')).toBe(0);
            expect(video.playbackRate).toBe(shortcutRecipes[0].settings.playbackRate);
        } finally {
            binding.unbind();
        }
    });

    it.each([
        { synced: false, hasSubtitles: false },
        { synced: true, hasSubtitles: false },
        { synced: true, hasSubtitles: true },
    ])('shows recipe text with synced $synced and subtitles $hasSubtitles', async ({ synced, hasSubtitles }) => {
        await storage.set({
            recipes: [{ name: 'Reading', playbackModes: [PlayMode.normal], settings: { playbackRate: 1.2 } }],
            activeRecipeId: null,
        });
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        if (synced) sendSubtitles(binding, hasSubtitles ? [makeSubtitle()] : []);
        await advancePlaybackTimers(6000);
        const notification = vi.spyOn(binding, 'notification').mockImplementation(() => undefined);
        await storage.set({ activeRecipeId: 0 });
        const request = {
            sender: 'asbplayer-extension-to-video',
            src: binding.registeredVideoSrc,
            message: { command: 'settings-updated' },
        };
        for (const listener of runtimeListeners) listener(request, {}, () => undefined);
        await flushPlaybackTiming();
        if (synced && hasSubtitles) {
            expect(notification).toHaveBeenCalledWith({ key: 'recipe', text: 'recipes.notification' });
        } else {
            expect(notification).not.toHaveBeenCalled();
        }
        binding.unbind();
    });

    it('updates the binding notification overlay anchor with subtitle alignment', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await flushPlaybackTiming();
        binding.notification({ text: 'notice' });
        expect(document.querySelector('.asbplayer-notification-container-top')).not.toBeNull();

        await storage.set({ subtitleAlignment: 'top' });
        sendSettingsUpdated(binding);
        await flushPlaybackTiming();

        expect(document.querySelector('.asbplayer-notification-container-top')).toBeNull();
        expect(document.querySelector('.asbplayer-notification-container-bottom')).not.toBeNull();
        binding.unbind();
    });

    it('applies playback modes through real video timing without overwriting the inactive rate', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [
            makeSubtitle({ start: 0, end: 200 }),
            makeSubtitle({ start: 3000, end: 4000, originalStart: 3000, originalEnd: 4000, index: 1 }),
        ]);
        video.currentTime = 1.5;
        video.playbackRate = 1.5;

        await vi.advanceTimersByTimeAsync(100);
        expect(video.playbackRate).toBe(1.5);

        binding.togglePlayMode(PlayMode.fastForward);
        video.presentFrame(1500);
        await flushPlaybackTiming();
        expect(video.playbackRate).toBe(2.7);

        binding.togglePlayMode(PlayMode.normal);
        expect(video.playbackRate).toBe(1.5);
        video.playbackRate = 1.5;
        await vi.advanceTimersByTimeAsync(100);
        expect(video.playbackRate).toBe(1.5);

        binding.unbind();
    });

    it('uses timeupdate for audio-only media', async () => {
        const video = createVideo({ width: 0, height: 0 });
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle({ start: 1000, end: 2000 })]);

        video.currentTime = 1.5;
        video.dispatchEvent(new Event('timeupdate'));
        await flushPlaybackTiming();

        expect(binding.subtitleController.currentSubtitle()[0]?.text).toBe('subtitle');
        binding.unbind();
    });

    it.each([
        { enabled: false, text: 'External sentence', expected: 'External sentence' },
        { enabled: true, text: 'External sentence', expected: 'Original subtitle\nTranslation' },
        { enabled: false, text: undefined, expected: 'Original subtitle\nTranslation' },
        { enabled: false, text: 'subtitle', expected: 'Original subtitle\nTranslation' },
    ])(
        'mines sentence text with subtitle preference $enabled and external text $text',
        async ({ enabled, text, expected }) => {
            await storage.set({
                alwaysUseSubtitleForSentence: enabled,
                streamingRecordMedia: false,
                streamingTakeScreenshot: false,
            });
            const video = createVideo();
            const binding = new Binding(video, bindingOptions(false, false));
            binding.bind();
            await vi.advanceTimersByTimeAsync(0);
            const subtitle = makeSubtitle({ text: 'Original subtitle' });
            const surroundingSubtitles = [subtitle, makeSubtitle({ text: 'Translation', track: 1, index: 1 })];
            sendSubtitles(binding, surroundingSubtitles);

            const request = {
                sender: 'asbplayer-extension-to-video',
                src: binding.registeredVideoSrc,
                message: {
                    command: 'copy-subtitle',
                    postMineAction: PostMineAction.updateLastCard,
                    subtitle,
                    surroundingSubtitles,
                    text,
                    word: 'word',
                    definition: 'definition',
                    customFieldValues: { Extra: 'extra' },
                    customFieldOverrides: { Hint: 'override' },
                    noteId: 123,
                },
            };
            for (const listener of runtimeListeners) listener(request, {}, () => undefined);
            await vi.advanceTimersByTimeAsync(0);

            expect(browser.runtime.sendMessage).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.objectContaining({
                        command: 'record-media-and-forward-subtitle',
                        text: expected,
                        word: 'word',
                        definition: 'definition',
                        customFieldValues: { Extra: 'extra' },
                        customFieldOverrides: { Hint: 'override' },
                        noteId: 123,
                    }),
                })
            );
            binding.unbind();
        }
    );

    it('forceCapture overrides the recording settings for a single mine', async () => {
        await storage.set({ streamingRecordMedia: false, streamingTakeScreenshot: false });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const subtitle = makeSubtitle({ text: 'Original subtitle' });
        const surroundingSubtitles = [subtitle, makeSubtitle({ text: 'Translation', track: 1, index: 1 })];
        sendSubtitles(binding, surroundingSubtitles);

        const request = {
            sender: 'asbplayer-extension-to-video',
            src: binding.registeredVideoSrc,
            message: {
                command: 'copy-subtitle',
                postMineAction: PostMineAction.none,
                subtitle,
                surroundingSubtitles,
                forceCapture: ['audio', 'image'],
            },
        };
        for (const listener of runtimeListeners) listener(request, {}, () => undefined);
        await vi.advanceTimersByTimeAsync(0);

        expect(browser.runtime.sendMessage).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.objectContaining({
                    command: 'record-media-and-forward-subtitle',
                    record: true,
                    screenshot: true,
                }),
            })
        );
        binding.unbind();
    });

    it('recalculates adaptive playback when annotations arrive and retains the full subtitle collection', async () => {
        const dictionaryTracks: DictionaryTrack[] = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
        dictionaryTracks[0].dictionaryPlaybackConfig.fastForward.onStatuses[TokenStatus.UNCOLLECTED].enabled = true;
        await storage.set({ dictionaryTracks });
        let finishTokenization!: () => void;
        const tokenizationReady = new Promise<void>((resolve) => {
            finishTokenization = resolve;
        });
        const sendMessage = (globalThis as any).browser.runtime.sendMessage as Mock<(request: any) => Promise<any>>;
        sendMessage.mockImplementation(async ({ message }) => {
            if (message.command === 'http-post') {
                if (message.url.endsWith('/yomitanVersion')) return { version: '0.0.0.0' };
                if (message.url.endsWith('/tokenize')) {
                    await tokenizationReady;
                    return message.body.text.map((text: string, index: number) => ({
                        id: 'id',
                        source: 'source',
                        dictionary: 'dictionary',
                        index,
                        content: [[{ text, reading: '' }]],
                    }));
                }
                if (message.url.endsWith('/termEntries')) return { dictionaryEntries: [] };
                throw new Error(`Unexpected annotation request: ${message.url}`);
            }
            if (message.command === 'dictionary-get-bulk' || message.command === 'dictionary-get-by-lemma-bulk') {
                return {};
            }
            if (message.command === 'dictionary-get-records') {
                return { tokenRecords: [], ankiCardRecords: {}, waniKaniSubjectRecords: {} };
            }
        });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        try {
            binding.bind();
            await flushPlaybackTiming();
            sendSubtitles(binding, [
                makeSubtitle({ text: 'word', start: 1000, end: 2000 }),
                makeSubtitle({ text: 'other', start: 4000, end: 5000, index: 1 }),
            ]);
            video.currentTime = 1.5;
            binding.togglePlayMode(PlayMode.fastForward);
            await flushPlaybackTiming();
            expect(video.playbackRate).toBe(defaultSettings.fastForwardModePlaybackRate);

            finishTokenization();
            await vi.advanceTimersByTimeAsync(50);

            expect(binding.subtitleController.subtitles[0].tokenization?.tokens[0].status).toBe(
                TokenStatus.UNCOLLECTED
            );
            expect(video.playbackRate).toBe(defaultSettings.playbackRate);
            video.presentFrame(4500);
            await flushPlaybackTiming();
            expect(binding.subtitleController.currentSubtitle()[0]?.text).toBe('other');
            expect(video.playbackRate).toBe(defaultSettings.playbackRate);
        } finally {
            finishTokenization();
            binding.unbind();
        }
    });

    it.each([
        { automatic: false, adaptive: false, selectionEnabled: true },
        { automatic: true, adaptive: false, selectionEnabled: true },
        { automatic: true, adaptive: true, selectionEnabled: false },
    ])(
        'selects words through the subtitle controller on pause and paused seek: %j',
        async ({ automatic, adaptive, selectionEnabled }) => {
            const dictionaryTracks: DictionaryTrack[] = JSON.parse(JSON.stringify(defaultSettings.dictionaryTracks));
            dictionaryTracks[0].dictionaryPlaybackConfig.selectOnPause.onStatuses[TokenStatus.UNCOLLECTED].enabled =
                selectionEnabled;
            dictionaryTracks[0].dictionaryPlaybackConfig.autoPause.onStatuses[TokenStatus.UNCOLLECTED].enabled =
                adaptive;
            await storage.set({ dictionaryTracks, autoPausePreference: AutoPausePreference.atEnd });
            const sendMessage = (globalThis as any).browser.runtime.sendMessage as Mock<(request: any) => Promise<any>>;
            sendMessage.mockImplementation(async ({ message }) => {
                if (message.command === 'http-post') {
                    if (message.url.endsWith('/yomitanVersion')) return { version: '0.0.0.0' };
                    if (message.url.endsWith('/tokenize')) {
                        return message.body.text.map((text: string, index: number) => ({
                            id: 'id',
                            source: 'source',
                            dictionary: 'dictionary',
                            index,
                            content: [[{ text, reading: '' }]],
                        }));
                    }
                    if (message.url.endsWith('/termEntries')) return { dictionaryEntries: [] };
                    throw new Error(`Unexpected annotation request: ${message.url}`);
                }
                if (message.command === 'dictionary-get-bulk' || message.command === 'dictionary-get-by-lemma-bulk') {
                    return {};
                }
                if (message.command === 'dictionary-get-records') {
                    return { tokenRecords: [], ankiCardRecords: {}, waniKaniSubjectRecords: {} };
                }
            });
            const video = createVideo();
            vi.spyOn(video, 'pause').mockImplementation(() => {
                (video as HTMLVideoElement & { paused: boolean }).paused = true;
                video.dispatchEvent(new Event('pause'));
            });
            const binding = new Binding(video, bindingOptions(false, false));
            try {
                binding.bind();
                await flushPlaybackTiming();
                sendSubtitles(binding, [
                    makeSubtitle({ text: 'word', start: 1000, end: 2000 }),
                    makeSubtitle({ text: 'next', start: 4000, end: 5000, index: 1 }),
                ]);
                video.presentFrame(1500);
                await vi.advanceTimersByTimeAsync(1100);
                expect(binding.subtitleController.subtitles[0].tokenization?.tokens[0].status).toBe(
                    TokenStatus.UNCOLLECTED
                );
                if (automatic) {
                    binding.togglePlayMode(PlayMode.autoPause);
                    video.presentFrame(1999);
                } else {
                    video.pause();
                }
                await vi.advanceTimersByTimeAsync(200);
                expect(binding.subtitleController.currentTokenSelectionLocation()).toEqual({
                    subtitleIndex: 0,
                    tokenStart: 0,
                });
                expect(document.querySelector('.asb-token-selected')?.textContent).toBe('word');
                expect(document.querySelector('.asb-token-selected')?.closest('.asb-playback-paused')).not.toBeNull();
                video.currentTime = 4.5;
                video.dispatchEvent(new Event('seeking'));
                video.dispatchEvent(new Event('seeked'));
                await vi.advanceTimersByTimeAsync(200);
                expect(binding.subtitleController.currentTokenSelectionLocation()).toEqual(
                    selectionEnabled ? { subtitleIndex: 1, tokenStart: 0 } : undefined
                );
                expect(document.querySelector('.asb-token-selected')?.textContent).toBe(
                    selectionEnabled ? 'next' : undefined
                );
                (video as HTMLVideoElement & { paused: boolean }).paused = false;
                video.dispatchEvent(new Event('play'));
                await flushPlaybackTiming();
                expect(document.querySelector('.asb-token-selected')).toBeNull();
            } finally {
                binding.unbind();
            }
        }
    );

    it('shows active playback modes above the transition notification', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle()]);
        const notifications = vi.spyOn(binding, 'notifications').mockImplementation(() => []);

        binding.togglePlayMode(PlayMode.fastForward);

        expect(notifications).toHaveBeenCalledTimes(1);
        expect(notifications).toHaveBeenCalledWith([
            {
                key: 'playback-modes-summary',
                text: 'settings.playbackModes: controls.fastForwardMode',
            },
            {
                key: 'playback-mode-transition',
                text: 'info.enabledFastForwardPlayback',
            },
        ]);

        notifications.mockClear();
        binding.togglePlayMode(PlayMode.normal);

        expect(notifications).toHaveBeenCalledTimes(1);
        expect(notifications).toHaveBeenCalledWith([
            {
                key: 'playback-modes-summary',
                text: 'settings.playbackModes: controls.normalMode',
            },
            {
                key: 'playback-mode-transition',
                text: 'info.disabledFastForwardPlayback',
            },
        ]);
        binding.unbind();
    });

    it('publishes the audio timestamp and showing indexes when timeupdate and pause occur', async () => {
        const video = createVideo({ width: 0, height: 0 });
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle({ start: 1000, end: 2000 })]);
        await flushPlaybackTiming();

        const sendMessage = (globalThis as any).browser.runtime.sendMessage as Mock;
        sendMessage.mockClear();
        video.currentTime = 1.5;
        video.dispatchEvent(new Event('timeupdate'));
        await flushPlaybackTiming();

        expect(sendMessage).toHaveBeenCalledWith(
            expect.objectContaining({
                message: {
                    command: 'playbackState',
                    timestampMs: 1500,
                    showingSubtitleIndexes: [0],
                    paused: false,
                },
            })
        );

        Object.defineProperty(video, 'paused', { configurable: true, value: true });
        sendMessage.mockClear();
        video.dispatchEvent(new Event('pause'));
        await flushPlaybackTiming();

        expect(sendMessage).toHaveBeenCalledWith(
            expect.objectContaining({
                message: {
                    command: 'playbackState',
                    timestampMs: 1500,
                    showingSubtitleIndexes: [0],
                    paused: true,
                },
            })
        );
        binding.unbind();
    });

    it('ignores same-source metadata events after subtitles are synced', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(true, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle()]);

        const requestSubtitles = vi.spyOn(binding.videoDataSyncController, 'requestSubtitles');
        const resetSubtitles = vi.spyOn(binding as any, '_resetSubtitles');

        video.dispatchEvent(new Event('loadedmetadata'));
        await vi.advanceTimersByTimeAsync(0);

        expect(requestSubtitles).not.toHaveBeenCalled();
        expect(resetSubtitles).not.toHaveBeenCalled();
        binding.unbind();
    });

    it('refreshes subtitles when a configured page changes source without changing location', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(true, true));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle()]);
        await vi.advanceTimersByTimeAsync(1100);
        video.presentFrame(0);
        await flushPlaybackTiming();
        expect(displayedSubtitleTexts()).toContain('subtitle');

        const requestSubtitles = vi.spyOn(binding.videoDataSyncController, 'requestSubtitles');
        const resetSubtitles = vi.spyOn(binding as any, '_resetSubtitles');

        video.src = 'https://example.com/episode-2.mp4';
        // The heartbeat may update _registeredVideoSrc before loadedmetadata.
        await vi.advanceTimersByTimeAsync(1000);
        video.dispatchEvent(new Event('loadedmetadata'));
        await vi.advanceTimersByTimeAsync(0);

        expect(requestSubtitles).toHaveBeenCalledWith({ kind: 'reload', videoChanged: true });
        expect(resetSubtitles).toHaveBeenCalledTimes(1);
        expect(displayedSubtitleTexts()).toEqual([]);
        binding.unbind();
    });

    it('refreshes subtitles when a configured page changes a child source without changing location', async () => {
        const video = createVideo();
        video.removeAttribute('src');
        const source = document.createElement('source');
        source.src = 'https://example.com/episode-1.m3u8';
        video.append(source);
        const binding = new Binding(video, bindingOptions(true, true));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle()]);

        const requestSubtitles = vi.spyOn(binding.videoDataSyncController, 'requestSubtitles');
        const resetSubtitles = vi.spyOn(binding as any, '_resetSubtitles');

        source.src = 'https://example.com/episode-2.m3u8';
        video.dispatchEvent(new Event('loadedmetadata'));
        await vi.advanceTimersByTimeAsync(0);

        expect(requestSubtitles).toHaveBeenCalledWith({ kind: 'reload', videoChanged: true });
        expect(resetSubtitles).toHaveBeenCalledTimes(1);
        binding.unbind();
    });

    it('keeps same-location source changes suppressed for pages without the opt-in', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(true, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle()]);

        const requestSubtitles = vi.spyOn(binding.videoDataSyncController, 'requestSubtitles');
        const resetSubtitles = vi.spyOn(binding as any, '_resetSubtitles');

        video.src = 'https://example.com/rotated-stream.mp4';
        video.dispatchEvent(new Event('loadedmetadata'));
        await vi.advanceTimersByTimeAsync(0);

        expect(requestSubtitles).not.toHaveBeenCalled();
        expect(resetSubtitles).not.toHaveBeenCalled();
        binding.unbind();
    });

    it('does not persist empty subtitle track filenames as playback-position keys', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle({ end: 120_000, originalEnd: 120_000 })], ['subtitle.srt', 'Empty.srt']);

        video.currentTime = 62;
        await advancePlaybackTimers(10_000);

        expect((await storage.get('lastPlaybackPositions')).lastPlaybackPositions).toEqual([
            { fileName: 'subtitle.srt', position: 62_000 },
        ]);
        binding.unbind();
    });

    it('receives play-mode intents and publishes authoritative mode state', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle()]);

        const sendMessage = (globalThis as any).browser.runtime.sendMessage as Mock;
        sendMessage.mockClear();

        sendPlayMode(binding, PlayMode.repeat);

        expect(sendMessage).toHaveBeenCalledWith(
            expect.objectContaining({
                message: { command: 'playModes', playModes: [PlayMode.repeat] },
                sender: 'asbplayer-video',
                src: binding.registeredVideoSrc,
            })
        );
        binding.unbind();
    });

    it('publishes compiled subtitle visibility changes from presented video frames', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle({ start: 1000, end: 2000 })]);
        await vi.advanceTimersByTimeAsync(1000);

        video.presentFrame(1000);
        await flushPlaybackTiming();
        expect(displayedSubtitleTexts()).toContain('subtitle');

        video.presentFrame(2000);
        await flushPlaybackTiming();
        expect(binding.subtitleController.currentSubtitle()[0]).toBeNull();

        binding.unbind();
    });

    it('keeps active subtitle state while excluding hidden subtitles from the video', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle({ start: 1000, end: 2000 })]);
        await vi.advanceTimersByTimeAsync(1000);

        binding.subtitleController.playbackStateChanged({
            timestampMs: 1500,
            showingSubtitleIndexes: [0],
            hiddenSubtitleIndexes: [0],
            paused: false,
        });
        expect(binding.subtitleController.currentSubtitle()[0]).toBeNull();

        binding.subtitleController.playbackStateChanged({
            timestampMs: 1500,
            showingSubtitleIndexes: [0],
            paused: false,
        });
        expect(displayedSubtitleTexts()).toContain('subtitle');

        binding.unbind();
    });

    it('reconciles subtitle visibility on a user seek without firing auto-pause actions', async () => {
        await storage.set({ autoPausePreference: AutoPausePreference.atStartAndEnd });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        const pause = vi.spyOn(binding, 'pause').mockImplementation(() => {});
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const subtitle = makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000 });
        sendSubtitles(binding, [subtitle]);
        await vi.advanceTimersByTimeAsync(1000);
        binding.togglePlayMode(PlayMode.autoPause);

        video.dispatchEvent(new Event('seeking'));
        video.currentTime = 4;
        video.dispatchEvent(new Event('seeked'));
        await flushPlaybackTiming();
        video.presentFrame(4100);
        await flushPlaybackTiming();

        expect(displayedSubtitleTexts()).toContain('subtitle');
        expect(pause).not.toHaveBeenCalled();
        binding.unbind();
    });

    it('shifts visible subtitle state immediately when the offset changes while paused', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle({ start: 1000, end: 2000, originalStart: 1000, originalEnd: 2000 })]);
        await vi.advanceTimersByTimeAsync(1000);
        video.presentFrame(1500);
        await flushPlaybackTiming();
        expect(displayedSubtitleTexts()).toContain('subtitle');

        Object.defineProperty(video, 'paused', { configurable: true, value: true });
        binding.subtitleOffsetChanged(1000, { notifyPlayer: true });
        await flushPlaybackTiming();

        expect(binding.subtitleController.currentSubtitle()[0]).toBeNull();
        binding.unbind();
    });

    it('applies separate signed playback mode offsets to auto-pause through real video timing', async () => {
        await storage.set({
            autoPausePreference: AutoPausePreference.atStartAndEnd,
            subtitleTriggerStartOffset: -250,
            subtitleTriggerEndOffset: 400,
        });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        const pause = vi.spyOn(binding, 'pause').mockImplementation(() => {});
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle({ start: 1000, end: 2000 })]);
        binding.togglePlayMode(PlayMode.autoPause);

        video.presentFrame(750);
        await flushPlaybackTiming();
        expect(pause).toHaveBeenCalledTimes(1);

        video.presentFrame(2400);
        await flushPlaybackTiming();
        expect(pause).toHaveBeenCalledTimes(2);

        binding.unbind();
    });

    it('applies an initially loaded subtitle offset to playback timing', async () => {
        await storage.set({ autoPausePreference: AutoPausePreference.atStart, lastSubtitleOffset: 1000 });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        const pause = vi.spyOn(binding, 'pause').mockImplementation(() => {});
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);

        sendSubtitles(binding, [
            makeSubtitle({
                start: 2000,
                end: 3000,
                originalStart: 1000,
                originalEnd: 2000,
            }),
        ]);
        binding.togglePlayMode(PlayMode.autoPause);

        video.presentFrame(1500);
        await flushPlaybackTiming();
        expect(pause).not.toHaveBeenCalled();

        video.presentFrame(2000);
        await flushPlaybackTiming();
        expect(pause).toHaveBeenCalledTimes(1);

        binding.unbind();
    });

    it('uses playback mode offsets for repeat without auto-pause', async () => {
        await storage.set({
            subtitleTriggerStartOffset: -250,
            subtitleTriggerEndOffset: 400,
            repeatCountPreference: 1,
        });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle({ start: 1000, end: 2000 })]);
        binding.togglePlayMode(PlayMode.repeat);

        video.presentFrame(2398);
        await flushPlaybackTiming();
        expect(video.currentTime).toBe(2.398);

        video.presentFrame(2399);
        await flushPlaybackTiming();
        expect(video.currentTime).toBe(0.75);

        binding.unbind();
    });

    it('routes playback-engine seeks through the Netflix page adapter', async () => {
        const netflixSeeks: number[] = [];
        const onNetflixSeek = (event: Event) => {
            const timestampMs = (event as CustomEvent<number>).detail;
            netflixSeeks.push(timestampMs);
            video.currentTime = timestampMs / 1000;
            video.dispatchEvent(new Event('seeking'));
            video.dispatchEvent(new Event('seeked'));
        };
        document.addEventListener('asbplayer-netflix-seek', onNetflixSeek);
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false, new NetflixBindingBehavior()));

        try {
            binding.bind();
            document.dispatchEvent(new CustomEvent('asbplayer-netflix-enabled', { detail: true }));
            await vi.advanceTimersByTimeAsync(0);
            sendSubtitles(binding, [makeSubtitle({ start: 1000, end: 2000, originalStart: 1000, originalEnd: 2000 })]);
            binding.togglePlayMode(PlayMode.repeat);

            video.presentFrame(1999);
            await flushPlaybackTiming();

            expect(netflixSeeks).toEqual([1000]);
            expect(video.currentTime).toBe(1);

            video.presentFrame(1500);
            await flushPlaybackTiming();
            expect(netflixSeeks).toEqual([1000]);
        } finally {
            binding.unbind();
            document.removeEventListener('asbplayer-netflix-seek', onNetflixSeek);
        }
    });

    it('resolves a Netflix play request when the owner is already playing', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false, new NetflixBindingBehavior()));
        const onPlay = () => {
            Object.defineProperty(video, 'paused', { configurable: true, value: false, writable: true });
        };
        document.addEventListener('asbplayer-netflix-play', onPlay);

        try {
            binding.bind();
            document.dispatchEvent(new CustomEvent('asbplayer-netflix-enabled', { detail: true }));
            await expect(binding.play()).resolves.toBeUndefined();
        } finally {
            binding.unbind();
            document.removeEventListener('asbplayer-netflix-play', onPlay);
        }
    });

    it('cancels an unavailable Netflix seek without persisting its target and continues timing', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false, new NetflixBindingBehavior()));
        const netflixSeeks: number[] = [];
        const onNetflixSeek = (event: Event) => {
            netflixSeeks.push((event as CustomEvent<number>).detail);
            document.dispatchEvent(new CustomEvent('asbplayer-netflix-seek-cancelled'));
        };
        document.addEventListener('asbplayer-netflix-seek', onNetflixSeek);

        try {
            binding.bind();
            document.dispatchEvent(new CustomEvent('asbplayer-netflix-enabled', { detail: true }));
            await vi.advanceTimersByTimeAsync(0);
            sendSubtitles(binding, [makeSubtitle({ start: 61_000, end: 62_000 })]);
            binding.togglePlayMode(PlayMode.repeat);

            video.presentFrame(61_999);
            await flushPlaybackTiming();
            expect(netflixSeeks).toEqual([61_000]);
            expect((await storage.get('lastPlaybackPositions')).lastPlaybackPositions).toBeUndefined();

            video.presentFrame(61_500);
            await flushPlaybackTiming();
            expect(netflixSeeks).toEqual([61_000]);
        } finally {
            binding.unbind();
            document.removeEventListener('asbplayer-netflix-seek', onNetflixSeek);
        }
    });

    it('drives PlaybackEngine external seek events, interpolated time, and loadedmetadata debounce with DisneyPlusBindingBehavior', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(true, true, new DisneyPlusBindingBehavior()));
        const requestSubtitles = vi.spyOn(binding.videoDataSyncController, 'requestSubtitles');
        const disneySeeks: { requestId: string; timestampMs: number }[] = [];
        const onDisneySeek = (event: Event) => {
            const detail = (event as CustomEvent<{ requestId: string; timestampMs: number }>).detail;
            disneySeeks.push(detail);
            document.dispatchEvent(
                new CustomEvent('asbplayer-disney-plus-seek-started', {
                    detail: { timestampMs: detail.timestampMs, advancing: false, requestId: detail.requestId },
                })
            );
            document.dispatchEvent(
                new CustomEvent('asbplayer-disney-plus-seeked', {
                    detail: { timestampMs: detail.timestampMs, advancing: true, requestId: detail.requestId },
                })
            );
        };
        document.addEventListener('asbplayer-disney-plus-seek', onDisneySeek);

        try {
            binding.bind();
            await vi.advanceTimersByTimeAsync(0);
            requestSubtitles.mockClear();

            sendSubtitles(binding, [
                makeSubtitle({ start: 10_000, end: 11_000, originalStart: 10_000, originalEnd: 11_000 }),
            ]);
            binding.togglePlayMode(PlayMode.repeat);

            // Anchor Disney+ content clock independently of video.currentTime.
            document.dispatchEvent(
                new CustomEvent('asbplayer-disney-plus-time', {
                    detail: { timestampMs: 10_999, advancing: false },
                })
            );
            expect(binding.currentTimeMs).toBe(10_999);

            // Present a frame whose raw video.currentTime is 0; Disney+ frameTimestampMs overrides it.
            video.presentFrame(0);
            await flushPlaybackTiming();

            expect(disneySeeks).toHaveLength(1);
            expect(disneySeeks[0].timestampMs).toBe(10_000);
            expect(binding.currentTimeMs).toBe(10_000);

            // Verify 1000ms loadedmetadata debounce and clock reset on video change.
            video.src = 'https://example.com/disney-episode-2.mp4';
            video.dispatchEvent(new Event('loadedmetadata'));
            expect(binding.currentTimeMs).toBe(0);

            await vi.advanceTimersByTimeAsync(999);
            expect(requestSubtitles).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(1);
            expect(requestSubtitles).toHaveBeenCalledWith({ kind: 'reload', videoChanged: true });
        } finally {
            binding.unbind();
            document.removeEventListener('asbplayer-disney-plus-seek', onDisneySeek);
        }
    });

    it('delegates Binding.seek() and Binding.url() to injected Crunchyroll, HBO Max, and YouTube behaviors', async () => {
        const video = createVideo();
        document.body.appendChild(video);

        const crunchyrollSeeks: number[] = [];
        const onCrunchyrollSeek = (event: Event) => {
            crunchyrollSeeks.push((event as CustomEvent<number>).detail);
            event.preventDefault();
        };
        document.addEventListener('asbplayer-crunchyroll-seek', onCrunchyrollSeek);

        const hboSeeks: number[] = [];
        const onHboSeek = (event: Event) => {
            hboSeeks.push((event as CustomEvent<number>).detail);
            event.preventDefault();
        };
        document.addEventListener('asbplayer-hbo-max-seek', onHboSeek);

        const crunchyrollBinding = new Binding(video, bindingOptions(false, false, new CrunchyrollBindingBehavior()));
        const hboBinding = new Binding(video, bindingOptions(false, false, new HboMaxBindingBehavior()));
        const youtubeBinding = new Binding(video, bindingOptions(false, false, new YouTubeBindingBehavior()));

        try {
            await crunchyrollBinding.seek(15_500);
            expect(crunchyrollSeeks).toEqual([15.5]);
            expect(video.currentTime).toBe(0);

            await hboBinding.seek(24_000);
            expect(hboSeeks).toEqual([24_000]);
            expect(video.currentTime).toBe(0);

            window.history.replaceState({}, '', 'http://localhost/watch?v=abc123XYZ');
            expect(youtubeBinding.url(12_300, 19_800)).toBe(
                'https://www.youtube.com/embed/abc123XYZ?start=12&autoplay=1&end=19'
            );
        } finally {
            crunchyrollBinding.unbind();
            hboBinding.unbind();
            youtubeBinding.unbind();
            document.removeEventListener('asbplayer-crunchyroll-seek', onCrunchyrollSeek);
            document.removeEventListener('asbplayer-hbo-max-seek', onHboSeek);
            window.history.replaceState({}, '', 'http://localhost/');
            video.remove();
        }
    });

    it('uses configurable condensed gaps without applying playback mode offsets', async () => {
        await storage.set({
            subtitleTriggerStartOffset: -250,
            subtitleTriggerEndOffset: 400,
            subtitleTriggerGapEndOffset: -250,
            subtitleTriggerGapStartOffset: 400,
        });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        const play = vi.spyOn(binding, 'play').mockResolvedValue(undefined);
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [
            makeSubtitle(),
            makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
        ]);
        binding.togglePlayMode(PlayMode.condensed);

        video.presentFrame(1500);
        await flushPlaybackTiming();
        video.dispatchEvent(new Event('seeked')); // jsdom does not emit the native seeked event when currentTime is assigned.
        await flushPlaybackTiming();

        expect(video.currentTime).toBe(3.749);
        expect(play).toHaveBeenCalledTimes(1);
        binding.unbind();
    });

    it('stops recording once with the original card ID when an empty-track video pauses', async () => {
        await storage.set({ streamingRecordMedia: true, streamingTakeScreenshot: false });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        try {
            await flushPlaybackTiming();
            sendSubtitles(binding, [], ['Empty.srt']);
            const id = 'card-id';
            for (const message of [
                { command: 'copy-subtitle', postMineAction: PostMineAction.none, id },
                { command: 'recording-started' },
            ]) {
                for (const listener of runtimeListeners) {
                    listener(
                        { sender: 'asbplayer-extension-to-video', src: binding.registeredVideoSrc, message },
                        {},
                        () => undefined
                    );
                }
            }

            video.currentTime = 10;
            Object.defineProperty(video, 'paused', { value: true });
            video.dispatchEvent(new Event('pause'));
            const stopMessages = (sendRuntimeMessage.mock.calls as unknown as [{ message: Message }][])
                .map(([{ message }]) => message)
                .filter(({ command }) => command === 'stop-recording-media');
            expect(stopMessages).toMatchObject([{ id, endTimestamp: 10_000 }]);
        } finally {
            binding.unbind();
        }
    });

    it('uses normal playback while recording', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        const pause = vi.spyOn(binding, 'pause').mockImplementation(() => {});
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [
            makeSubtitle(),
            makeSubtitle({ start: 4000, end: 5000, originalStart: 4000, originalEnd: 5000, index: 1 }),
        ]);
        for (const listener of runtimeListeners) {
            listener(
                {
                    sender: 'asbplayer-extension-to-video',
                    src: binding.registeredVideoSrc,
                    message: { command: 'recording-started' },
                },
                {},
                () => undefined
            );
        }
        binding.togglePlayMode(PlayMode.autoPause);
        binding.togglePlayMode(PlayMode.condensed);
        binding.togglePlayMode(PlayMode.fastForward);
        binding.togglePlayMode(PlayMode.repeat);

        video.presentFrame(1100);
        await flushPlaybackTiming();

        expect(pause).not.toHaveBeenCalled();
        expect(video.currentTime).toBe(1.1);
        expect(video.playbackRate).toBe(1);

        video.presentFrame(2100);
        await flushPlaybackTiming();

        expect(pause).not.toHaveBeenCalled();
        expect(video.currentTime).toBe(2.1);
        binding.unbind();
    });

    it('keeps unseekable subtitles visible without applying auto-pause or condensed playback', async () => {
        await storage.set({
            autoPausePreference: AutoPausePreference.atStartAndEnd,
            seekableTracks: 1,
        });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        const pause = vi.spyOn(binding, 'pause').mockImplementation(() => {});
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const first = makeSubtitle({ start: 1000, end: 2000, track: 1 });
        const second = makeSubtitle({
            start: 4000,
            end: 5000,
            originalStart: 3000,
            originalEnd: 4000,
            track: 1,
            index: 1,
        });
        sendSubtitles(binding, [first, second]);
        await vi.advanceTimersByTimeAsync(1000);
        binding.togglePlayMode(PlayMode.autoPause);
        binding.togglePlayMode(PlayMode.condensed);

        video.presentFrame(1100);
        await flushPlaybackTiming();
        expect(displayedSubtitleTexts()).toContain('subtitle');

        video.presentFrame(2100);
        await flushPlaybackTiming();

        expect(pause).not.toHaveBeenCalled();
        expect(video.currentTime).toBe(2.1);
        binding.unbind();
    });

    it('keeps active modes for non-empty subtitles and resets them when subtitles are cleared', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        await Promise.resolve();
        await Promise.resolve();

        sendSubtitles(binding, [makeSubtitle({ start: 1000, end: 2000 })]);
        binding.togglePlayMode(PlayMode.fastForward);
        video.presentFrame(0);
        await flushPlaybackTiming();
        expect(video.playbackRate).toBe(2.7);

        sendSubtitles(binding, []);
        sendSubtitles(binding, [makeSubtitle({ start: 1000, end: 2000 })]);
        video.presentFrame(0);
        await flushPlaybackTiming();
        expect(video.playbackRate).toBe(1);

        await Promise.resolve();
        binding.unbind();
    });

    it('reports the playback state of the video on request', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        video.currentTime = 1.5;

        expect(requestPlaybackState(binding)).toEqual({
            currentTimeMs: 1500,
            paused: false,
            playbackRate: 1,
            subtitlesRevision: expect.any(Number),
            sampledAt: Date.now(),
        });
        binding.unbind();
    });

    it('changes the subtitles revision when subtitles are loaded, offset or cleared', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(true, true));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const revision = () => requestPlaybackState(binding).subtitlesRevision;
        const initial = revision();

        sendSubtitles(binding, [makeSubtitle()]);
        const loaded = revision();
        expect(loaded).not.toBe(initial);

        // Annotation-only updates leave the revision alone.
        binding.subtitlesChanged({ timingChanged: false });
        expect(revision()).toBe(loaded);

        binding.subtitleOffsetChanged(1000, { notifyPlayer: true });
        await flushPlaybackTiming();
        const offset = revision();
        expect(offset).not.toBe(loaded);

        // A new video on the same page clears the subtitles.
        video.src = 'https://example.com/episode-2.mp4';
        await vi.advanceTimersByTimeAsync(1000);
        video.dispatchEvent(new Event('loadedmetadata'));
        await vi.advanceTimersByTimeAsync(0);
        expect(binding.subtitleController.subtitles).toEqual([]);
        expect(revision()).not.toBe(offset);
        binding.unbind();
    });

    it('shows only the playback mode summary when loading remembered modes', async () => {
        await storage.set({ rememberPlaybackModes: true, lastPlaybackModes: [PlayMode.fastForward] });
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const notifications = vi.spyOn(binding, 'notifications').mockImplementation(() => []);

        sendSubtitles(binding, [makeSubtitle()]);

        expect(notifications).toHaveBeenCalledWith([
            {
                key: 'playback-modes-summary',
                text: 'settings.playbackModes: controls.fastForwardMode',
                autoHideDuration: 6000,
            },
        ]);
        binding.unbind();
    });

    it('separates initial playback mode summary from offset and rate notifications', async () => {
        await storage.set({
            rememberPlaybackModes: true,
            lastPlaybackModes: [PlayMode.fastForward],
            lastSubtitleOffset: 375,
            playbackRate: 1.4,
        });
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const notifications = vi.spyOn(binding, 'notifications').mockImplementation(() => []);

        sendSubtitles(binding, [makeSubtitle()]);

        expect(notifications).toHaveBeenCalledTimes(2);
        expect(notifications.mock.calls[0][0]).toEqual([
            {
                key: 'subtitle-load',
                text: 'subtitles.srt',
            },
        ]);
        expect(notifications.mock.calls[1][0]).toHaveLength(2);
        expect(notifications.mock.calls[1][0][0]).toMatchObject({ autoHideDuration: 6000 });
        expect(notifications.mock.calls[1][0][0].text).toMatch(/^\+375 ms \| /);
        expect(notifications.mock.calls[1][0][1]).toEqual({
            key: 'playback-modes-summary',
            text: 'settings.playbackModes: controls.fastForwardMode',
            autoHideDuration: 6000,
        });
        binding.unbind();
    });

    it('shows remembered offset and playback rate notifications on the first subtitle load', async () => {
        await storage.set({ lastSubtitleOffset: 375, playbackRate: 1.4 });
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const notifications = vi.spyOn(binding, 'notifications').mockImplementation(() => []);

        sendSubtitles(binding, [makeSubtitle()]);

        expect(notifications).toHaveBeenCalledTimes(2);
        expect(notifications.mock.calls[0][0]).toEqual([
            {
                key: 'subtitle-load',
                text: 'subtitles.srt',
            },
        ]);
        expect(notifications.mock.calls[1][0]).toEqual([
            {
                text: expect.stringContaining('+375 ms'),
                autoHideDuration: 6000,
            },
        ]);
        expect(notifications.mock.calls[1][0][0].text).toMatch(/^\+375 ms \| /);

        notifications.mockClear();
        sendSubtitles(binding, [makeSubtitle({ index: 1 })]);
        expect(notifications).toHaveBeenCalledTimes(1);
        expect(notifications.mock.calls[0][0]).toEqual([expect.objectContaining({ key: 'subtitle-load' })]);
        binding.unbind();
    });

    it('respects the playback rate notification setting on the first subtitle load', async () => {
        await storage.set({ lastSubtitleOffset: 375, playbackRate: 1.4, playbackRateNotificationEnabled: false });
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const notifications = vi.spyOn(binding, 'notifications').mockImplementation(() => []);

        sendSubtitles(binding, [makeSubtitle()]);

        expect(notifications).toHaveBeenCalledWith([{ text: '+375 ms', autoHideDuration: 6000 }]);
        binding.unbind();
    });

    it.each([
        { rememberPlaybackModes: false, name: 'disabled' },
        { rememberPlaybackModes: true, name: 'enabled' },
    ])(
        'uses the configured playback rate inside subtitles during fast-forward when mode remembering is $name',
        async ({ rememberPlaybackModes }) => {
            await storage.set({
                playbackRate: 1.4,
                subtitleTriggerStartOffset: 200,
                subtitleTriggerEndOffset: -200,
                subtitleTriggerGapEndOffset: -200,
                subtitleTriggerGapStartOffset: 200,
                fastForwardPlaybackMinimumSkipIntervalMs: 0,
                rememberPlaybackModes,
                lastPlaybackModes: [PlayMode.fastForward],
            });
            const video = createVideo();
            const binding = new Binding(video, bindingOptions(false, false));

            binding.bind();
            await vi.advanceTimersByTimeAsync(0);
            sendSubtitles(binding, [makeSubtitle({ start: 1000, end: 2000 })]);
            if (!rememberPlaybackModes) binding.togglePlayMode(PlayMode.fastForward);

            video.presentFrame(750);
            await flushPlaybackTiming();
            expect(video.playbackRate).toBe(2.7);

            video.presentFrame(800);
            await flushPlaybackTiming();
            expect(video.playbackRate).toBe(1.4);

            video.presentFrame(1500);
            await flushPlaybackTiming();
            expect(video.playbackRate).toBe(1.4);

            video.presentFrame(1900);
            await flushPlaybackTiming();
            expect(video.playbackRate).toBe(1.4);

            video.presentFrame(2000);
            await flushPlaybackTiming();
            expect(video.playbackRate).toBe(1.4);

            video.presentFrame(2200);
            await flushPlaybackTiming();
            expect(video.playbackRate).toBe(2.7);
            binding.unbind();
        }
    );

    it('applies playback rate only after an empty-track streaming session is synced', async () => {
        const lastPlaybackPositions = [{ fileName: 'other.srt', position: 45_000 }];
        await storage.set({ playbackRate: 1.25, rememberPlaybackRate: true, lastPlaybackPositions });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(true, true));
        binding.bind();
        try {
            await flushPlaybackTiming();
            expect(video.playbackRate).toBe(1);
            sendPlaybackRate(binding, 1.5);
            binding.adjustPlaybackRate(0.1);
            expect(video.playbackRate).toBe(1);

            sendSubtitles(binding, [], ['Empty.srt']);
            expect(video.playbackRate).toBe(1.25);
            binding.adjustPlaybackRate(0.1);
            expect(video.playbackRate).toBe(1.35);
            video.currentTime = 63;
            video.dispatchEvent(new Event('pause'));
            await advancePlaybackTimers(10_000);
            expect((await storage.get('lastPlaybackPositions')).lastPlaybackPositions).toEqual(lastPlaybackPositions);

            video.src = 'https://example.com/episode-2.mp4';
            video.dispatchEvent(new Event('loadedmetadata'));
            await flushPlaybackTiming();
            expect(binding.synced).toBe(false);
            binding.adjustPlaybackRate(0.1);
            expect(video.playbackRate).toBe(1.35);
        } finally {
            binding.unbind();
        }
    });

    it('applies the latest incoming playback rate', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle()]);

        sendPlaybackRate(binding, 1);
        sendPlaybackRate(binding, 1.5);
        sendPlaybackRate(binding, 1.5);

        expect(video.playbackRate).toBe(1.5);
        binding.unbind();
    });

    it.each([
        { enabled: true, expectedNotifications: 1, name: 'enabled' },
        { enabled: false, expectedNotifications: 0, name: 'disabled' },
    ])('honors the playback-rate notification setting when $name', async ({ enabled, expectedNotifications }) => {
        await storage.set({ playbackRateNotificationEnabled: enabled });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle()]);
        const notification = vi.spyOn(binding, 'notification').mockImplementation(() => undefined);

        Object.defineProperty(video, 'playbackRate', { configurable: true, value: 1.3, writable: true });
        video.dispatchEvent(new Event('ratechange'));

        expect(notification).toHaveBeenCalledTimes(expectedNotifications);
        binding.unbind();
    });

    it('notifies once when a keybind changes the playback rate', async () => {
        await storage.set({ playbackRateNotificationEnabled: true });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [makeSubtitle()]);
        const notification = vi.spyOn(binding, 'notification').mockImplementation(() => undefined);

        binding.adjustPlaybackRate(0.05);
        video.dispatchEvent(new Event('ratechange'));

        expect(notification).toHaveBeenCalledTimes(1);
        expect(notification).toHaveBeenCalledWith(
            expect.objectContaining({
                locKey: 'info.playbackRate',
                replacements: { rate: '1.05' },
            })
        );
        binding.unbind();
    });

    it('uses the fast-forward playback-rate localization key when a keybind changes the active rate', async () => {
        await storage.set({ playbackRateNotificationEnabled: true });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        sendSubtitles(binding, [
            makeSubtitle({ start: 0, end: 200 }),
            makeSubtitle({ start: 3000, end: 4000, originalStart: 3000, originalEnd: 4000, index: 1 }),
        ]);
        const notification = vi.spyOn(binding, 'notification').mockImplementation(() => undefined);

        binding.togglePlayMode(PlayMode.fastForward);
        video.presentFrame(1500);
        await flushPlaybackTiming();
        binding.adjustPlaybackRate(0.1);

        expect(notification).toHaveBeenCalledWith(
            expect.objectContaining({
                locKey: 'info.fastForwardPlaybackRate',
                replacements: { rate: '2.8' },
            })
        );
        binding.unbind();
    });

    it('applies the configured playback rate after settings load', async () => {
        await storage.set({ playbackRate: 1.4 });
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));

        binding.bind();
        await vi.advanceTimersByTimeAsync(0);

        expect(video.playbackRate).toBe(1);
        sendSubtitles(binding, [makeSubtitle()]);
        expect(video.playbackRate).toBe(1.4);
        binding.unbind();
    });

    it.each([
        { rememberPlaybackRate: false, name: 'disabled' },
        { rememberPlaybackRate: true, name: 'enabled' },
    ])(
        'keeps the loaded playback rate setting after a video rate change when remembering is $name',
        async ({ rememberPlaybackRate }) => {
            await storage.set({ playbackRate: 1.1, rememberPlaybackRate });
            const video = createVideo();
            const binding = new Binding(video, bindingOptions(false, false));
            binding.bind();
            await vi.advanceTimersByTimeAsync(0);

            video.playbackRate = 1.3;
            video.dispatchEvent(new Event('ratechange'));
            await flushPlaybackTiming();

            expect(await storage.get('playbackRate')).toEqual({ playbackRate: 1.1 });
            binding.unbind();
        }
    );

    it('sends the resume prompt to the binding notification stack with hover-pause lifecycle callbacks', async () => {
        await storage.set({ lastPlaybackPositions: [{ fileName: 'Internal.ass', position: 63_000 }] });
        const stream = await openProgressivePicker();
        const { binding } = stream;
        const { notify, lastResume } = spyOnBindingNotification(binding);
        try {
            await stream.confirm([progressiveChoice]);
            await stream.append(assHeader + assDialogue('First', 1));
            const input = lastResume();
            expect(input).toMatchObject({
                key: 'resume-playback-position',
                severity: 'info',
                locKey: 'info.resumePlaybackPrompt',
                replacements: { time: '01:03' },
                autoHideDuration: 6000,
                pauseOnHover: true,
                action: { label: 'info.resumePlaybackButton' },
            });
            expect(input.action?.onAction).toBeTypeOf('function');
            expect(input.onDismiss).toBeTypeOf('function');
            expect(input.onTimeout).toBeTypeOf('function');
            expect(notify).toHaveBeenCalledWith(input);
        } finally {
            binding.unbind();
        }
    });

    it('calls onSubtitlesSynced when subtitles are synced', async () => {
        const onSubtitlesSynced = vi.fn();
        const binding = new Binding(createVideo(), {
            ...bindingOptions(false, false),
            onSubtitlesSynced,
        });
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);

        sendSubtitles(binding, [makeSubtitle({ text: 'cue' })]);
        await flushPlaybackTiming();

        expect(onSubtitlesSynced).toHaveBeenCalled();
        binding.unbind();
    });

    it('shows warning diagnostics after card export notifications', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const notifications = vi.spyOn(binding, 'notifications').mockImplementation(() => []);

        binding.notifyCardResult('card-exported', 'Note 1', [
            { field: 'Hint', severity: 'warning', message: 'Requires: sentence' },
        ]);

        expect(notifications).toHaveBeenCalledTimes(1);
        expect(notifications).toHaveBeenCalledWith([
            {
                severity: 'success',
                locKey: 'info.exportedCard',
                replacements: { result: 'Note 1' },
            },
            {
                severity: 'warning',
                text: 'Hint: Requires: sentence',
            },
        ]);
        binding.unbind();
    });

    it('does not show per-card notifications for bulk card exports', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const notifications = vi.spyOn(binding, 'notifications').mockImplementation(() => []);
        const modified = vi
            .spyOn(binding.subtitleController.subtitleAnnotations, 'ankiCardWasModified')
            .mockImplementation(() => undefined);

        for (const listener of runtimeListeners) {
            listener(
                {
                    sender: 'asbplayer-extension-to-video',
                    src: binding.registeredVideoSrc,
                    message: {
                        command: 'card-exported',
                        isBulkExport: true,
                        cardName: 'Note 1',
                        subtitle: makeSubtitle({ text: 'cue' }),
                        surroundingSubtitles: [],
                    },
                },
                {},
                () => undefined
            );
        }

        expect(notifications).not.toHaveBeenCalled();
        expect(modified).toHaveBeenCalled();
        binding.unbind();
    });

    it('shows notify-error diagnostics at error severity', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const notification = vi.spyOn(binding, 'notification').mockImplementation(() => undefined);

        for (const listener of runtimeListeners) {
            listener(
                {
                    sender: 'asbplayer-extension-to-video',
                    src: binding.registeredVideoSrc,
                    message: {
                        command: 'notify-error',
                        error: {
                            kind: 'localized',
                            locKey: 'info.error',
                            locParams: { message: 'Hint: Unknown function "prompt"; Extra: Requires: sentence' },
                        },
                    },
                },
                {},
                () => undefined
            );
        }

        expect(notification).toHaveBeenCalledWith({
            severity: 'error',
            locKey: 'info.error',
            replacements: { message: 'Hint: Unknown function "prompt"; Extra: Requires: sentence' },
        });

        notification.mockClear();
        for (const listener of runtimeListeners) {
            listener(
                {
                    sender: 'asbplayer-extension-to-video',
                    src: binding.registeredVideoSrc,
                    message: { command: 'notify-error', error: { kind: 'text', message: 'Plain error' } },
                },
                {},
                () => undefined
            );
        }
        expect(notification).toHaveBeenCalledWith({
            severity: 'error',
            locKey: 'info.error',
            replacements: { message: 'Plain error' },
        });

        notification.mockClear();
        for (const listener of runtimeListeners) {
            listener(
                {
                    sender: 'asbplayer-extension-to-video',
                    src: binding.registeredVideoSrc,
                    message: {
                        command: 'notify-error',
                        error: {
                            kind: 'diagnostics',
                            locKey: 'info.error',
                            diagnostics: [{ field: 'Hint', severity: 'error', message: 'Bad template' }],
                            message: 'Hint: Bad template',
                        },
                    },
                },
                {},
                () => undefined
            );
        }
        expect(notification).toHaveBeenCalledWith({
            severity: 'error',
            locKey: 'info.error',
            replacements: { message: 'Hint: Bad template' },
        });
        binding.unbind();
    });

    it('suppresses binding notifications for clean screenshots without clearing them', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        try {
            binding.notification({ text: 'notice' });
            expect(document.querySelector('.asbplayer-notification-container-top')).not.toBeNull();
            await binding._prepareScreenshot();
            expect(document.querySelector('.asbplayer-notification-container-top')).toBeNull();

            for (const listener of runtimeListeners) {
                listener(
                    {
                        sender: 'asbplayer-extension-to-video',
                        src: binding.registeredVideoSrc,
                        message: { command: 'screenshot-taken' },
                    },
                    {},
                    () => undefined
                );
            }
            expect(document.querySelector('.asbplayer-notification-container-top')).not.toBeNull();
        } finally {
            binding.unbind();
        }
    });

    it('unsuppresses binding notifications when notify-error arrives or restoreAfterScreenshot is called', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        try {
            binding.notification({ text: 'notice' });
            await binding._prepareScreenshot();
            expect(document.querySelector('.asbplayer-notification-container-top')).toBeNull();

            binding.restoreAfterScreenshot();
            expect(document.querySelector('.asbplayer-notification-container-top')).not.toBeNull();

            await binding._prepareScreenshot();
            expect(document.querySelector('.asbplayer-notification-container-top')).toBeNull();

            for (const listener of runtimeListeners) {
                listener(
                    {
                        sender: 'asbplayer-extension-to-video',
                        src: binding.registeredVideoSrc,
                        message: { command: 'notify-error', error: { kind: 'text', message: 'Screenshot failed' } },
                    },
                    {},
                    () => undefined
                );
            }
            expect(document.querySelector('.asbplayer-notification-container-top')).not.toBeNull();
        } finally {
            binding.unbind();
        }
    });

    it('resets recording state and screenshot suppression if play fails during _copySubtitle', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        try {
            binding.recordMedia = true;
            binding.notification({ text: 'notice' });
            vi.spyOn(binding, 'seek').mockResolvedValue(undefined);
            vi.spyOn(binding, 'play').mockRejectedValueOnce(new Error('play rejected'));

            const subtitle = {
                text: 'Line',
                start: 1000,
                end: 2000,
                originalStart: 1000,
                originalEnd: 2000,
                track: 0,
            };
            await expect(
                binding.copySubtitleForBulk({
                    command: 'copy-subtitle',
                    postMineAction: PostMineAction.exportCard,
                    subtitle,
                    surroundingSubtitles: [subtitle],
                    isBulkExport: true,
                })
            ).rejects.toThrow('play rejected');

            expect(binding.recordingMedia).toBe(false);
            expect(document.querySelector('.asbplayer-notification-container-top')).not.toBeNull();
        } finally {
            binding.unbind();
        }
    });

    it('guards concurrent _toggleRecordingMedia calls during _prepareScreenshot without prematurely restoring overlays', async () => {
        const video = createVideo();
        const binding = new Binding(video, bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        try {
            binding.recordMedia = true;
            binding.notification({ text: 'notice' });
            vi.spyOn(binding, 'play').mockResolvedValue(undefined);

            const hideResolvers: Array<() => void> = [];
            vi.spyOn(binding.controlsController, 'hide').mockImplementation(
                () =>
                    new Promise<void>((resolve) => {
                        hideResolvers.push(resolve);
                    })
            );

            const sendMessage = (globalThis as any).browser.runtime.sendMessage as Mock;
            sendMessage.mockClear();

            const first = binding._toggleRecordingMedia(PostMineAction.exportCard);
            const second = binding._toggleRecordingMedia(PostMineAction.exportCard);
            expect(document.querySelector('.asbplayer-notification-container-top')).toBeNull();

            hideResolvers.forEach((resolve) => resolve());
            await Promise.all([first, second]);

            const startCalls = sendMessage.mock.calls.filter(
                ([cmd]) => cmd?.message?.command === 'start-recording-media'
            );
            expect(startCalls).toHaveLength(1);
            expect(binding.recordingMedia).toBe(true);
            // Winning recording still has a pending screenshot, so overlays remain suppressed
            expect(document.querySelector('.asbplayer-notification-container-top')).toBeNull();
        } finally {
            binding.unbind();
        }
    });

    it('owns a per-binding overlay layout coordinator and disposes it on unbind', () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        const other = new Binding(createVideo(), bindingOptions(false, false));
        let unbound = false;
        try {
            expect(binding.overlayLayoutCoordinator).toBeInstanceOf(OverlayLayoutCoordinator);
            expect(binding.overlayLayoutCoordinator).not.toBe(other.overlayLayoutCoordinator);

            const onDispose = vi.fn();
            binding.overlayLayoutCoordinator.register({
                priority: 0,
                getAnchorRect: () => undefined,
                getEdge: () => 'top',
                getSize: () => undefined,
                isVisible: () => false,
                onPlacement: () => {},
                onDispose,
            });

            binding.unbind();
            unbound = true;
            expect(onDispose).toHaveBeenCalledTimes(1);
        } finally {
            if (!unbound) binding.unbind();
            other.unbind();
        }
    });

    it('places binding notifications at the 8px edge inset by default', async () => {
        const video = createVideo();
        video.getBoundingClientRect = () =>
            ({ left: 0, top: 20, width: 500, height: 300, right: 500, bottom: 320, x: 0, y: 20 }) as DOMRect;
        const binding = new Binding(video, bindingOptions(false, false));
        try {
            binding.bind();
            await flushPlaybackTiming();
            binding.notification({ text: 'notice' });
            const container = document.querySelector<HTMLElement>('.asbplayer-notification-container-top');
            expect(container).not.toBeNull();
            expect(container?.style.top).toBe('28px');
        } finally {
            binding.unbind();
        }
    });

    it('only refreshes annotations on successful non-duplicate bulk card exports', async () => {
        const binding = new Binding(createVideo(), bindingOptions(false, false));
        binding.bind();
        await vi.advanceTimersByTimeAsync(0);
        const modified = vi.spyOn(binding.subtitleController.subtitleAnnotations, 'ankiCardWasModified');
        const subtitle = {
            text: 'Line',
            start: 1000,
            end: 2000,
            originalStart: 1000,
            originalEnd: 2000,
            track: 0,
        };
        const emitCardExported = (extra: Record<string, unknown>) => {
            for (const listener of runtimeListeners) {
                listener(
                    {
                        sender: 'asbplayer-extension-to-video',
                        src: binding.registeredVideoSrc,
                        message: {
                            command: 'card-exported',
                            isBulkExport: true,
                            cardName: 'Card',
                            subtitle,
                            surroundingSubtitles: [subtitle],
                            subtitleFileName: 'test.srt',
                            mediaTimestamp: 1000,
                            ...extra,
                        },
                    },
                    {},
                    () => undefined
                );
            }
        };

        try {
            emitCardExported({ exportError: { kind: 'text', message: 'Anki offline' } });
            emitCardExported({ skippedDuplicate: true });
            expect(modified).not.toHaveBeenCalled();

            emitCardExported({});
            expect(modified).toHaveBeenCalledTimes(1);
        } finally {
            binding.unbind();
        }
    });
});
