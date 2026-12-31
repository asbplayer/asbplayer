import type {
    NotificationStackEvent,
    NotificationStackEventMessage,
    NotificationStackHostToExtensionCommand,
    NotificationStackModel,
    NotificationStackResizeMessage,
    UpdateNotificationStackModelMessage,
} from '@project/common';
import type { NotificationSeverity } from '@project/common/app/ui/components/notification-stack';
import { defaultNotificationAutoHideDurationMs } from '@project/common/app/ui/components/notification-stack';
import { asbError } from '@project/common/log';
import type { ElementOverlayParams } from '@project/extension/src/services/element-overlay';
import { CachingElementOverlay, OffsetAnchor } from '@project/extension/src/services/element-overlay';
import { frameColorScheme, frameColorSchemeClass } from '@project/extension/src/services/frame-color-scheme';
import { send } from '@project/extension/src/services/messaging';
import { v4 as uuidv4 } from 'uuid';

export type NotificationViewEntry = NotificationStackModel['notifications'][number];
export type NotificationViewEvent = NotificationStackEvent;
export type NotificationUpdateAlertContent = NonNullable<NotificationViewEntry['updateAlert']>;

export interface NotificationInput {
    readonly key?: string;
    readonly severity?: NotificationSeverity;
    readonly text?: string;
    readonly locKey?: string;
    readonly replacements?: Readonly<Record<string, string>>;
    readonly updateAlert?: NotificationUpdateAlertContent;
    /** A number overrides the severity default; `null` is persistent regardless of severity. */
    readonly autoHideDuration?: number | null;
    readonly action?: { readonly label: string; readonly onAction: () => void };
    readonly onDismiss?: () => void;
    readonly onTimeout?: () => void;
    readonly pauseOnHover?: boolean;
    /** Keep this entry when cap eviction removes older auto-dismissible entries. */
    readonly evictionExempt?: boolean;
}

interface Entry {
    readonly key: string;
    readonly severity: NotificationSeverity;
    readonly text?: string;
    readonly locKey?: string;
    readonly replacements?: Readonly<Record<string, string>>;
    readonly updateAlert?: NotificationUpdateAlertContent;
    readonly action?: { readonly label: string; readonly onAction: () => void };
    readonly onDismiss?: () => void;
    readonly onTimeout?: () => void;
    readonly pauseOnHover: boolean;
    readonly evictionExempt: boolean;
    readonly autoHideDuration: number | null;
    timer?: ReturnType<typeof setTimeout>;
    hovered: boolean;
}

export interface NotificationStackView {
    setEventHandler(handler: (event: NotificationViewEvent) => void): void;
    update(notifications: readonly NotificationViewEntry[]): void;
    dispose(): void;
}

export interface NotificationStackControllerOptions {
    readonly maxVisible?: number;
}

type NotificationStackMessageListener = (
    request: any,
    sender: Browser.runtime.MessageSender,
    sendResponse: (response?: any) => void
) => boolean | undefined;

const DEFAULT_MAX_VISIBLE = 3;
const HOVER_LEAVE_TIMEOUT_MS = 1000;
const NOTIFICATION_STACK_SENDER = 'asbplayer-notification-stack-to-video';
const NOTIFICATION_STACK_HOST_SENDER = 'asbplayer-notification-stack-host';
const NOTIFICATION_STACK_UI_URL = '/notification-stack-ui.html';

const notificationStackModel = (
    stackId: string,
    notifications: readonly NotificationViewEntry[],
    anchor: 'top' | 'bottom',
    maxWidth: number | undefined
): NotificationStackModel => ({
    stackId,
    notifications: notifications.map((entry) => ({
        key: entry.key,
        severity: entry.severity,
        text: entry.text,
        ...(entry.locKey === undefined ? {} : { locKey: entry.locKey, replacements: entry.replacements }),
        updateAlert: entry.updateAlert,
        action: entry.action ? { label: entry.action.label } : undefined,
    })),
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
): void => {
    const resolvedMaxWidth = maxWidth ?? window.innerWidth;
    iframe.style.width = `${clampDimension(width, resolvedMaxWidth, 1)}px`;
    iframe.style.height = `${clampDimension(height, window.innerHeight, 0)}px`;
    iframe.style.opacity = '1';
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
        contentWidth: -1,
        onMouseOver: () => {},
        onMouseOut: () => {},
    };
};

export class NotificationStackController {
    private entries: Entry[] = [];
    private nextId = 0;
    private readonly maxVisible: number;

    constructor(
        private readonly view: NotificationStackView,
        options: NotificationStackControllerOptions = {}
    ) {
        this.maxVisible = options.maxVisible ?? DEFAULT_MAX_VISIBLE;
        this.view.setEventHandler((event) => this.handleViewEvent(event));
    }

