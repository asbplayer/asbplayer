import type {
    MobileOverlayToVideoCommand,
    MobileOverlayModel,
    UpdateMobileOverlayModelMessage,
    VideoToExtensionCommand,
    PlayModeMessage,
    ResizeMobileOverlayMessage,
} from '@project/common';
import type Binding from '@project/extension/src/services/binding';
import { CachingElementOverlay, OffsetAnchor } from '@project/extension/src/services/element-overlay';
import { asbError } from '@project/common/log';
import { adjacentSubtitle } from '@project/common/util';
import { frameColorScheme, frameColorSchemeClass } from '@project/extension/src/services/frame-color-scheme';
import { v4 as uuidv4 } from 'uuid';
import { PlayMode } from '@project/common';
import { OverlayLayoutBinding } from '@project/extension/src/services/overlay-layout-binding';
import { OVERLAY_PRIORITY } from '@project/extension/src/services/overlay-layout-coordinator';
import { send, errorReply } from '@project/extension/src/services/messaging';

const smallScreenVideoHeightThreshold = 300;
const restingFrameHeight = 48;

interface FrameParams {
    width: number;
    height: number;
    anchor: 'bottom' | 'top';
    src: string;
    tooltips: boolean;
}

export class MobileVideoOverlayController {
    private readonly _context: Binding;
    private _overlay: CachingElementOverlay;
    private _layoutBinding: OverlayLayoutBinding;
    private _layoutBindingDisposed = false;
    private _expanded = false;
    private _pauseListener?: () => void;
    private _playListener?: () => void;
    private _seekedListener?: () => void;
    private _videoResizeObserver?: ResizeObserver;
    private _forceHiding: boolean = false;
    private _showing: boolean = false;
    private _uiInitialized: boolean = false;
    private _messageListener?: (
        message: any,
        sender: Browser.runtime.MessageSender,
        sendResponse: (response?: any) => void
    ) => void;
    private _bound = false;
    private _frameParams?: FrameParams;
    private _enabled = false;
    private _configuredOffsetAnchor: OffsetAnchor;
    private _playModeSelectorOpen = false;
    private _overlayInstanceId = uuidv4();
    private _playModes = new Set<PlayMode>([PlayMode.normal]);

    constructor(context: Binding, offsetAnchor: OffsetAnchor) {
        this._context = context;
        this._configuredOffsetAnchor = offsetAnchor;
        this._overlay = this._createOverlay(offsetAnchor);
        this._layoutBinding = this._createLayout();
    }

    private _createLayout() {
        return new OverlayLayoutBinding(this._overlay, {
            priority: OVERLAY_PRIORITY.mobile,
            coordinator: this._context.overlayLayoutCoordinator,
        });
    }

    private static _containerClassName(offsetAnchor: OffsetAnchor) {
        return offsetAnchor === OffsetAnchor.top
            ? 'asbplayer-mobile-video-overlay-container-top'
            : 'asbplayer-mobile-video-overlay-container-bottom';
    }

    private _createOverlay(offsetAnchor: OffsetAnchor) {
        const containerClassName = MobileVideoOverlayController._containerClassName(offsetAnchor);
        return new CachingElementOverlay({
            targetElement: this._context.video,
            nonFullscreenContainerClassName: containerClassName,
            fullscreenContainerClassName: containerClassName,
            nonFullscreenContentClassName: 'asbplayer-mobile-video-overlay',
            fullscreenContentClassName: 'asbplayer-mobile-video-overlay',
            offsetAnchor,
            contentPositionOffset: 8,
            contentWidth: -1,
            onMouseOver: () => {},
            onMouseOut: () => {},
            onContainerStyles: (container) => {
                if (this._expanded) container.style.setProperty('z-index', '2147483647', 'important');
                else container.style.removeProperty('z-index');
            },
        });
    }

    private _clampOverlaySize(width: number, height: number) {
        const videoRect = this._context.video.getBoundingClientRect();
        const baselineWidth = Math.min(window.innerWidth, 410);
        const baselineHeight = restingFrameHeight;
        const maxWidth = Math.max(
            baselineWidth,
            Math.min(window.innerWidth, videoRect.width > 0 ? videoRect.width : baselineWidth)
        );
        const maxHeight = Math.max(
            baselineHeight,
            Math.min(window.innerHeight, videoRect.height > 0 ? videoRect.height : baselineHeight)
        );
        const requestedWidth = Number.isFinite(width) ? Math.ceil(width) : baselineWidth;
        const requestedHeight = Number.isFinite(height) ? Math.ceil(height) : baselineHeight;
        return {
            width: Math.max(baselineWidth, Math.min(requestedWidth, maxWidth)),
            height: Math.max(baselineHeight, Math.min(requestedHeight, maxHeight)),
            baselineWidth,
            baselineHeight,
        };
    }

