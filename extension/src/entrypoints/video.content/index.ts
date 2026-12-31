import project from '@project/common/project';
import { asbError, asbTrace } from '@project/common/log';
import { clipboardWrite, decodeClipboardPng, isClipboardText } from '@project/common/util/clipboard';
import Binding from '@/services/binding';
import { createPageBindingBehavior } from '@/services/binding-behaviors';
import { currentPageDelegate } from '@/services/pages';
import VideoSelectController from '@/controllers/video-select-controller';
import type {
    ClipboardWriteForegroundMessage,
    CropAndResizeMessage,
    ResolveCaptureAreaMessage,
    TabToExtensionCommand,
    ToggleSidePanelMessage,
} from '@project/common';
import { SettingsProvider } from '@project/common/settings';
import { captureArea } from '@/services/animated-webp-capture';
import { FrameInfoBroadcaster, FrameInfoListener } from '@/services/frame-info';
import { cropAndResize } from '@project/common/image-processing/image-transformer';
import { TabAnkiUiController } from '@/controllers/tab-anki-ui-controller';
import { StatisticsOverlayController } from '@/controllers/statistics-overlay-controller';
import { ExtensionSettingsStorage } from '@/services/extension-settings-storage';
import { DefaultKeyBinder } from '@project/common/key-binder';
import { incrementallyFindShadowRoots, shadowRootHosts } from '@/services/shadow-roots';
import { mediaSourceIdentity } from '@/pages/util';
import { configureExtensionLogProvider } from '@/services/extension-log-provider';
import { send, errorReply } from '@project/extension/src/services/messaging';
import { ViewportNotificationStack } from '@project/extension/src/services/notification-stack-views';
import { shouldShowUpdateAlert } from '@project/extension/src/services/update-alert';

import './video.css';

const excludeGlobs = [`*://${new URL(project.urls.app).hostname}/*`];

if (import.meta.env.DEV) {
    excludeGlobs.push(`*://${project.development.host}:${project.development.port}/*`);
}

