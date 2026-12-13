import { asbError } from '@project/common/util/log';
import { download } from '@project/common/util';
import { MediaFragment } from '@project/common';
import type {
    AsbplayerInstance,
    Command,
    Message,
    OpenStatisticsOverlayMessage,
    AsbPlayerToTabCommand,
    AsbPlayerToVideoCommandV2,
    CopyHistoryItem,
    ExtensionToVideoCommand,
    LoadSubtitlesMessage,
    RequestSubtitlesMessage,
    ShowAnkiUiMessage,
    VideoTabModel,
    ExtensionToAsbPlayerCommand,
    CopySubtitleMessage,
    CardModel,
    CurrentTimeToVideoMessage,
    RequestSubtitlesResponse,
    JumpToSubtitleMessage,
    DownloadImageMessage,
    DownloadAudioMessage,
    CardExportedMessage,
    DisplaySubtitleModel,
    TokenizedSubtitleModel,
} from '@project/common';
import type { BulkExportStartedPayload } from '@project/extension/src/controllers/bulk-export-controller';
import type { AsbplayerSettings, SettingsProvider } from '@project/common/settings';
import { AudioClip } from '@project/common/audio-clip';
import type { ChromeExtension } from '@project/common/app';
import { useCopyHistory } from '@project/common/app/ui/hooks/use-copy-history';
import { LocalizedError } from '@project/common/util/localized-error';
import { MediaSources } from '@project/common/media-sources';
import { ExtensionCopyHistoryRepository } from '@project/extension/src/services/copy-history-repository';
import { useI18n } from '@project/extension/src/ui/hooks/use-i18n';
import { SubtitleReader } from '@project/common/subtitle-reader';
import { subtitleSourceNames, subtitleSourceStatus } from '@project/common/subtitle-reader/subtitle-stream';
import type { SubtitleSourceState, SubtitleSourceStatus } from '@project/common/subtitle-reader/subtitle-stream';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlayerRef } from '@project/common/app/ui/components/Player';
import Player from '@project/common/app/ui/components/Player';
import PlaybackPreferenceController from '@project/common/playback/controllers/playback-preference-controller';
import type { AlertColor } from '@mui/material/Alert';
import Alert from '@project/common/app/ui/components/Alert';
import { useTranslation } from 'react-i18next';
import SidePanelHome from '@project/extension/src/ui/components/SidePanelHome';
import { useCurrentTabId } from '@project/extension/src/ui/hooks/use-current-tab-id';
import { useVideoElementCount } from '@project/extension/src/ui/hooks/use-video-element-count';
import CenteredGridContainer from '@project/extension/src/ui/components/CenteredGridContainer';
import CenteredGridItem from '@project/extension/src/ui/components/CenteredGridItem';
import CircularProgress from '@mui/material/CircularProgress';
import SidePanelBottomControls from '@project/extension/src/ui/components/SidePanelBottomControls';
import SidePanelRecordingOverlay from '@project/extension/src/ui/components/SidePanelRecordingOverlay';
import SidePanelTopControls from '@project/extension/src/ui/components/SidePanelTopControls';
import CopyHistory from '@project/common/app/ui/components/CopyHistory';
import { useAppKeyBinder } from '@project/common/app/ui/hooks/use-app-key-binder';
import { MiningContext } from '@project/common/app/services/mining-context';
import BulkExportModal from '@project/common/app/ui/components/BulkExportModal';
import { mp3WorkerFactory } from '@project/extension/src/services/mp3-worker-factory';
import { pgsParserWorkerFactory } from '@project/extension/src/services/pgs-parser-worker-factory';
import type { DictionaryProvider } from '@project/common/dictionary-db';
import StatisticsDrawer from '@project/common/ui/components/StatisticsDrawer';
import { useSidePanelRequestedLocation } from '@project/extension/src/ui/hooks/use-side-panel-requested-location';
import { clearExtensionRequestedLocation } from '@/services/side-panel';
import { uiTabRegistry } from '@project/extension/src/ui/hooks/use-media-id';
import { createStatisticsPopup } from '@/services/statistics-util';
import { docsUrl } from '@project/common/util/project';

interface Props {
    dictionaryProvider: DictionaryProvider;
    settingsProvider: SettingsProvider;
    settings: AsbplayerSettings;
    onSettingsChanged: (settings: Partial<AsbplayerSettings>) => void;
    extension: ChromeExtension;
}