    private _applyExpandedSize(
        size: { width: number; height: number; baselineWidth: number; baselineHeight: number },
        transient: boolean
    ) {
        const iframe = this._overlay.containerElement?.querySelector<HTMLIFrameElement>('iframe');
        if (iframe) {
            iframe.style.width = `${size.width}px`;
            iframe.style.height = `${size.height}px`;
        }
        const expanded = size.width > size.baselineWidth || size.height > size.baselineHeight;
        this._expanded = expanded;
        this._overlay.refresh();
        if (transient) {
            this._playModeSelectorOpen = true;
            this._layoutBinding.reportTransientSize({ width: size.width, height: size.height });
        }
    }

    private _collapseExpandedPresentation() {
        const frameParams = this._frameParams;
        if (frameParams !== undefined) {
            const iframe = this._overlay.containerElement?.querySelector<HTMLIFrameElement>('iframe');
            if (iframe) {
                iframe.style.width = `${frameParams.width}px`;
                iframe.style.height = `${frameParams.height}px`;
            }
        }
        this._playModeSelectorOpen = false;
        this._expanded = false;
        this._layoutBinding.reportTransientSize(undefined);
        if (this._overlay.containerElement !== undefined) this._overlay.refresh();
    }

    set offsetAnchor(value: OffsetAnchor) {
        this._configuredOffsetAnchor = value;
        this._setOverlayOffsetAnchor(value);
    }

    private _setOverlayAnchor(value: OffsetAnchor) {
        this._overlay.offsetAnchor = value;
        const containerClassName = MobileVideoOverlayController._containerClassName(value);
        this._overlay.nonFullscreenContainerClassName = containerClassName;
        this._overlay.fullscreenContainerClassName = containerClassName;
    }

    private _setOverlayOffsetAnchor(value: OffsetAnchor) {
        if (this._overlay.offsetAnchor === value) {
            return false;
        }

        this._expanded = false;
        this._playModeSelectorOpen = false;
        this._layoutBinding.reportTransientSize(undefined);
        this._overlay.dispose();
        this._setOverlayAnchor(value);
        this._frameParams = undefined;
        this._overlayInstanceId = uuidv4();
        this._layoutBinding.reportAnchorChanged();

        if (this._showing) {
            this._doShow();
        }

        return true;
    }

    set enabled(value: boolean) {
        this._enabled = value;
        if (value) {
            this.bind();
        } else {
            this.unbind();
        }
    }

    set forceHide(forceHide: boolean) {
        if (!this._bound) return;

        if (forceHide) {
            if (this._showing) this._doHide();
            this._forceHiding = true;
        } else if (this._forceHiding) {
            this._forceHiding = false;
            this._show();
        }
    }

