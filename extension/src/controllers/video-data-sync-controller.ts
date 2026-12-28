import { v4 as uuid } from 'uuid';
import SubtitleReader from '@project/common/subtitle-reader/subtitle-reader';
import { streamSubtitles } from '@project/extension/src/services/progressive-subtitles';
import { pgsParserWorkerFactory } from '@project/extension/src/services/pgs-parser-worker-factory';
import project from '@project/common/project';
import { arrayEquals, emptySubtitleSlotId } from '@project/common/util';
import { asbError, asbTrace } from '@project/common/log';
import type {
    ActiveProfileMessage,
    ConfirmedVideoDataSubtitleTrack,
    OpenAsbplayerSettingsMessage,
    LoadableSubtitleTrack,
    SerializedSubtitleFile,
    SettingsUpdatedMessage,
    VideoData,
    VideoDataSubtitleTrack,
    VideoDataUiBridgeConfirmMessage,
    VideoDataUiBridgeOpenFileMessage,
    VideoDataUiBridgeSetGenericSubtitleParserMessage,
    VideoDataUiBridgeSetOnlineSubtitleSourceConfigMessage,
    VideoDataUiModel,
    VideoToExtensionCommand,
} from '@project/common';
import { VideoDataUiOpenReason } from '@project/common';
import type { AsbplayerSettings, SettingsProvider } from '@project/common/settings';
import { base64ToBlob, bufferToBase64 } from '@project/common/util/base64';
import type Binding from '@project/extension/src/services/binding';
import { currentPageDelegate } from '@project/extension/src/services/pages';
import type UiFrame from '@project/extension/src/services/ui-frame';
import { uiFrameForHtml } from '@project/extension/src/services/ui-frame';
import { fetchLocalization } from '@project/extension/src/services/localization-fetcher';
import i18n from 'i18next';
import { ExtensionGlobalStateProvider } from '@/services/extension-global-state-provider';
import { isOnTutorialPage } from '@/services/tutorial';
import { subtitleFileExtensionForUrl } from '@/pages/util';
import { frameColorSchemeStyleBlock } from '@/services/frame-color-scheme';
import { setGenericSubtitleParserOptionsForHost } from '@project/common/global-state/generic-pages';
import { send } from '@project/extension/src/services/messaging';

declare global {
    function cloneInto(obj: any, targetScope: any, options?: any): any;
}

async function html(lang: string) {
    return `<!DOCTYPE html>
            <html lang="${encodeURIComponent(lang)}">
            <head>
                <meta charset="utf-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1" />
                <title>${project.names.short} - Video Data Sync</title>
                <style>
                    @import url(${browser.runtime.getURL('/fonts/fonts.css')});
                    ${frameColorSchemeStyleBlock()}
                </style>
            </head>
            <body>
                <div id="root" style="width:100%;height:100dvh;"></div>
                <script type="application/json" id="loc">${JSON.stringify(await fetchLocalization(lang))}</script>
                <script type="module" src="${browser.runtime.getURL('/video-data-sync-ui.js')}"></script>
            </body>
            </html>`;
}

interface ShowOptions {
    reason: VideoDataUiOpenReason;
    fromAsbplayerId?: string;
    error?: string;
}

type RequestSubtitlesOptions =
    | { readonly kind: 'reload'; readonly videoChanged: boolean }
    | { readonly kind: 'refresh-open-picker' };

const subtitleParsingSettingsKeys = [
    'subtitleRegexFilter',
    'subtitleRegexFilterTextReplacement',
    'subtitleHtml',
    'convertNetflixRuby',
] as const;

type SubtitleParsingSettings = Pick<AsbplayerSettings, (typeof subtitleParsingSettingsKeys)[number]>;

type Picker = {
    readonly location: string;
    load?: SubtitleLoad;
    wasPaused?: boolean;
    fullscreenElement?: Element;
    activeElement?: Element;
};

type SubtitleLoad = {
    controller: AbortController;
    location: string;
    // Kept after EOF so parsing settings can restart the selected URLs without retaining the response text.
    selection?: { tracks: ConfirmedVideoDataSubtitleTrack[]; syncWithAsbplayerId?: string };
};

