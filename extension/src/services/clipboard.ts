import project from '@project/common/project';
import type { ClipboardWriteBackgroundMessage, Command } from '@project/common';
import type { ClipboardBackgroundWriter } from '@project/common/util/clipboard';
import { request } from '@project/extension/src/services/messaging';

const appUrl = new URL(project.urls.app);
const appOrigin = appUrl.origin;
const appHostname = appUrl.hostname;

export interface ClipboardAppOriginOptions {
    readonly allowDevOrigin: boolean;
}

/**
 * Parses a URL into its origin, rejecting opaque `'null'` origins (sandboxed frames, `about:blank`, `data:`)
 * that cannot be tied to a trusted origin. Reconstructs `chrome-extension:` and `moz-extension:` origins when
 * the URL parser returns `'null'`.
 */
export function originOf(url: string | undefined): string | undefined {
    if (!url) return;
    try {
        const parsed = new URL(url);
        if (parsed.origin !== 'null') return parsed.origin;
        if ((parsed.protocol === 'chrome-extension:' || parsed.protocol === 'moz-extension:') && parsed.host) {
            return `${parsed.protocol}//${parsed.host}`;
        }
        return;
    } catch {
        return;
    }
}

/**
 * Checks whether an origin is allowed to request web-app clipboard writes.
 * Intentionally uses `project.urls.app` rather than the `streamingAppUrl` setting to match `asbplayer.content.ts`'s
 * static manifest `matches` and keep this check synchronous and independent of user-editable settings.
 * Production builds only allow the official app origin; dev builds also allow other concrete `http:`/`https:`
 * origins (scoped by the content script's manifest `matches`) while still pinning the official host to HTTPS.
 */
export function isClipboardAppOrigin(origin: string, { allowDevOrigin }: ClipboardAppOriginOptions): boolean {
    if (origin === appOrigin) return true;
    if (!allowDevOrigin) return false;
    return /^https?:\/\//.test(origin) && originOf(origin) === origin && new URL(origin).hostname !== appHostname;
}

export function isClipboardExtensionOrigin(origin: string): boolean {
    if (origin === 'null' || typeof browser?.runtime?.getURL !== 'function') return false;
    const expected = originOf(browser.runtime.getURL(''));
    return expected !== undefined && origin === expected;
}

/**
 * Relays clipboard writes to the extension background script.
 * Only callable from isolated extension contexts (content scripts and privileged extension pages).
 * Injected `about:blank` UI iframes and MAIN-world page scripts share the host site's origin and cannot be
 * guaranteed safe from hostile page scripts, so they intentionally have no background clipboard access.
 */
export const extensionBackgroundClipboardWrite: ClipboardBackgroundWriter = async (data) => {
    const command: Command<ClipboardWriteBackgroundMessage> = {
        sender: 'asbplayer-clipboard-content-script',
        message: { command: 'clipboard-write-background', data },
    };
    if ((await request<boolean>(command)) !== true) {
        throw new Error('Extension could not write to the clipboard');
    }
};