    bind() {
        if (this._bound) {
            return;
        }
        if (this._layoutBindingDisposed) {
            this._layoutBinding = this._createLayout();
            this._layoutBindingDisposed = false;
        }

        this._pauseListener = () => {
            if (this._enabled) {
                this._show();
                void this.updateModel();
            }
        };
        this._playListener = () => {
            this._hide();
        };
        this._seekedListener = () => {
            void this.updateModel();
        };

        this._context.video.addEventListener('pause', this._pauseListener);
        this._context.video.addEventListener('play', this._playListener);
        this._context.video.addEventListener('seeked', this._seekedListener);
        this._messageListener = (
            message: any,
            sender: Browser.runtime.MessageSender,
            sendResponse: (response?: any) => void
        ) => {
            if (
                message.sender !== 'asbplayer-mobile-overlay-to-video' ||
                message.src !== this._context.registeredVideoSrc
            ) {
                return;
            }

            if (message.message.command === 'resize-mobile-overlay') {
                if (this._overlayInstanceId !== message.message.overlayInstanceId) {
                    sendResponse?.(errorReply('Mobile overlay instance is stale'));
                    return true;
                }
                if (!this._showing) {
                    sendResponse?.(errorReply('Mobile overlay is not showing'));
                    return true;
                }
                const resize = message.message as ResizeMobileOverlayMessage;
                const transient = resize.transient === true;
                if (!transient && this._playModeSelectorOpen) {
                    sendResponse?.(errorReply('Mobile overlay is expanded for the playback mode selector'));
                    return true;
                }
                const size = this._clampOverlaySize(resize.width, resize.height);
                this._applyExpandedSize(size, transient);
                sendResponse?.();
                return true;
            }

            if (message.message.command === 'request-mobile-overlay-model') {
                if (this._overlayInstanceId !== message.message.overlayInstanceId) {
                    return;
                }
                if (this._expanded || this._playModeSelectorOpen) {
                    this._playModeSelectorOpen = false;
                    this._collapseExpandedPresentation();
                }
                this._model().then(sendResponse, (error) => {
                    asbError('mobile-overlay', 'Failed to load the overlay model:', error);
                    sendResponse(errorReply(error));
                });
                this._uiInitialized = true;
                return true;
            }

            if (message.message.command === 'playMode') {
                const command = message as MobileOverlayToVideoCommand<PlayModeMessage>;
                if (this._showing) {
                    this._playModeSelectorOpen = true;
                }
                this._context.togglePlayMode(command.message.playMode);
            } else if (message.message.command === 'playback-mode-selector-opened') {
                if (this._overlayInstanceId !== message.message.overlayInstanceId) {
                    return;
                }
                if (this._showing) {
                    this._playModeSelectorOpen = true;
                }
            } else if (message.message.command === 'hidden') {
                this._doHide();
            } else if (message.message.command === 'playback-mode-selector-closed') {
                if (this._overlayInstanceId !== message.message.overlayInstanceId) {
                    return;
                }
                this._playModeSelectorClosed();
            }
        };
        browser.runtime.onMessage.addListener(this._messageListener);
        if (typeof ResizeObserver !== 'undefined') {
            this._videoResizeObserver = new ResizeObserver(() => this._layoutBinding.reportAnchorChanged());
            this._videoResizeObserver.observe(this._context.video);
        }
        this._bound = true;

        if (this._context.video.paused && this._enabled) {
            this._show();
        }
    }

    async updateModel() {
        if (!this._bound || !this._uiInitialized) {
            return;
        }

        const model = await this._model();
        const command: VideoToExtensionCommand<UpdateMobileOverlayModelMessage> = {
            sender: 'asbplayer-video',
            message: {
                command: 'update-mobile-overlay-model',
                model,
            },
            src: this._context.registeredVideoSrc,
        };
        send(command);
    }

    setPlaybackModes(modes: ReadonlySet<PlayMode>): void {
        this._playModes = new Set(modes);
    }

    private async _model() {
        const subtitles = this._context.subtitleController.subtitles;
        const subtitleDisplaying =
            subtitles.length > 0 && this._context.subtitleController.currentSubtitle()[0] !== null;
        const timestamp = this._context.currentTimeMs;
        const { language, clickToMineDefaultAction, themeType, streamingDisplaySubtitles, seekableTracks } =
            await this._context.settings.get([
                'language',
                'clickToMineDefaultAction',
                'themeType',
                'streamingDisplaySubtitles',
                'seekableTracks',
            ]);
        const model: MobileOverlayModel = {
            offset: subtitles.length === 0 ? 0 : subtitles[0].start - subtitles[0].originalStart,
            playbackRate: this._context.video.playbackRate,
            emptySubtitleTrack: subtitles.length === 0,
            recordingEnabled: this._context.recordMedia,
            recording: this._context.recordingMedia,
            previousSubtitleTimestamp:
                adjacentSubtitle(false, timestamp, subtitles, seekableTracks)?.originalStart ?? undefined,
            nextSubtitleTimestamp:
                adjacentSubtitle(true, timestamp, subtitles, seekableTracks)?.originalStart ?? undefined,
            currentTimestamp: timestamp,
            language,
            postMineAction: clickToMineDefaultAction,
            subtitleDisplaying,
            subtitlesAreVisible: streamingDisplaySubtitles,
            playModes: Array.from(this._playModes),
            overlayInstanceId: this._overlayInstanceId,
            themeType,
        };
        return model;
    }

    show() {
        if (!this._bound) {
            return;
        }

        this._show();
    }

    private _playModeSelectorClosed() {
        this._playModeSelectorOpen = false;
        this._collapseExpandedPresentation();

        if (!this._enabled) {
            this.unbind();
            return;
        }

        if (!this._context.video.paused) this._doHide();
        const anchorChanged = this._setOverlayOffsetAnchor(this._configuredOffsetAnchor);
        if (this._showing && !anchorChanged) this._doShow();
        void this.updateModel();
    }