const sameVideoTab = (a: VideoTabModel, b: VideoTabModel) => {
    return a.id === b.id && a.src === b.src && a.synced === b.synced && a.syncedTimestamp === b.syncedTimestamp;
};

const sameAsbplayerInstance = (a: AsbplayerInstance, b: AsbplayerInstance) => {
    if (a.syncedVideoElement === undefined) {
        if (b.syncedVideoElement !== a.syncedVideoElement) {
            return false;
        } // else both undefined
    } else {
        if (b.syncedVideoElement === undefined) {
            return false;
        }

        if (!sameVideoTab(a.syncedVideoElement, b.syncedVideoElement)) {
            return false;
        }
    }

    return (
        a.id === b.id &&
        a.tabId === b.tabId &&
        a.sidePanel === b.sidePanel &&
        a.timestamp === b.timestamp &&
        a.videoPlayer === b.videoPlayer &&
        a.loadedSubtitles === b.loadedSubtitles
    );
};

const emptyArray: VideoTabModel[] = [];
const miningContext = new MiningContext();

export default function SidePanel({
    dictionaryProvider,
    settingsProvider,
    settings,
    onSettingsChanged,
    extension,
}: Props) {
    const { t } = useTranslation();
    const playbackPreferences = useMemo(() => new PlaybackPreferenceController(), []);
    const subtitleReader = useMemo(
        () =>
            new SubtitleReader({
                regexFilter: settings.subtitleRegexFilter,
                regexFilterTextReplacement: settings.subtitleRegexFilterTextReplacement,
                subtitleHtml: settings.subtitleHtml,
                convertNetflixRuby: settings.convertNetflixRuby,
                assSigns: settings.assSigns,
                pgsParserWorkerFactory,
            }),
        [
            settings.subtitleRegexFilter,
            settings.subtitleRegexFilterTextReplacement,
            settings.subtitleHtml,
            settings.convertNetflixRuby,
            settings.assSigns,
        ]
    );
    const [subtitles, setSubtitles] = useState<DisplaySubtitleModel[]>();
    const [subtitleFileNames, setSubtitleFileNames] = useState<string[]>();
    const [sourceStatus, setSourceStatus] = useState<SubtitleSourceStatus>();
    const [alert, setAlert] = useState<string>();
    const [alertOpen, setAlertOpen] = useState<boolean>(false);
    const [alertSeverity, setAlertSeverity] = useState<AlertColor>();
    const [initializing, setInitializing] = useState<boolean>(true);
    const [syncedVideoTab, setSyncedVideoElement] = useState<VideoTabModel>();
    const playerRef = useRef<PlayerRef>(null);
    const [recordingAudio, setRecordingAudio] = useState<boolean>(false);
    const [viewingAsbplayer, setViewingAsbplayer] = useState<AsbplayerInstance>();

    const keyBinder = useAppKeyBinder(settings.keyBindSet, extension);
    const currentTabId = useCurrentTabId();
    const videoElementCount = useVideoElementCount({ extension, currentTabId });

    useEffect(() => {
        extension.loadedSubtitles = subtitles !== undefined && subtitles.length > 0;
        extension.startHeartbeat();
    }, [extension, subtitles]);

    const hasTextSubtitles = subtitles?.some((s) => s.textImage === undefined && s.text.trim() !== '') ?? false;
    const canDownloadSubtitles = hasTextSubtitles && sourceStatus === 'complete';
    const handleSubtitleSourcesChanged = useCallback((sources: readonly SubtitleSourceState[]) => {
        setSourceStatus(subtitleSourceStatus(sources));
        setSubtitleFileNames(subtitleSourceNames(sources));
    }, []);

    useEffect(() => {
        if (currentTabId === undefined) {
            return;
        }

        return extension.subscribeTabs((tabs) => {
            let lastSyncedVideoTab: VideoTabModel | undefined;
            for (const tab of tabs) {
                if (tab.id !== currentTabId || !tab.synced) continue;
                if (lastSyncedVideoTab === undefined || tab.syncedTimestamp! > lastSyncedVideoTab.syncedTimestamp!) {
                    lastSyncedVideoTab = tab;
                }
            }

            if (
                lastSyncedVideoTab !== undefined &&
                (syncedVideoTab === undefined || !sameVideoTab(lastSyncedVideoTab, syncedVideoTab))
            ) {
                setSourceStatus(undefined);
                if (syncedVideoTab?.id !== lastSyncedVideoTab.id || syncedVideoTab.src !== lastSyncedVideoTab.src) {
                    // Mount Player so it can request the subtitle snapshot.
                    setSubtitles([]);
                    setSubtitleFileNames(undefined);
                } else {
                    // The Player channel stays connected when the same video loads a new subtitle selection.
                    extension.sendMessageToVideoElement(
                        { command: 'requestSubtitleSource' },
                        lastSyncedVideoTab.id,
                        lastSyncedVideoTab.src
                    );
                }
                setSyncedVideoElement(lastSyncedVideoTab);
            }

            setInitializing(false);
        });
    }, [extension, currentTabId, syncedVideoTab]);

    useEffect(() => {
        return extension.subscribe((message) => {
            if (message.data.command === 'close-side-panel') {
                window.close();
            }
        });
    }, [extension]);

    useEffect(() => {
        // Allows background script to detect when the side panel has closed. See background.ts.
        browser.runtime.connect({ name: `asbplayer-side-panel-${extension.id}` });
    }, [extension]);

    const { appRequestedLocation, extensionRequestedLocation } = useSidePanelRequestedLocation();

    useEffect(() => {
        extension.sidePanelAppRequestedLocation = appRequestedLocation;
        // Force restarts the heartbeat so that the tab registry can immediately receive the new location
        extension.startHeartbeat();
    }, [extension, appRequestedLocation]);

    useEffect(() => {
        if (currentTabId === undefined || syncedVideoTab === undefined) {
            return;
        }

        return extension.subscribeTabs((tabs) => {
            const tabStillExists =
                tabs.find((t) => t.id === syncedVideoTab.id && t.src === syncedVideoTab.src && t.synced) !== undefined;

            if (!tabStillExists) {
                setSubtitles(undefined);
                setSubtitleFileNames(undefined);
                setSyncedVideoElement(undefined);
                setSourceStatus(undefined);
            }
        });
    }, [extension, currentTabId, syncedVideoTab]);

    useEffect(() => {
        if (currentTabId === undefined) {
            setViewingAsbplayer(undefined);
            return;
        }

        return extension.subscribeTabs(() => {
            const asbplayer = extension.asbplayers?.find((a) => a.tabId === currentTabId && !a.videoPlayer);
            if (asbplayer === undefined) {
                setViewingAsbplayer(undefined);
                return;
            }

            if (viewingAsbplayer === undefined || !sameAsbplayerInstance(asbplayer, viewingAsbplayer)) {
                setViewingAsbplayer(asbplayer);
                setSourceStatus(undefined);
            }
        });
    }, [currentTabId, viewingAsbplayer, extension]);

    useEffect(() => {
        return extension.subscribe((message) => {
            if (message.data.command === 'recording-started') {
                setRecordingAudio(true);
            } else if (message.data.command === 'recording-finished') {
                setRecordingAudio(false);
            }
        });
    }, [extension]);

    useEffect(() => {
        return keyBinder.bindToggleSidePanel(
            () => window.close(),
            () => false
        );
    }, [keyBinder]);

    const handleError = useCallback(
        (message: any) => {
            asbError('side-panel', message);

            setAlertSeverity('error');

            if (message instanceof LocalizedError) {
                setAlert(t(message.locKey, message.locParams) ?? '<failed to localize error>');
            } else if (message instanceof Error) {
                setAlert(message.message);
            } else if (typeof message === 'string') {
                setAlert(message);
            } else {
                setAlert(String(message));
            }

            setAlertOpen(true);
        },
        [t]
    );

    const handleAlertClosed = useCallback(() => setAlertOpen(false), []);

    const handleMineSubtitle = useCallback(() => {
        if (syncedVideoTab === undefined) {
            return;
        }

        const message: AsbPlayerToVideoCommandV2<CopySubtitleMessage> = {
            sender: 'asbplayerv2',
            message: { command: 'copy-subtitle', postMineAction: settings.clickToMineDefaultAction },
            tabId: syncedVideoTab.id,
            src: syncedVideoTab.src,
        };
        void browser.runtime.sendMessage(message);
    }, [syncedVideoTab, settings.clickToMineDefaultAction]);

    const handleLoadSubtitles = useCallback(() => {
        if (currentTabId === undefined) {
            return;
        }

        const message: AsbPlayerToTabCommand<LoadSubtitlesMessage> = {
            sender: 'asbplayerv2',
            message: { command: 'load-subtitles' },
            tabId: currentTabId,
        };
        void browser.runtime.sendMessage(message);
    }, [currentTabId]);

    const handleDownloadSubtitles = useCallback(() => {
        if (!canDownloadSubtitles || subtitles === undefined) return;
        try {
            const cuesByTrack = new Map<number, DisplaySubtitleModel[]>();
            for (const subtitle of subtitles) {
                if (subtitle.textImage !== undefined || subtitle.text.trim() === '') continue;
                const cues = cuesByTrack.get(subtitle.track);
                if (cues === undefined) cuesByTrack.set(subtitle.track, [subtitle]);
                else cues.push(subtitle);
            }
            const tracks = [...cuesByTrack.entries()].map(([track, cues]) => ({
                track,
                name: subtitleFileNames?.[track] ?? '',
                subtitles: cues,
            }));
            const result = subtitleReader.createSrtDownload(tracks, subtitleFileNames?.[0] ?? 'subtitles');
            if (result !== undefined) download(result.blob, result.name);
        } catch (error) {
            handleError(error);
        }
    }, [canDownloadSubtitles, subtitles, subtitleFileNames, subtitleReader, handleError]);

    const handleDownloadSubtitleTimeline = useCallback(() => {
        if (canDownloadSubtitles) playerRef.current?.downloadSubtitleTimeline();
    }, [canDownloadSubtitles]);

    const handleBulkExportSubtitles = useCallback(async () => {
        if (!syncedVideoTab) return;
        const startCommand: AsbPlayerToVideoCommandV2<Message> = {
            sender: 'asbplayerv2',
            message: { command: 'start-bulk-export' },
            tabId: syncedVideoTab.id,
            src: syncedVideoTab.src,
        };
        void browser.runtime.sendMessage(startCommand);
    }, [syncedVideoTab]);

    const handleBulkExportCancel = useCallback(async () => {
        if (!syncedVideoTab) return;
        const cancelCommand: AsbPlayerToVideoCommandV2<Message> = {
            sender: 'asbplayerv2',
            message: { command: 'cancel-bulk-export' },
            tabId: syncedVideoTab.id,
            src: syncedVideoTab.src,
        };
        void browser.runtime.sendMessage(cancelCommand);
    }, [syncedVideoTab]);

    // Local bulk export UI state
    const [bulkOpen, setBulkOpen] = useState<boolean>(false);
    const [bulkCurrent, setBulkCurrent] = useState<number>(0);
    const [bulkTotal, setBulkTotal] = useState<number>(0);

    // Listen for bulk export lifecycle messages from background
    useEffect(() => {
        const listener = (message: any) => {
            if (message?.sender === 'asbplayerv2' && message?.message?.command === 'bulk-export-started') {
                const total = (message.message as BulkExportStartedPayload).total ?? 0;
                setBulkOpen(true);
                setBulkTotal(total);
                setBulkCurrent(0);
            } else if (
                message?.sender === 'asbplayer-extension-to-video' &&
                message?.message?.command === 'card-exported'
            ) {
                const exported = message.message as CardExportedMessage;
                if (exported.isBulkExport) {
                    setBulkCurrent((c) => c + 1);
                }
            } else if (
                message?.sender === 'asbplayerv2' &&
                (message?.message?.command === 'bulk-export-completed' ||
                    message?.message?.command === 'bulk-export-cancelled')
            ) {
                setBulkOpen(false);
            }
        };
        browser.runtime.onMessage.addListener(listener);
        return () => browser.runtime.onMessage.removeListener(listener);
    }, []);

    const topControlsRef = useRef<HTMLDivElement>(null);
    const [showTopControls, setShowTopControls] = useState<boolean>(false);

    const handleMouseMove = useCallback(
        (e: React.MouseEvent<HTMLDivElement>) => {
            const bounds = topControlsRef.current?.getBoundingClientRect();

            if (!bounds) {
                return;
            }
            const xDistance = Math.min(
                Math.abs(e.clientX - bounds.left),
                Math.abs(e.clientX - bounds.left - bounds.width)
            );
            const yDistance = Math.min(
                Math.abs(e.clientY - bounds.top),
                Math.abs(e.clientY - bounds.top - bounds.height)
            );

            if (!showTopControls && xDistance < 100 && yDistance < 100) {
                setShowTopControls(true);
            } else if (showTopControls && (xDistance >= 100 || yDistance >= 100)) {
                setShowTopControls(false);
            }
        },
        [showTopControls]
    );

    const copyHistoryRepository = useMemo(
        () => new ExtensionCopyHistoryRepository(settingsProvider, uiTabRegistry),
        [settingsProvider]
    );
    const { copyHistoryItems, refreshCopyHistory, deleteCopyHistoryItem, deleteAllCopyHistoryItems } = useCopyHistory(
        settings.miningHistoryStorageLimit,
        copyHistoryRepository
    );
    const handleDeleteCopyHistoryItem = useCallback(
        async (item: CopyHistoryItem) => {
            try {
                await deleteCopyHistoryItem(item);
            } catch (error) {
                handleError(error);
            }
        },
        [deleteCopyHistoryItem, handleError]
    );
    const handleDeleteAllCopyHistoryItems = useCallback(async () => {
        try {
            await deleteAllCopyHistoryItems();
        } catch (error) {
            handleError(error);
        }
    }, [deleteAllCopyHistoryItems, handleError]);
    useEffect(() => {
        if (viewingAsbplayer) {
            void refreshCopyHistory();
        }
    }, [refreshCopyHistory, viewingAsbplayer]);
    const [showCopyHistory, setShowCopyHistory] = useState<boolean>(false);
    const handleShowCopyHistory = useCallback(async () => {
        await refreshCopyHistory();
        setShowCopyHistory(true);
    }, [refreshCopyHistory]);
    const handleCloseCopyHistory = useCallback(() => {
        setShowCopyHistory(false);
        void clearExtensionRequestedLocation().catch((error) =>
            asbError('side-panel', 'Failed to clear the requested panel location:', error)
        );
    }, []);
    const handleClipAudio = useCallback(
        async (item: CopyHistoryItem) => {
            if (viewingAsbplayer) {
                if (currentTabId) {
                    const downloadAudioCommand: ExtensionToAsbPlayerCommand<DownloadAudioMessage> = {
                        sender: 'asbplayer-extension-to-player',
                        message: {
                            command: 'download-audio',
                            ...item,
                        },
                    };
                    void browser.tabs.sendMessage(currentTabId, downloadAudioCommand);
                }
            } else {
                const clip = AudioClip.fromCard(item, settings.audioPaddingStart, settings.audioPaddingEnd, false);

                if (clip) {
                    if (settings.preferMp3) {
                        const worker = await mp3WorkerFactory();
                        void clip.toMp3(() => worker).download();
                    } else {
                        void clip.download();
                    }
                }
            }
        },
        [settings, currentTabId, viewingAsbplayer]
    );
    const handleDownloadImage = useCallback(
        (item: CopyHistoryItem) => {
            if (viewingAsbplayer) {
                if (currentTabId) {
                    const downloadImageCommand: ExtensionToAsbPlayerCommand<DownloadImageMessage> = {
                        sender: 'asbplayer-extension-to-player',
                        message: {
                            command: 'download-image',
                            ...item,
                        },
                    };
                    void browser.tabs.sendMessage(currentTabId, downloadImageCommand);
                }
            } else {
                const image = MediaFragment.fromCard(
                    item,
                    settings.maxImageWidth,
                    settings.maxImageHeight,
                    settings.mediaFragmentFormat,
                    settings.mediaFragmentTrimStart,
                    settings.mediaFragmentTrimEnd,
                    settings.mediaFragmentMaxClipLength,
                    settings.trimBlackBars
                );

                if (image) {
                    void image.download();
                }
            }
        },
        [settings, currentTabId, viewingAsbplayer]
    );
    const sources = useMemo(() => {
        if (viewingAsbplayer) {
            return new MediaSources({
                kind: 'remote',
                names: viewingAsbplayer.subtitleTracks?.map((t) => t.fileName) ?? [],
                status: 'complete',
            });
        }

        if (syncedVideoTab) {
            return new MediaSources({
                kind: 'remote',
                names: subtitleFileNames ?? syncedVideoTab.subtitleTracks?.map((t) => t.fileName) ?? [],
                status: 'complete',
            });
        }

        return undefined;
    }, [viewingAsbplayer, syncedVideoTab, subtitleFileNames]);
    const handleJumpToSubtitle = useCallback(
        (card: CardModel) => {
            if (viewingAsbplayer && currentTabId) {
                const asbplayerCommand: ExtensionToAsbPlayerCommand<JumpToSubtitleMessage> = {
                    sender: 'asbplayer-extension-to-player',
                    message: {
                        command: 'jump-to-subtitle',
                        subtitle: card.subtitle,
                        subtitleFileName: card.subtitleFileName,
                    },
                };
                void browser.tabs.sendMessage(currentTabId, asbplayerCommand);
                return;
            }

            if (syncedVideoTab) {
                const command: AsbPlayerToVideoCommandV2<CurrentTimeToVideoMessage> = {
                    sender: 'asbplayerv2',
                    message: { command: 'currentTime', value: card.subtitle.start / 1000 },
                    tabId: syncedVideoTab.id,
                    src: syncedVideoTab.src,
                };
                void browser.runtime.sendMessage(command);
            }
        },
        [currentTabId, viewingAsbplayer, syncedVideoTab]
    );
    const handleAnki = useCallback(
        (copyHistoryItem: CopyHistoryItem) => {
            if (currentTabId === undefined) {
                return;
            }

            const message: ShowAnkiUiMessage = {
                ...copyHistoryItem,
                command: 'show-anki-ui',
            };
            const videoCommand: ExtensionToVideoCommand<ShowAnkiUiMessage> = {
                sender: 'asbplayer-extension-to-video',
                message,
            };
            const asbplayerCommand: ExtensionToAsbPlayerCommand<ShowAnkiUiMessage> = {
                sender: 'asbplayer-extension-to-player',
                message,
            };
            void browser.tabs.sendMessage(currentTabId, videoCommand);
            void browser.tabs.sendMessage(currentTabId, asbplayerCommand);
        },
        [currentTabId]
    );

    const recordingAudioRef = useRef(recordingAudio);
    recordingAudioRef.current = recordingAudio;

    const handleMineFromSubtitlePlayer = useCallback(
        (card: CardModel) => {
            if (syncedVideoTab === undefined) {
                return;
            }

            if (recordingAudioRef.current || currentTabId !== syncedVideoTab.id) {
                return;
            }

            const message: AsbPlayerToVideoCommandV2<CopySubtitleMessage> = {
                sender: 'asbplayerv2',
                message: {
                    command: 'copy-subtitle',
                    subtitle: card.subtitle,
                    surroundingSubtitles: card.surroundingSubtitles,
                    postMineAction: settings.clickToMineDefaultAction,
                },
                tabId: syncedVideoTab.id,
                src: syncedVideoTab.src,
            };
            void browser.runtime.sendMessage(message);
        },
        [syncedVideoTab, settings.clickToMineDefaultAction, currentTabId]
    );

    const handleOpenUserGuide = useCallback(() => {
        void browser.tabs.create({ active: true, url: docsUrl(settings.language, 'docs/intro') });
    }, [settings.language]);
    const noOp = useCallback(() => {}, []);

    const { initialized: i18nInitialized } = useI18n({ language: settings.language });

    const [statisticsOpen, setStatisticsOpen] = useState<boolean>(false);
    const handleShowStatistics = useCallback(() => setStatisticsOpen(true), []);
    const handleCloseStatistics = useCallback(() => {
        setStatisticsOpen(false);
        void clearExtensionRequestedLocation().catch((error) =>
            asbError('side-panel', 'Failed to clear the requested panel location:', error)
        );
    }, []);
    const handleOpenStatisticsOverlay = useCallback(
        (mediaId: string) => {
            if (currentTabId === undefined) {
                return;
            }
            const command: Command<OpenStatisticsOverlayMessage> = {
                sender: 'asbplayerv2',
                message: {
                    command: 'open-statistics-overlay',
                    mediaId,
                    force: true,
                },
            };
            void browser.runtime.sendMessage(command);
        },
        [currentTabId]
    );
    const handleViewAnnotationSettings = useCallback(() => {
        void browser.tabs.create({
            url: `${browser.runtime.getURL('/options.html')}#annotation`,
            active: true,
        });
    }, []);

    useEffect(() => {
        if (syncedVideoTab === undefined || currentTabId !== syncedVideoTab.id) {
            return;
        }

        // If the user is on the app's tab in the same window where the chrome side panel is now displaying
        // the mining history, the subtitle side panel on the video will not receive the updated subtitles.
        // Once the subtitle side panel is active, we only need to refresh the colors once to get anything missed.
        void (async () => {
            const message: ExtensionToVideoCommand<RequestSubtitlesMessage> = {
                sender: 'asbplayer-extension-to-video',
                message: {
                    command: 'request-subtitles',
                },
                src: syncedVideoTab.src,
            };
            const response: RequestSubtitlesResponse | undefined = await browser.tabs.sendMessage(
                syncedVideoTab.id,
                message
            );

            if (!response) return;
            const { subtitles: updatedSubtitles } = response;
            setSubtitles((prevSubtitles) => {
                if (!prevSubtitles?.length) return prevSubtitles;
                const allSubtitles = prevSubtitles.slice();
                for (const s of updatedSubtitles) {
                    // FIXME: Primitive check to ensure we don't apply a color update from a completely different subtitle or subtitle file.
                    // We should probably have a hash or ID associated with the subtitle file this color update is for.
                    const updatedText = (s as TokenizedSubtitleModel).originalText ?? s.text;
                    const prevText =
                        (allSubtitles[s.index] as TokenizedSubtitleModel)?.originalText ?? allSubtitles[s.index]?.text;
                    if (updatedText === prevText) {
                        allSubtitles[s.index] = {
                            ...allSubtitles[s.index],
                            text: s.text,
                            tokenization: s.tokenization,
                        };
                    }
                }
                return allSubtitles;
            });
        })().catch((error) => asbError('side-panel', error));
    }, [currentTabId, syncedVideoTab]);

    if (!i18nInitialized) {
        return null;
    }

    if (initializing || currentTabId === undefined || videoElementCount === undefined) {
        return (
            <CenteredGridContainer>
                <CenteredGridItem>
                    <CircularProgress color="primary" />
                </CenteredGridItem>
            </CenteredGridContainer>
        );
    }

    return (
        <div style={{ width: '100%', height: '100%' }} onMouseMove={handleMouseMove}>
            <Alert open={alertOpen} useAppLogo={false} onClose={handleAlertClosed} severity={alertSeverity}>
                {alert}
            </Alert>
            {viewingAsbplayer && (appRequestedLocation === 'mining-history' || appRequestedLocation === undefined) && (
                <CopyHistory
                    open={true}
                    showBackButton={false}
                    items={copyHistoryItems}
                    forceShowDownloadOptions={true}
                    sources={sources}
                    onClose={noOp}
                    onDelete={handleDeleteCopyHistoryItem}
                    onDeleteAll={handleDeleteAllCopyHistoryItems}
                    onAnki={handleAnki}
                    onClipAudio={handleClipAudio}
                    onDownloadImage={handleDownloadImage}
                    onSelect={handleJumpToSubtitle}
                />
            )}
            {viewingAsbplayer && appRequestedLocation === 'statistics' && (
                <StatisticsDrawer
                    mediaId={viewingAsbplayer.syncedVideoElement?.src ?? viewingAsbplayer.id}
                    open
                    hasSubtitles={viewingAsbplayer.loadedSubtitles}
                    settings={settings}
                    showBackButton={false}
                    dictionaryProvider={dictionaryProvider}
                    onClose={noOp} // Cannot close when in-app
                    onViewAnnotationSettings={handleViewAnnotationSettings}
                    onOpenOverlay={handleOpenStatisticsOverlay}
                    onOpenInNewWindow={createStatisticsPopup}
                    sx={{ p: 2 }}
                />
            )}
            {!viewingAsbplayer && (
                <>
                    <CopyHistory
                        open={showCopyHistory || extensionRequestedLocation === 'mining-history'}
                        items={copyHistoryItems}
                        sources={sources}
                        onClose={handleCloseCopyHistory}
                        onDelete={handleDeleteCopyHistoryItem}
                        onDeleteAll={handleDeleteAllCopyHistoryItems}
                        onAnki={handleAnki}
                        onClipAudio={handleClipAudio}
                        onDownloadImage={handleDownloadImage}
                        onSelect={handleJumpToSubtitle}
                    />
                    {subtitles === undefined ? (
                        <SidePanelHome
                            extension={extension}
                            videoElementCount={videoElementCount}
                            miningHistoryCount={copyHistoryItems.length}
                            onLoadSubtitles={handleLoadSubtitles}
                            onShowMiningHistory={handleShowCopyHistory}
                            onOpenUserGuide={handleOpenUserGuide}
                        />
                    ) : (
                        <>
                            <SidePanelRecordingOverlay show={recordingAudio} />
                            <Player
                                subtitlePickerOpen={false}
                                resumePlaybackBlocked={false}
                                supportsDictionaryPlayback
                                ref={playerRef}
                                origin={browser.runtime.getURL('/sidepanel.html')}
                                subtitles={subtitles}
                                hideControls={true}
                                showCopyButton={true}
                                forceCompressedMode={true}
                                subtitleReader={subtitleReader}
                                dictionaryProvider={dictionaryProvider}
                                settingsProvider={settingsProvider}
                                settings={settings}
                                onSettingsChanged={onSettingsChanged}
                                playbackPreferences={playbackPreferences}
                                onCopy={handleMineFromSubtitlePlayer}
                                onError={handleError}
                                onUnloadVideo={noOp}
                                onLoaded={noOp}
                                onTabSelected={noOp}
                                onAnkiDialogRequest={noOp}
                                onAnkiDialogRewind={noOp}
                                onAppBarToggle={noOp}
                                onHideSubtitlePlayer={noOp}
                                onVideoPopOut={noOp}
                                onSubtitles={setSubtitles}
                                onSubtitleSourcesChanged={handleSubtitleSourcesChanged}
                                playbackTimelineFileName={subtitleFileNames?.[0]}
                                playbackTimelineModeLabels={{
                                    normal: t('controls.normalMode'),
                                    fastForward: t('controls.fastForwardMode'),
                                    condensed: t('controls.condensedMode'),
                                    autoPauseAtStart: t('settings.autoPauseAtSubtitleStart'),
                                    autoPauseAtEnd: t('settings.autoPauseAtSubtitleEnd'),
                                    repeat: t('controls.repeatMode'),
                                }}
                                playbackTimelineOptionLabels={{
                                    title: t('settings.playbackModes'),
                                    subtitleTrack: (trackNumber) => t('settings.subtitleTrackChoice', { trackNumber }),
                                    subtitleTriggerStartOffset: t('settings.subtitleTriggerStartOffset'),
                                    subtitleTriggerEndOffset: t('settings.subtitleTriggerEndOffset'),
                                    subtitleTriggerGapEndOffset: t('settings.subtitleTriggerGapEndOffset'),
                                    subtitleTriggerGapStartOffset: t('settings.subtitleTriggerGapStartOffset'),
                                    condensedPlaybackMinimumSkipInterval: t(
                                        'settings.condensedPlaybackMinimumSkipInterval'
                                    ),
                                    fastForwardPlaybackMinimumSkipInterval: t(
                                        'settings.fastForwardPlaybackMinimumSkipInterval'
                                    ),
                                }}
                                tab={syncedVideoTab}
                                availableTabs={emptyArray}
                                extension={extension}
                                drawerOpen={false}
                                appBarHidden={true}
                                videoFullscreen={false}
                                hideSubtitlePlayer={false}
                                videoPopOut={false}
                                disableKeyEvents={false}
                                miningContext={miningContext}
                                keyBinder={keyBinder}
                            />
                            <StatisticsDrawer
                                mediaId={syncedVideoTab?.src}
                                open={statisticsOpen || extensionRequestedLocation === 'statistics'}
                                settings={settings}
                                showBackButton
                                hasSubtitles={subtitles !== undefined && subtitles.length > 0}
                                dictionaryProvider={dictionaryProvider}
                                onClose={handleCloseStatistics}
                                onMineWasRequested={uiTabRegistry.focusTabForMediaId}
                                onViewAnnotationSettings={handleViewAnnotationSettings}
                                onOpenOverlay={handleOpenStatisticsOverlay}
                                onOpenInNewWindow={createStatisticsPopup}
                                sx={{ p: 2 }}
                            />
                            <SidePanelTopControls
                                ref={topControlsRef}
                                show={showTopControls}
                                onLoadSubtitles={handleLoadSubtitles}
                                canDownloadSubtitles={canDownloadSubtitles}
                                onDownloadSubtitles={handleDownloadSubtitles}
                                onDownloadSubtitleTimeline={handleDownloadSubtitleTimeline}
                                showBulkExport={hasTextSubtitles}
                                onBulkExportSubtitles={handleBulkExportSubtitles}
                                disableBulkExport={recordingAudio}
                                onShowMiningHistory={handleShowCopyHistory}
                                miningHistoryCount={copyHistoryItems.length}
                                onShowStatistics={handleShowStatistics}
                            />
                            <SidePanelBottomControls
                                disabled={currentTabId !== syncedVideoTab?.id}
                                onMineSubtitle={handleMineSubtitle}
                                postMineAction={settings.clickToMineDefaultAction}
                                emptySubtitleTrack={subtitles.length === 0}
                                audioRecordingEnabled={settings.streamingRecordMedia}
                                recordingAudio={recordingAudio}
                            />
                        </>
                    )}
                </>
            )}

            {/* Bulk Export Modal - rendered outside the main content to ensure it's always on top */}
            <BulkExportModal
                open={bulkOpen}
                currentIndex={bulkCurrent}
                totalItems={bulkTotal}
                onCancel={handleBulkExportCancel}
            />
        </div>
    );
}
