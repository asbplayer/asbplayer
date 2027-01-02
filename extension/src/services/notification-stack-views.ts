import type {
    NotificationStackEntry,
    NotificationStackEvent,
    NotificationStackEventMessage,
    NotificationStackHostToExtensionCommand,
    NotificationStackModel,
    NotificationStackResizeMessage,
    UpdateNotificationStackModelMessage,
} from '@project/common';
import type { ElementOverlayParams } from '@project/extension/src/services/element-overlay';
import { CachingElementOverlay, OffsetAnchor } from '@project/extension/src/services/element-overlay';
import { frameColorScheme, frameColorSchemeClass } from '@project/extension/src/services/frame-color-scheme';
import { send } from '@project/extension/src/services/messaging';
import { OverlayLayoutBinding } from '@project/extension/src/services/overlay-layout-binding';
import { OVERLAY_PRIORITY } from '@project/extension/src/services/overlay-layout-coordinator';
import type { OverlayLayoutCoordinator } from '@project/extension/src/services/overlay-layout-coordinator';
import { NotificationStackController } from '@project/extension/src/services/notification-stack-controller';
import type {
    NotificationInput,
    NotificationStackControllerOptions,
    NotificationStackView,
} from '@project/extension/src/services/notification-stack-controller';
import { v4 as uuidv4 } from 'uuid';

type NotificationStackMessageListener = (
    request: any,
    sender: Browser.runtime.MessageSender,
    sendResponse: (response?: any) => void
) => boolean | undefined;

const NOTIFICATION_STACK_SENDER = 'asbplayer-notification-stack-to-video';
const NOTIFICATION_STACK_HOST_SENDER = 'asbplayer-notification-stack-host';
const NOTIFICATION_STACK_UI_URL = '/notification-stack-ui.html';

const notificationStackModel = (
    stackId: string,
    notifications: readonly NotificationStackEntry[],
    anchor: 'top' | 'bottom',
    maxWidth: number | undefined
): NotificationStackModel => ({
    stackId,
    notifications,
    anchor,
    maxWidth,
});

const publishNotificationStackModel = (model: NotificationStackModel): void => {
    const command: NotificationStackHostToExtensionCommand<UpdateNotificationStackModelMessage> = {
        sender: NOTIFICATION_STACK_HOST_SENDER,
        message: {
            command: 'update-notification-stack-model',
            model,
        },
    };
    send(command);
};

const notificationStackIframeUrl = (stackId: string, colorScheme: string): string => {
    return `${browser.runtime.getURL(NOTIFICATION_STACK_UI_URL)}?stackId=${encodeURIComponent(stackId)}&colorScheme=${encodeURIComponent(colorScheme)}`;
};

const clampDimension = (value: number, max: number, min: number): number => {
    if (!Number.isFinite(value)) return min;
    return Math.max(min, Math.min(Math.ceil(value), max));
};

const applyIframeSize = (
    iframe: HTMLIFrameElement,
    width: number,
    height: number,
    maxWidth: number | undefined
): { width: number; height: number } => {
    const resolvedMaxWidth = maxWidth ?? window.innerWidth;
    const clampedWidth = clampDimension(width, resolvedMaxWidth, 1);
    const clampedHeight = clampDimension(height, window.innerHeight, 0);
    iframe.style.width = `${clampedWidth}px`;
    iframe.style.height = `${clampedHeight}px`;
    iframe.style.opacity = '1';
    return { width: clampedWidth, height: clampedHeight };
};

const bindingNotificationOverlayParams = (video: HTMLMediaElement, anchor: OffsetAnchor): ElementOverlayParams => {
    const containerClassName =
        anchor === OffsetAnchor.top
            ? 'asbplayer-notification-container-top'
            : 'asbplayer-notification-container-bottom';
    return {
        targetElement: video,
        nonFullscreenContainerClassName: containerClassName,
        nonFullscreenContentClassName: 'asbplayer-notification',
        fullscreenContainerClassName: containerClassName,
        fullscreenContentClassName: 'asbplayer-notification',
        offsetAnchor: anchor,
        contentPositionOffset: 8,
        contentWidth: -1,
        onMouseOver: () => {},
        onMouseOut: () => {},
    };
};