const fetchDataForLanguageOnDemand = (language: string, signal: AbortSignal): Promise<VideoData> => {
    return new Promise((resolve, reject) => {
        signal.throwIfAborted();
        // The page can finish a cancelled track switch after the next selection has started.
        const request = { language, requestId: uuid() };
        const abort = () => reject(signal.reason);
        const onResponse = (event: Event) => {
            const response = (event as CustomEvent<{ requestId?: string; data: VideoData }>).detail;
            if (response?.requestId !== request.requestId) return;
            document.removeEventListener('asbplayer-synced-language-data', onResponse);
            signal.removeEventListener('abort', abort);
            resolve(response.data);
        };
        signal.addEventListener('abort', abort, { once: true });
        document.addEventListener('asbplayer-synced-language-data', onResponse, { signal });
        const detail = typeof cloneInto === 'function' ? cloneInto(request, document.defaultView) : request;
        document.dispatchEvent(new CustomEvent('asbplayer-get-synced-language-data', { detail }));
    });
};

const globalStateProvider = new ExtensionGlobalStateProvider();

export default class VideoDataSyncController {
    private readonly _context: Binding;
    private readonly _domain: string;
    private readonly _frame: UiFrame;
    private readonly _settings: SettingsProvider;

    private _autoSync?: boolean;
    private _lastLanguagesSynced: { [key: string]: string[] };
    private _emptySubtitle: VideoDataSubtitleTrack;
    private _syncedData?: VideoData;
    private _picker?: Picker;
    private readonly _blockPlay = () => this._context.pause();
    private _autoSyncAttempted: boolean = false;
    private _refreshingOpenPicker: boolean = false;
    private _dataReceivedListener?: (event: Event) => void;
    private _dataReceivedEventTarget?: EventTarget;
    private _isTutorial: boolean;
    private _subtitleLoad?: SubtitleLoad;
    private _subtitleParsingSettings?: SubtitleParsingSettings;

    constructor(context: Binding, settings: SettingsProvider) {
        this._context = context;
        this._settings = settings;
        this._autoSync = false;
        this._lastLanguagesSynced = {};
        this._emptySubtitle = {
            id: emptySubtitleSlotId,
            language: '-',
            url: '-',
            label: i18n.t('extension.videoDataSync.emptySubtitleTrack'),
            extension: 'srt',
        };
        this._domain = new URL(window.location.href).host;
        this._frame = uiFrameForHtml(html);
        this._isTutorial = isOnTutorialPage();
    }

    private get lastLanguagesSynced(): string[] {
        return this._lastLanguagesSynced[this._domain] ?? [];
    }

    private set lastLanguagesSynced(value: string[]) {
        this._lastLanguagesSynced[this._domain] = value;
    }

    unbind() {
        this._picker = undefined;
        this.cancelSubtitleLoad({ clearSubtitles: false });
        if (this._dataReceivedListener) {
            this._dataReceivedEventTarget?.removeEventListener(
                'asbplayer-synced-data',
                this._dataReceivedListener,
                false
            );
        }

        this._dataReceivedListener = undefined;
        this._dataReceivedEventTarget = undefined;
        this._syncedData = undefined;
        this._refreshingOpenPicker = false;
        this._context.video.removeEventListener('play', this._blockPlay);
        this._frame.unbind();
    }

    updateSettings(settings: AsbplayerSettings) {
        const previous = this._subtitleParsingSettings;
        this._subtitleParsingSettings = settings;
        this._autoSync = settings.streamingAutoSync;
        this._lastLanguagesSynced = settings.streamingLastLanguagesSynced;
        const selection = this._subtitleLoad?.selection;
        if (selection && previous && subtitleParsingSettingsKeys.some((key) => previous[key] !== settings[key])) {
            void this._syncDataArray(selection.tracks, {
                isNewSource: false,
                syncWithAsbplayerId: selection.syncWithAsbplayerId,
            });
        }

        if (this._frame.clientIfLoaded !== undefined) {
            void this._context.settings
                .getSingle('themeType')
                .then(async (themeType) => {
                    const [profiles, activeProfile] = await Promise.all([
                        this._context.settings.profiles(),
                        this._context.settings.activeProfile(),
                    ]);
                    this._frame.clientIfLoaded?.updateState({
                        settings: {
                            themeType,
                            profiles,
                            activeProfile: activeProfile?.name,
                        },
                    });
                })
                .catch((error) => asbError('video/sync', 'Failed to update settings in the subtitle picker:', error));
        }
    }

    get pickerVisible(): boolean {
        return !this._frame.hidden;
    }

    get openedLocation(): string | undefined {
        return this._picker?.location;
    }

