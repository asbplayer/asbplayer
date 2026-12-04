import type {
    ClipboardWriteBackgroundMessage,
    ClipboardWriteForegroundMessage,
    Command,
    Message,
} from '@project/common';
import { clipboardWrite, isClipboardPngDataUrl, isClipboardText } from '@project/common/util/clipboard';
import { asbError, asbTrace, asbWarn } from '@project/common/util/log';
import { isClipboardAppOrigin, isClipboardExtensionOrigin, originOf } from '@/services/clipboard';

export interface ClipboardWriteBackgroundHandlerOptions {
    readonly allowDevOrigin: boolean;
}

export class ClipboardWriteBackgroundHandler {
    private readonly allowDevOrigin: boolean;

    constructor({ allowDevOrigin }: ClipboardWriteBackgroundHandlerOptions) {
        this.allowDevOrigin = allowDevOrigin;
    }

    get sender() {
        return ['asbplayer-clipboard-content-script', 'asbplayerv2'];
    }

    get command() {
        return 'clipboard-write-background';
    }

    private _isAuthorizedSender(
        commandSender: string,
        sender: Browser.runtime.MessageSender,
        origin: string | undefined,
        fromExtensionPage: boolean
    ): boolean {
        if (fromExtensionPage) return true;
        if (sender.tab?.id === undefined) return false;
        if (commandSender === 'asbplayer-clipboard-content-script') return true;
        return (
            sender.frameId === 0 &&
            origin !== undefined &&
            isClipboardAppOrigin(origin, { allowDevOrigin: this.allowDevOrigin }) &&
            originOf(sender.tab.url) === origin
        );
    }

    handle(command: Command<Message>, sender: Browser.runtime.MessageSender, sendResponse: (written: boolean) => void) {
        const tabId = sender.tab?.id;
        const { data } = command.message as Partial<ClipboardWriteBackgroundMessage>;
        const fromApp = command.sender === 'asbplayerv2';
        const origin = sender.origin ?? originOf(sender.url);
        const fromExtensionPage = origin !== undefined && isClipboardExtensionOrigin(origin);
        const authorizedSender = this._isAuthorizedSender(command.sender, sender, origin, fromExtensionPage);

        // Reject requests whose security cannot be guaranteed:
        // - Web-app requests from non-app, non-HTTPS, non-dev, or opaque/sandboxed ('null') origins, missing tabs,
        //   subframes (sender.frameId !== 0), or the web app framed inside a third-party site
        // - Non-extension-page requests without a tab
        // - Injected about:blank UI iframes and MAIN-world page scripts share the host page's origin and are never
        //   wired into this background write path because host scripts could spoof their messages.
        if (!authorizedSender) {
            asbWarn('background/clipboard', 'Rejected unauthorized clipboard write request');
            sendResponse(false);
            return false;
        }

        if (!isClipboardText(data)) {
            asbError('background/clipboard', 'Rejected invalid clipboard write payload');
            sendResponse(false);
            return false;
        }

        void (async () => {
            if (navigator.clipboard) {
                await clipboardWrite(data);
            } else {
                // On browsers without service-worker clipboard support (e.g. Chrome < 157), preserve
                // copying from cross-origin video iframes by relaying to the focused top frame.
                if (fromApp || fromExtensionPage || tabId === undefined) {
                    throw new Error('Background clipboard write is unavailable');
                }

                const relay: Command<ClipboardWriteBackgroundMessage> = {
                    sender: 'asbplayer-background-clipboard',
                    message: { command: 'clipboard-write-background', data },
                };
                if ((await browser.tabs.sendMessage(tabId, relay, { frameId: 0 })) !== true) {
                    throw new Error('Video tab could not write to the clipboard');
                }
            }
            sendResponse(true);
        })().catch((error) => {
            asbTrace('background/clipboard', 'Could not write to the clipboard', error);
            sendResponse(false);
        });
        return true;
    }
}

export class ClipboardWriteForegroundHandler {
    get sender() {
        return ['asbplayer-video', 'asbplayer-video-tab'];
    }

    get command() {
        return 'clipboard-write-foreground';
    }

    handle(command: Command<Message>, sender: Browser.runtime.MessageSender) {
        const tabId = sender.tab?.id;

        const { data } = command.message as Partial<ClipboardWriteForegroundMessage>;
        // Reject missing tabs, external URLs, and non-PNG or oversized payloads.
        if (tabId === undefined || !isClipboardPngDataUrl(data)) {
            asbWarn('background/clipboard', 'Rejected unauthorized or invalid clipboard image request');
            return false;
        }

        // Injected about:blank UI iframes (such as Anki UI) share the host site's origin, so host page scripts could
        // spoof bridge messages. Never grant them a background clipboard write. Relay only to the top frame where
        // focus and user activation are enforced.
        const relay: Command<ClipboardWriteForegroundMessage> = {
            sender: 'asbplayer-background-clipboard',
            message: { command: 'clipboard-write-foreground', data },
        };
        void browser.tabs
            .sendMessage(tabId, relay, { frameId: 0 })
            .catch((error) => asbError('background/clipboard', 'Could not relay clipboard image', error));
        return false;
    }
}
