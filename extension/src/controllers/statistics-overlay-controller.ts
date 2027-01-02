import { CachingElementOverlay, OffsetAnchor } from '@project/extension/src/services/element-overlay';
import { frameColorScheme, frameColorSchemeClass } from '@project/extension/src/services/frame-color-scheme';
import { OverlayLayoutBinding } from '@project/extension/src/services/overlay-layout-binding';
import { OVERLAY_PRIORITY } from '@project/extension/src/services/overlay-layout-coordinator';
import type { OverlayPlacement } from '@project/extension/src/services/overlay-layout-coordinator';
import type UiFrame from '@project/extension/src/services/ui-frame';
import { uiFrameForSrc } from '@project/extension/src/services/ui-frame';
import type { OpenStatisticsOverlayOneUncollectedDialogMessage } from '@project/extension/src/ui/components/StatisticsOverlayUi';
import type { UiState } from '@project/extension/src/ui/components/StatisticsOverlayOneUncollectedUi';
import type {
    CloseStatisticsOverlayMessage,
    Command,
    DictionaryStatisticsMessage,
    ElementExistsStatisticsOverlayMessage,
    Message,
    MoveStatisticsOverlayMessage,
    OpenStatisticsOverlayMessage,
    ResizeStatisticsOverlayMessage,
    StatisticsOverlayToTabCommand,
} from '@project/common';
import type Binding from '@/services/binding';
import type { SubtitlesWidthUnit } from '@project/common/settings';
import { asbError } from '@project/common/log';

type State = 'open' | 'closed';

export class StatisticsOverlayController {
    private static readonly _overlayHeight = 68;

    private readonly _bindings: Binding[];
    private _messageListener?: (
        message: any,
        sender: Browser.runtime.MessageSender,
        sendResponse: (response?: any) => void
    ) => void;
    private _overlay?: CachingElementOverlay;
    private _layoutBinding?: OverlayLayoutBinding;
    private _overlayMeasured = false;
    private _oneUncollectedDialogFrame?: UiFrame;
    private _mediaId?: string;
    private _pendingMediaId?: string;
    private _attachedBinding?: Binding;
    private readonly _manualPlacements = new WeakMap<Binding, OverlayPlacement>();
    private _contentWidth = 100;
    private _contentWidthUnit: SubtitlesWidthUnit = '%';
    private _state: State = 'closed';
    private _lastClosedMediaId?: string;

    constructor(bindings: Binding[]) {
        this._bindings = bindings;
    }

    unbind() {
        if (this._messageListener !== undefined) {
            browser.runtime.onMessage.removeListener(this._messageListener);
            this._messageListener = undefined;
        }
        this._disposeOverlay();
        this._oneUncollectedDialogFrame?.unbind();
        this._oneUncollectedDialogFrame = undefined;
    }

    bind() {
        this._messageListener = (
            message: any,
            sender: Browser.runtime.MessageSender,
            sendResponse: (response?: any) => void
        ) => {
            if (message.sender === 'asbplayer-statistics-overlay-to-tab') {
                this._handleMessageFromOverlay(message, sendResponse);
            } else {
                this._handleMessage(message);
            }
        };
        browser.runtime.onMessage.addListener(this._messageListener);
    }