interface NotificationStackChannelOptions {
    readonly getModel: (stackId: string) => NotificationStackModel;
    readonly onResize: (width: number, height: number) => void;
}

class NotificationStackChannel {
    private readonly id = uuidv4();
    private eventHandler?: (event: NotificationStackEvent) => void;
    private reconnectHandler?: () => void;
    private listener?: NotificationStackMessageListener;
    private uiInitialized = false;

    constructor(private readonly options: NotificationStackChannelOptions) {}

    get stackId(): string {
        return this.id;
    }

    setEventHandler(handler: (event: NotificationStackEvent) => void): void {
        this.eventHandler = handler;
    }

    setReconnectHandler(handler: () => void): void {
        this.reconnectHandler = handler;
    }

    ensureListener(): void {
        if (this.listener) return;
        this.listener = (request: any, _sender, sendResponse) => {
            if (request?.sender !== NOTIFICATION_STACK_SENDER) return;
            const message = request.message;
            if (message?.stackId !== this.id) return;

            if (message.command === 'request-notification-stack-model') {
                this.uiInitialized = true;
                this.reconnectHandler?.();
                sendResponse(this.options.getModel(this.id));
                return true;
            }

            if (message.command === 'notification-stack-event') {
                if (!this.uiInitialized) return false;
                this.eventHandler?.((message as NotificationStackEventMessage).event);
                return false;
            }

            if (message.command === 'notification-stack-resize') {
                if (!this.uiInitialized) return false;
                const resize = message as NotificationStackResizeMessage;
                this.options.onResize(resize.width, resize.height);
                return false;
            }

            return false;
        };
        browser.runtime.onMessage.addListener(this.listener);
    }

    publish(): void {
        if (!this.uiInitialized) return;
        publishNotificationStackModel(this.options.getModel(this.id));
    }

    resetUi(): void {
        this.uiInitialized = false;
    }

    dispose(): void {
        if (this.listener) {
            browser.runtime.onMessage.removeListener(this.listener);
            this.listener = undefined;
        }
        this.uiInitialized = false;
    }
}

export class BindingNotificationStackView implements NotificationStackView {
    private notifications: readonly NotificationStackEntry[] = [];
    private suppressed = false;
    private readonly channel: NotificationStackChannel;
    private readonly layoutBinding: OverlayLayoutBinding;
    private readonly videoResizeObserver?: ResizeObserver;

    constructor(
        private readonly overlay: CachingElementOverlay,
        private readonly video: HTMLMediaElement,
        coordinator?: OverlayLayoutCoordinator
    ) {
        this.layoutBinding = new OverlayLayoutBinding(overlay, {
            priority: OVERLAY_PRIORITY.notification,
            coordinator,
            ignoresFixedObstacles: true,
        });
        this.channel = new NotificationStackChannel({
            getModel: (stackId) => notificationStackModel(stackId, this.notifications, this.anchor(), this.maxWidth()),
            onResize: (width, height) => this.applyResize(width, height),
        });
        if (typeof ResizeObserver !== 'undefined') {
            this.videoResizeObserver = new ResizeObserver(() => this.layoutBinding.reportAnchorChanged());
            this.videoResizeObserver.observe(video);
        }
    }

    setEventHandler(handler: (event: NotificationStackEvent) => void): void {
        this.channel.setEventHandler(handler);
    }

    setReconnectHandler(handler: () => void): void {
        this.channel.setReconnectHandler(handler);
    }

    hide(): void {
        this.layoutBinding.reportVisible(false);
        this.layoutBinding.reportSize(undefined);
        const iframe = this.overlay.containerElement?.querySelector<HTMLIFrameElement>('.asbplayer-notification-frame');
        if (iframe) {
            iframe.style.opacity = '0';
            iframe.style.width = `${this.maxWidth() ?? 320}px`;
            iframe.style.height = '1px';
        }
        this.overlay.hide();
        this.channel.resetUi();
    }

    reportAnchorChanged(): void {
        this.layoutBinding.reportAnchorChanged();
    }

    setSuppressed(suppressed: boolean): void {
        if (this.suppressed === suppressed) return;
        this.suppressed = suppressed;
        if (suppressed) {
            this.hide();
        } else if (this.notifications.length > 0) {
            this.show();
            this.channel.publish();
        }
    }

