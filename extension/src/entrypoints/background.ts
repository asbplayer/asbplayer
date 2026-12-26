/*
 * Messaging overview. Read before adding a message or a handler.
 *
 * - Every runtime message the background receives goes through createCommandDispatcher
 *   (handlers/command-dispatcher.ts). It allows one handler per sender and command, and replies for
 *   handlers that return without replying.
 * - Every context sends through the helpers in services/messaging.ts, which lint enforces. Its header
 *   explains how the browser settles a message and when a sender should wait for a reply.
 *
 * Nothing enforces these, so keep them when changing a handler or a listener:
 * - A handler that returns `true` replies on every path and reports failures with `errorReply`.
 * - A request has exactly one receiver that replies. Listeners in extension pages and content scripts
 *   return `true` only when they will reply, and ignore messages that are not theirs.
 * - When an extension page answers a message itself, the background must not answer first: the
 *   handler returns `true` without replying (see RequestModelHandler).
 */
import { asbError, configureLogProvider, LogProvider } from '@project/common/util/log';
import { SessionLogStorage } from '@/services/session-log-storage';
import AppendLogsHandler from '@/handlers/asbplayerv2/append-logs-handler';
import GetLogsHandler from '@/handlers/asbplayerv2/get-logs-handler';
import { createCommandDispatcher } from '@/handlers/command-dispatcher';
import type { Asbplayer } from '@/services/tab-registry';
import TabRegistry from '@/services/tab-registry';
import { CachingStorageArea } from '@/services/tab-registry-storage';
import ImageCapturer from '@/services/image-capturer';
import VideoHeartbeatHandler from '@/handlers/video/video-heartbeat-handler';
import RecordMediaHandler from '@/handlers/video/record-media-handler';
import PrepareAnimatedWebpRecordingHandler from '@/handlers/video/prepare-animated-webp-recording-handler';
import RerecordMediaHandler from '@/handlers/video/rerecord-media-handler';
import StartRecordingMediaHandler from '@/handlers/video/start-recording-media-handler';
import StopRecordingMediaHandler from '@/handlers/video/stop-recording-media-handler';
import ToggleSubtitlesHandler from '@/handlers/video/toggle-subtitles-handler';
import SyncHandler from '@/handlers/video/sync-handler';
import HttpPostHandler from '@/handlers/video/http-post-handler';
import VideoToAsbplayerCommandForwardingHandler from '@/handlers/video/video-to-asbplayer-command-forwarding-handler';
import AsbplayerToVideoCommandForwardingHandler from '@/handlers/asbplayer/asbplayer-to-video-command-forwarding-handler';
import AsbplayerV2ToVideoCommandForwardingHandler from '@/handlers/asbplayerv2/asbplayer-v2-to-video-command-forwarding-handler';
import AsbplayerHeartbeatHandler from '@/handlers/asbplayerv2/asbplayer-heartbeat-handler';
import RefreshSettingsHandler from '@/handlers/popup/refresh-settings-handler';
import type { CommandHandler } from '@/handlers/command-handler';
import TakeScreenshotHandler from '@/handlers/video/take-screenshot-handler';
import AudioRecorderService from '@/services/audio-recorder-service';
import AudioBase64Handler from '@/handlers/offscreen-document/audio-base-64-handler';
import AckTabsHandler from '@/handlers/asbplayerv2/ack-tabs-handler';
import OpenExtensionShortcutsHandler from '@/handlers/asbplayerv2/open-extension-shortcuts-handler';
import ExtensionCommandsHandler from '@/handlers/asbplayerv2/extension-commands-handler';
import OpenAsbplayerSettingsHandler from '@/handlers/video/open-asbplayer-settings-handler';
import CaptureVisibleTabHandler from '@/handlers/foreground/capture-visible-tab-handler';
import {
    ClipboardWriteBackgroundHandler,
    ClipboardWriteForegroundHandler,
} from '@/handlers/video/clipboard-write-handler';
import SettingsUpdatedHandler from '@/handlers/asbplayerv2/settings-updated-handler';
import type {
    CopySubtitleMessage,
    ExtensionToAsbPlayerCommand,
    ExtensionToVideoCommand,
    Message,
    TakeScreenshotMessage,
    ToggleRecordingMessage,
    ToggleVideoSelectMessage,
} from '@project/common';
import { PostMineAction } from '@project/common';
import { mobileSubtitleSettings, SettingsProvider } from '@project/common/settings';
import { toAppLanguage } from '@project/common/util/project';
import { fetchSupportedLanguages, primeLocalization } from '@/services/localization-fetcher';
import VideoDisappearedHandler from '@/handlers/video/video-disappeared-handler';
import { ExtensionSettingsStorage } from '@/services/extension-settings-storage';
import LoadSubtitlesHandler from '@/handlers/asbplayerv2/load-subtitles-handler';
import ToggleSidePanelHandler from '@/handlers/video/toggle-side-panel-handler';
import CopySubtitleHandler from '@/handlers/asbplayerv2/copy-subtitle-handler';
import { RequestingActiveTabPermissionHandler } from '@/handlers/video/requesting-active-tab-permission';
import { CardPublisher } from '@/services/card-publisher';
import CardUpdatedDialogHandler from '@/handlers/asbplayerv2/card-updated-dialog-handler';
import CardExportedDialogHandler from '@/handlers/asbplayerv2/card-exported-dialog-handler';
import AckMessageHandler from '@/handlers/video/ack-message-handler';
import PublishCardHandler from '@/handlers/asbplayerv2/publish-card-handler';
import BulkExportCancellationHandler from '@/handlers/asbplayerv2/bulk-export-cancellation-handler';
import BulkExportStartedHandler from '@/handlers/asbplayerv2/bulk-export-started-handler';
import { bindWebSocketClient, unbindWebSocketClient } from '@/services/web-socket-client-binding';
import { ExternalConnectionCoordinator } from '@/services/external-connection-coordinator';
import { ExtensionBadgeController } from '@/services/extension-badge-controller';
import { isFirefoxBuild } from '@/services/build-flags';
import { CaptureStreamAudioRecorder, OffscreenAudioRecorder } from '@/services/audio-recorder-delegate';
import RequestModelHandler from '@/handlers/mobile-overlay/request-model-handler';
import CurrentTabHandler from '@/handlers/current-tab-handler';
import UpdateMobileOverlayModelHandler from '@/handlers/video/update-mobile-overlay-model-handler';
import { isMobile } from '@project/common/environment';
import { enqueueUpdateAlert } from '@/services/update-alert';
import RequestSubtitlesHandler from '@/handlers/asbplayerv2/request-subtitles-handler';
import RequestCurrentSubtitleHandler from '@/handlers/asbplayerv2/request-current-subtitle-handler';
import MobileOverlayForwarderHandler from '@/handlers/mobile-overlay/mobile-overlay-forwarder-handler';
import RequestCopyHistoryHandler from '@/handlers/asbplayerv2/request-copy-history-handler';
import DeleteCopyHistoryHandler from '@/handlers/asbplayerv2/delete-copy-history-handler';
import ClearCopyHistoryHandler from '@/handlers/asbplayerv2/clear-copy-history-handler';
import SaveCopyHistoryHandler from '@/handlers/asbplayerv2/save-copy-history-handler';
import PageConfigHandler from '@/handlers/asbplayerv2/page-config-handler';
import EncodeMp3Handler from '@/handlers/video/encode-mp3-handler';
import { defaultDictionaryCachePipelines } from '@project/common/dictionary-db';
import { DictionaryDB } from '@project/common/dictionary-db/dictionary-db';
import DictionaryHandler from '@/handlers/dictionary/dictionary-handler';
import SaveTokenLocalHandler from '@/handlers/asbplayerv2/save-token-local-handler';
import { ExtensionGlobalStateProvider } from '@/services/extension-global-state-provider';
import { lt as semverLt } from 'semver';
import { AnnotationTutorialState } from '@project/common/global-state';
import BrowserFeaturesHandler from '@/handlers/asbplayerv2/browser-features-handler';
import OpenStatisticsHandler from '@/handlers/video/open-statistics-handler';
import StatisticsOverlayForwarderHandler from '@/handlers/statistics-overlay/statistics-overlay-forwarder-handler';
import OpenStatisticsOverlayHandler from '@/handlers/open-statistics-overlay-handler';
import { ExtensionCopyHistoryRepository } from '@/services/copy-history-repository';
import { recreateContextMenuItems } from '@/services/context-menus';
import { sendToTab } from '@project/extension/src/services/messaging';
import { AuthService } from '@/services/auth-service';
import {
    AuthDeleteMethodHandler,
    AuthGetMethodsHandler,
    AuthGetStateHandler,
    AuthLinkOidcBeginHandler,
    AuthLinkOidcFinishHandler,
    AuthLinkPasskeyBeginHandler,
    AuthLoginOidcStartHandler,
    AuthLoginPasskeyRegisterStartHandler,
    AuthLoginPasskeyStartHandler,
    AuthLinkPasskeyFinishHandler,
    AuthLogoutEverywhereHandler,
    AuthLogoutHandler,
    AuthStartLoginHandler,
} from '@/handlers/asbplayerv2/auth-handlers';
import { authPageUrl } from '@project/common/util/auth-url';