    private _handleMessageFromOverlay(message: any, sendResponse: (message?: any) => void) {
        const command = message as StatisticsOverlayToTabCommand<Message>;

        switch (command.message.command) {
            case 'open-statistics-overlay-one-uncollected-dialog': {
                const openDialogMessage = command.message as OpenStatisticsOverlayOneUncollectedDialogMessage;
                const { entries, totalSentences, mediaId } = openDialogMessage;
                void this._getOneUncollectedDialogFrame()
                    .then(async (frame) => {
                        const state: UiState = {
                            open: true,
                            mediaId,
                            entries,
                            totalSentences,
                        };
                        const client = await frame.client();
                        client.updateState(state);
                        frame.show();
                    })
                    .catch((error) => asbError('statistics/overlay', 'Failed to open statistics details:', error));
                break;
            }
            case 'open-statistics-overlay': {
                const openMessage = command.message as OpenStatisticsOverlayMessage;
                this._handleOpen(openMessage);
                break;
            }
            case 'move-statistics-overlay': {
                const layout = this._layoutBinding;
                if (!layout) break;
                const moveMessage = command.message as MoveStatisticsOverlayMessage;
                const placement = layout.placement;
                const nextPlacement: OverlayPlacement = {
                    edge: placement.edge,
                    offset: Math.max(8, placement.offset + moveMessage.deltaY),
                    crossAxisOffset: placement.crossAxisOffset + moveMessage.deltaX,
                };
                if (this._attachedBinding !== undefined) {
                    this._manualPlacements.set(this._attachedBinding, nextPlacement);
                }
                layout.setManual(nextPlacement);
                break;
            }
            case 'close-statistics-overlay': {
                const closeMessage = command.message as CloseStatisticsOverlayMessage;
                this._close(closeMessage.mediaId);
                break;
            }
            case 'resize-statistics-overlay': {
                if (!this._overlay || !this._layoutBinding) break;
                const resizeMessage = command.message as ResizeStatisticsOverlayMessage;
                this._overlayMeasured = true;
                this._contentWidth = resizeMessage.width + 50;
                this._contentWidthUnit = 'px';
                this._overlay.contentWidth = this._contentWidth;
                this._overlay.contentWidthUnit = this._contentWidthUnit;
                this._overlay.refresh();
                this._layoutBinding.reportSize({
                    width: Math.min(window.innerWidth, this._contentWidth),
                    height: StatisticsOverlayController._overlayHeight,
                });
                break;
            }
            case 'element-exists': {
                const elementExistsMessage = command.message as ElementExistsStatisticsOverlayMessage;
                const exists =
                    this._bindings.find((b) => b.registeredVideoSrc === elementExistsMessage.mediaId) !== undefined;
                sendResponse?.(exists);
                break;
            }
        }
    }

    private _handleMessage(message: any) {
        const command = message as Command<Message>;
        if (command.sender !== 'asbplayer-extension-to-video') {
            return;
        }

        if (command.message.command === 'open-statistics-overlay') {
            const openMessage = (command as Command<OpenStatisticsOverlayMessage>).message;
            this._handleOpen(openMessage);
        } else if (command.message.command === 'dictionary-statistics') {
            const statsMessage = (command as Command<DictionaryStatisticsMessage>).message;
            this._handleDictionaryStatistics(statsMessage);
        }
    }

    private _handleDictionaryStatistics(message: DictionaryStatisticsMessage) {
        if (!message.snapshot) {
            if (this._state !== 'closed' && (this._mediaId === undefined || this._mediaId === message.mediaId)) {
                this._close(message.mediaId);
            } else if (
                this._state === 'closed' &&
                (this._pendingMediaId === undefined || this._pendingMediaId === message.mediaId)
            ) {
                this._disposeOverlay();
            }
            return;
        }

        if (this._overlay || this._lastClosedMediaId === message.mediaId) return;
        if (!this._bindings.some((b) => b.registeredVideoSrc === message.mediaId)) return;

        const { snapshots, settings } = message.snapshot;
        const shouldAutoOpen = snapshots.some(
            (trackSnapshot) =>
                Object.keys(trackSnapshot.stats.sentences).length > 0 &&
                settings.dictionaryTracks[trackSnapshot.track]?.dictionaryAutoGenerateStatistics === true
        );
        if (shouldAutoOpen) {
            this._pendingMediaId = message.mediaId;
            this._ensureOverlay();
        }
    }