    notify(input: NotificationInput): string {
        const severity = input.severity ?? 'info';
        const key = input.key ?? `notification-${this.nextId++}`;
        const autoHideDuration =
            input.autoHideDuration === undefined
                ? defaultNotificationAutoHideDurationMs[severity]
                : input.autoHideDuration;
        const existingIndex = this.entries.findIndex((candidate) => candidate.key === key);
        const existing = existingIndex >= 0 ? this.entries[existingIndex] : undefined;
        const pauseOnHover = input.pauseOnHover ?? existing?.pauseOnHover ?? false;
        const entry: Entry = {
            key,
            severity,
            text: input.text,
            locKey: input.locKey,
            replacements: input.replacements,
            updateAlert: input.updateAlert,
            action: input.action,
            onDismiss: input.onDismiss,
            onTimeout: input.onTimeout,
            pauseOnHover,
            evictionExempt: input.evictionExempt ?? false,
            autoHideDuration,
            hovered: existing?.hovered === true && pauseOnHover,
        };

        if (existingIndex >= 0) {
            this.clearTimer(this.entries[existingIndex]);
            this.entries[existingIndex] = entry;
        } else {
            this.entries.unshift(entry);
            while (this.entries.length > this.maxVisible) {
                let evictIndex = -1;

                // Evict the oldest entry that isn't protected by an action or explicit exemption.
                for (let index = this.entries.length - 1; index >= 0; --index) {
                    const candidate = this.entries[index];
                    if (candidate === entry || candidate.action !== undefined || candidate.evictionExempt) {
                        continue;
                    }
                    evictIndex = index;
                    break;
                }

                if (evictIndex < 0) break;

                const [removed] = this.entries.splice(evictIndex, 1);
                if (removed) this.clearTimer(removed);
            }
        }

        if (entry.autoHideDuration !== null && !entry.hovered) {
            this.scheduleTimer(entry, entry.autoHideDuration);
        }
        this.render();
        return key;
    }

    private dismiss(key: string): void {
        const entry = this.removeEntry(key);
        if (!entry) return;
        this.render();
        this.invoke(entry.onDismiss, 'dismiss');
    }

    clearEntry(key: string): void {
        if (!this.removeEntry(key)) return;
        this.render();
    }

    refreshView(): void {
        this.render();
    }

    dispose(): void {
        for (const entry of this.entries) this.clearTimer(entry);
        this.entries = [];
        this.view.dispose();
    }

    private handleViewEvent(event: NotificationViewEvent): void {
        const entry = this.entries.find((candidate) => candidate.key === event.key);
        if (!entry) return;

        switch (event.type) {
            case 'dismiss':
                this.dismiss(event.key);
                break;
            case 'action': {
                const removed = this.removeEntry(event.key);
                if (!removed) return;
                this.render();
                this.invoke(removed.action?.onAction, 'action');
                break;
            }
            case 'hover-enter':
                if (!entry.pauseOnHover) return;
                entry.hovered = true;
                this.clearTimer(entry);
                break;
            case 'hover-leave':
                if (!entry.pauseOnHover || !entry.hovered) return;
                entry.hovered = false;
                this.clearTimer(entry);
                if (entry.autoHideDuration === null) return;
                entry.timer = setTimeout(() => {
                    entry.timer = undefined;
                    this.timeout(entry);
                }, HOVER_LEAVE_TIMEOUT_MS);
                break;
        }
    }

    private render(): void {
        this.view.update(
            this.entries.map((entry) => ({
                key: entry.key,
                severity: entry.severity,
                text: entry.text,
                ...(entry.locKey === undefined ? {} : { locKey: entry.locKey, replacements: entry.replacements }),
                updateAlert: entry.updateAlert,
                action: entry.action ? { label: entry.action.label } : undefined,
            }))
        );
    }

    private scheduleTimer(entry: Entry, delayMs: number): void {
        this.clearTimer(entry);
        entry.timer = setTimeout(() => {
            entry.timer = undefined;
            this.timeout(entry);
        }, delayMs);
    }

    private clearTimer(entry: Entry): void {
        if (entry.timer !== undefined) {
            clearTimeout(entry.timer);
            entry.timer = undefined;
        }
    }

    private timeout(entry: Entry): void {
        if (!this.entries.includes(entry)) return;
        this.removeEntry(entry.key);
        this.render();
        this.invoke(entry.onTimeout, 'timeout');
    }