    disposeOverlay() {
        this._expanded = false;
        this._playModeSelectorOpen = false;
        this._layoutBinding.reportTransientSize(undefined);
        this._layoutBinding.reportVisible(false);
        this._overlay.dispose();
        this._frameParams = undefined;
        this._overlayInstanceId = uuidv4();
        this._showing = false;
        this._uiInitialized = false;
    }

    private _show() {
        if (!this._context.synced || this._forceHiding || !this._enabled) {
            return;
        }

        this._doShow();
    }

    private _doShow() {
        const frameParams = this._getFrameParams();
        const { width, height, anchor, src, tooltips } = frameParams;

        if (this._frameParams !== undefined && this._differentFrameParams(frameParams, this._frameParams)) {
            this._overlay.uncacheHtml();
            this._overlayInstanceId = uuidv4();
        }

        this._playModeSelectorOpen = false;
        this._expanded = false;
        this._layoutBinding.reportTransientSize(undefined);
        const colorScheme = frameColorScheme();
        const colorSchemeClass = frameColorSchemeClass();
        this._overlay.setHtml([
            {
                key: 'ui',
                html: () =>
                    `<iframe class="${colorSchemeClass}" allowtransparency="true" style="border: 0; color-scheme: ${colorScheme}; width: ${width}px; height: ${height}px" src="${browser.runtime.getURL(
                        '/mobile-video-overlay-ui.html'
                    )}?src=${src}&anchor=${anchor}&tooltips=${tooltips}&colorScheme=${encodeURIComponent(
                        colorScheme
                    )}&overlayId=${encodeURIComponent(this._overlayInstanceId)}"/>`,
            },
        ]);
        const iframe = this._overlay.containerElement?.querySelector<HTMLIFrameElement>('iframe');
        if (iframe) {
            iframe.style.width = `${width}px`;
            iframe.style.height = `${height}px`;
        }
        this._overlay.refresh();

        this._frameParams = frameParams;
        this._showing = true;
        this._layoutBinding.reportSize({ width, height });
        this._layoutBinding.reportVisible(true);
    }

    private _getFrameParams(): FrameParams {
        const anchor = this._overlay.offsetAnchor === OffsetAnchor.bottom ? 'bottom' : 'top';
        const videoRect = this._context.video.getBoundingClientRect();
        const height = restingFrameHeight;
        const tooltips = videoRect.height >= smallScreenVideoHeightThreshold;
        const width = Math.min(window.innerWidth, 410);
        const src = encodeURIComponent(this._context.registeredVideoSrc);

        return { width, height, anchor, src, tooltips };
    }

    private _differentFrameParams(a: FrameParams, b: FrameParams) {
        if (a.width !== b.width) {
            return true;
        }

        if (a.height !== b.height) {
            return true;
        }

        if (a.anchor !== b.anchor) {
            return true;
        }

        if (a.src !== b.src) {
            return true;
        }

        if (a.tooltips !== b.tooltips) {
            return true;
        }

        return false;
    }

    hide() {
        if (!this._bound) {
            return;
        }

        this._hide();
    }

    private _hide() {
        if (!this._context.synced || this._context.recordingMedia) {
            return;
        }

        this._doHide();
    }

    private _doHide() {
        this._playModeSelectorOpen = false;
        this._collapseExpandedPresentation();
        this._layoutBinding.reportVisible(false);
        this._overlay.hide();
        this._showing = false;
    }

    unbind() {
        this._playModeSelectorOpen = false;
        this._expanded = false;
        if (this._pauseListener) {
            this._context.video.removeEventListener('pause', this._pauseListener);
            this._pauseListener = undefined;
        }

        if (this._playListener) {
            this._context.video.removeEventListener('play', this._playListener);
            this._playListener = undefined;
        }

        if (this._seekedListener) {
            this._context.video.removeEventListener('seeked', this._seekedListener);
            this._seekedListener = undefined;
        }

        if (this._messageListener) {
            browser.runtime.onMessage.removeListener(this._messageListener);
            this._messageListener = undefined;
        }

        this._videoResizeObserver?.disconnect();
        this._videoResizeObserver = undefined;
        this._layoutBinding.reportTransientSize(undefined);
        this._layoutBinding.dispose();
        this._layoutBindingDisposed = true;
        this._overlay.dispose();
        this._setOverlayAnchor(this._configuredOffsetAnchor);
        this._frameParams = undefined;
        this._overlayInstanceId = uuidv4();
        this._showing = false;
        this._uiInitialized = false;
        this._bound = false;
    }
}