    async requestSubtitles(request: RequestSubtitlesOptions) {
        if (
            request.kind === 'reload' &&
            (request.videoChanged || (this._subtitleLoad && this._subtitleLoad.location !== window.location.href))
        ) {
            this.cancelSubtitleLoad({ clearSubtitles: false });
        }
        if (!this._context.hasPageScript) {
            return;
        }

        // While the picker is open on the same location, ignore ordinary reloads
        // so player events do not clobber an in-progress user selection. On a true
        // soft-navigation or an explicitly reported video change, dismiss the stale
        // picker and continue.
        if (this._picker && request.kind === 'reload') {
            const locationChanged = window.location.href !== this._picker.location;
            if (locationChanged || request.videoChanged) {
                asbTrace('subtitle/request', 'Closing stale subtitle picker before reloading tracks', {
                    locationChanged,
                    videoChanged: request.videoChanged,
                });
                this._hideAndResume();
            } else if (this.pickerVisible) {
                return;
            }
        }

        const pageDelegate = await currentPageDelegate();

        if (!pageDelegate.isVideoPage()) {
            return;
        }

        if (request.kind === 'refresh-open-picker') {
            this._refreshingOpenPicker = true;
        } else {
            this._syncedData = undefined;
            this._autoSyncAttempted = false;
            this._refreshingOpenPicker = false;
        }

        const eventTargetIsVideo =
            pageDelegate.config.subtitleDiscoveryRequestTarget === 'video' || pageDelegate.config.generic === true;
        const eventTarget = eventTargetIsVideo ? this._context.video : document;
        if (!this._dataReceivedListener || this._dataReceivedEventTarget !== eventTarget) {
            if (this._dataReceivedListener) {
                this._dataReceivedEventTarget?.removeEventListener(
                    'asbplayer-synced-data',
                    this._dataReceivedListener,
                    false
                );
            }
            this._dataReceivedListener = (event: Event) => {
                const data = (event as CustomEvent).detail as VideoData;
                void this._setSyncedData(data);
            };
            this._dataReceivedEventTarget = eventTarget;
            eventTarget.addEventListener('asbplayer-synced-data', this._dataReceivedListener, false);
        }

        asbTrace('subtitle/request', 'Dispatching site subtitle data request', {
            page: pageDelegate.config.key ?? (pageDelegate.config.generic ? 'generic' : 'unmatched'),
            genericPage: pageDelegate.config.generic === true,
            eventTarget: eventTargetIsVideo ? 'video-element' : 'document',
        });
        if (pageDelegate.config.key === 'youtube') {
            const targetTranslationLanguageCodes =
                (await this._settings.getSingle('streamingPages')).youtube.targetLanguages ?? [];
            let payload = { targetTranslationLanguageCodes };
            if (typeof cloneInto === 'function') {
                payload = cloneInto(payload, document.defaultView);
            }
            document.dispatchEvent(new CustomEvent('asbplayer-get-synced-data', { detail: payload }));
        } else {
            eventTarget.dispatchEvent(
                new CustomEvent('asbplayer-get-synced-data', {
                    bubbles: eventTargetIsVideo,
                    composed: eventTargetIsVideo,
                })
            );
        }
    }

    async show({ reason, fromAsbplayerId, error }: ShowOptions) {
        if (this._picker) return;
        const picker: Picker = { location: window.location.href };
        this._picker = picker;
        try {
            const language = await this._settings.getSingle('language');
            if (this._picker !== picker) return;
            this._frame.language = language;
            const [client, pageDelegate, themeType, profiles, activeProfile, globalState] = await Promise.all([
                this._client(),
                currentPageDelegate(),
                this._context.settings.getSingle('themeType'),
                this._context.settings.profiles(),
                this._context.settings.activeProfile(),
                globalStateProvider.get([
                    'ftueHasSeenSubtitleTrackSelector',
                    'genericSubtitleParser',
                    'onlineSubtitleSourceConfig',
                ]),
            ]);
            if (this._picker !== picker) return;

            const isGenericPage = pageDelegate.config.generic === true;
            const model: VideoDataUiModel = {
                open: true,
                openReason: reason,
                openedFromAsbplayerId: fromAsbplayerId ?? '',
                settings: { themeType, profiles, activeProfile: activeProfile?.name },
                hasSeenFtue: globalState.ftueHasSeenSubtitleTrackSelector,
                hideRememberTrackPreferenceToggle:
                    this._isTutorial || pageDelegate.config.hideRememberTrackPreferenceToggle === true,
                isGenericPage,
                showGenericPageOption:
                    !this._isTutorial && (isGenericPage || pageDelegate.config.pageScript === undefined),
                genericSubtitleParser: globalState.genericSubtitleParser.pages[window.location.host]?.parse ?? 'off',
                onlineSubtitleSourceConfig: globalState.onlineSubtitleSourceConfig,
                ...this._trackState(),
                ...(error === undefined ? {} : { error, isLoading: false }),
            };
            client.updateState(model);
            this._prepareShow(picker);
            this._frame.show();

            if (pageDelegate.config.refreshSubtitleDataOnPickerOpen) {
                await this.requestSubtitles({ kind: 'refresh-open-picker' });
            }
        } catch (error) {
            if (this._picker !== picker) return;
            this._hideAndResume();
            asbError('video/sync', 'Failed to open subtitle picker:', error);
        }
    }