    update(notifications: readonly NotificationStackEntry[]): void {
        this.notifications = notifications;

        if (notifications.length === 0) {
            this.channel.publish();
            this.hide();
            return;
        }

        this.channel.ensureListener();
        if (!this.suppressed) this.show();
        this.channel.publish();
    }

    dispose(): void {
        this.videoResizeObserver?.disconnect();
        this.layoutBinding.dispose();
        this.channel.dispose();
        this.notifications = [];
        this.suppressed = false;
    }

    private anchor(): 'top' | 'bottom' {
        return this.overlay.offsetAnchor === OffsetAnchor.top ? 'top' : 'bottom';
    }

    private maxWidth(): number | undefined {
        const width = this.video.getBoundingClientRect().width;
        if (!Number.isFinite(width) || width <= 0) return undefined;
        return Math.max(1, Math.floor(Math.min(width, window.innerWidth)));
    }

    private show(): void {
        const maxWidth = this.maxWidth();
        const colorScheme = frameColorScheme();
        const iframeHtml = `<iframe class="${frameColorSchemeClass()} asbplayer-notification-frame" allowtransparency="true" style="border: 0; background: transparent; color-scheme: ${colorScheme}; width: ${maxWidth ?? 320}px; height: 1px; opacity: 0; pointer-events: auto" src="${notificationStackIframeUrl(
            this.channel.stackId,
            colorScheme
        )}"></iframe>`;
        this.overlay.setHtml([{ key: 'ui', html: () => iframeHtml }]);
    }

    private applyResize(width: number, height: number): void {
        const iframe = this.overlay.containerElement?.querySelector<HTMLIFrameElement>('.asbplayer-notification-frame');
        if (!iframe) return;
        const clamped = applyIframeSize(iframe, width, height, this.maxWidth());
        this.overlay.refresh();
        const usable =
            Number.isFinite(width) &&
            Number.isFinite(height) &&
            width > 0 &&
            height > 0 &&
            clamped.width > 0 &&
            clamped.height > 0;
        this.layoutBinding.reportSize(usable ? clamped : undefined);
        if (usable) this.layoutBinding.reportVisible(true);
    }
}

export class BindingNotificationStack {
    private readonly overlay: CachingElementOverlay;
    private readonly view: BindingNotificationStackView;
    private readonly controller: NotificationStackController;
    private readonly overlayParams: (anchor: OffsetAnchor) => ElementOverlayParams;

    constructor({ video, coordinator }: { video: HTMLMediaElement; coordinator?: OverlayLayoutCoordinator }) {
        this.overlay = new CachingElementOverlay(bindingNotificationOverlayParams(video, OffsetAnchor.top));
        this.view = new BindingNotificationStackView(this.overlay, video, coordinator);
        this.controller = new NotificationStackController(this.view);
        this.overlayParams = (anchor) => bindingNotificationOverlayParams(video, anchor);
    }

    notify(input: NotificationInput): string {
        return this.controller.notify(input);
    }

    notifyAll(inputs: readonly NotificationInput[]): string[] {
        return this.controller.notifyAll(inputs);
    }

    clearEntry(key: string): void {
        this.controller.clearEntry(key);
    }

    setSuppressed(suppressed: boolean): void {
        this.view.setSuppressed(suppressed);
    }

    setAnchor(anchor: 'top' | 'bottom'): void {
        const offsetAnchor = anchor === 'top' ? OffsetAnchor.top : OffsetAnchor.bottom;
        if (this.overlay.offsetAnchor === offsetAnchor) return;

        const params = this.overlayParams(offsetAnchor);
        this.overlay.offsetAnchor = params.offsetAnchor;
        this.overlay.nonFullscreenContainerClassName = params.nonFullscreenContainerClassName;
        this.overlay.nonFullscreenContentClassName = params.nonFullscreenContentClassName;
        this.overlay.fullscreenContainerClassName = params.fullscreenContainerClassName;
        this.overlay.fullscreenContentClassName = params.fullscreenContentClassName;
        this.view.hide();
        this.view.reportAnchorChanged();
        this.controller.refreshView();
    }