    private removeEntry(key: string): Entry | undefined {
        const index = this.entries.findIndex((entry) => entry.key === key);
        if (index < 0) return undefined;
        const [entry] = this.entries.splice(index, 1);
        this.clearTimer(entry);
        return entry;
    }

    private invoke(callback: (() => void) | undefined, label: string): void {
        if (!callback) return;
        try {
            callback();
        } catch (error) {
            asbError('notification/stack', `Notification ${label} callback failed:`, error);
        }
    }
}

interface NotificationStackChannelOptions {
    readonly getModel: (stackId: string) => NotificationStackModel;
    readonly onResize: (width: number, height: number) => void;
}

class NotificationStackChannel {
    private readonly id = uuidv4();
    private eventHandler?: (event: NotificationViewEvent) => void;
    private listener?: NotificationStackMessageListener;
    private uiInitialized = false;

    constructor(private readonly options: NotificationStackChannelOptions) {}

    get stackId(): string {
        return this.id;
    }

    setEventHandler(handler: (event: NotificationViewEvent) => void): void {
        this.eventHandler = handler;
    }

    ensureListener(): void {
        if (this.listener) return;
        this.listener = (request: any, _sender, sendResponse) => {
            if (request?.sender !== NOTIFICATION_STACK_SENDER) return;
            const message = request.message;
            if (message?.stackId !== this.id) return;

            if (message.command === 'request-notification-stack-model') {
                this.uiInitialized = true;
                sendResponse(this.options.getModel(this.id));
                return true;
            }

            if (message.command === 'notification-stack-event') {
                this.eventHandler?.((message as NotificationStackEventMessage).event);
                return false;
            }

            if (message.command === 'notification-stack-resize') {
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

    dispose(): void {
        if (this.listener) {
            browser.runtime.onMessage.removeListener(this.listener);
            this.listener = undefined;
        }
        this.uiInitialized = false;
    }
}

export class BindingNotificationStackView implements NotificationStackView {
    private notifications: readonly NotificationViewEntry[] = [];
    private suppressed = false;
    private readonly channel: NotificationStackChannel;

    constructor(
        private readonly overlay: CachingElementOverlay,
        private readonly video: HTMLMediaElement
    ) {
        this.channel = new NotificationStackChannel({
            getModel: (stackId) => notificationStackModel(stackId, this.notifications, this.anchor(), this.maxWidth()),
            onResize: (width, height) => this.applyResize(width, height),
        });
    }

    setEventHandler(handler: (event: NotificationViewEvent) => void): void {
        this.channel.setEventHandler(handler);
    }

    setSuppressed(suppressed: boolean): void {
        if (this.suppressed === suppressed) return;
        this.suppressed = suppressed;
        if (suppressed) {
            this.overlay.hide();
        } else if (this.notifications.length > 0) {
            this.show();
            this.channel.publish();
        }
    }

    update(notifications: readonly NotificationViewEntry[]): void {
        this.notifications = notifications;

        if (notifications.length === 0) {
            this.channel.publish();
            this.overlay.hide();
            return;
        }

        this.channel.ensureListener();
        if (!this.suppressed) this.show();
        this.channel.publish();
    }

    dispose(): void {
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
        applyIframeSize(iframe, width, height, this.maxWidth());
        this.overlay.refresh();
    }
}

export class BindingNotificationStack {
    private readonly overlay: CachingElementOverlay;
    private readonly view: BindingNotificationStackView;
    private readonly controller: NotificationStackController;
    private readonly overlayParams: (anchor: OffsetAnchor) => ElementOverlayParams;

    constructor({ video }: { video: HTMLMediaElement }) {
        this.overlay = new CachingElementOverlay(bindingNotificationOverlayParams(video, OffsetAnchor.top));
        this.view = new BindingNotificationStackView(this.overlay, video);
        this.controller = new NotificationStackController(this.view);
        this.overlayParams = (anchor) => bindingNotificationOverlayParams(video, anchor);
    }

    notify(input: NotificationInput): string {
        return this.controller.notify(input);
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
        this.overlay.hide();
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
    private notifications: readonly NotificationViewEntry[] = [];
    private readonly channel: NotificationStackChannel;

    constructor() {
        this.channel = new NotificationStackChannel({
            getModel: (stackId) => notificationStackModel(stackId, this.notifications, 'bottom', this.maxWidth()),
            onResize: (width, height) => this.applyResize(width, height),
        });
    }

    setEventHandler(handler: (event: NotificationViewEvent) => void): void {
        this.channel.setEventHandler(handler);
    }

    update(notifications: readonly NotificationViewEntry[]): void {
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
        this.fullscreenListener = () => this.attach();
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

    dispose(): void {
        this.controller.dispose();
    }
}