    // Read the tracks after asynchronous setup. They may arrive while the frame is still hidden.
    private _trackState() {
        const subtitleTrackChoices = this._syncedData?.subtitles ?? [];
        const subs = this._matchLastSyncedWithAvailableTracks();
        const autoSelectedTracks: VideoDataSubtitleTrack[] = subs.autoSelectedTracks;
        const autoSelectedTrackIds = this._isTutorial
            ? // '1' is the ID of the non-empty track in the tutorial
              // See asbplayer-tutorial-page.ts
              ['1', emptySubtitleSlotId, emptySubtitleSlotId]
            : autoSelectedTracks.map((subtitle) => subtitle.id || emptySubtitleSlotId);
        return {
            isLoading: this._syncedData ? this._syncedData.subtitles === undefined : this._context.hasPageScript,
            suggestedName: this._syncedData?.basename ?? document.title,
            selectedSubtitle: autoSelectedTrackIds,
            subtitles: subtitleTrackChoices,
            error: this._syncedData?.error ?? '',
            defaultCheckboxState: !this._isTutorial && subs.completeMatch,
        };
    }

    private _matchLastSyncedWithAvailableTracks() {
        const subtitleTrackChoices = this._syncedData?.subtitles ?? [];
        const tracks = {
            autoSelectedTracks: [this._emptySubtitle, this._emptySubtitle, this._emptySubtitle],
            completeMatch: false,
        };

        const emptyChoice = this.lastLanguagesSynced.some((lang) => lang !== '-') === undefined;

        if (!subtitleTrackChoices.length && emptyChoice) {
            tracks.completeMatch = true;
        } else {
            let matches: number = 0;
            for (let i = 0; i < this.lastLanguagesSynced.length; i++) {
                const language = this.lastLanguagesSynced[i];
                for (let j = 0; j < subtitleTrackChoices.length; j++) {
                    if (language === '-') {
                        matches++;
                        break;
                    } else if (language === subtitleTrackChoices[j].language) {
                        tracks.autoSelectedTracks[i] = subtitleTrackChoices[j];
                        matches++;
                        break;
                    }
                }
            }
            if (matches === this.lastLanguagesSynced.length) {
                tracks.completeMatch = true;
            }
        }

        return tracks;
    }

    private _defaultVideoName(basename: string | undefined, subtitleTrack: VideoDataSubtitleTrack) {
        if (subtitleTrack.url === '-') {
            return basename ?? '';
        }

        if (basename) {
            return `${basename} - ${subtitleTrack.label}`;
        }

        return subtitleTrack.label;
    }

    private async _setSyncedData(data: VideoData) {
        const previousData = this._syncedData;
        this._syncedData = data;

        if (this._updateOpenPickerFromRefresh(previousData, data)) return;

        const wasLoading = previousData?.subtitles === undefined;
        if (await this._handleAutoSync()) return;
        if (wasLoading && this.pickerVisible) this._frame.clientIfLoaded?.updateState(this._trackState());
    }

    private _updateOpenPickerFromRefresh(previousData: VideoData | undefined, data: VideoData): boolean {
        if (!this._refreshingOpenPicker || !this.pickerVisible || previousData?.subtitles === undefined) {
            return false;
        }

        const previousSubtitleIds = previousData.subtitles.map((track) => track.id);
        const subtitleIds = data.subtitles?.map((track) => track.id);
        if (!arrayEquals(previousSubtitleIds, subtitleIds)) {
            this._frame.clientIfLoaded?.updateState({
                subtitles: data.subtitles ?? [],
                suggestedName: data.basename,
                error: data.error ?? '',
                isLoading: false,
            });
        }

        return true;
    }

    private async _handleAutoSync(): Promise<boolean> {
        if (this._syncedData?.subtitles === undefined || !(await this._canAutoSync())) return false;
        if (this._autoSyncAttempted) return true;
        this._autoSyncAttempted = true;

        if (this._picker) return false;

        const subs = this._matchLastSyncedWithAvailableTracks();
        const shouldPrompt = subs.completeMatch
            ? false
            : await this._settings.getSingle('streamingAutoSyncPromptOnFailure');
        asbTrace('subtitle/sync', 'Evaluated automatic subtitle selection', {
            availableTrackCount: this._syncedData.subtitles.length,
            rememberedLanguageCount: this.lastLanguagesSynced.length,
            completeMatch: subs.completeMatch,
            autoSelectedTrackCount: subs.autoSelectedTracks.filter((track) => track.id !== emptySubtitleSlotId).length,
            shouldPrompt,
        });

        if (subs.completeMatch) {
            const autoSelectedTracks: VideoDataSubtitleTrack[] = subs.autoSelectedTracks;
            await this._syncData(autoSelectedTracks);
        } else if (shouldPrompt) {
            await this.show({ reason: VideoDataUiOpenReason.failedToAutoLoadPreferredTrack });
        }

        return true;
    }