    private _handleOpen(message: OpenStatisticsOverlayMessage) {
        if (message.force && this._state !== 'closed' && this._mediaId === message.mediaId) {
            this._close(message.mediaId);
            return;
        }

        if (this._state !== 'closed' && this._mediaId === message.mediaId) {
            return;
        }

        if (!message.force && this._state === 'closed' && this._lastClosedMediaId === message.mediaId) {
            return;
        }

        this._state = 'open';
        this._mediaId = message.mediaId;
        this._pendingMediaId = undefined;
        this._ensureOverlay();

        const attachedBinding = this._bindings.find((b) => b.registeredVideoSrc === message.mediaId);
        this._attachedBinding = attachedBinding;
        const layout = this._layoutBinding!;
        // Detach first so restoring/clearing placement cannot touch the previous binding's coordinator.
        layout.setCoordinator(undefined);
        const savedPlacement = attachedBinding === undefined ? undefined : this._manualPlacements.get(attachedBinding);
        if (savedPlacement !== undefined) layout.setManual(savedPlacement);
        else layout.clearManual();
        layout.setCoordinator(attachedBinding?.overlayLayoutCoordinator);
        layout.reportVisible(true);
    }

    private _close(mediaId: string) {
        if (this._state === 'closed') {
            this._disposeOverlay();
            return;
        }

        this._state = 'closed';
        this._mediaId = undefined;
        this._contentWidth = 100;
        this._contentWidthUnit = '%';
        this._lastClosedMediaId = mediaId;
        this._disposeOverlay();
    }

    private _disposeOverlay() {
        this._layoutBinding?.dispose();
        this._layoutBinding = undefined;
        this._overlay?.dispose();
        this._overlay = undefined;
        this._overlayMeasured = false;
        this._attachedBinding = undefined;
        this._pendingMediaId = undefined;
    }

    private _ensureOverlay() {
        if (this._overlay !== undefined) {
            return;
        }
        this._overlay = new CachingElementOverlay({
            targetElement: document.body,
            nonFullscreenContainerClassName: 'asbplayer-statistics-overlay-container',
            nonFullscreenContentClassName: 'asbplayer-statistics-overlay-content',
            fullscreenContainerClassName: 'asbplayer-statistics-overlay-container',
            fullscreenContentClassName: 'asbplayer-statistics-overlay-content',
            anchorMode: 'viewport',
            offsetAnchor: OffsetAnchor.top,
            contentPositionOffset: 8,
            contentWidth: this._contentWidth,
            contentWidthUnit: this._contentWidthUnit,
            onMouseOut: () => {},
            onMouseOver: () => {},
            onContainerStyles: (container) => {
                container.style.setProperty(
                    'visibility',
                    this._state !== 'closed' && this._overlayMeasured ? 'visible' : 'hidden',
                    'important'
                );
            },
        });
        this._layoutBinding = new OverlayLayoutBinding(this._overlay, {
            priority: OVERLAY_PRIORITY.statistics,
            onCoordinatorDisposed: () => {
                this._attachedBinding = undefined;
            },
        });
        const colorScheme = frameColorScheme();
        const colorSchemeClass = frameColorSchemeClass();
        this._overlay.setHtml([
            {
                key: 'ui',
                html: () => {
                    return `<iframe class="${colorSchemeClass} asbplayer-statistics-overlay-frame " allowtransparency="true" style="color-scheme: ${colorScheme}" src="${browser.runtime.getURL(
                        '/statistics-overlay-ui.html'
                    )}?colorScheme=${encodeURIComponent(colorScheme)}"/>`;
                },
            },
        ]);
    }

    private async _getOneUncollectedDialogFrame() {
        if (this._oneUncollectedDialogFrame !== undefined) {
            return this._oneUncollectedDialogFrame;
        }
        this._oneUncollectedDialogFrame = uiFrameForSrc(
            browser.runtime.getURL('/statistics-overlay-one-uncollected-ui.html')
        );
        await this._oneUncollectedDialogFrame.bind();
        const client = await this._oneUncollectedDialogFrame.client();
        client.onMessage((message) => {
            switch (message.command) {
                case 'close':
                    this._oneUncollectedDialogFrame?.hide();
                    break;
            }
        });
        this._oneUncollectedDialogFrame.hide();
        return this._oneUncollectedDialogFrame;
    }
}