    refresh(): void {
        this.overlay.refresh();
    }

    dispose(): void {
        this.controller.dispose();
        this.overlay.dispose();
    }
}

export class ViewportNotificationStackView implements NotificationStackView {
    private fullscreenListener?: () => void;
    private iframe?: HTMLIFrameElement;
    private notifications: readonly NotificationStackEntry[] = [];
    private readonly channel: NotificationStackChannel;

    constructor() {
        this.channel = new NotificationStackChannel({
            getModel: (stackId) => notificationStackModel(stackId, this.notifications, 'bottom', this.maxWidth()),
            onResize: (width, height) => this.applyResize(width, height),
        });
    }

    setEventHandler(handler: (event: NotificationStackEvent) => void): void {
        this.channel.setEventHandler(handler);
    }

    setReconnectHandler(handler: () => void): void {
        this.channel.setReconnectHandler(handler);
    }

    update(notifications: readonly NotificationStackEntry[]): void {
        this.notifications = notifications;

        if (notifications.length === 0) {
            this.channel.publish();
            this.applyVisibility();
            return;
        }

        this.channel.ensureListener();
        this.ensureIframe();
        this.attach();
        this.applyVisibility();
        this.channel.publish();
    }

    dispose(): void {
        this.channel.dispose();
        if (this.fullscreenListener) {
            document.removeEventListener('fullscreenchange', this.fullscreenListener);
            this.fullscreenListener = undefined;
        }
        this.iframe?.remove();
        this.iframe = undefined;
        this.notifications = [];
    }

    private maxWidth(): number {
        return Math.max(1, Math.min(window.innerWidth - 16, 672));
    }

    private applyResize(width: number, height: number): void {
        if (!this.iframe) return;
        applyIframeSize(this.iframe, width, height, this.maxWidth());
    }

    private applyVisibility(): void {
        this.iframe?.classList.toggle('asbplayer-hide', this.notifications.length === 0);
    }

    private ensureIframe(): void {
        if (this.iframe) return;
        const colorScheme = frameColorScheme();
        const iframe = document.createElement('iframe');
        iframe.classList.add(frameColorSchemeClass());
        iframe.classList.add('asbplayer-notification-viewport-frame');
        iframe.setAttribute('allowtransparency', 'true');
        iframe.style.border = '0';
        iframe.style.background = 'transparent';
        iframe.style.pointerEvents = 'auto';
        iframe.style.opacity = '0';
        iframe.style.width = `${this.maxWidth()}px`;
        iframe.style.height = '1px';
        iframe.style.setProperty('color-scheme', colorScheme === 'normal' ? 'normal' : colorScheme);
        iframe.src = notificationStackIframeUrl(this.channel.stackId, colorScheme);
        this.iframe = iframe;
        this.fullscreenListener = () => {
            if (this.notifications.length > 0) this.attach();
        };
        document.addEventListener('fullscreenchange', this.fullscreenListener);
    }

    private attach(): void {
        const iframe = this.iframe;
        if (!iframe) return;
        const host = this.fullscreenHost();
        if (iframe.parentElement !== host) host.appendChild(iframe);
    }

    /**
     * Best-effort fullscreen element. Unlike the binding-specific notification stack, there
     * isn't a specific fullscreen tree to latch onto.
     */
    private fullscreenHost(): HTMLElement {
        const fullscreenElement = document.fullscreenElement;
        if (
            fullscreenElement instanceof HTMLElement &&
            fullscreenElement !== document.documentElement &&
            !(fullscreenElement instanceof HTMLVideoElement) &&
            fullscreenElement.querySelector('video') === null
        ) {
            return fullscreenElement;
        }
        return document.body;
    }
}

export class ViewportNotificationStack {
    private readonly controller: NotificationStackController;

    constructor(options?: NotificationStackControllerOptions) {
        this.controller = new NotificationStackController(new ViewportNotificationStackView(), options);
    }

    notify(input: NotificationInput): string {
        return this.controller.notify(input);
    }

    notifyAll(inputs: readonly NotificationInput[]): string[] {
        return this.controller.notifyAll(inputs);
    }

    dispose(): void {
        this.controller.dispose();
    }
}