    private async _canAutoSync(): Promise<boolean> {
        const page = await currentPageDelegate();
        return this._autoSync === true && page.canAutoSync(this._context.video);
    }

    private async _client() {
        const isNewClient = await this._frame.bind();
        const client = this._frame.clientIfLoaded;
        if (!client) throw new DOMException('Picker frame was removed', 'AbortError');

        if (isNewClient) {
            client.onMessage((message) => {
                const picker = this._picker;
                if (!picker) return;
                void (async () => {
                    if ('openSettings' === message.command) {
                        const openSettingsCommand: VideoToExtensionCommand<OpenAsbplayerSettingsMessage> = {
                            sender: 'asbplayer-video',
                            message: {
                                command: 'open-asbplayer-settings',
                            },
                            src: this._context.registeredVideoSrc,
                        };
                        send(openSettingsCommand);
                        return;
                    }

                    if ('activeProfile' === message.command) {
                        const activeProfileMessage = message as ActiveProfileMessage;
                        await this._context.settings.setActiveProfile(activeProfileMessage.profile);
                        const settingsUpdatedCommand: VideoToExtensionCommand<SettingsUpdatedMessage> = {
                            sender: 'asbplayer-video',
                            message: {
                                command: 'settings-updated',
                            },
                            src: this._context.registeredVideoSrc,
                        };
                        send(settingsUpdatedCommand);
                        return;
                    }

                    if ('dismissFtue' === message.command) {
                        globalStateProvider
                            .set({ ftueHasSeenSubtitleTrackSelector: true })
                            .catch((error) => asbError('video/sync', error));
                        return;
                    }

                    if ('setOnlineSubtitleSourceConfig' === message.command) {
                        const setOnlineSubtitleSourceConfigMessage =
                            message as VideoDataUiBridgeSetOnlineSubtitleSourceConfigMessage;
                        const currentOnlineSubtitleSourceConfig = (
                            await globalStateProvider.get(['onlineSubtitleSourceConfig'])
                        ).onlineSubtitleSourceConfig;

                        await globalStateProvider.set({
                            onlineSubtitleSourceConfig: {
                                ...currentOnlineSubtitleSourceConfig,
                                ...setOnlineSubtitleSourceConfigMessage.state,
                            },
                        });
                        return;
                    }

                    if ('setGenericSubtitleParser' === message.command) {
                        const setGenericSubtitleParserMessage =
                            message as VideoDataUiBridgeSetGenericSubtitleParserMessage;
                        await setGenericSubtitleParserOptionsForHost(
                            globalStateProvider,
                            window.location.host,
                            setGenericSubtitleParserMessage.parse
                        );
                        return;
                    }

                    if ('cancel' === message.command) {
                        if (picker.load && picker.load === this._subtitleLoad) {
                            this.cancelSubtitleLoad({ clearSubtitles: false });
                        } else {
                            this._hideAndResume();
                        }
                        return;
                    }

                    let dataWasSynced = false;

                    if ('confirm' === message.command) {
                        const confirmMessage = message as VideoDataUiBridgeConfirmMessage;

                        if (confirmMessage.shouldRememberTrackChoices) {
                            this.lastLanguagesSynced = confirmMessage.data
                                .map((track) => track.language)
                                .filter((language) => language !== undefined);
                            await this._context.settings
                                .set({ streamingLastLanguagesSynced: this._lastLanguagesSynced })
                                .catch((error) => {
                                    asbError('video/sync', 'Failed to save remembered track choices:', error);
                                });
                        }

                        if (this._picker !== picker) return;
                        const data = confirmMessage.data;

                        dataWasSynced = await this._syncDataArray(data, {
                            isNewSource: true,
                            picker,
                            syncWithAsbplayerId: confirmMessage.syncWithAsbplayerId,
                        });
                    } else if ('openFile' === message.command) {
                        const load = this._beginSubtitleLoad({ clearSubtitles: true, picker });
                        const openFileMessage = message as VideoDataUiBridgeOpenFileMessage;
                        const subtitleFiles = openFileMessage.subtitles;

                        try {
                            await this._context.loadSubtitles(
                                subtitleFiles.map((file) => ({ fileParts: [file] })),
                                { signal: load.controller.signal }
                            );
                            dataWasSynced = !load.controller.signal.aborted;
                        } catch (e) {
                            if (!load.controller.signal.aborted) {
                                await this._reportError(e instanceof Error ? e.message : String(e));
                            }
                        } finally {
                            if (this._subtitleLoad === load) this._subtitleLoad = undefined;
                        }
                    }

                    if (dataWasSynced && this._picker === picker) this._hideAndResume();
                })().catch((error) => {
                    if (this._picker === picker && (message.command === 'confirm' || message.command === 'openFile')) {
                        this._hideAndResume();
                    }
                    asbError('video/sync', error);
                });
            });
        }

        return client;
    }

