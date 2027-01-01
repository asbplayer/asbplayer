import { CachingElementOverlay, OffsetAnchor } from '@project/extension/src/services/element-overlay';
import { frameColorScheme, frameColorSchemeClass } from '@project/extension/src/services/frame-color-scheme';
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
    private static readonly _mobileOverlaySelector = '.asbplayer-mobile-video-overlay-container-top';
    private static readonly _overlayGap = 8;
    private static readonly _overlayHeight = 68;

    private readonly _bindings: Binding[];
    private _messageListener?: (
        message: any,
        sender: Browser.runtime.MessageSender,
        sendResponse: (response?: any) => void
    ) => void;
    private _overlay?: CachingElementOverlay;
    private _overlayMeasured = false;
    private _oneUncollectedDialogFrame?: UiFrame;
    private _mediaId?: string;
    private _contentWidth = 100;
    private _contentWidthUnit: SubtitlesWidthUnit = '%';
    private _state: State = 'closed';
    private _lastClosedMediaId?: string;
    private _xOffset = 0;
    private _yOffset = 0;
    private _mobileOverlayOffset = 0;
    private _mobileOverlayManuallyMoved = false;
    private _mobileOverlayObserver?: MutationObserver;
    private _mobileOverlayResizeObserver?: ResizeObserver;
    private _observedMobileOverlays = new Set<HTMLElement>();
    private _mobileOverlayLayoutListener = () => this._updateMobileOverlayOffset();

    constructor(bindings: Binding[]) {
        this._bindings = bindings;
    }

    unbind() {
        if (this._messageListener !== undefined) {
            browser.runtime.onMessage.removeListener(this._messageListener);
            this._messageListener = undefined;
        }
        this._disposeOverlay();
        this._detachLayoutObservers();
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
                const moveMessage = command.message as MoveStatisticsOverlayMessage;
                if (this._mobileOverlayOffset !== 0) {
                    // Preserve the position the user is dragging from when the automatic offset is removed.
                    this._yOffset += this._mobileOverlayOffset;
                    this._mobileOverlayOffset = 0;
                }
                if (this._visibleMobileOverlayBounds().length > 0) {
                    this._mobileOverlayManuallyMoved = true;
                }
                this._xOffset += moveMessage.deltaX;
                this._yOffset = Math.max(0, this._yOffset + moveMessage.deltaY);
                this._applyLayout();
                break;
            }
            case 'close-statistics-overlay': {
                const closeMessage = command.message as CloseStatisticsOverlayMessage;
                this._close(closeMessage.mediaId);
                break;
            }
            case 'resize-statistics-overlay': {
                if (!this._overlay) break;
                const resizeMessage = command.message as ResizeStatisticsOverlayMessage;
                this._overlayMeasured = true;
                this._contentWidth = resizeMessage.width + 50;
                this._contentWidthUnit = 'px';
                this._applyLayout();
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
            } else if (this._state === 'closed') {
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
        if (shouldAutoOpen) this._ensureOverlay();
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
        this._ensureOverlay();
        this._attachLayoutObservers();
        this._resetPosition();
        this._updateMobileOverlayOffset();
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
        this._mobileOverlayOffset = 0;
        this._mobileOverlayManuallyMoved = false;
        this._lastClosedMediaId = mediaId;
        this._disposeOverlay();
        this._detachLayoutObservers();
    }

    private _attachLayoutObservers() {
        if (this._mobileOverlayObserver) return;
        this._mobileOverlayObserver = new MutationObserver(() => this._updateMobileOverlayOffset());
        this._mobileOverlayObserver.observe(document.body, { childList: true, subtree: true });
        if (typeof ResizeObserver !== 'undefined') {
            this._mobileOverlayResizeObserver = new ResizeObserver(() => this._updateMobileOverlayOffset());
        }
        window.addEventListener('resize', this._mobileOverlayLayoutListener);
        window.addEventListener('scroll', this._mobileOverlayLayoutListener);
    }

    private _detachLayoutObservers() {
        this._mobileOverlayObserver?.disconnect();
        this._mobileOverlayObserver = undefined;
        this._mobileOverlayResizeObserver?.disconnect();
        this._mobileOverlayResizeObserver = undefined;
        this._observedMobileOverlays.clear();
        window.removeEventListener('resize', this._mobileOverlayLayoutListener);
        window.removeEventListener('scroll', this._mobileOverlayLayoutListener);
    }

    private _disposeOverlay() {
        this._overlay?.dispose();
        this._overlay = undefined;
        this._overlayMeasured = false;
    }

    private _resetPosition() {
        this._xOffset = 0;
        this._yOffset = 0;
        this._mobileOverlayOffset = 0;
        this._mobileOverlayManuallyMoved = false;
        this._applyLayout();
    }

    private _visibleMobileOverlayBounds() {
        return Array.from(document.querySelectorAll<HTMLElement>(StatisticsOverlayController._mobileOverlaySelector))
            .map((container) => ({ container, bounds: container.getBoundingClientRect() }))
            .filter(({ bounds }) => bounds.width > 0 && bounds.height > 0);
    }

    private _updateMobileOverlayOffset() {
        if (this._state !== 'open') {
            return;
        }

        const mobileOverlays = this._visibleMobileOverlayBounds();

        for (const container of this._observedMobileOverlays) {
            if (!mobileOverlays.some(({ container: current }) => current === container)) {
                this._mobileOverlayResizeObserver?.unobserve(container);
            }
        }
        for (const { container } of mobileOverlays) {
            if (!this._observedMobileOverlays.has(container)) {
                this._mobileOverlayResizeObserver?.observe(container);
            }
        }
        this._observedMobileOverlays = new Set(mobileOverlays.map(({ container }) => container));

        if (mobileOverlays.length === 0) {
            this._mobileOverlayManuallyMoved = false;
            this._setMobileOverlayOffset(0);
            return;
        }

        if (this._mobileOverlayManuallyMoved) {
            return;
        }

        const baseTop = 8 + this._yOffset;
        const overlayHeight = this._overlay?.containerElement?.getBoundingClientRect().height ?? 0;
        const height = overlayHeight || StatisticsOverlayController._overlayHeight;
        let requiredOffset = 0;

        for (const { bounds } of mobileOverlays) {
            if (bounds.top < baseTop + height && bounds.bottom > baseTop) {
                requiredOffset = Math.max(
                    requiredOffset,
                    (bounds.bottom + StatisticsOverlayController._overlayGap - baseTop) / 1.5
                );
            }
        }

        this._setMobileOverlayOffset(requiredOffset);
    }

    private _setMobileOverlayOffset(offset: number) {
        if (this._mobileOverlayOffset === offset) {
            return;
        }

        this._mobileOverlayOffset = offset;
        this._applyLayout();
    }

    private _applyLayout() {
        const overlay = this._overlay;
        if (overlay === undefined) {
            return;
        }

        overlay.contentPositionOffset = 8 + this._yOffset + this._mobileOverlayOffset;
        overlay.contentCrossAxisOffset = this._xOffset;
        overlay.contentWidth = this._contentWidth;
        overlay.contentWidthUnit = this._contentWidthUnit;
        overlay.refresh();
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
            contentPositionOffset: 8 + this._yOffset + this._mobileOverlayOffset,
            contentCrossAxisOffset: this._xOffset,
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