export default defineContentScript({
    // Set manifest options
    matches: ['<all_urls>'],
    excludeGlobs,
    allFrames: true,
    runAt: 'document_idle',

    main() {
        configureExtensionLogProvider();
        const rootsWithVideoStyles = new WeakSet<ShadowRoot>();

        const extensionSettingsStorage = new ExtensionSettingsStorage();
        const settingsProvider = new SettingsProvider(extensionSettingsStorage);

        let unbindToggleSidePanel: (() => void) | undefined;

        const bindToggleSidePanel = () => {
            void settingsProvider
                .getSingle('keyBindSet')
                .then((keyBindSet) => {
                    unbindToggleSidePanel?.();
                    unbindToggleSidePanel = new DefaultKeyBinder(keyBindSet).bindToggleSidePanel(
                        (event) => {
                            event.preventDefault();
                            event.stopImmediatePropagation();

                            const command: TabToExtensionCommand<ToggleSidePanelMessage> = {
                                sender: 'asbplayer-video-tab',
                                message: {
                                    command: 'toggle-side-panel',
                                },
                            };
                            send(command);
                        },
                        () => false,
                        true
                    );
                })
                .catch((error) => asbError('video', 'Failed to load key bindings:', error));
        };

        const candidateIds = new WeakMap<HTMLMediaElement, number>();
        let nextCandidateId = 0;
        const candidateIdFor = (video: HTMLMediaElement) => {
            let candidateId = candidateIds.get(video);
            if (candidateId === undefined) {
                candidateId = ++nextCandidateId;
                candidateIds.set(video, candidateId);
            }
            return candidateId;
        };

        const injectStylesIntoShadowRoot = async (shadowRoot: ShadowRoot, cssPath: string) => {
            if (rootsWithVideoStyles.has(shadowRoot)) return;
            rootsWithVideoStyles.add(shadowRoot);
            try {
                const sheet = new CSSStyleSheet();
                await sheet.replace(await (await fetch(cssPath)).text());
                shadowRoot.adoptedStyleSheets = [...shadowRoot.adoptedStyleSheets, sheet];
            } catch (error) {
                rootsWithVideoStyles.delete(shadowRoot);
                asbError('video', 'Failed to inject video styles into shadow root:', error);
            }
        };

        const bind = async () => {
            const bindings: Binding[] = [];
            const viewportNotificationStack = new ViewportNotificationStack();
            let disposed = false;
            let updateAlertChecked = false;
            const showUpdateAlertIfNeeded = () => {
                if (disposed || updateAlertChecked) return;
                updateAlertChecked = true;
                void shouldShowUpdateAlert()
                    .then((shouldShow) => {
                        if (disposed || !shouldShow) return;
                        const version = browser.runtime.getManifest().version;
                        const releaseTag = project.releases.extension.releaseTag.replaceAll('{{version}}', version);
                        const href = `${project.urls.repo}/releases/tag/${encodeURIComponent(releaseTag)}`;
                        viewportNotificationStack.notify({
                            key: 'update-alert',
                            severity: 'info',
                            updateAlert: { version, href },
                            autoHideDuration: null,
                            evictionExempt: true,
                        });
                    })
                    .catch((error) => asbError('video/update-alert', 'Failed to show the update alert:', error));
            };
            const page = await currentPageDelegate();
            const hasPageScript = page.config.pageScript !== undefined;
            let frameInfoListener: FrameInfoListener | undefined;
            let frameInfoBroadcaster: FrameInfoBroadcaster | undefined;
            const isParentDocument = window.self === window.top;

            if (isParentDocument) {
                // Parent document, listen for child iframe info
                frameInfoListener = new FrameInfoListener();
                frameInfoListener.bind();
            } else {
                // Child iframe, broadcast frame info
                frameInfoBroadcaster = new FrameInfoBroadcaster();
            }

            const bindToVideoElements = () => {
                const videoElements = [...document.getElementsByTagName('video')];

                for (const shadowRootHost of shadowRootHosts) {
                    if (!shadowRootHost.shadowRoot) {
                        continue;
                    }

                    for (const video of shadowRootHost.shadowRoot.querySelectorAll('video')) {
                        videoElements.push(video);
                        void injectStylesIntoShadowRoot(
                            shadowRootHost.shadowRoot,
                            browser.runtime.getURL('/content-scripts/video.css')
                        );
                    }
                }

                const candidates = videoElements.map((video) => ({
                    video,
                    hasValidSource:
                        page.config.allowVideoElementsWithBlankSrc === true || mediaSourceIdentity(video) !== undefined,
                    ignored: page.shouldIgnore(video),
                    bindingExists: bindings.some((binding) => binding.video.isSameNode(video)),
                }));

                for (const candidate of candidates) {
                    const { video, hasValidSource, ignored, bindingExists } = candidate;
                    if (!bindingExists && hasValidSource && !ignored) {
                        const binding = new Binding(video, {
                            hasPageScript,
                            frameId: frameInfoBroadcaster?.frameId,
                            videoSrcChangesIndicateNewVideo: page.config.videoSrcChangesIndicateNewVideo ?? false,
                            pageBehavior: createPageBindingBehavior(page.config.key),
                            onSubtitlesSynced: showUpdateAlertIfNeeded,
                        });
                        binding.bind();
                        bindings.push(binding);
                        asbTrace('video/discovery', 'Bound video element candidate', {
                            page: page.config.key ?? (page.config.generic ? 'generic' : 'unmatched'),
                            candidateId: candidateIdFor(video),
                            readyState: video.readyState,
                            preferred: page.videoElementPreference(video) === 0,
                        });
                    }
                }

                for (let i = bindings.length - 1; i >= 0; --i) {
                    const binding = bindings[i];
                    const candidate = candidates.find(({ video }) => video.isSameNode(binding.video));
                    if (candidate === undefined || !candidate.hasValidSource || candidate.ignored) {
                        bindings.splice(i, 1);
                        binding.unbind();
                        asbTrace('video/discovery', 'Unbound video element candidate', {
                            page: page.config.key ?? (page.config.generic ? 'generic' : 'unmatched'),
                            candidateId: candidateIdFor(binding.video),
                            reason:
                                candidate === undefined
                                    ? 'removed-from-document'
                                    : candidate.ignored
                                      ? 'matched-ignore-rule'
                                      : 'source-unavailable',
                        });
                    }
                }

                bindings.sort((a, b) => page.videoElementPreference(a.video) - page.videoElementPreference(b.video));
                if (bindings.length === 0) {
                    frameInfoBroadcaster?.unbind();
                } else {
                    frameInfoBroadcaster?.bind();
                }
            };

            bindToVideoElements();
            const videoInterval = setInterval(bindToVideoElements, 1000);
            const shadowRootInterval = page.config.searchShadowRootsForVideoElements
                ? setInterval(incrementallyFindShadowRoots, 100)
                : undefined;

            const videoSelectController = new VideoSelectController(bindings, {
                isBindingsSorted: Boolean(page.config.preferredVideoElementSelector),
            });
            videoSelectController.bind();

            const ankiUiController = new TabAnkiUiController(settingsProvider, viewportNotificationStack);
            let statisticsOverlayController: StatisticsOverlayController | undefined;

            if (isParentDocument) {
                bindToggleSidePanel();
                statisticsOverlayController = new StatisticsOverlayController(bindings);
                statisticsOverlayController.bind();
            }

            const messageListener = (
                request: any,
                sender: Browser.runtime.MessageSender,
                sendResponse: (response?: any) => void
            ) => {
                if (!isParentDocument) {
                    // Inside iframe - only root window is allowed to handle messages here
                    return;
                }

                if (request.sender === 'asbplayer-background-clipboard') {
                    if (request.message.command === 'clipboard-write-background') {
                        const { data } = request.message;
                        if (!isClipboardText(data)) {
                            asbError('video/clipboard', 'Rejected invalid clipboard payload');
                            sendResponse(false);
                            return false;
                        }
                        void clipboardWrite(data).then(
                            () => sendResponse(true),
                            (error) => {
                                asbTrace('video/clipboard', 'Could not write clipboard data in the video tab', error);
                                sendResponse(false);
                            }
                        );
                        return true;
                    }

                    if (request.message.command === 'clipboard-write-foreground') {
                        // The Anki about:blank iframe shares the host site's origin, so host scripts could spoof its
                        // bridge messages. Reject unfocused or non-user-activated writes to prevent silent hijacking.
                        if (!document.hasFocus() || !navigator.userActivation.isActive) return;

                        const { data } = request.message as ClipboardWriteForegroundMessage;
                        void Promise.resolve()
                            .then(() => clipboardWrite(decodeClipboardPng(data)))
                            .catch((error) => asbError('video/clipboard', error));
                    }
                    return;
                }

                if (request.sender !== 'asbplayer-extension-to-video') {
                    return;
                }

                switch (request.message.command) {
                    case 'crop-and-resize': {
                        const cropAndResizeMessage = request.message as CropAndResizeMessage;
                        let rect = cropAndResizeMessage.rect;

                        if (cropAndResizeMessage.frameId !== undefined) {
                            const iframe = frameInfoListener?.iframesById?.[cropAndResizeMessage.frameId];

                            if (iframe !== undefined) {
                                const iframeRect = iframe.getBoundingClientRect();
                                rect = {
                                    left: rect.left + iframeRect.left,
                                    top: rect.top + iframeRect.top,
                                    width: rect.width,
                                    height: rect.height,
                                };
                            }
                        }

                        void cropAndResize(
                            cropAndResizeMessage.maxWidth,
                            cropAndResizeMessage.maxHeight,
                            rect,
                            cropAndResizeMessage.dataUrl,
                            cropAndResizeMessage.trimBlackBars
                        ).then(
                            (dataUrl) => sendResponse({ dataUrl }),
                            (error) => sendResponse(errorReply(error))
                        );
                        return true;
                    }
                    case 'resolve-capture-area': {
                        const { rect, frameId } = request.message as ResolveCaptureAreaMessage;
                        sendResponse(captureArea(rect, frameId, frameInfoListener?.iframesById));
                        return true;
                    }
                    case 'show-anki-ui':
                        if (request.src === undefined) {
                            // Message intended for the tab, and not a specific video binding
                            void ankiUiController.show(request.message);
                        }
                        break;
                    case 'settings-updated':
                        bindToggleSidePanel();
                        void ankiUiController.updateSettings();
                        break;
                    default:
                    // ignore
                }
            };

            browser.runtime.onMessage.addListener(messageListener);

            window.addEventListener('beforeunload', () => {
                disposed = true;
                for (const b of bindings) {
                    b.unbind();
                }

                bindings.length = 0;

                clearInterval(videoInterval);

                if (shadowRootInterval !== undefined) {
                    clearInterval(shadowRootInterval);
                }

                videoSelectController.unbind();
                frameInfoListener?.unbind();
                frameInfoBroadcaster?.unbind();
                unbindToggleSidePanel?.();
                statisticsOverlayController?.unbind();
                ankiUiController.unbind();
                viewportNotificationStack.dispose();
                browser.runtime.onMessage.removeListener(messageListener);
            });
        };

        let bindingStarted = false;
        const bindOnceDocumentComplete = () => {
            if (bindingStarted || document.readyState !== 'complete') return;
            bindingStarted = true;
            document.removeEventListener('readystatechange', bindOnceDocumentComplete);
            void bind().catch((error) => asbError('video', error));
        };
        bindOnceDocumentComplete();
        if (!bindingStarted) document.addEventListener('readystatechange', bindOnceDocumentComplete);
    },
});