    private _prepareShow(picker: Picker) {
        picker.wasPaused = this._context.video.paused;
        this._context.pause();

        // Some players (e.g. Hulu) call video.play() on an internal timer that
        // ignores the picker being open. Re-pause on any play event until the
        // picker is dismissed.
        this._context.video.addEventListener('play', this._blockPlay);

        if (document.fullscreenElement) {
            picker.fullscreenElement = document.fullscreenElement;
            void document.exitFullscreen();
        }

        if (document.activeElement) {
            picker.activeElement = document.activeElement;
        }

        this._context.keyBindings.unbind();
        this._context.subtitleController.forceHideSubtitles = true;
        this._context.mobileVideoOverlayController.forceHide = true;
    }

    private _hideAndResume() {
        const picker = this._picker;
        if (!picker) return;
        this._picker = undefined;
        this._context.video.removeEventListener('play', this._blockPlay);
        this._refreshingOpenPicker = false;
        this._frame.hide();
        if (picker.wasPaused === undefined) return;
        this._context.keyBindings.bind(this._context);
        this._context.subtitleController.forceHideSubtitles = false;
        this._context.mobileVideoOverlayController.forceHide = false;

        if (picker.fullscreenElement) {
            void picker.fullscreenElement.requestFullscreen().catch((error) => asbError('video/sync', error));
        }

        if (picker.activeElement instanceof HTMLElement) {
            picker.activeElement.focus();
        } else {
            window.focus();
        }

        if (!picker.wasPaused) {
            // Hovering subtitles under the dismissed picker can immediately pause playback again.
            const enablePauseOnHover = this._context.disablePauseOnHover();
            void this._context
                .play()
                .finally(enablePauseOnHover)
                .catch((error) => asbError('video/sync', 'Failed to resume playback after subtitle selection:', error));
        }
        this._frame.clientIfLoaded?.updateState({ open: false });
    }

    cancelSubtitleLoad({ clearSubtitles }: { clearSubtitles: boolean }) {
        const load = this._subtitleLoad;
        if (!load) return;
        this._subtitleLoad = undefined;
        load.controller.abort();
        if (this._picker?.load === load) this._hideAndResume();
        if (clearSubtitles && load.selection) {
            this._context.updateSubtitleSource({ type: 'snapshot', tracks: [] });
        }
    }

    private _beginSubtitleLoad({ clearSubtitles, picker }: { clearSubtitles: boolean; picker?: Picker }): SubtitleLoad {
        // A refresh retains the active selection until its replacement is ready, including while fetching companions.
        const selection = clearSubtitles ? undefined : this._subtitleLoad?.selection;
        this.cancelSubtitleLoad({ clearSubtitles });
        const load = { controller: new AbortController(), location: window.location.href, selection };
        if (picker) picker.load = load;
        this._subtitleLoad = load;
        return load;
    }

    private _syncData(data: VideoDataSubtitleTrack[]) {
        return this._syncDataArray(
            data.map((track) => ({
                ...track,
                name: this._defaultVideoName(this._syncedData?.basename, track),
            })),
            { isNewSource: true }
        );
    }

    private async _syncDataArray(
        data: ConfirmedVideoDataSubtitleTrack[],
        options: { isNewSource: boolean; syncWithAsbplayerId?: string; picker?: Picker }
    ) {
        const load = this._beginSubtitleLoad({ clearSubtitles: options.isNewSource, picker: options.picker });
        const { syncWithAsbplayerId } = options;
        const { signal } = load.controller;
        const progressive = data.some((track) => track.progressive);
        try {
            const tracks: LoadableSubtitleTrack<SerializedSubtitleFile>[] = [];
            for (const track of data) {
                const { name, language, extension, file } = track;
                const url = track.url ?? (file !== undefined ? URL.createObjectURL(file) : undefined);
                // Progressive sources use track names for export; don't give unselected slots a filename.
                const fileParts =
                    track.progressive || (progressive && url === '-')
                        ? []
                        : await this._subtitleFilePartsForUrl(
                              name,
                              language,
                              extension,
                              url!,
                              file !== undefined,
                              signal
                          );
                signal.throwIfAborted();
                tracks.push({ fileParts });
            }
            if (progressive) {
                await this._startProgressiveSubtitles(data, tracks, load, options);
            } else {
                await this._syncSubtitles(tracks, signal, syncWithAsbplayerId);
            }
            return !signal.aborted;
        } catch (error) {
            if (signal.aborted) return false;
            load.controller.abort();
            const message = error instanceof Error ? error.message : String(error);
            if (!options.isNewSource) this._context.failSubtitleLoad(message);
            await this._reportError(`Data Sync failed: ${message}`);
            return false;
        } finally {
            if ((!load.selection || signal.aborted) && this._subtitleLoad === load) this._subtitleLoad = undefined;
        }
    }