export default defineBackground(() => {
    const logStore = new SessionLogStorage();
    const logProvider = new LogProvider(logStore);
    void configureLogProvider(logProvider);

    if (!isFirefoxBuild) {
        void browser.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });
    }

    const settings = new SettingsProvider(new ExtensionSettingsStorage());
    const authService = new AuthService(
        undefined,
        () => settings.getSingle('streamingBackendUrl'),
        Date.now,
        () => settings.getSingle('streamingAppUrl')
    );

    const startListener = async () => {
        await primeLocalization(await settings.getSingle('language'));
    };

    const globalStateProvider = new ExtensionGlobalStateProvider();
    const badgeController = new ExtensionBadgeController(browser.action || browser.browserAction);

    const updateFtueBadge = async () => {
        const { ftueAnnotation } = await globalStateProvider.get(['ftueAnnotation']);
        badgeController.setGlobalAlert('ftueAnnotation', ftueAnnotation === AnnotationTutorialState.shouldSee);
    };

    const installListener = async (details: Browser.runtime.InstalledDetails) => {
        if (details.reason === browser.runtime.OnInstalledReason.UPDATE) {
            await primeLocalization(await settings.getSingle('language'));

            // Existing users who upgrade to 1.14.0 should see the annotation tutorial
            if (details.previousVersion !== undefined && semverLt(details.previousVersion, '1.14.0')) {
                const annotationTutorialState = (await globalStateProvider.get(['ftueAnnotation'])).ftueAnnotation;
                if (annotationTutorialState === AnnotationTutorialState.hasNotSeen) {
                    await globalStateProvider.set({ ftueAnnotation: AnnotationTutorialState.shouldSee });
                    void updateFtueBadge();
                }
            }
            return;
        }

        if (details.reason === browser.runtime.OnInstalledReason.INSTALL) {
            const supportedLanguages = await fetchSupportedLanguages();

            await settings.set({ language: toAppLanguage(browser.i18n.getUILanguage(), supportedLanguages) });

            await primeLocalization(await settings.getSingle('language'));

            if (isMobile) {
                // Set reasonable defaults for mobile
                await settings.set({
                    ...mobileSubtitleSettings,
                    streamingTakeScreenshot: false, // Kiwi Browser does not support captureVisibleTab
                    subtitlePositionOffset: 25,
                    topSubtitlePositionOffset: 25,
                });
            }

            void browser.tabs.create({ url: browser.runtime.getURL('/ftue-ui.html'), active: true });
        }
    };

    const updateListener = async (details: Browser.runtime.InstalledDetails) => {
        if (details.reason !== browser.runtime.OnInstalledReason.UPDATE) {
            return;
        }

        void enqueueUpdateAlert();
    };

    browser.runtime.onInstalled.addListener((details) => void installListener(details));
    browser.runtime.onInstalled.addListener((details) => void updateListener(details));
    browser.runtime.onStartup.addListener(() => void startListener());

    const tabRegistry = new TabRegistry(settings, new CachingStorageArea(browser.storage.session));
    const audioRecorder = new AudioRecorderService(
        tabRegistry,
        isFirefoxBuild ? new CaptureStreamAudioRecorder() : new OffscreenAudioRecorder(settings)
    );
    const imageCapturer = new ImageCapturer(settings);
    const copyHistoryRepository = new ExtensionCopyHistoryRepository(settings, tabRegistry);
    const cardPublisher = new CardPublisher(settings, copyHistoryRepository);
    const dictionaryDB = new DictionaryDB(settings, defaultDictionaryCachePipelines);
    const externalConnectionCoordinator = new ExternalConnectionCoordinator({
        globalStateProvider,
        settings,
        tabRegistry,
        copyHistoryRepository,
        badgeController,
    });

    browser.storage.local.onChanged.addListener((changes) => {
        if ('ftueAnnotation' in changes) {
            void updateFtueBadge();
        }
    });

    void updateFtueBadge().catch((error) => asbError('background', 'Failed to update the extension badge:', error));
    void externalConnectionCoordinator
        .updateBadge()
        .catch((error) => asbError('background', 'Failed to update the extension badge:', error));

    const handlers: CommandHandler[] = [
        new AppendLogsHandler(logStore),
        new GetLogsHandler(logStore, logProvider),
        new VideoHeartbeatHandler(tabRegistry),
        new RecordMediaHandler(audioRecorder, imageCapturer, cardPublisher, settings),
        new PrepareAnimatedWebpRecordingHandler(settings),
        new RerecordMediaHandler(settings, audioRecorder, cardPublisher),
        new StartRecordingMediaHandler(audioRecorder, imageCapturer, cardPublisher, settings),
        new StopRecordingMediaHandler(audioRecorder, imageCapturer, cardPublisher, settings),
        new TakeScreenshotHandler(imageCapturer, cardPublisher),
        new ToggleSubtitlesHandler(settings, tabRegistry),
        new SyncHandler(tabRegistry),
        new HttpPostHandler(),
        new ToggleSidePanelHandler(tabRegistry),
        new OpenStatisticsHandler(tabRegistry),
        new OpenStatisticsOverlayHandler(tabRegistry),
        new OpenAsbplayerSettingsHandler(),
        new ClipboardWriteBackgroundHandler({ allowDevOrigin: import.meta.env.DEV }),
        new ClipboardWriteForegroundHandler(),
        new EncodeMp3Handler(),
        new DictionaryHandler(dictionaryDB, tabRegistry),
        new VideoDisappearedHandler(tabRegistry),
        new RequestingActiveTabPermissionHandler(),
        new CopySubtitleHandler(tabRegistry),
        new LoadSubtitlesHandler(tabRegistry),
        new RequestSubtitlesHandler(),
        new RequestCurrentSubtitleHandler(),
        new SaveTokenLocalHandler(),
        new RequestCopyHistoryHandler(copyHistoryRepository),
        new SaveCopyHistoryHandler(copyHistoryRepository),
        new DeleteCopyHistoryHandler(copyHistoryRepository),
        new ClearCopyHistoryHandler(copyHistoryRepository),
        new PublishCardHandler(cardPublisher),
        new CardUpdatedDialogHandler(),
        new CardExportedDialogHandler(),
        new BulkExportCancellationHandler(cardPublisher),
        new BulkExportStartedHandler(cardPublisher),
        new AckMessageHandler(tabRegistry),
        new AudioBase64Handler(audioRecorder),
        new UpdateMobileOverlayModelHandler(),
        new RefreshSettingsHandler(tabRegistry, settings, copyHistoryRepository),
        new VideoToAsbplayerCommandForwardingHandler(tabRegistry),
        new AsbplayerToVideoCommandForwardingHandler(),
        new AsbplayerHeartbeatHandler(tabRegistry),
        new AckTabsHandler(tabRegistry),
        new SettingsUpdatedHandler(tabRegistry, settings, copyHistoryRepository),
        new OpenExtensionShortcutsHandler(),
        new ExtensionCommandsHandler(),
        new PageConfigHandler(),
        new BrowserFeaturesHandler(),
        new AsbplayerV2ToVideoCommandForwardingHandler(),
        new CaptureVisibleTabHandler(),
        new RequestModelHandler(),
        new CurrentTabHandler(),
        new MobileOverlayForwarderHandler(),
        new StatisticsOverlayForwarderHandler(),
        new AuthGetStateHandler(authService),
        new AuthStartLoginHandler(authService, async () => {
            const appUrl = await settings.getSingle('streamingAppUrl');
            await browser.tabs.create({ url: authPageUrl(appUrl), active: true });
        }),
        new AuthLogoutHandler(authService),
        new AuthGetMethodsHandler(authService),
        new AuthDeleteMethodHandler(authService),
        new AuthLinkPasskeyBeginHandler(authService),
        new AuthLinkPasskeyFinishHandler(authService),
        new AuthLogoutEverywhereHandler(authService),
        new AuthLinkOidcBeginHandler(authService),
        new AuthLinkOidcFinishHandler(authService),
        new AuthLoginOidcStartHandler(authService),
        new AuthLoginPasskeyStartHandler(authService),
        new AuthLoginPasskeyRegisterStartHandler(authService),
    ];

    browser.runtime.onMessage.addListener(createCommandDispatcher(handlers));

    if (isFirefoxBuild) {
        // MV2 Firefox builds with persistent background page don't persist context menu items across
        // browser sessions, so recreate every time this script runs.
        recreateContextMenuItems();
    } else {
        browser.runtime.onInstalled.addListener(() => recreateContextMenuItems());
        browser.runtime.onStartup.addListener(() => recreateContextMenuItems());
    }

    browser.contextMenus?.onClicked.addListener((info, sendingTab) => {
        if (info.menuItemId === 'load-subtitles') {
            const toggleVideoSelectCommand: ExtensionToVideoCommand<ToggleVideoSelectMessage> = {
                sender: 'asbplayer-extension-to-video',
                message: {
                    command: 'toggle-video-select',
                },
            };
            void tabRegistry.publishCommandToVideoElementTabs((tab): ExtensionToVideoCommand<Message> | undefined => {
                if (sendingTab?.id !== tab.id) {
                    return undefined;
                }

                return toggleVideoSelectCommand;
            });
        } else if (info.menuItemId === 'mine-subtitle') {
            void tabRegistry.videoElements().then((videoElements) => {
                const videoElementsInTab = videoElements.filter((v) => v.tab.id === sendingTab?.id && v.synced);

                if (videoElementsInTab.length === 0) {
                    return;
                }

                // Unreliable targeting, not all videos have a real src string and not all right clicks
                // actually hit the video element the user aimed at.
                const targetVideoElement =
                    videoElementsInTab.find((v) => !info.srcUrl || info.srcUrl === v.realSrc) ?? videoElementsInTab[0];

                sendToTab(targetVideoElement.tab.id, {
                    sender: 'asbplayer-extension-to-video',
                    message: {
                        command: 'copy-subtitle',
                        postMineAction: PostMineAction.showAnkiDialog,
                    },
                    src: targetVideoElement.src,
                } satisfies ExtensionToVideoCommand<CopySubtitleMessage>);
            });
        }
    });

    browser.commands?.onCommand.addListener((command) => {
        browser.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            const validAsbplayer = (asbplayer: Asbplayer) => {
                if (asbplayer.sidePanel) {
                    return false;
                }

                const tab = asbplayer.tab;

                if (tab && tabs.find((t) => t.id === tab.id) === undefined) {
                    return false;
                }

                return true;
            };

            switch (command) {
                case 'copy-subtitle':
                case 'update-last-card':
                case 'update-selected-card':
                case 'export-card':
                case 'copy-subtitle-with-dialog': {
                    const postMineAction = postMineActionFromCommand(command);
                    void tabRegistry.publishCommandToVideoElements((videoElement) => {
                        if (tabs.find((t) => t.id === videoElement.tab.id) === undefined) {
                            return undefined;
                        }

                        const extensionToVideoCommand: ExtensionToVideoCommand<CopySubtitleMessage> = {
                            sender: 'asbplayer-extension-to-video',
                            message: {
                                command: 'copy-subtitle',
                                postMineAction: postMineAction,
                            },
                            src: videoElement.src,
                        };
                        return extensionToVideoCommand;
                    });

                    void tabRegistry.publishCommandToAsbplayers({
                        commandFactory: (asbplayer) => {
                            if (!validAsbplayer(asbplayer)) {
                                return undefined;
                            }

                            const extensionToPlayerCommand: ExtensionToAsbPlayerCommand<CopySubtitleMessage> = {
                                sender: 'asbplayer-extension-to-player',
                                message: {
                                    command: 'copy-subtitle',
                                    postMineAction: postMineAction,
                                },
                                asbplayerId: asbplayer.id,
                            };
                            return extensionToPlayerCommand;
                        },
                    });
                    break;
                }
                case 'toggle-video-select':
                    for (const tab of tabs) {
                        if (typeof tab.id !== 'undefined') {
                            const extensionToVideoCommand: ExtensionToVideoCommand<ToggleVideoSelectMessage> = {
                                sender: 'asbplayer-extension-to-video',
                                message: {
                                    command: 'toggle-video-select',
                                },
                            };
                            sendToTab(tab.id, extensionToVideoCommand);
                        }
                    }
                    void tabRegistry.publishCommandToAsbplayers({
                        commandFactory: (asbplayer) => {
                            if (!validAsbplayer(asbplayer)) {
                                return undefined;
                            }

                            const extensionToPlayerCommand: ExtensionToAsbPlayerCommand<ToggleVideoSelectMessage> = {
                                sender: 'asbplayer-extension-to-player',
                                message: {
                                    command: 'toggle-video-select',
                                },
                                asbplayerId: asbplayer.id,
                            };
                            return extensionToPlayerCommand;
                        },
                    });
                    break;
                case 'take-screenshot':
                    void tabRegistry.publishCommandToVideoElements((videoElement) => {
                        if (tabs.find((t) => t.id === videoElement.tab.id) === undefined) {
                            return undefined;
                        }

                        const extensionToVideoCommand: ExtensionToVideoCommand<TakeScreenshotMessage> = {
                            sender: 'asbplayer-extension-to-video',
                            message: {
                                command: 'take-screenshot',
                            },
                            src: videoElement.src,
                        };
                        return extensionToVideoCommand;
                    });

                    void tabRegistry.publishCommandToAsbplayers({
                        commandFactory: (asbplayer) => {
                            if (!validAsbplayer(asbplayer)) {
                                return undefined;
                            }

                            const extensionToPlayerCommand: ExtensionToAsbPlayerCommand<TakeScreenshotMessage> = {
                                sender: 'asbplayer-extension-to-player',
                                message: {
                                    command: 'take-screenshot',
                                },
                                asbplayerId: asbplayer.id,
                            };
                            return extensionToPlayerCommand;
                        },
                    });
                    break;
                case 'toggle-recording':
                    void tabRegistry.publishCommandToVideoElements((videoElement) => {
                        if (tabs.find((t) => t.id === videoElement.tab.id) === undefined) {
                            return undefined;
                        }

                        const extensionToVideoCommand: ExtensionToVideoCommand<ToggleRecordingMessage> = {
                            sender: 'asbplayer-extension-to-video',
                            message: {
                                command: 'toggle-recording',
                            },
                            src: videoElement.src,
                        };
                        return extensionToVideoCommand;
                    });
                    void tabRegistry.publishCommandToAsbplayers({
                        commandFactory: (asbplayer) => {
                            if (!validAsbplayer(asbplayer)) {
                                return undefined;
                            }

                            const extensionToPlayerCommand: ExtensionToAsbPlayerCommand<ToggleRecordingMessage> = {
                                sender: 'asbplayer-extension-to-player',
                                message: {
                                    command: 'toggle-recording',
                                },
                                asbplayerId: asbplayer.id,
                            };
                            return extensionToPlayerCommand;
                        },
                    });
                    break;
                default:
                    throw new Error('Unknown command ' + command);
            }
        });
    });

    function postMineActionFromCommand(command: string) {
        switch (command) {
            case 'copy-subtitle':
                return PostMineAction.none;
            case 'copy-subtitle-with-dialog':
                return PostMineAction.showAnkiDialog;
            case 'update-last-card':
                return PostMineAction.updateLastCard;
            case 'update-selected-card':
                return PostMineAction.showUpdateCardDialog;
            case 'export-card':
                return PostMineAction.exportCard;
            default:
                throw new Error('Cannot determine post mine action for unknown command ' + command);
        }
    }

    const updateWebSocketClientState = () => {
        void settings
            .getSingle('webSocketClientEnabled')
            .then(async (webSocketClientEnabled) => {
                if (webSocketClientEnabled) {
                    await bindWebSocketClient(settings, tabRegistry, copyHistoryRepository);
                } else {
                    unbindWebSocketClient();
                }
            })
            .catch((error) => asbError('background', 'Failed to update WebSocket client state:', error));
    };

    updateWebSocketClientState();
    tabRegistry.onAsbplayerInstance(updateWebSocketClientState);
    tabRegistry.onSyncedElement(updateWebSocketClientState);
    browser.runtime.onConnect.addListener((port) => {
        const asbplayerId = /asbplayer-side-panel-(.+)/.exec(port.name)?.[1];
        if (asbplayerId) {
            port.onDisconnect.addListener(() => void tabRegistry.onAsbplayerRemoved(asbplayerId));
        }
    });

    const action = browser.action || browser.browserAction;

    const defaultAction = (tab: Browser.tabs.Tab) => {
        if (isMobile) {
            if (tab.id !== undefined) {
                const extensionToVideoCommand: ExtensionToVideoCommand<ToggleVideoSelectMessage> = {
                    sender: 'asbplayer-extension-to-video',
                    message: {
                        command: 'toggle-video-select',
                    },
                };
                sendToTab(tab.id, extensionToVideoCommand);
            }
        } else {
            void action.openPopup();
        }
    };

    if (isFirefoxBuild) {
        let hasHostPermission = true;

        browser.permissions.contains({ origins: ['<all_urls>'] }, (result) => {
            hasHostPermission = result;

            if (hasHostPermission && !isMobile) {
                void action.setPopup({
                    popup: 'popup-ui.html',
                });
            }
        });

        action.onClicked.addListener((tab) => {
            void (async () => {
                if (hasHostPermission) {
                    defaultAction(tab);
                } else {
                    try {
                        const obtainedHostPermission = await browser.permissions.request({ origins: ['<all_urls>'] });

                        if (obtainedHostPermission) {
                            hasHostPermission = true;
                            browser.runtime.reload();
                        }
                    } catch (e) {
                        asbError('background', e);
                    }
                }
            })().catch((error) => asbError('background', error));
        });
    } else {
        if (!isMobile) {
            void action.setPopup({
                popup: 'popup-ui.html',
            });
        }

        action.onClicked.addListener(defaultAction);
    }
});