    private async _startProgressiveSubtitles(
        selected: ConfirmedVideoDataSubtitleTrack[],
        serializedTracks: LoadableSubtitleTrack<SerializedSubtitleFile>[],
        load: SubtitleLoad,
        options: { isNewSource: boolean; syncWithAsbplayerId?: string }
    ) {
        const { signal } = load.controller;
        const { syncWithAsbplayerId } = options;
        const settings = await this._settings.getAll();
        signal.throwIfAborted();
        this._subtitleParsingSettings ??= settings;
        const parsingSettings = this._subtitleParsingSettings;
        const reader = new SubtitleReader({
            regexFilter: parsingSettings.subtitleRegexFilter,
            regexFilterTextReplacement: parsingSettings.subtitleRegexFilterTextReplacement,
            subtitleHtml: parsingSettings.subtitleHtml,
            convertNetflixRuby: parsingSettings.convertNetflixRuby,
            pgsParserWorkerFactory,
        });
        const pending = selected.flatMap((selection, track) => {
            if (!selection.progressive) return [];
            if (typeof selection.url !== 'string') throw new Error('Invalid progressive subtitle URL');
            return [
                {
                    track,
                    loadId: uuid(),
                    name: `${selection.name}.${selection.extension}`,
                    url: selection.url,
                    extension: selection.extension,
                },
            ];
        });
        const tracks = serializedTracks.map(({ fileParts }) => ({
            fileParts: fileParts.map((file) => new File([base64ToBlob(file.base64, 'text/plain')], file.name)),
        }));
        load.selection = {
            tracks: selected.map((track) => (track.file === undefined ? track : { ...track, url: undefined })), // Local file URLs are revoked after their first read, so restarts recreate them from the file.
            syncWithAsbplayerId,
        };
        await this._context.loadProgressiveSubtitles(tracks, pending, signal, options);
        signal.throwIfAborted();
        // The picker closes while the selected responses continue loading in the background.
        for (const { track, loadId, url, extension } of pending) {
            void streamSubtitles(url, extension, reader, { track, loadId }, signal, (update) =>
                this._context.updateSubtitleSource(update)
            ).catch((error) => {
                if (!signal.aborted) {
                    asbError('subtitle/progressive', 'Progressive subtitle response failed', error);
                }
            });
        }
    }

    /**
     * Decodes and loads selected tracks, preserving group order and empty slots.
     * Each group's fileParts belong to one track, not separate tracks.
     */
    private async _syncSubtitles(
        serializedTracks: LoadableSubtitleTrack<SerializedSubtitleFile>[],
        signal: AbortSignal,
        syncWithAsbplayerId: string | undefined
    ) {
        const tracks = await Promise.all(
            serializedTracks.map(async ({ fileParts }) => ({
                fileParts: await Promise.all(
                    fileParts.map(
                        async (serializedSourceFile) =>
                            new File(
                                [base64ToBlob(serializedSourceFile.base64, 'text/plain')],
                                serializedSourceFile.name
                            )
                    )
                ),
            }))
        );
        const subtitleSourceFiles = tracks.flatMap((track) => track.fileParts);
        const startedAt = performance.now();
        const fileCount = subtitleSourceFiles.length;
        const totalBytes = subtitleSourceFiles.reduce((sum, subtitleSourceFile) => sum + subtitleSourceFile.size, 0);
        const trackFileDetails = tracks.map(({ fileParts }, track) => ({
            track,
            fileCount: fileParts.length,
            fileNames: Array.from(new Set(fileParts.map((subtitleSourceFile) => subtitleSourceFile.name))),
        }));
        try {
            signal.throwIfAborted();
            await this._context.loadSubtitles(tracks, { signal, syncWithAsbplayerId });
            asbTrace('subtitle/sync', 'Loaded retrieved subtitle files', {
                fileCount,
                totalBytes,
                trackCount: tracks.length,
                tracks: trackFileDetails,
                durationMs: performance.now() - startedAt,
            });
        } catch (error) {
            asbError('subtitle/error', 'Failed to load retrieved subtitle files', {
                fileCount,
                totalBytes,
                trackCount: tracks.length,
                tracks: trackFileDetails,
                durationMs: performance.now() - startedAt,
                errorName: error instanceof Error ? error.name : typeof error,
            });
            throw error;
        }
    }

    /** Retrieves one selected track: one complete file or multiple fragments. */
    private async _subtitleFilePartsForUrl(
        name: string,
        language: string | undefined,
        extension: string,
        url: string | string[],
        isLocalSubtitleFile: boolean | undefined,
        signal: AbortSignal
    ): Promise<SerializedSubtitleFile[]> {
        const startedAt = performance.now();
        if (url === '-') {
            return [
                {
                    name: `${name}.${extension}`,
                    base64: '',
                },
            ];
        }

        if (url === 'lazy') {
            if (language === undefined) throw new Error('Unable to determine language');
            const data = await fetchDataForLanguageOnDemand(language, signal);
            if (data.error) throw new Error(data.error);

            const lazilyFetchedUrl = data.subtitles?.find((t) => t.language === language)?.url;
            if (!lazilyFetchedUrl || lazilyFetchedUrl === 'lazy') {
                throw new Error('Failed to fetch subtitles for specified language');
            }
            url = lazilyFetchedUrl;
        }

        if (typeof url === 'string') {
            const sourceKind = isLocalSubtitleFile
                ? 'local-object-url'
                : url.startsWith('data:')
                  ? 'inline-data'
                  : 'remote';
            const response = await fetch(url, { signal })
                .catch((error) => {
                    asbTrace('subtitle/error', 'Subtitle retrieval request failed', {
                        extension,
                        sourceKind,
                        durationMs: performance.now() - startedAt,
                        errorName: error instanceof Error ? error.name : typeof error,
                    });
                    throw error;
                })
                .finally(() => {
                    if (isLocalSubtitleFile) {
                        URL.revokeObjectURL(url);
                    }
                });

            if (!response.ok) {
                asbError('subtitle/error', 'Subtitle retrieval returned an unsuccessful status', {
                    extension,
                    sourceKind,
                    status: response.status,
                    durationMs: performance.now() - startedAt,
                });
                throw new Error(`Subtitle Retrieval failed with Status ${response.status}/${response.statusText}...`);
            }

            return [
                {
                    name: `${name}.${extension}`,
                    base64: bufferToBase64(await response.arrayBuffer()),
                },
            ];
        }

        // `url` is an array

        const firstUri = url[0];
        const partExtension = subtitleFileExtensionForUrl(firstUri, extension);
        const filePartName = `${name}.${partExtension}`;
        const partCount = url.length;
        const promises = url.map((u) => fetch(u, { signal }));
        const fileParts = [];
        const responseStatusCounts: Record<string, number> = {};
        let finishedPromises = 0;
        let responseBytes = 0;

        try {
            for (const p of promises) {
                const response = await p;
                responseStatusCounts[response.status] = (responseStatusCounts[response.status] ?? 0) + 1;

                if (!response.ok) {
                    throw new Error(
                        `Subtitle Retrieval failed with Status ${response.status}/${response.statusText}...`
                    );
                }

                ++finishedPromises;
                this._context.subtitleController.notification({
                    text: `${filePartName} (${Math.floor((finishedPromises / partCount) * 100)}%)`,
                });

                const body = await response.arrayBuffer();
                responseBytes += body.byteLength;
                fileParts.push({
                    name: filePartName,
                    base64: bufferToBase64(body),
                });
            }
        } catch (error) {
            asbError('subtitle/error', 'Segmented subtitle retrieval failed', {
                extension: partExtension,
                partCount,
                completedPartCount: finishedPromises,
                responseStatusCounts,
                responseBytes,
                durationMs: performance.now() - startedAt,
                errorName: error instanceof Error ? error.name : typeof error,
            });
            throw error;
        }

        asbTrace('subtitle/fetch', 'Finished segmented subtitle retrieval', {
            extension: partExtension,
            partCount,
            responseStatusCounts,
            responseBytes,
            durationMs: performance.now() - startedAt,
        });
        return fileParts;
    }

    private async _reportError(error: string) {
        if (this._picker) {
            this._frame.clientIfLoaded?.updateState({ open: true, isLoading: false, error });
        } else {
            await this.show({ reason: VideoDataUiOpenReason.failedToAutoLoadPreferredTrack, error });
        }
    }
}
